from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import ImmutableModel

User = settings.AUTH_USER_MODEL


class WeeklyPlan(models.Model):
    class State(models.TextChoices):
        DRAFT = "draft", "Draft"
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        CHANGES_REQUESTED = "changes_requested", "Adjustments requested"
        CLOSED = "closed", "Closed"

    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="weekly_plans")
    week_start = models.DateField(help_text="Monday")
    state = models.CharField(max_length=20, choices=State.choices, default=State.DRAFT, db_index=True)
    notes = models.TextField(blank=True)
    summary = models.TextField(blank=True, help_text="Weekly closing summary written by the employee")
    submitted_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    closed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-week_start", "user__full_name"]
        constraints = [models.UniqueConstraint(fields=["user", "week_start"], name="unique_weekly_plan")]


class WeeklyPlanItem(models.Model):
    class State(models.TextChoices):
        PLANNED = "planned", "Planned"
        DONE = "done", "Done"
        NOT_DONE = "not_done", "Not done"
        CARRIED = "carried", "Carried forward"

    plan = models.ForeignKey(WeeklyPlan, on_delete=models.CASCADE, related_name="items")
    # Links to an existing task (never duplicated). Null = a proposed new task.
    task = models.ForeignKey("tasks.Task", null=True, blank=True, on_delete=models.SET_NULL, related_name="plan_items")
    title = models.CharField(max_length=300, blank=True)
    expected_result = models.TextField(blank=True)
    planned_day = models.DateField(null=True, blank=True)
    due_date = models.DateField(null=True, blank=True)
    priority = models.CharField(max_length=10, default="normal")
    notes = models.TextField(blank=True)
    state = models.CharField(max_length=10, choices=State.choices, default=State.PLANNED)
    explanation = models.TextField(blank=True, help_text="Why it was not completed")
    is_proposal = models.BooleanField(default=False)
    added_by_director = models.BooleanField(default=False)
    carried_from = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["planned_day", "order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["plan", "task"], condition=models.Q(task__isnull=False), name="unique_task_per_plan"
            )
        ]


class WeeklyPlanReview(ImmutableModel):
    plan = models.ForeignKey(WeeklyPlan, on_delete=models.CASCADE, related_name="reviews")
    reviewer = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    decision = models.CharField(max_length=20)  # approved | changes_requested
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["created_at"]
