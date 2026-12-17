"""Metric computations shared by dashboards, analytics and exported reports.

Metric definitions are documented in docs/ANALYTICS.md (and summarized in each function).
All queries respect the caller's task visibility.
"""
from collections import defaultdict
from datetime import datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.db.models import Count, F, Q
from django.utils import timezone

from apps.tasks.access import visible_tasks
from apps.tasks.models import ACTIVE_STATUSES, Review, Status, StatusChange, Task, TaskType
from apps.tasks.services import overdue_q

User = get_user_model()

EXECUTION_STATES = {Status.NEW, Status.IN_PROGRESS, Status.CHANGES_REQUESTED, Status.ON_HOLD}
WAITING_STATES = {Status.UNDER_REVIEW, Status.AWAITING_APPROVAL}


def day_bounds(start, end):
    tz = timezone.get_default_timezone()
    return (
        timezone.make_aware(datetime.combine(start, time.min), tz),
        timezone.make_aware(datetime.combine(end, time.max), tz),
    )


def base_tasks(user, employee=None):
    qs = visible_tasks(user).exclude(status=Status.DRAFT).filter(parent__isnull=True)
    if employee:
        qs = qs.filter(primary_executor=employee)
    return qs


def status_counts(qs):
    # visible_tasks() is .distinct(); grouping a distinct queryset collapses every group to 1,
    # so group over a plain queryset restricted to the visible ids instead.
    rows = Task.objects.filter(pk__in=qs.values("pk")).order_by().values("status").annotate(n=Count("pk"))
    return {r["status"]: r["n"] for r in rows}


def overview_counts(qs, now=None):
    """Snapshot counts. Overdue overlaps with active statuses and is NOT part of the status distribution."""
    now = now or timezone.now()
    today = timezone.localdate(now)
    live = qs.filter(is_archived=False)
    by_status = status_counts(live)
    active = sum(by_status.get(s, 0) for s in ACTIVE_STATUSES)
    return {
        "total": sum(by_status.values()),
        "completed": by_status.get(Status.COMPLETED, 0),
        "active": active,
        "cancelled": by_status.get(Status.CANCELLED, 0),
        "overdue": live.filter(overdue_q(now)).count(),
        "under_review": by_status.get(Status.UNDER_REVIEW, 0),
        "awaiting_approval": by_status.get(Status.AWAITING_APPROVAL, 0),
        "changes_requested": by_status.get(Status.CHANGES_REQUESTED, 0),
        "due_today": live.filter(due_at__date=today, status__in=ACTIVE_STATUSES).count(),
        "by_status": by_status,
    }


def _durations(task_ids):
    """Split each task's lifetime into execution time vs. waiting-for-review/approval time (hours)."""
    history = defaultdict(list)
    for sc in StatusChange.objects.filter(task_id__in=task_ids).order_by("created_at", "id").values(
        "task_id", "to_status", "created_at"
    ):
        history[sc["task_id"]].append(sc)
    out = {}
    for tid, changes in history.items():
        exec_h = wait_h = 0.0
        for cur, nxt in zip(changes, changes[1:]):
            hours = (nxt["created_at"] - cur["created_at"]).total_seconds() / 3600
            if cur["to_status"] in EXECUTION_STATES:
                exec_h += hours
            elif cur["to_status"] in WAITING_STATES:
                wait_h += hours
        out[tid] = (exec_h, wait_h)
    return out


