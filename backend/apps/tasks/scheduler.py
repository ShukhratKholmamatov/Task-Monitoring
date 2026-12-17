"""Periodic jobs. Run by `manage.py run_scheduler` (a single long-running process).

All jobs are idempotent: unique constraints (recurring occurrence, checkpoint period, reminder log,
job period key) guarantee nothing is generated or sent twice even if the scheduler restarts.
"""
import logging
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.audit import activity
from apps.core.models import DivisionSettings, ScheduledJobRun
from apps.core.notify import notify

from .models import ACTIVE_STATUSES, Checkpoint, DelegatedTask, RecurringTemplate, ReminderLog, Status, Task, TaskType

log = logging.getLogger(__name__)
User = get_user_model()


def generate_recurring(today=None):
    from .services import create_task, local_dt, next_occurrence

    today = today or timezone.localdate()
    created = 0
    for tpl in RecurringTemplate.objects.filter(is_paused=False).select_related("primary_executor", "created_by"):
        # also make sure the first occurrence exists
        guard = 0
        while guard < 50:
            guard += 1
            occurrence = tpl.next_run_date
            if tpl.end_date and occurrence > tpl.end_date:
                break
            if occurrence - timedelta(days=tpl.lead_days) > today:
                break
            if not tpl.primary_executor.is_active:
                break
            if not Task.objects.filter(recurring_template=tpl, occurrence_date=occurrence).exists():
                due = local_dt(occurrence + timedelta(days=tpl.due_after_days), tpl.due_time)
                try:
                    with transaction.atomic():
                        create_task(
                            {
                                "title": tpl.title,
                                "description": tpl.description,
                                "primary_executor": tpl.primary_executor,
                                "supervisor": tpl.supervisor,
                                "approver": tpl.approver,
                                "priority": tpl.priority,
                                "category": tpl.category,
                                "requires_approval": tpl.requires_approval,
                                "visibility": tpl.visibility,
                                "task_type": TaskType.RECURRING,
                                "due_at": due,
                                "start_date": occurrence,
                                "checklist": tpl.checklist,
                            },
                            tpl.created_by,
                            template=tpl,
                            occurrence_date=occurrence,
                        )
                        created += 1
                except IntegrityError:
                    pass  # another process created it — unique constraint prevents duplicates
            tpl.next_run_date = next_occurrence(occurrence, tpl.frequency, tpl.interval)
            tpl.save(update_fields=["next_run_date"])
    return created


