from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.core.models import Label
from apps.core.sanitize import clean_html

from .access import TaskRoles
from .models import (
    Checkpoint,
    ChecklistItem,
    Comment,
    DeadlineChange,
    DeadlineExtensionRequest,
    Frequency,
    Priority,
    RecurringTemplate,
    Review,
    StatusChange,
    Submission,
    Task,
    TaskType,
    Visibility,
)

User = get_user_model()


class UserMiniSerializer(serializers.ModelSerializer):
    initials = serializers.CharField(read_only=True)

    class Meta:
        model = User
        fields = ["id", "full_name", "position", "avatar_color", "initials", "role", "is_active"]


def mini(user):
    if user is None:
        return None
    return {
        "id": user.pk,
        "full_name": user.full_name,
        "initials": user.initials,
        "avatar_color": user.avatar_color,
        "position": user.position,
        "is_active": user.is_active,
    }


class LabelSerializer(serializers.ModelSerializer):
    class Meta:
        model = Label
        fields = ["id", "name", "color"]


class TaskListSerializer(serializers.ModelSerializer):
    primary_executor = serializers.SerializerMethodField()
    supervisor = serializers.SerializerMethodField()
    approver = serializers.SerializerMethodField()
    assigned_by = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()
    additional_executors = serializers.SerializerMethodField()
    labels = LabelSerializer(many=True, read_only=True)
    is_overdue = serializers.BooleanField(read_only=True)
    comment_count = serializers.IntegerField(read_only=True, default=0)
    document_count = serializers.IntegerField(read_only=True, default=0)
    checklist_total = serializers.IntegerField(read_only=True, default=0)
    checklist_done = serializers.IntegerField(read_only=True, default=0)
    parent_code = serializers.CharField(source="parent.code", read_only=True, default=None)

    class Meta:
        model = Task
        fields = [
            "id", "code", "title", "status", "priority", "task_type", "category", "labels", "visibility",
            "primary_executor", "additional_executors", "supervisor", "approver", "assigned_by", "created_by",
            "start_date", "due_at", "original_due_at", "completed_at", "created_at", "updated_at", "is_overdue",
            "progress", "requires_approval", "comment_count", "document_count", "checklist_total",
            "checklist_done", "parent_code", "is_archived", "estimate_hours",
        ]

    def get_primary_executor(self, obj):
        return mini(obj.primary_executor)

    def get_supervisor(self, obj):
        return mini(obj.supervisor)

    def get_approver(self, obj):
        return mini(obj.approver)

    def get_assigned_by(self, obj):
        return mini(obj.assigned_by)

    def get_created_by(self, obj):
        return mini(obj.created_by)

    def get_additional_executors(self, obj):
        return [mini(p.user) for p in obj.participants.all() if p.role == "executor"]


class ChecklistItemSerializer(serializers.ModelSerializer):
    done_by = serializers.SerializerMethodField()
    assignee_id = serializers.PrimaryKeyRelatedField(
        source="assignee", queryset=User.objects.filter(is_active=True), allow_null=True, required=False
    )

    class Meta:
        model = ChecklistItem
        fields = ["id", "text", "is_done", "done_by", "done_at", "order", "assignee_id"]
        read_only_fields = ["done_by", "done_at"]

    def get_done_by(self, obj):
        return mini(obj.done_by)


class ReviewSerializer(serializers.ModelSerializer):
    reviewer = serializers.SerializerMethodField()

    class Meta:
        model = Review
        fields = ["id", "stage", "reviewer", "decision", "comment", "created_at"]

    def get_reviewer(self, obj):
        return mini(obj.reviewer)


class SubmissionSerializer(serializers.ModelSerializer):
    submitted_by = serializers.SerializerMethodField()
    reviews = ReviewSerializer(many=True, read_only=True)
    documents = serializers.SerializerMethodField()

    class Meta:
        model = Submission
        fields = ["id", "number", "submitted_by", "submitted_at", "note", "decision", "reviews", "documents"]

    def get_submitted_by(self, obj):
        return mini(obj.submitted_by)

    def get_documents(self, obj):
        return [
            {
                "version_id": v.pk,
                "document_id": v.document_id,
                "document_code": v.document.code,
                "title": v.document.title,
                "number": v.number,
                "original_name": v.original_name,
                "size": v.size,
                "approval_status": v.approval_status,
            }
            for v in obj.document_versions.select_related("document").all()
        ]


