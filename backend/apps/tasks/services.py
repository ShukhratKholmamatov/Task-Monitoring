import calendar
from datetime import date, datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import BooleanField, Case, Count, IntegerField, OuterRef, Prefetch, Q, Subquery, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.core.audit import activity, audit
from apps.core.models import DivisionSettings, Label, Sequence
from apps.core.notify import notify

from .access import TaskRoles, require
from .models import (
    CLOSED_STATUSES,
    ChecklistItem,
    Comment,
    Frequency,
    RecurringTemplate,
    Status,
    StatusChange,
    Task,
    TaskDependency,
    TaskParticipant,
    TaskType,
)
from .workflow import change_deadline

User = get_user_model()


# ---------------------------------------------------------------- date helpers
def add_months(d: date, months: int) -> date:
    month = d.month - 1 + months
    year = d.year + month // 12
    month = month % 12 + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def next_occurrence(d: date, frequency: str, interval: int) -> date:
    interval = max(1, interval or 1)
    if frequency == Frequency.DAILY:
        return d + timedelta(days=interval)
    if frequency == Frequency.WEEKLY:
        return d + timedelta(weeks=interval)
    if frequency == Frequency.MONTHLY:
        return add_months(d, interval)
    if frequency == Frequency.QUARTERLY:
        return add_months(d, 3 * interval)
    if frequency == Frequency.ANNUALLY:
        return add_months(d, 12 * interval)
    return d + timedelta(days=interval)  # custom_days


def local_dt(d: date, t: time):
    return timezone.make_aware(datetime.combine(d, t), timezone.get_default_timezone())


def default_director():
    return User.objects.filter(role="director", is_active=True).order_by("pk").first()


# ---------------------------------------------------------------- query helpers
def overdue_q(now=None):
    now = now or timezone.now()
    return (
        Q(due_at__lt=now)
        & ~Q(status__in=[*CLOSED_STATUSES, Status.DRAFT])
        & ~Q(task_type=TaskType.PERMANENT)
    )


def annotate_overdue(qs):
    return qs.annotate(
        overdue_flag=Case(When(overdue_q(), then=Value(True)), default=Value(False), output_field=BooleanField())
    )


def _count_sub(model_qs):
    return Coalesce(
        Subquery(model_qs.values("task_id").annotate(c=Count("pk")).values("c")[:1], output_field=IntegerField()),
        0,
    )


def annotate_list(qs):
    from apps.documents.models import DocumentTaskLink

    qs = annotate_overdue(qs)
    return (
        qs.select_related("primary_executor", "supervisor", "approver", "assigned_by", "created_by", "parent")
        .prefetch_related("labels", Prefetch("participants", queryset=TaskParticipant.objects.select_related("user")))
        .annotate(
            comment_count=_count_sub(Comment.objects.filter(task=OuterRef("pk"), deleted_at__isnull=True)),
            document_count=_count_sub(DocumentTaskLink.objects.filter(task=OuterRef("pk"))),
            checklist_total=_count_sub(ChecklistItem.objects.filter(task=OuterRef("pk"))),
            checklist_done=_count_sub(ChecklistItem.objects.filter(task=OuterRef("pk"), is_done=True)),
        )
    )


# ---------------------------------------------------------------- create / update
def _labels(names):
    out = []
    for name in names or []:
        name = name.strip()[:50]
        if name:
            label, _ = Label.objects.get_or_create(name=name)
            out.append(label)
    return out


def _check_no_cycle(task, depends_on):
    stack, seen = [depends_on.pk], set()
    while stack:
        current = stack.pop()
        if current == task.pk:
            raise ValidationError({"dependencies": "Circular dependency."})
        if current in seen:
            continue
        seen.add(current)
        stack += list(TaskDependency.objects.filter(task_id=current).values_list("depends_on_id", flat=True))


def _set_participants(task, role, users):
    users = {u.pk: u for u in users or []}
    existing = set(task.participants.filter(role=role).values_list("user_id", flat=True))
    task.participants.filter(role=role).exclude(user_id__in=users.keys()).delete()
    TaskParticipant.objects.bulk_create(
        [TaskParticipant(task=task, user=u, role=role) for pk, u in users.items() if pk not in existing]
    )
    return [u for pk, u in users.items() if pk not in existing]


