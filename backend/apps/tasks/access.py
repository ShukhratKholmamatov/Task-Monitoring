"""Task access rules. Every API path that reads or mutates tasks goes through these helpers.

Visibility:
  division      – every active user can view (default level: DivisionSettings.division_task_default_access)
  participants  – creator, assigner, primary/additional executors, supervisor, approver, watchers
  restricted    – creator, assigner, primary/additional executors, supervisor, approver,
                  plus users with an explicit TaskPermission (watchers need an explicit grant)
The director can always see and manage every task.
An explicit TaskPermission with level "none" hides a division-visible task from a non-participant.
"""
from django.db.models import Q

from apps.core.models import DivisionSettings

from .models import ACCESS_RANK, CLOSED_STATUSES, Status, Task, TaskParticipant, TaskPermission, Visibility


def _core_q(user):
    executor_ids = TaskParticipant.objects.filter(user=user, role=TaskParticipant.Role.EXECUTOR).values("task_id")
    return (
        Q(created_by=user)
        | Q(assigned_by=user)
        | Q(primary_executor=user)
        | Q(supervisor=user)
        | Q(approver=user)
        | Q(pk__in=executor_ids)
    )


def visible_tasks_q(user):
    if user.is_director:
        return ~Q(status=Status.DRAFT) | Q(created_by=user)
    watcher_ids = TaskParticipant.objects.filter(user=user, role=TaskParticipant.Role.WATCHER).values("task_id")
    granted_ids = TaskPermission.objects.filter(user=user).exclude(level="none").values("task_id")
    denied_ids = TaskPermission.objects.filter(user=user, level="none").values("task_id")
    core = _core_q(user)
    visible = (
        core
        | (Q(visibility=Visibility.DIVISION) & ~Q(pk__in=denied_ids))
        | (Q(visibility=Visibility.PARTICIPANTS) & (Q(pk__in=watcher_ids) | Q(pk__in=granted_ids)))
        | (Q(visibility=Visibility.RESTRICTED) & Q(pk__in=granted_ids))
    )
    # Drafts are private to their creator.
    return visible & (~Q(status=Status.DRAFT) | Q(created_by=user))


def visible_tasks(user, qs=None):
    qs = Task.objects.all() if qs is None else qs
    return qs.filter(visible_tasks_q(user)).distinct()


class TaskRoles:
    """Pre-computed relationship of one user to one task."""

    def __init__(self, user, task):
        self.user = user
        self.task = task
        uid = user.pk
        participants = getattr(task, "_prefetched_objects_cache", {}).get("participants")
        if participants is None:
            participants = list(task.participants.all())
        self.is_director = user.is_director
        self.is_creator = task.created_by_id == uid
        self.is_assigner = task.assigned_by_id == uid
        self.is_primary = task.primary_executor_id == uid
        self.is_additional = any(p.user_id == uid and p.role == "executor" for p in participants)
        self.is_watcher = any(p.user_id == uid and p.role == "watcher" for p in participants)
        self.is_supervisor = task.supervisor_id == uid
        self.is_approver = task.approver_id == uid
        self.is_executor = self.is_primary or self.is_additional
        self.explicit = None
        perms = getattr(task, "_prefetched_objects_cache", {}).get("permissions")
        if perms is not None:
            self.explicit = next((p.level for p in perms if p.user_id == uid), None)
        else:
            self.explicit = TaskPermission.objects.filter(task=task, user=user).values_list("level", flat=True).first()

    @property
    def is_core(self):
        return (
            self.is_creator or self.is_assigner or self.is_executor or self.is_supervisor or self.is_approver
        )

    @property
    def level(self):
        if self.is_director or self.is_creator or self.is_assigner or self.is_executor:
            return "editor"
        base = None
        if self.is_supervisor or self.is_approver:
            base = "commenter"
        elif self.is_watcher and self.task.visibility != Visibility.RESTRICTED:
            base = "commenter"
        explicit = self.explicit
        if explicit and explicit != "none":
            if base is None or ACCESS_RANK[explicit] > ACCESS_RANK[base]:
                base = explicit
        if base:
            return base
        if self.task.visibility == Visibility.DIVISION and explicit != "none":
            return DivisionSettings.load().division_task_default_access
        return "none"

    @property
    def can_view(self):
        if self.task.status == Status.DRAFT and not self.is_creator:
            return False
        return self.level != "none"

    @property
    def can_manage(self):
        """Change assignment, deadline, priority, visibility, cancel/hold/reopen/archive."""
        return self.is_director or (self.is_creator and self.task.created_by.is_active)

    @property
    def can_edit(self):
        return self.can_manage or self.level == "editor"

    @property
    def can_comment(self):
        return ACCESS_RANK[self.level] >= ACCESS_RANK["commenter"]

    def actions(self):
        t = self.task
        s = t.status
        acts = []
        closed = s in CLOSED_STATUSES
        if s == Status.DRAFT and self.can_manage:
            acts.append("publish")
        if s in (Status.NEW, Status.ON_HOLD) and (self.is_executor or self.can_manage):
            acts.append("start")
        if s in (Status.IN_PROGRESS, Status.CHANGES_REQUESTED) and (
            self.is_primary or (t.primary_executor_id is None and self.can_manage)
        ):
            acts.append("submit")
        if s == Status.UNDER_REVIEW and (self.is_supervisor or self.is_director):
            acts += ["supervisor_accept", "request_changes", "reject"]
        if s == Status.AWAITING_APPROVAL and (self.is_approver or self.is_director):
            acts += ["approve", "request_changes", "reject"]
        if s in (Status.NEW, Status.IN_PROGRESS) and self.can_manage:
            acts.append("hold")
        if not closed and s != Status.DRAFT and self.can_manage:
            acts.append("cancel")
        if closed and self.can_manage:
            acts.append("reopen")
        if (
            not closed
            and s != Status.DRAFT
            and t.due_at
            and t.task_type != "permanent"
            and self.is_executor
            and not self.is_director
        ):
            acts.append("request_extension")
        return acts


def require(condition, message="You do not have permission to perform this action."):
    from rest_framework.exceptions import PermissionDenied

    if not condition:
        raise PermissionDenied(message)