def _period_bounds(d, frequency):
    from .services import add_months

    if frequency == "daily":
        return d, d
    if frequency == "weekly":
        start = d - timedelta(days=d.weekday())
        return start, start + timedelta(days=6)
    if frequency == "quarterly":
        q_month = 3 * ((d.month - 1) // 3) + 1
        start = d.replace(month=q_month, day=1)
        return start, add_months(start, 3) - timedelta(days=1)
    if frequency == "annually":
        start = d.replace(month=1, day=1)
        return start, d.replace(month=12, day=31)
    start = d.replace(day=1)
    return start, add_months(start, 1) - timedelta(days=1)


def ensure_checkpoints(task, today=None):
    """Create the checkpoint for the current period of a permanent responsibility."""
    if task.task_type != TaskType.PERMANENT or task.status not in ACTIVE_STATUSES:
        return None
    today = today or timezone.localdate()
    start, end = _period_bounds(today, task.checkpoint_frequency or "monthly")
    cp, created = Checkpoint.objects.get_or_create(task=task, period_start=start, defaults={"period_end": end, "due_date": end})
    if created and task.primary_executor:
        notify([task.primary_executor], "checkpoint_due", task=task)
    # mark previous unreported checkpoints as missed
    Checkpoint.objects.filter(task=task, state="pending", due_date__lt=today).update(state="missed")
    return cp


def generate_checkpoints(today=None):
    n = 0
    for task in Task.objects.filter(task_type=TaskType.PERMANENT, status__in=ACTIVE_STATUSES, is_archived=False):
        if ensure_checkpoints(task, today):
            n += 1
    return n


def _reminder_recipients(task):
    from .workflow import executors

    return executors(task)


def send_reminders(now=None):
    """Deadline reminders. Deduplicated per (task, user, offset, deadline): a changed deadline
    naturally produces new reminders; completed or cancelled tasks are skipped."""
    now = now or timezone.now()
    division = DivisionSettings.load()
    sent = 0
    horizon = now + timedelta(minutes=max(division.reminder_offsets or [0]) + 1)
    qs = Task.objects.filter(
        status__in=[s for s in ACTIVE_STATUSES if s != Status.ON_HOLD],
        due_at__isnull=False,
        due_at__lte=horizon,
        reminders_enabled=True,
        is_archived=False,
    ).exclude(task_type=TaskType.PERMANENT).select_related("primary_executor")
    for task in qs:
        offsets = task.reminder_offsets if task.reminder_offsets else division.reminder_offsets
        due = task.due_at
        kinds = []
        if due <= now:
            if division.overdue_reminder_enabled:
                kinds.append(("overdue", "deadline_overdue", None))
        else:
            # only the tightest applicable offset fires (no burst of 3 reminders at once)
            applicable = sorted(o for o in offsets if due - timedelta(minutes=o) <= now)
            if applicable:
                o = applicable[0]
                kinds.append((f"before:{o}", "deadline_soon", o))
        recipients = _reminder_recipients(task)
        if due <= now and task.created_by and task.created_by not in recipients:
            recipients.append(task.created_by)
        for key, notif_kind, offset in kinds:
            for user in recipients:
                if not user or not user.is_active:
                    continue
                try:
                    with transaction.atomic():
                        ReminderLog.objects.create(task=task, user=user, kind=key, due_at=due)
                except IntegrityError:
                    continue
                when = f"{offset // 1440}d" if offset and offset >= 1440 else (f"{offset // 60}h" if offset else "")
                notify([user], notif_kind, task=task, offset_minutes=offset, when=when)
                sent += 1
    return sent


def restore_delegations(today=None):
    from apps.accounts.models import Delegation

    today = today or timezone.localdate()
    restored = 0
    for delegation in Delegation.objects.filter(ended_at__isnull=True, end_date__lt=today):
        restored += end_delegation(delegation, None)
    return restored


@transaction.atomic
def end_delegation(delegation, actor):
    restored = 0
    for item in delegation.tasks.filter(restored_at__isnull=True).select_related("task"):
        task = item.task
        if task.status in ACTIVE_STATUSES and task.primary_executor_id == delegation.to_user_id:
            task.primary_executor_id = item.original_executor_id
            task.save(update_fields=["primary_executor", "updated_at"])
            activity(actor, "delegation_restored", task=task, user=item.original_executor.full_name)
            restored += 1
        item.restored_at = timezone.now()
        item.save(update_fields=["restored_at"])
    delegation.ended_at = timezone.now()
    delegation.save(update_fields=["ended_at"])
    return restored


def _once(job, period_key):
    try:
        with transaction.atomic():
            return ScheduledJobRun.objects.create(job=job, period_key=period_key)
    except IntegrityError:
        return None


def daily_summary(now=None):
    from apps.core.notify import send_telegram
    from apps.core.models import Notification
    from apps.documents.models import Document

    from .services import overdue_q

    now = now or timezone.now()
    division = DivisionSettings.load()
    local = timezone.localtime(now)
    if not division.daily_summary_enabled or local.time() < division.daily_summary_time:
        return 0
    run = _once("daily_summary", local.date().isoformat())
    if not run:
        return 0
    today = local.date()
    active = Task.objects.filter(status__in=ACTIVE_STATUSES, is_archived=False)
    sent = 0
    for user in User.objects.filter(is_active=True, daily_summary_enabled=True):
        if user.is_director:
            params = {
                "due_today": active.filter(due_at__date=today).count(),
                "overdue": Task.objects.filter(overdue_q(now)).count(),
                "awaiting": active.filter(status=Status.AWAITING_APPROVAL).count(),
                "docs": Document.objects.filter(created_at__gte=now - timedelta(days=1)).count(),
            }
            kind = "daily_summary"
        else:
            mine = active.filter(primary_executor=user)
            params = {
                "due_today": mine.filter(due_at__date=today).count(),
                "overdue": mine.filter(overdue_q(now)).count(),
                "returned": mine.filter(status=Status.CHANGES_REQUESTED).count(),
            }
            kind = "daily_summary_employee"
        Notification.objects.create(recipient=user, kind=kind, url="/dashboard", params=params)
        send_telegram([user], kind, url="/dashboard", params=params)
        sent += 1
    run.finished_at = timezone.now()
    run.result = {"sent": sent}
    run.save()
    return sent


def weekly_summary(now=None):
    from apps.core.models import Notification
    from apps.core.notify import send_telegram

    from .services import overdue_q

    now = now or timezone.now()
    local = timezone.localtime(now)
    division = DivisionSettings.load()
    # Friday after 17:00
    if not division.weekly_summary_enabled or local.weekday() != 4 or local.hour < 17:
        return 0
    year, week, _ = local.isocalendar()
    run = _once("weekly_summary", f"{year}-W{week}")
    if not run:
        return 0
    week_start = local.date() - timedelta(days=local.weekday())
    params = {
        "completed": Task.objects.filter(completed_at__date__gte=week_start, status=Status.COMPLETED).count(),
        "active": Task.objects.filter(status__in=ACTIVE_STATUSES).count(),
        "overdue": Task.objects.filter(overdue_q(now)).count(),
    }
    directors = list(User.objects.filter(role="director", is_active=True))
    for d in directors:
        Notification.objects.create(recipient=d, kind="weekly_summary", url="/reports", params=params)
    send_telegram(directors, "weekly_summary", url="/reports", params=params)
    run.finished_at = timezone.now()
    run.save()
    return len(directors)


def run_all(now=None):
    now = now or timezone.now()
    results = {}
    for name, fn in [
        ("recurring", lambda: generate_recurring(timezone.localdate(now))),
        ("checkpoints", lambda: generate_checkpoints(timezone.localdate(now))),
        ("reminders", lambda: send_reminders(now)),
        ("delegations", lambda: restore_delegations(timezone.localdate(now))),
        ("daily_summary", lambda: daily_summary(now)),
        ("weekly_summary", lambda: weekly_summary(now)),
    ]:
        try:
            with transaction.atomic():
                results[name] = fn()
        except Exception:  # keep the scheduler alive; the failure is logged
            log.exception("Scheduled job %s failed", name)
            results[name] = "error"
    return results