@transaction.atomic
def create_task(data, actor, request=None, template=None, occurrence_date=None):
    from .access import visible_tasks

    division = DivisionSettings.load()
    executor = data.get("primary_executor")
    others = [u for u in [executor, *data.get("additional_executors", [])] if u and u.pk != actor.pk]
    if not actor.is_director and others and not division.employees_can_create_shared_tasks:
        raise PermissionDenied("Only the director can assign tasks to other employees.")

    personal = (executor is None or executor.pk == actor.pk) and not data.get("additional_executors")
    requires_approval = data.get("requires_approval")
    if requires_approval is None:
        requires_approval = not (personal and not actor.is_director)
    approver = data.get("approver")
    if requires_approval and approver is None:
        approver = default_director()

    parent = None
    if data.get("parent"):
        parent = visible_tasks(actor).filter(code=data["parent"]).first()
        if parent is None:
            raise ValidationError({"parent": "Parent task not found."})

    task_type = data.get("task_type", TaskType.ONE_TIME)
    recurrence = data.get("recurrence")
    if task_type == TaskType.RECURRING and recurrence and template is None:
        require(actor.is_director or personal, "Only the director can create recurring tasks for others.")
        start = (data.get("due_at") and timezone.localdate(data["due_at"])) or timezone.localdate()
        due_time = timezone.localtime(data["due_at"]).time() if data.get("due_at") else time(18, 0)
        template = RecurringTemplate.objects.create(
            title=data["title"],
            description=data.get("description", ""),
            primary_executor=executor or actor,
            supervisor=data.get("supervisor"),
            approver=approver,
            priority=data.get("priority", "normal"),
            category=data.get("category", ""),
            requires_approval=requires_approval,
            visibility=data.get("visibility", "division"),
            frequency=recurrence["frequency"],
            interval=recurrence.get("interval", 1),
            start_date=start,
            end_date=recurrence.get("end_date"),
            next_run_date=next_occurrence(start, recurrence["frequency"], recurrence.get("interval", 1)),
            due_time=due_time,
            lead_days=recurrence.get("lead_days", 0),
            checklist=data.get("checklist", []),
            created_by=actor,
        )
        occurrence_date = start
        audit(request or actor, "recurring.create", template)

    status = Status.DRAFT if data.get("as_draft") else Status.NEW
    task = Task.objects.create(
        code=Sequence.next("TRK"),
        title=data["title"].strip(),
        description=data.get("description", ""),
        task_type=task_type,
        category=data.get("category", ""),
        priority=data.get("priority", "normal"),
        status=status,
        created_by=actor,
        assigned_by=actor if executor and executor.pk != actor.pk else None,
        primary_executor=executor or (actor if not actor.is_director else None),
        supervisor=data.get("supervisor"),
        approver=approver,
        requires_approval=requires_approval,
        visibility=data.get("visibility", "division"),
        parent=parent,
        start_date=data.get("start_date"),
        due_at=data.get("due_at"),
        original_due_at=data.get("due_at"),
        review_due_at=data.get("review_due_at"),
        approval_due_at=data.get("approval_due_at"),
        reminders_enabled=data.get("reminders_enabled", True),
        reminder_offsets=data.get("reminder_offsets"),
        checkpoint_frequency=data.get("checkpoint_frequency") or ("monthly" if task_type == TaskType.PERMANENT else ""),
        estimate_hours=data.get("estimate_hours"),
        recurring_template=template,
        occurrence_date=occurrence_date,
    )
    task.labels.set(_labels(data.get("labels")))
    _set_participants(task, "executor", [u for u in data.get("additional_executors", []) if u != task.primary_executor])
    _set_participants(task, "watcher", data.get("watchers", []))
    ChecklistItem.objects.bulk_create(
        [ChecklistItem(task=task, text=text, order=i) for i, text in enumerate(data.get("checklist") or []) if text.strip()]
    )
    for dep_id in data.get("dependencies") or []:
        dep = visible_tasks(actor).filter(pk=dep_id).first()
        if dep:
            TaskDependency.objects.create(task=task, depends_on=dep)
    StatusChange.objects.create(task=task, from_status="", to_status=status, actor=actor)
    activity(actor, "created", task=task)
    if task.primary_executor and task.primary_executor != actor:
        activity(actor, "assigned", task=task, user=task.primary_executor.full_name)
    audit(request or actor, "task.create", task, {"executor": getattr(task.primary_executor, "pk", None)})
    if status != Status.DRAFT:
        recipients = [task.primary_executor, *data.get("additional_executors", [])]
        notify(recipients, "task_assigned", actor=actor, task=task)
        if task.supervisor:
            notify([task.supervisor], "task_assigned", actor=actor, task=task, as_role="supervisor")
        notify(data.get("watchers", []), "task_updated", actor=actor, task=task)
    if task_type == TaskType.PERMANENT:
        from .scheduler import ensure_checkpoints

        ensure_checkpoints(task)
    return task


