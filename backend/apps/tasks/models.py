from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import ImmutableModel, Label

User = settings.AUTH_USER_MODEL


class Status(models.TextChoices):
    DRAFT = "draft", "Draft"
    NEW = "new", "New"
    IN_PROGRESS = "in_progress", "In progress"
    UNDER_REVIEW = "under_review", "Under review"
    CHANGES_REQUESTED = "changes_requested", "Changes requested"
    AWAITING_APPROVAL = "awaiting_approval", "Awaiting approval"
    ON_HOLD = "on_hold", "On hold"
    COMPLETED = "completed", "Completed"
    CANCELLED = "cancelled", "Cancelled"


CLOSED_STATUSES = (Status.COMPLETED, Status.CANCELLED)
ACTIVE_STATUSES = (
    Status.NEW,
    Status.IN_PROGRESS,
    Status.UNDER_REVIEW,
    Status.CHANGES_REQUESTED,
    Status.AWAITING_APPROVAL,
    Status.ON_HOLD,
)


class Priority(models.TextChoices):
    URGENT = "urgent", "Urgent"
    HIGH = "high", "High"
    NORMAL = "normal", "Normal"
    LOW = "low", "Low"


PRIORITY_ORDER = {"urgent": 0, "high": 1, "normal": 2, "low": 3}


class TaskType(models.TextChoices):
    ONE_TIME = "one_time", "One-time"
    RECURRING = "recurring", "Recurring"
    PERMANENT = "permanent", "Permanent responsibility"


class Visibility(models.TextChoices):
    DIVISION = "division", "Entire division"
    PARTICIPANTS = "participants", "Participants only"
    RESTRICTED = "restricted", "Restricted"


class AccessLevel(models.TextChoices):
    EDITOR = "editor", "Editor"
    COMMENTER = "commenter", "Commenter"
    VIEWER = "viewer", "Viewer"
    NONE = "none", "No access"


ACCESS_RANK = {"none": 0, "viewer": 1, "commenter": 2, "editor": 3}


class Frequency(models.TextChoices):
    DAILY = "daily", "Daily"
    WEEKLY = "weekly", "Weekly"
    MONTHLY = "monthly", "Monthly"
    QUARTERLY = "quarterly", "Quarterly"
    ANNUALLY = "annually", "Annually"
    CUSTOM_DAYS = "custom_days", "Every N days"


class RecurringTemplate(models.Model):
    title = models.CharField(max_length=300)
    description = models.TextField(blank=True)
    primary_executor = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    supervisor = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    approver = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.NORMAL)
    category = models.CharField(max_length=80, blank=True)
    requires_approval = models.BooleanField(default=True)
    visibility = models.CharField(max_length=16, choices=Visibility.choices, default=Visibility.DIVISION)
    frequency = models.CharField(max_length=16, choices=Frequency.choices, default=Frequency.WEEKLY)
    interval = models.PositiveIntegerField(default=1, help_text="Every N periods (or N days for custom)")
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    next_run_date = models.DateField()
    due_after_days = models.PositiveIntegerField(default=0, help_text="Deadline = occurrence date + N days")
    due_time = models.TimeField(default="18:00")
    lead_days = models.PositiveIntegerField(default=0, help_text="Create the task N days before its occurrence")
    checklist = models.JSONField(default=list, blank=True)
    is_paused = models.BooleanField(default=False)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["title"]

    def __str__(self):
        return self.title


class Task(models.Model):
    code = models.CharField(max_length=24, unique=True)
    title = models.CharField(max_length=300)
    description = models.TextField(blank=True)  # sanitized HTML
    task_type = models.CharField(max_length=16, choices=TaskType.choices, default=TaskType.ONE_TIME, db_index=True)
    category = models.CharField(max_length=80, blank=True)
    labels = models.ManyToManyField(Label, blank=True, related_name="tasks")
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.NORMAL, db_index=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW, db_index=True)

    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="tasks_created")
    assigned_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="tasks_assigned")
    primary_executor = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.PROTECT, related_name="tasks_primary"
    )
    supervisor = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="tasks_supervised")
    approver = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="tasks_to_approve")
    requires_approval = models.BooleanField(default=True)
    visibility = models.CharField(max_length=16, choices=Visibility.choices, default=Visibility.DIVISION)

    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.CASCADE, related_name="subtasks")
    recurring_template = models.ForeignKey(
        RecurringTemplate, null=True, blank=True, on_delete=models.SET_NULL, related_name="instances"
    )
    occurrence_date = models.DateField(null=True, blank=True)
    checkpoint_frequency = models.CharField(max_length=16, choices=Frequency.choices, blank=True)

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    start_date = models.DateField(null=True, blank=True)
    original_due_at = models.DateTimeField(null=True, blank=True)
    due_at = models.DateTimeField(null=True, blank=True, db_index=True)
    review_due_at = models.DateTimeField(null=True, blank=True)
    approval_due_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True, db_index=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.TextField(blank=True)

    progress = models.PositiveSmallIntegerField(default=0)  # self-reported, 0..100
    estimate_hours = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True)
    reminders_enabled = models.BooleanField(default=True)
    reminder_offsets = models.JSONField(null=True, blank=True, help_text="Override division defaults (minutes)")
    is_archived = models.BooleanField(default=False, db_index=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["recurring_template", "occurrence_date"],
                condition=Q(recurring_template__isnull=False),
                name="unique_recurring_occurrence",
            ),
            models.CheckConstraint(condition=Q(progress__lte=100), name="task_progress_max_100"),
        ]

    def __str__(self):
        return f"{self.code} {self.title}"

    @property
    def is_overdue(self):
        if hasattr(self, "overdue_flag"):  # set by services.annotate_overdue
            return self.overdue_flag
        return bool(
            self.due_at
            and self.task_type != TaskType.PERMANENT
            and self.status not in CLOSED_STATUSES
            and self.status != Status.DRAFT
            and self.due_at < timezone.now()
        )

    @property
    def effective_approver(self):
        return self.approver