class ExtensionSerializer(serializers.ModelSerializer):
    requested_by = serializers.SerializerMethodField()
    decided_by = serializers.SerializerMethodField()
    task_code = serializers.CharField(source="task.code", read_only=True)
    task_title = serializers.CharField(source="task.title", read_only=True)

    class Meta:
        model = DeadlineExtensionRequest
        fields = [
            "id", "task_code", "task_title", "requested_by", "current_due_at", "proposed_due_at", "reason",
            "document_version", "state", "decided_by", "decided_at", "decision_note", "created_at",
        ]

    def get_requested_by(self, obj):
        return mini(obj.requested_by)

    def get_decided_by(self, obj):
        return mini(obj.decided_by)


class DeadlineChangeSerializer(serializers.ModelSerializer):
    actor = serializers.SerializerMethodField()

    class Meta:
        model = DeadlineChange
        fields = ["id", "old_due_at", "new_due_at", "actor", "reason", "created_at", "extension_request"]

    def get_actor(self, obj):
        return mini(obj.actor)


class StatusChangeSerializer(serializers.ModelSerializer):
    actor = serializers.SerializerMethodField()

    class Meta:
        model = StatusChange
        fields = ["id", "from_status", "to_status", "actor", "note", "created_at"]

    def get_actor(self, obj):
        return mini(obj.actor)


class CheckpointSerializer(serializers.ModelSerializer):
    reported_by = serializers.SerializerMethodField()

    class Meta:
        model = Checkpoint
        fields = [
            "id", "period_start", "period_end", "due_date", "state", "report", "reported_by", "reported_at",
            "reviewed_at",
        ]

    def get_reported_by(self, obj):
        return mini(obj.reported_by)


class CommentSerializer(serializers.ModelSerializer):
    author = serializers.SerializerMethodField()
    body = serializers.SerializerMethodField()
    revision_count = serializers.IntegerField(source="revisions.count", read_only=True)

    class Meta:
        model = Comment
        fields = ["id", "parent", "author", "body", "created_at", "edited_at", "deleted_at", "revision_count"]

    def get_author(self, obj):
        return mini(obj.author)

    def get_body(self, obj):
        return "" if obj.deleted_at else obj.body


def _task_mini(t):
    return {"id": t.pk, "code": t.code, "title": t.title, "status": t.status, "due_at": t.due_at,
            "primary_executor": mini(t.primary_executor), "priority": t.priority}


class TaskDetailSerializer(TaskListSerializer):
    watchers = serializers.SerializerMethodField()
    checklist = ChecklistItemSerializer(many=True, read_only=True)
    subtasks = serializers.SerializerMethodField()
    dependencies = serializers.SerializerMethodField()
    dependents = serializers.SerializerMethodField()
    submissions = SubmissionSerializer(many=True, read_only=True)
    extension_requests = ExtensionSerializer(many=True, read_only=True)
    deadline_history = DeadlineChangeSerializer(many=True, read_only=True)
    checkpoints = CheckpointSerializer(many=True, read_only=True)
    permissions = serializers.SerializerMethodField()
    can = serializers.SerializerMethodField()
    parent = serializers.SerializerMethodField()
    recurring = serializers.SerializerMethodField()
    documents = serializers.SerializerMethodField()

    class Meta(TaskListSerializer.Meta):
        fields = TaskListSerializer.Meta.fields + [
            "description", "watchers", "checklist", "subtasks", "dependencies", "dependents", "submissions",
            "extension_requests", "deadline_history", "checkpoints", "permissions", "can", "parent",
            "review_due_at", "approval_due_at", "started_at", "submitted_at", "cancellation_reason",
            "reminders_enabled", "reminder_offsets", "checkpoint_frequency", "recurring", "occurrence_date", "documents",
        ]

    def get_documents(self, obj):
        from apps.documents.views import task_documents

        return task_documents(obj, self.context["request"].user)

    def _roles(self, obj):
        if not hasattr(obj, "_roles_cache"):
            obj._roles_cache = TaskRoles(self.context["request"].user, obj)
        return obj._roles_cache

    def get_watchers(self, obj):
        return [mini(p.user) for p in obj.participants.all() if p.role == "watcher"]

    def get_subtasks(self, obj):
        from .access import visible_tasks

        user = self.context["request"].user
        return [_task_mini(t) for t in visible_tasks(user, obj.subtasks.select_related("primary_executor"))]

    def get_dependencies(self, obj):
        return [_task_mini(d.depends_on) for d in obj.dependencies.select_related("depends_on__primary_executor")]

    def get_dependents(self, obj):
        return [_task_mini(d.task) for d in obj.dependents.select_related("task__primary_executor")]

    def get_parent(self, obj):
        return {"code": obj.parent.code, "title": obj.parent.title} if obj.parent else None

    def get_recurring(self, obj):
        t = obj.recurring_template
        if not t:
            return None
        return {"id": t.pk, "frequency": t.frequency, "interval": t.interval, "is_paused": t.is_paused}

    def get_permissions(self, obj):
        if not self._roles(obj).can_manage:
            return []
        return [{"user": mini(p.user), "level": p.level} for p in obj.permissions.select_related("user")]

    def get_can(self, obj):
        r = self._roles(obj)
        return {
            "level": r.level,
            "manage": r.can_manage,
            "edit": r.can_edit,
            "comment": r.can_comment,
            "update_progress": r.can_manage or r.is_executor,
            "upload_result": r.is_executor or r.can_manage,
            "actions": r.actions(),
            "is_executor": r.is_executor,
            "is_supervisor": r.is_supervisor,
            "is_approver": r.is_approver,
            "decide_extension": r.is_director or r.is_approver,
        }