MANAGE_FIELDS = {
    "title", "primary_executor", "additional_executors", "supervisor", "approver", "watchers", "due_at",
    "priority", "visibility", "requires_approval", "start_date", "review_due_at", "approval_due_at",
    "reminders_enabled", "reminder_offsets", "task_type", "checkpoint_frequency", "estimate_hours",
}
EDIT_FIELDS = {"description", "category", "labels"}
PROGRESS_FIELDS = {"progress"}


@transaction.atomic
def update_task(task, data, actor, request=None):
    task = Task.objects.select_for_update().get(pk=task.pk)
    roles = TaskRoles(actor, task)
    fields = set(data.keys()) - {"deadline_reason", "as_draft", "recurrence", "checklist", "dependencies", "parent"}
    if fields & MANAGE_FIELDS:
        require(roles.can_manage, "Only the director or the task creator can change these properties.")
    if fields & EDIT_FIELDS:
        require(roles.can_edit)
    if fields & PROGRESS_FIELDS:
        require(roles.can_manage or roles.is_executor)
    if task.status in CLOSED_STATUSES and fields - {"labels", "category"}:
        raise ValidationError({"detail": "Reopen the task before changing it."})

    changes = {}
    notify_new = []
    for field in ["title", "description", "priority", "visibility", "category", "requires_approval", "start_date",
                  "review_due_at", "approval_due_at", "reminders_enabled", "reminder_offsets", "task_type",
                  "checkpoint_frequency", "estimate_hours", "progress"]:
        if field in data and getattr(task, field) != data[field]:
            changes[field] = {"from": str(getattr(task, field))[:200], "to": str(data[field])[:200]}
            setattr(task, field, data[field])
    for field in ["primary_executor", "supervisor", "approver"]:
        if field in data and getattr(task, field) != data[field]:
            old = getattr(task, field)
            changes[field] = {"from": getattr(old, "pk", None), "to": getattr(data[field], "pk", None)}
            setattr(task, field, data[field])
            if data[field]:
                notify_new.append(data[field])
            activity(actor, f"{field}_changed", task=task, old=getattr(old, "full_name", None),
                     new=getattr(data[field], "full_name", None))
            if field == "primary_executor" and data[field] and data[field] != actor:
                task.assigned_by = actor
    if task.requires_approval and task.approver_id is None:
        task.approver = default_director()
    if "due_at" in data and data["due_at"] != task.due_at:
        change_deadline(task, actor, data["due_at"], reason=data.get("deadline_reason", ""), request=request)
        changes["due_at"] = True
    task.save()
    if "labels" in data:
        task.labels.set(_labels(data["labels"]))
    if "additional_executors" in data:
        added = _set_participants(task, "executor", data["additional_executors"])
        notify_new += added
        changes["additional_executors"] = [u.pk for u in data["additional_executors"]]
    if "watchers" in data:
        _set_participants(task, "watcher", data["watchers"])
    if "progress" in data:
        activity(actor, "progress", task=task, value=data["progress"])
    if changes:
        audit(request or actor, "task.update", task, changes)
        if set(changes) - {"progress"}:
            activity(actor, "updated", task=task, fields=sorted(set(changes) - {"progress", "due_at"}))
    if notify_new and task.status != Status.DRAFT:
        notify(notify_new, "task_assigned", actor=actor, task=task)
    elif changes and task.status != Status.DRAFT and set(changes) - {"progress"}:
        from .workflow import executors

        notify(executors(task), "task_updated", actor=actor, task=task)
    return task


def bulk_update(tasks, action, value, actor, request=None):
    done = 0
    for task in tasks:
        roles = TaskRoles(actor, task)
        if not roles.can_manage:
            continue
        if action == "archive":
            if task.status in CLOSED_STATUSES and not task.is_archived:
                task.is_archived, task.archived_at = True, timezone.now()
                task.save(update_fields=["is_archived", "archived_at"])
                audit(request or actor, "task.archive", task)
                done += 1
        elif action in ("priority", "primary_executor", "due_at"):
            if task.status in CLOSED_STATUSES:
                continue
            if action == "primary_executor":
                value_obj = User.objects.filter(pk=value, is_active=True).first()
                if not value_obj:
                    raise ValidationError({"value": "Unknown employee"})
                update_task(task, {"primary_executor": value_obj}, actor, request)
            else:
                update_task(task, {action: value}, actor, request)
            done += 1
    return done