def analytics(user, start, end, employee=None):
    start_dt, end_dt = day_bounds(start, end)
    now = timezone.now()
    qs = base_tasks(user, employee).exclude(task_type=TaskType.PERMANENT)

    due_in_period = qs.filter(due_at__range=(start_dt, end_dt)).exclude(status=Status.CANCELLED)
    due_total = due_in_period.count()
    due_completed = due_in_period.filter(status=Status.COMPLETED).count()

    completed = qs.filter(status=Status.COMPLETED, completed_at__range=(start_dt, end_dt))
    completed_list = list(completed.values("pk", "due_at", "original_due_at", "completed_at", "created_at", "started_at",
                                           "primary_executor_id"))
    with_deadline = [t for t in completed_list if t["due_at"]]
    on_time = sum(1 for t in with_deadline if t["completed_at"] <= t["due_at"])
    on_time_original = sum(1 for t in with_deadline if t["original_due_at"] and t["completed_at"] <= t["original_due_at"])

    durations = _durations([t["pk"] for t in completed_list])
    exec_hours = [durations[t["pk"]][0] for t in completed_list if t["pk"] in durations]
    wait_hours = [durations[t["pk"]][1] for t in completed_list if t["pk"] in durations]
    total_days = [(t["completed_at"] - t["created_at"]).total_seconds() / 86400 for t in completed_list]

    corrections = Review.objects.filter(
        submission__task__in=qs, created_at__range=(start_dt, end_dt), decision__in=["changes_requested", "rejected"]
    ).count()
    extended = qs.filter(due_at__range=(start_dt, end_dt)).exclude(original_due_at=None).filter(
        ~Q(due_at=F("original_due_at"))
    ).count()

    # per employee
    employees = User.objects.filter(is_active=True, role="employee") if not employee else User.objects.filter(pk=employee.pk)
    per_emp = []
    all_live = base_tasks(user).filter(is_archived=False)
    for e in employees:
        mine = all_live.filter(primary_executor=e)
        per_emp.append(
            {
                "user": {"id": e.pk, "full_name": e.full_name, "initials": e.initials, "avatar_color": e.avatar_color},
                "completed": sum(1 for t in completed_list if t["primary_executor_id"] == e.pk),
                "active": mine.filter(status__in=ACTIVE_STATUSES).count(),
                "overdue": mine.filter(overdue_q(now)).count(),
                "high_priority": mine.filter(status__in=ACTIVE_STATUSES, priority__in=["urgent", "high"]).count(),
            }
        )

    # weekly trend (ISO weeks inside the period, max 26)
    trend = []
    week = start - timedelta(days=start.weekday())
    while week <= end and len(trend) < 26:
        ws, we = day_bounds(week, week + timedelta(days=6))
        trend.append(
            {
                "week": week.isoformat(),
                "created": qs.filter(created_at__range=(ws, we)).count(),
                "completed": qs.filter(status=Status.COMPLETED, completed_at__range=(ws, we)).count(),
                "due": qs.filter(due_at__range=(ws, we)).exclude(status=Status.CANCELLED).count(),
            }
        )
        week += timedelta(days=7)

    recurring = qs.filter(task_type=TaskType.RECURRING, due_at__range=(start_dt, end_dt)).exclude(status=Status.CANCELLED)
    rec_total = recurring.count()
    rec_done = recurring.filter(status=Status.COMPLETED).count()

    def avg(values):
        return round(sum(values) / len(values), 1) if values else None

    def pct(a, b):
        return round(100 * a / b, 1) if b else None

    scope = all_live.filter(primary_executor=employee) if employee else all_live
    return {
        "period": {"start": start, "end": end},
        "completion_rate": pct(due_completed, due_total),
        "due_in_period": due_total,
        "due_completed": due_completed,
        "completed_in_period": len(completed_list),
        "on_time_rate": pct(on_time, len(with_deadline)),
        "on_time_rate_original": pct(on_time_original, len(with_deadline)),
        "active_now": scope.filter(status__in=ACTIVE_STATUSES).count(),
        "overdue_now": scope.filter(overdue_q(now)).count(),
        "avg_total_days": avg(total_days),
        "avg_execution_hours": avg(exec_hours),
        "avg_review_wait_hours": avg(wait_hours),
        "correction_requests": corrections,
        "deadline_changed": extended,
        "recurring_total": rec_total,
        "recurring_completed": rec_done,
        "recurring_rate": pct(rec_done, rec_total),
        "per_employee": per_emp,
        "weekly_trend": trend,
    }


def workload(user, now=None):
    now = now or timezone.now()
    today = timezone.localdate(now)
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    from apps.planning.models import WeeklyPlan

    live = base_tasks(user).filter(is_archived=False, status__in=ACTIVE_STATUSES)
    plans = {p.user_id: p for p in WeeklyPlan.objects.filter(week_start=week_start).prefetch_related("items__task")}
    out = []
    for e in User.objects.filter(is_active=True, role="employee").order_by("full_name"):
        mine = live.filter(Q(primary_executor=e) | Q(participants__user=e, participants__role="executor")).distinct()
        plan = plans.get(e.pk)
        plan_total = plan_done = 0
        if plan:
            for item in plan.items.all():
                plan_total += 1
                if item.state == "done" or (item.task and item.task.status == Status.COMPLETED):
                    plan_done += 1
        estimate = sum(float(t.estimate_hours or 0) for t in mine)
        out.append(
            {
                "user": {"id": e.pk, "full_name": e.full_name, "position": e.position, "initials": e.initials,
                         "avatar_color": e.avatar_color},
                "active": mine.count(),
                "due_today": mine.filter(due_at__date=today).count(),
                "due_week": mine.filter(due_at__date__gte=today, due_at__date__lte=week_end).count(),
                "overdue": mine.filter(overdue_q(now)).count(),
                "high_priority": mine.filter(priority__in=["urgent", "high"]).count(),
                "in_review": mine.filter(status__in=[Status.UNDER_REVIEW, Status.AWAITING_APPROVAL]).count(),
                "returned": mine.filter(status=Status.CHANGES_REQUESTED).count(),
                "estimate_hours": round(estimate, 1) if estimate else None,
                "plan": {"state": plan.state if plan else "none", "total": plan_total, "done": plan_done},
            }
        )
    return out