class TaskParticipant(models.Model):
    """Additional executors and watchers. Primary executor/supervisor/approver are FKs on Task."""

    class Role(models.TextChoices):
        EXECUTOR = "executor", "Additional executor"
        WATCHER = "watcher", "Watcher"

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="participants")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="task_participations")
    role = models.CharField(max_length=16, choices=Role.choices)
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["task", "user", "role"], name="unique_task_participant")]


class TaskPermission(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="permissions")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    level = models.CharField(max_length=16, choices=AccessLevel.choices)
    granted_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    granted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["task", "user"], name="unique_task_permission")]


class ChecklistItem(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="checklist")
    text = models.CharField(max_length=500)
    is_done = models.BooleanField(default=False)
    done_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    done_at = models.DateTimeField(null=True, blank=True)
    assignee = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["order", "id"]


class TaskDependency(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="dependencies")
    depends_on = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="dependents")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["task", "depends_on"], name="unique_task_dependency"),
            models.CheckConstraint(condition=~Q(task=models.F("depends_on")), name="no_self_dependency"),
        ]


class Submission(models.Model):
    """A result submitted for review. Never modified after a decision is recorded."""

    class Decision(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED_BY_SUPERVISOR = "supervisor_accepted", "Accepted by supervisor"
        CHANGES_REQUESTED = "changes_requested", "Changes requested"
        REJECTED = "rejected", "Rejected"
        APPROVED = "approved", "Approved"
        WITHDRAWN = "withdrawn", "Withdrawn"

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="submissions")
    number = models.PositiveIntegerField()
    submitted_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    submitted_at = models.DateTimeField(default=timezone.now)
    note = models.TextField(blank=True)
    document_versions = models.ManyToManyField("documents.DocumentVersion", blank=True, related_name="submissions")
    decision = models.CharField(max_length=24, choices=Decision.choices, default=Decision.PENDING)

    class Meta:
        ordering = ["-number"]
        constraints = [models.UniqueConstraint(fields=["task", "number"], name="unique_submission_number")]


class Review(ImmutableModel):
    """Every supervisor/approver decision on a submission — the correction history."""

    class Stage(models.TextChoices):
        SUPERVISOR = "supervisor", "Supervisor review"
        APPROVAL = "approval", "Final approval"

    submission = models.ForeignKey(Submission, on_delete=models.CASCADE, related_name="reviews")
    stage = models.CharField(max_length=12, choices=Stage.choices)
    reviewer = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    decision = models.CharField(max_length=24, choices=Submission.Decision.choices)
    comment = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["created_at", "id"]


class StatusChange(ImmutableModel):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="status_history")
    from_status = models.CharField(max_length=20, blank=True)
    to_status = models.CharField(max_length=20)
    actor = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["created_at", "id"]


class DeadlineChange(ImmutableModel):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="deadline_history")
    old_due_at = models.DateTimeField(null=True, blank=True)
    new_due_at = models.DateTimeField(null=True, blank=True)
    actor = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    reason = models.TextField(blank=True)
    extension_request = models.ForeignKey(
        "DeadlineExtensionRequest", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["created_at", "id"]


class DeadlineExtensionRequest(models.Model):
    class State(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        WITHDRAWN = "withdrawn", "Withdrawn"

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="extension_requests")
    requested_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    current_due_at = models.DateTimeField()
    proposed_due_at = models.DateTimeField()
    reason = models.TextField()
    document_version = models.ForeignKey(
        "documents.DocumentVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    state = models.CharField(max_length=12, choices=State.choices, default=State.PENDING, db_index=True)
    decided_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["task"], condition=Q(state="pending"), name="one_pending_extension_per_task"
            )
        ]


class Comment(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.CASCADE, related_name="replies")
    body = models.TextField()  # sanitized HTML
    mentions = models.ManyToManyField(User, blank=True, related_name="+")
    document_versions = models.ManyToManyField("documents.DocumentVersion", blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    edited_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at"]


class CommentRevision(ImmutableModel):
    comment = models.ForeignKey(Comment, on_delete=models.CASCADE, related_name="revisions")
    body = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)


class Checkpoint(models.Model):
    """Periodic checkpoint for a permanent responsibility."""

    class State(models.TextChoices):
        PENDING = "pending", "Pending"
        REPORTED = "reported", "Reported"
        ACCEPTED = "accepted", "Accepted"
        MISSED = "missed", "Missed"

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="checkpoints")
    period_start = models.DateField()
    period_end = models.DateField()
    due_date = models.DateField()
    state = models.CharField(max_length=12, choices=State.choices, default=State.PENDING)
    report = models.TextField(blank=True)
    reported_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reported_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-period_start"]
        constraints = [models.UniqueConstraint(fields=["task", "period_start"], name="unique_checkpoint_period")]


class ReminderLog(models.Model):
    """De-duplicates reminders: one row per (task, recipient, kind, deadline snapshot)."""

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="+")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    kind = models.CharField(max_length=20)  # "before:4320", "before:60", "overdue"
    due_at = models.DateTimeField()
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["task", "user", "kind", "due_at"], name="unique_reminder")]


class DelegatedTask(models.Model):
    delegation = models.ForeignKey("accounts.Delegation", on_delete=models.CASCADE, related_name="tasks")
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="+")
    original_executor = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    restored_at = models.DateTimeField(null=True, blank=True)
