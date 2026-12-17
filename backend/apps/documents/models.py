from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import ImmutableModel

User = settings.AUTH_USER_MODEL


class Category(models.TextChoices):
    INCOMING = "incoming", "Incoming"
    OUTGOING = "outgoing", "Outgoing"
    INTERNAL = "internal", "Internal"
    TASK_SUPPORTING = "task_supporting", "Task supporting"
    TASK_RESULT = "task_result", "Task result"
    REPORT = "report", "Report"
    INSTRUCTION = "instruction", "Instruction"
    TEMPLATE = "template", "Template"
    MINUTES = "minutes", "Meeting minutes"
    OTHER = "other", "Other"


class DocVisibility(models.TextChoices):
    DIVISION = "division", "Entire division"
    TASKS = "tasks", "People with access to linked tasks"
    RESTRICTED = "restricted", "Restricted"


class ApprovalStatus(models.TextChoices):
    NONE = "none", "Not required"
    PENDING = "pending", "Pending approval"
    APPROVED = "approved", "Approved"
    REJECTED = "rejected", "Rejected"


class Document(models.Model):
    code = models.CharField(max_length=24, unique=True)
    title = models.CharField(max_length=300)
    registration_number = models.CharField(max_length=100, blank=True, db_index=True)
    description = models.TextField(blank=True)
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.INTERNAL, db_index=True)
    responsible = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    uploaded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    document_date = models.DateField(null=True, blank=True)
    tags = models.JSONField(default=list, blank=True)
    visibility = models.CharField(max_length=16, choices=DocVisibility.choices, default=DocVisibility.DIVISION)
    current_version = models.ForeignKey(
        "DocumentVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    is_archived = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.code} {self.title}"


class DocumentVersion(models.Model):
    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="versions")
    number = models.PositiveIntegerField()
    storage_path = models.CharField(max_length=300)  # relative to PRIVATE_STORAGE_ROOT
    original_name = models.CharField(max_length=255)
    size = models.PositiveBigIntegerField()
    mime_type = models.CharField(max_length=120)
    sha256 = models.CharField(max_length=64, db_index=True)
    uploaded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    change_note = models.CharField(max_length=500, blank=True)
    approval_status = models.CharField(max_length=10, choices=ApprovalStatus.choices, default=ApprovalStatus.NONE)
    approved_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    approved_at = models.DateTimeField(null=True, blank=True)
    approval_note = models.TextField(blank=True)
    scan_status = models.CharField(max_length=12, default="not_scanned")  # clean | not_scanned

    class Meta:
        ordering = ["-number"]
        constraints = [models.UniqueConstraint(fields=["document", "number"], name="unique_document_version")]


class TaskLinkKind(models.TextChoices):
    SUPPORTING = "supporting", "Supporting document"
    RESULT = "result", "Result document"


class DocumentTaskLink(models.Model):
    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="task_links")
    task = models.ForeignKey("tasks.Task", on_delete=models.CASCADE, related_name="document_links")
    kind = models.CharField(max_length=12, choices=TaskLinkKind.choices)
    linked_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    linked_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["document", "task", "kind"], name="unique_doc_task_link")]


class DocumentPermission(models.Model):
    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="permissions")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    level = models.CharField(max_length=16)  # editor | commenter | viewer | none
    granted_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    granted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["document", "user"], name="unique_document_permission")]


class DocumentNote(models.Model):
    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="notes")
    author = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]


class DownloadEvent(ImmutableModel):
    version = models.ForeignKey(DocumentVersion, on_delete=models.CASCADE, related_name="downloads")
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    inline = models.BooleanField(default=False)
    ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