class RecurrenceInput(serializers.Serializer):
    frequency = serializers.ChoiceField(choices=Frequency.choices)
    interval = serializers.IntegerField(min_value=1, max_value=365, default=1)
    end_date = serializers.DateField(required=False, allow_null=True)
    lead_days = serializers.IntegerField(min_value=0, max_value=60, default=0)


active_users = User.objects.filter(is_active=True)


class TaskWriteSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=300)
    description = serializers.CharField(required=False, allow_blank=True)
    primary_executor = serializers.PrimaryKeyRelatedField(queryset=active_users, required=False, allow_null=True)
    due_at = serializers.DateTimeField(required=False, allow_null=True)
    priority = serializers.ChoiceField(choices=Priority.choices, default=Priority.NORMAL)
    # advanced
    additional_executors = serializers.PrimaryKeyRelatedField(queryset=active_users, many=True, required=False)
    supervisor = serializers.PrimaryKeyRelatedField(queryset=active_users, required=False, allow_null=True)
    approver = serializers.PrimaryKeyRelatedField(queryset=active_users, required=False, allow_null=True)
    watchers = serializers.PrimaryKeyRelatedField(queryset=active_users, many=True, required=False)
    requires_approval = serializers.BooleanField(required=False)
    task_type = serializers.ChoiceField(choices=TaskType.choices, default=TaskType.ONE_TIME)
    category = serializers.CharField(max_length=80, required=False, allow_blank=True)
    labels = serializers.ListField(child=serializers.CharField(max_length=50), required=False)
    visibility = serializers.ChoiceField(choices=Visibility.choices, default=Visibility.DIVISION)
    start_date = serializers.DateField(required=False, allow_null=True)
    review_due_at = serializers.DateTimeField(required=False, allow_null=True)
    approval_due_at = serializers.DateTimeField(required=False, allow_null=True)
    checklist = serializers.ListField(child=serializers.CharField(max_length=500), required=False)
    dependencies = serializers.ListField(child=serializers.IntegerField(), required=False)
    parent = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    reminders_enabled = serializers.BooleanField(default=True)
    reminder_offsets = serializers.ListField(
        child=serializers.IntegerField(min_value=5, max_value=60 * 24 * 30), required=False, allow_null=True
    )
    recurrence = RecurrenceInput(required=False, allow_null=True)
    checkpoint_frequency = serializers.ChoiceField(choices=Frequency.choices, required=False, allow_blank=True)
    estimate_hours = serializers.DecimalField(max_digits=6, decimal_places=1, required=False, allow_null=True)
    as_draft = serializers.BooleanField(default=False)
    deadline_reason = serializers.CharField(required=False, allow_blank=True)
    progress = serializers.IntegerField(min_value=0, max_value=100, required=False)

    def validate_description(self, value):
        return clean_html(value)

    def validate(self, attrs):
        if attrs.get("task_type") == TaskType.RECURRING and self.instance is None and not attrs.get("recurrence"):
            raise serializers.ValidationError({"recurrence": "Recurrence settings are required for recurring tasks."})
        return attrs


class RecurringTemplateSerializer(serializers.ModelSerializer):
    primary_executor_detail = serializers.SerializerMethodField()
    instance_count = serializers.IntegerField(source="instances.count", read_only=True)

    class Meta:
        model = RecurringTemplate
        fields = [
            "id", "title", "description", "primary_executor", "primary_executor_detail", "supervisor", "approver",
            "priority", "category", "requires_approval", "visibility", "frequency", "interval", "start_date",
            "end_date", "next_run_date", "due_after_days", "due_time", "lead_days", "checklist", "is_paused",
            "instance_count", "created_at",
        ]
        read_only_fields = ["next_run_date", "created_at"]

    def get_primary_executor_detail(self, obj):
        return mini(obj.primary_executor)

    def validate_description(self, value):
        return clean_html(value)
