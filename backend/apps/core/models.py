from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import models, transaction
from django.utils import timezone


def default_reminder_offsets():
    # minutes before the deadline: 3 days, 1 day, 1 hour
    return [3 * 24 * 60, 24 * 60, 60]


class DivisionSettings(models.Model):
    """Singleton (pk=1): the one division this installation serves."""

    organization_name = models.CharField(max_length=200, default="Tashkilot")
    division_name = models.CharField(max_length=200, default="Bo‘lim")
    app_name = models.CharField(max_length=60, default="TRACKING")
    primary_color = models.CharField(max_length=7, default="#183653")
    logo = models.TextField(blank=True, help_text="Optional data: URL (PNG/SVG) used in the shell and reports")
    report_header = models.TextField(blank=True)
    report_footer = models.TextField(blank=True)
    report_signature_lines = models.JSONField(default=list, blank=True)
    default_language = models.CharField(max_length=2, default="uz")
    timezone = models.CharField(max_length=64, default="Asia/Tashkent")
    max_upload_mb = models.PositiveIntegerField(default=25)
    allowed_extensions = models.JSONField(
        default=list,
        blank=True,
        help_text="Empty = built-in default list",
    )
    reminder_offsets = models.JSONField(default=default_reminder_offsets, blank=True)
    overdue_reminder_enabled = models.BooleanField(default=True)
    daily_summary_enabled = models.BooleanField(default=True)
    daily_summary_time = models.TimeField(default="08:30")
    weekly_summary_enabled = models.BooleanField(default=True)
    division_task_default_access = models.CharField(max_length=16, default="commenter")
    employees_can_create_shared_tasks = models.BooleanField(default=True)
    telegram_send_titles = models.BooleanField(
        default=False,
        help_text="If false, Telegram messages never contain task titles (generic notifications only).",
    )
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class Sequence(models.Model):
    """Gap-tolerant counters for human-readable identifiers such as TRK-2026-00001."""

    key = models.CharField(max_length=40, primary_key=True)
    value = models.PositiveIntegerField(default=0)

    @classmethod
    def next(cls, prefix: str) -> str:
        year = timezone.localdate().year
        key = f"{prefix}-{year}"
        with transaction.atomic():
            seq, _ = cls.objects.select_for_update().get_or_create(key=key)
            seq.value += 1
            seq.save(update_fields=["value"])
        return f"{key}-{seq.value:05d}"


class Label(models.Model):
    name = models.CharField(max_length=50, unique=True)
    color = models.CharField(max_length=7, default="#64748B")

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class ImmutableModel(models.Model):
    """Rows may be inserted but never modified or deleted through the ORM."""

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionDenied("History records cannot be modified")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionDenied("History records cannot be deleted")


class AuditEvent(ImmutableModel):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    action = models.CharField(max_length=60, db_index=True)
    resource_type = models.CharField(max_length=40, blank=True, db_index=True)
    resource_id = models.CharField(max_length=40, blank=True)
    resource_label = models.CharField(max_length=300, blank=True)
    changes = models.JSONField(default=dict, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class ActivityEvent(ImmutableModel):
    """Human-readable timeline shown on tasks and documents."""

    task = models.ForeignKey("tasks.Task", null=True, blank=True, on_delete=models.CASCADE, related_name="activity")
    document = models.ForeignKey(
        "documents.Document", null=True, blank=True, on_delete=models.CASCADE, related_name="activity"
    )
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    verb = models.CharField(max_length=60)
    data = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["created_at", "id"]


class Notification(models.Model):
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    kind = models.CharField(max_length=40, db_index=True)
    task = models.ForeignKey("tasks.Task", null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    document = models.ForeignKey("documents.Document", null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    url = models.CharField(max_length=300, blank=True)
    params = models.JSONField(default=dict, blank=True)
    is_read = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["recipient", "is_read", "-created_at"])]


class SavedView(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="saved_views")
    page = models.CharField(max_length=40, default="tasks")
    name = models.CharField(max_length=80)
    filters = models.JSONField(default=dict, blank=True)
    layout = models.CharField(max_length=20, default="list")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]


class ScheduledJobRun(models.Model):
    """Ensures each periodic job runs at most once per period key (e.g. a date)."""

    job = models.CharField(max_length=60)
    period_key = models.CharField(max_length=40)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    result = models.JSONField(default=dict, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["job", "period_key"], name="unique_job_period")]
        ordering = ["-started_at"]


class TelegramLink(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="telegram_link")
    chat_id = models.CharField(max_length=40, unique=True)
    username = models.CharField(max_length=100, blank=True)
    linked_at = models.DateTimeField(auto_now_add=True)


class TelegramLinkCode(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    code_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
