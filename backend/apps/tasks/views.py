from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.audit import activity, audit
from apps.core.models import ActivityEvent, Label
from apps.core.notify import notify
from apps.core.pagination import StandardPagination
from apps.core.sanitize import clean_html, extract_mentions, html_to_text

from . import workflow
from .access import TaskRoles, require, visible_tasks
from .models import (
    CLOSED_STATUSES,
    PRIORITY_ORDER,
    Checkpoint,
    ChecklistItem,
    Comment,
    CommentRevision,
    DeadlineExtensionRequest,
    RecurringTemplate,
    Status,
    Task,
    TaskDependency,
    TaskPermission,
)
from .serializers import (
    ChecklistItemSerializer,
    CommentSerializer,
    ExtensionSerializer,
    LabelSerializer,
    RecurringTemplateSerializer,
    TaskDetailSerializer,
    TaskListSerializer,
    TaskWriteSerializer,
)
from .services import annotate_list, bulk_update, create_task, next_occurrence, overdue_q, update_task


def _ids(value):
    return [int(v) for v in str(value).split(",") if v.strip().isdigit()]


def _multi(value):
    return [v for v in str(value).split(",") if v]


def filter_tasks(qs, params, user):
    """Shared filtering used by the list, export, calendar and reports."""
    now = timezone.now()
    today = timezone.localdate()
    if params.get("archived") in ("1", "true"):
        qs = qs.filter(is_archived=True)
    elif params.get("archived") != "all":
        qs = qs.filter(is_archived=False)
    if params.get("q"):
        q = params["q"].strip()
        qs = qs.filter(Q(title__icontains=q) | Q(code__icontains=q) | Q(description__icontains=q))
    if params.get("status"):
        qs = qs.filter(status__in=_multi(params["status"]))
    if params.get("priority"):
        qs = qs.filter(priority__in=_multi(params["priority"]))
    if params.get("task_type"):
        qs = qs.filter(task_type__in=_multi(params["task_type"]))
    if params.get("category"):
        qs = qs.filter(category=params["category"])
    if params.get("label"):
        qs = qs.filter(labels__name__in=_multi(params["label"]))
    if params.get("executor"):
        ids = _ids(params["executor"])
        qs = qs.filter(Q(primary_executor__in=ids) | Q(participants__user__in=ids, participants__role="executor"))
    if params.get("primary_executor"):
        qs = qs.filter(primary_executor__in=_ids(params["primary_executor"]))
    for key in ("created_by", "assigned_by", "supervisor", "approver"):
        if params.get(key):
            qs = qs.filter(**{f"{key}__in": _ids(params[key])})
    if params.get("parent"):
        qs = qs.filter(parent__code=params["parent"])
    if params.get("top_level") in ("1", "true"):
        qs = qs.filter(parent__isnull=True)
    for key, lookup in (
        ("due_after", "due_at__date__gte"),
        ("due_before", "due_at__date__lte"),
        ("created_after", "created_at__date__gte"),
        ("created_before", "created_at__date__lte"),
        ("completed_after", "completed_at__date__gte"),
        ("completed_before", "completed_at__date__lte"),
    ):
        if params.get(key):
            d = parse_date(params[key])
            if d:
                qs = qs.filter(**{lookup: d})
    if params.get("overdue") in ("1", "true"):
        qs = qs.filter(overdue_q(now))
    elif params.get("overdue") in ("0", "false"):
        qs = qs.exclude(overdue_q(now))
    if params.get("has_documents") in ("1", "true"):
        qs = qs.filter(document_links__isnull=False)
    if params.get("mine") in ("1", "true"):
        qs = qs.filter(Q(primary_executor=user) | Q(participants__user=user, participants__role="executor"))
    if params.get("active") in ("1", "true"):
        qs = qs.exclude(status__in=[*CLOSED_STATUSES, Status.DRAFT])
    preset = params.get("preset")
    if preset == "my":
        qs = qs.filter(Q(primary_executor=user) | Q(participants__user=user, participants__role="executor"))
    elif preset == "today":
        qs = qs.filter(due_at__date=today).exclude(status__in=CLOSED_STATUSES)
    elif preset == "overdue":
        qs = qs.filter(overdue_q(now))
    elif preset == "awaiting_approval":
        qs = qs.filter(status=Status.AWAITING_APPROVAL)
    elif preset == "awaiting_review":
        qs = qs.filter(status=Status.UNDER_REVIEW)
    elif preset == "week":
        start = today - timedelta(days=today.weekday())
        qs = qs.filter(due_at__date__gte=start, due_at__date__lte=start + timedelta(days=6))
    elif preset == "completed_month":
        qs = qs.filter(status=Status.COMPLETED, completed_at__date__gte=today.replace(day=1))
    elif preset == "recurring":
        qs = qs.filter(task_type__in=["recurring", "permanent"]).exclude(status__in=CLOSED_STATUSES)
    elif preset == "active":
        qs = qs.exclude(status__in=[*CLOSED_STATUSES, Status.DRAFT])
    elif preset == "completed":
        qs = qs.filter(status=Status.COMPLETED)
    elif preset == "due_week":
        qs = qs.filter(due_at__date__gte=today, due_at__date__lte=today + timedelta(days=7)).exclude(
            status__in=CLOSED_STATUSES
        )
    return qs.distinct()


ORDERINGS = {
    "due_at": ["due_at", "id"],
    "-due_at": ["-due_at", "-id"],
    "created_at": ["created_at"],
    "-created_at": ["-created_at"],
    "-updated_at": ["-updated_at"],
    "updated_at": ["updated_at"],
    "code": ["code"],
    "-code": ["-code"],
    "title": ["title"],
    "-title": ["-title"],
    "status": ["status"],
    "-status": ["-status"],
    "progress": ["progress"],
    "-progress": ["-progress"],
    "executor": ["primary_executor__full_name"],
    "-executor": ["-primary_executor__full_name"],
    "start_date": ["start_date"],
    "-start_date": ["-start_date"],
}


def order_tasks(qs, ordering):
    from django.db.models import Case, IntegerField, Value, When
    from django.db.models import F

    if ordering in ("priority", "-priority"):
        qs = qs.annotate(
            prio_rank=Case(*[When(priority=k, then=Value(v)) for k, v in PRIORITY_ORDER.items()], output_field=IntegerField())
        )
        return qs.order_by("prio_rank" if ordering == "priority" else "-prio_rank", F("due_at").asc(nulls_last=True))
    if ordering == "due_at" or not ordering:
        return qs.order_by(F("due_at").asc(nulls_last=True), "-id")
    return qs.order_by(*ORDERINGS.get(ordering, ["-created_at"]))


class TaskViewSet(viewsets.ViewSet):
    def get_task(self, pk, for_update=False):
        user = self.request.user
        qs = visible_tasks(user)
        task = qs.filter(code=pk).first() if not str(pk).isdigit() else qs.filter(pk=pk).first()
        if task is None:
            raise Http404
        return task

    def _detail(self, task):
        qs = annotate_list(Task.objects.filter(pk=task.pk)).prefetch_related(
            "checklist__done_by", "submissions__reviews__reviewer", "submissions__submitted_by",
            "extension_requests__requested_by", "deadline_history__actor", "checkpoints", "permissions",
        ).select_related("recurring_template")
        return TaskDetailSerializer(qs.get(), context={"request": self.request}).data

    def list(self, request):
        qs = filter_tasks(visible_tasks(request.user), request.query_params, request.user)
        qs = order_tasks(annotate_list(qs), request.query_params.get("ordering"))
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(TaskListSerializer(page, many=True, context={"request": request}).data)

    def retrieve(self, request, pk=None):
        return Response(self._detail(self.get_task(pk)))

    def create(self, request):
        ser = TaskWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        task = create_task(ser.validated_data, request.user, request)
        return Response(self._detail(task), status=status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        task = self.get_task(pk)
        ser = TaskWriteSerializer(data=request.data, partial=True, instance=task)
        ser.is_valid(raise_exception=True)
        data = {k: v for k, v in ser.validated_data.items() if k in request.data}
        task = update_task(task, data, request.user, request)
        return Response(self._detail(task))

    # ----------------------------------------------------------- workflow
    def _act(self, request, pk, fn, **kwargs):
        task = self.get_task(pk)
        expected = request.data.get("expected_status") or None
        fn(task, request.user, request=request, expected_status=expected, **kwargs)
        return Response(self._detail(task))

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        return self._act(request, pk, workflow.publish)

    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        return self._act(request, pk, workflow.start)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        version_ids = request.data.get("version_ids")
        if version_ids is not None and not isinstance(version_ids, list):
            raise ValidationError({"version_ids": "Must be a list"})
        return self._act(request, pk, workflow.submit, note=request.data.get("note", "")[:5000], version_ids=version_ids)

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        """Supervisor review: decision = accept | changes | reject."""
        decision = request.data.get("decision")
        comment = request.data.get("comment", "")
        if decision == "accept":
            return self._act(request, pk, workflow.supervisor_accept, comment=comment)
        if decision in ("changes", "reject"):
            return self._act(request, pk, workflow.request_changes, reason=comment, reject=decision == "reject")
        raise ValidationError({"decision": "Must be accept, changes or reject"})

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._act(request, pk, workflow.approve, comment=request.data.get("comment", ""))

    @action(detail=True, methods=["post"], url_path="request-changes")
    def request_changes(self, request, pk=None):
        return self._act(request, pk, workflow.request_changes, reason=request.data.get("reason", ""))

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._act(request, pk, workflow.request_changes, reason=request.data.get("reason", ""), reject=True)

    @action(detail=True, methods=["post"])
    def hold(self, request, pk=None):
        return self._act(request, pk, workflow.hold, reason=request.data.get("reason", ""))

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._act(request, pk, workflow.cancel, reason=request.data.get("reason", ""))

    @action(detail=True, methods=["post"])
    def reopen(self, request, pk=None):
        return self._act(request, pk, workflow.reopen, reason=request.data.get("reason", ""))

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        task = self.get_task(pk)
        require(TaskRoles(request.user, task).can_manage)
        if task.status not in CLOSED_STATUSES:
            raise ValidationError({"detail": "Only completed or cancelled tasks can be archived."})
        archive = request.data.get("archive", True) not in (False, "false", 0)
        task.is_archived, task.archived_at = archive, timezone.now() if archive else None
        task.save(update_fields=["is_archived", "archived_at"])
        audit(request, "task.archive" if archive else "task.unarchive", task)
        activity(request.user, "archived" if archive else "unarchived", task=task)
        return Response(self._detail(task))

    @action(detail=True, methods=["post"])
    def watch(self, request, pk=None):
        from .models import TaskParticipant

        task = self.get_task(pk)
        if request.data.get("watch", True) in (False, "false"):
            task.participants.filter(user=request.user, role="watcher").delete()
        else:
            TaskParticipant.objects.get_or_create(task=task, user=request.user, role="watcher")
        return Response(self._detail(task))

    @action(detail=True, methods=["put"])
    def permissions(self, request, pk=None):
        task = self.get_task(pk)
        require(TaskRoles(request.user, task).can_manage)
        entries = request.data.get("permissions", [])
        if not isinstance(entries, list):
            raise ValidationError({"permissions": "Must be a list"})
        from django.contrib.auth import get_user_model

        User = get_user_model()
        with transaction.atomic():
            task.permissions.all().delete()
            for e in entries:
                level = e.get("level")
                if level not in ("editor", "commenter", "viewer", "none"):
                    raise ValidationError({"level": "Invalid level"})
                user = get_object_or_404(User, pk=e.get("user"), is_active=True)
                TaskPermission.objects.create(task=task, user=user, level=level, granted_by=request.user)
        audit(request, "task.permissions", task, {"permissions": entries})
        activity(request.user, "permissions_changed", task=task)
        return Response(self._detail(task))

    @action(detail=True, methods=["post", "delete"], url_path="dependencies")
    def dependencies(self, request, pk=None):
        task = self.get_task(pk)
        require(TaskRoles(request.user, task).can_edit)
        ref = str(request.data.get("depends_on") or "").strip()
        lookup = {"pk": ref} if ref.isdigit() else {"code": ref.upper()}
        other = get_object_or_404(visible_tasks(request.user), **lookup)
        if request.method == "DELETE":
            TaskDependency.objects.filter(task=task, depends_on=other).delete()
        else:
            from .services import _check_no_cycle

            if other.pk == task.pk:
                raise ValidationError({"depends_on": "A task cannot depend on itself."})
            _check_no_cycle(task, other)
            TaskDependency.objects.get_or_create(task=task, depends_on=other)
            activity(request.user, "dependency_added", task=task, code=other.code)
        return Response(self._detail(task))

    @action(detail=False, methods=["post"])
    def bulk(self, request):
        ids = request.data.get("ids") or []
        act = request.data.get("action")
        value = request.data.get("value")
        if act not in ("archive", "priority", "primary_executor", "due_at"):
            raise ValidationError({"action": "Unsupported action"})
        if act == "due_at":
            value = serializers.DateTimeField().to_internal_value(value)
        if act == "priority" and value not in PRIORITY_ORDER:
            raise ValidationError({"value": "Invalid priority"})
        tasks = list(visible_tasks(request.user).filter(pk__in=ids))
        done = bulk_update(tasks, act, value, request.user, request)
        return Response({"updated": done, "skipped": len(ids) - done})

    @action(detail=False, methods=["get"])
    def export(self, request):
        from apps.reports.renderers import tasks_to_xlsx

        qs = filter_tasks(visible_tasks(request.user), request.query_params, request.user)
        qs = order_tasks(annotate_list(qs), request.query_params.get("ordering"))
        data = tasks_to_xlsx(list(qs[:5000]), request.user.language)
        audit(request, "report.export", resource_type="tasks", label="Task table export (xlsx)",
              changes={"filters": dict(request.query_params)})
        resp = HttpResponse(data, content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        resp["Content-Disposition"] = f'attachment; filename="tasks-{timezone.localdate().isoformat()}.xlsx"'
        return resp

    @action(detail=False, methods=["get"])
    def categories(self, request):
        cats = (
            visible_tasks(request.user).exclude(category="").values_list("category", flat=True).distinct()
        )
        return Response(sorted(set(cats)))

    # ----------------------------------------------------------- activity
    @action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        task = self.get_task(pk)
        events = ActivityEvent.objects.filter(task=task).select_related("actor").order_by("created_at", "id")
        return Response(
            [
                {
                    "id": e.pk,
                    "verb": e.verb,
                    "data": e.data,
                    "created_at": e.created_at,
                    "actor": e.actor and {"id": e.actor.pk, "full_name": e.actor.full_name, "initials": e.actor.initials,
                                          "avatar_color": e.actor.avatar_color},
                }
                for e in events
            ]
        )

    # ----------------------------------------------------------- checklist
    @action(detail=True, methods=["post"], url_path="checklist")
    def add_checklist(self, request, pk=None):
        task = self.get_task(pk)
        require(TaskRoles(request.user, task).can_edit)
        text = (request.data.get("text") or "").strip()
        if not text:
            raise ValidationError({"text": "Required"})
        order = (task.checklist.order_by("-order").values_list("order", flat=True).first() or 0) + 1
        item = ChecklistItem.objects.create(task=task, text=text[:500], order=order)
        activity(request.user, "checklist_added", task=task, text=item.text)
        return Response(ChecklistItemSerializer(item).data, status=201)

    # ----------------------------------------------------------- comments
    @action(detail=True, methods=["get", "post"])
    def comments(self, request, pk=None):
        task = self.get_task(pk)
        if request.method == "GET":
            qs = task.comments.select_related("author").prefetch_related("revisions")
            return Response(CommentSerializer(qs, many=True).data)
        roles = TaskRoles(request.user, task)
        require(roles.can_comment, "You can only view this task.")
        body = clean_html(request.data.get("body", ""))
        if not html_to_text(body):
            raise ValidationError({"body": "Comment cannot be empty."})
        parent = None
        if request.data.get("parent"):
            parent = get_object_or_404(Comment, pk=request.data["parent"], task=task)
            if parent.parent_id:
                parent = parent.parent  # one level of replies
        comment = Comment.objects.create(task=task, author=request.user, body=body, parent=parent)
        _apply_mentions(comment, task, request.user)
        activity(request.user, "commented", task=task, comment=comment.pk)
        from .workflow import executors

        participants = executors(task) + [task.supervisor, task.approver, task.created_by]
        participants += [p.user for p in task.participants.filter(role="watcher").select_related("user")]
        mentioned = set(comment.mentions.values_list("pk", flat=True))
        notify([u for u in participants if u and u.pk not in mentioned], "comment_added", actor=request.user, task=task)
        return Response(CommentSerializer(comment).data, status=201)

    # ----------------------------------------------------------- extensions
    @action(detail=True, methods=["get", "post"], url_path="deadline-extensions")
    def deadline_extensions(self, request, pk=None):
        task = self.get_task(pk)
        if request.method == "GET":
            return Response(ExtensionSerializer(task.extension_requests.all(), many=True).data)
        proposed = request.data.get("proposed_due_at")
        proposed = serializers.DateTimeField().to_internal_value(proposed) if proposed else None
        if not proposed:
            raise ValidationError({"proposed_due_at": "Required"})
        ext = workflow.request_extension(
            task, request.user, proposed, request.data.get("reason", ""), request.data.get("version_id"), request
        )
        return Response(ExtensionSerializer(ext).data, status=201)


def _apply_mentions(comment, task, actor):
    from django.contrib.auth import get_user_model

    User = get_user_model()
    ids = extract_mentions(comment.body)
    users = [u for u in User.objects.filter(pk__in=ids, is_active=True) if TaskRoles(u, task).can_view]
    comment.mentions.set(users)
    notify(users, "mentioned", actor=actor, task=task)


class ChecklistItemView(APIView):
    def _item(self, request, pk):
        item = get_object_or_404(ChecklistItem.objects.select_related("task"), pk=pk)
        if not visible_tasks(request.user).filter(pk=item.task_id).exists():
            raise Http404
        return item

    def patch(self, request, pk):
        item = self._item(request, pk)
        roles = TaskRoles(request.user, item.task)
        if set(request.data.keys()) - {"is_done"}:
            require(roles.can_edit)
        else:
            require(roles.can_edit or roles.is_executor)
        if item.task.status in CLOSED_STATUSES:
            raise ValidationError({"detail": "Task is closed."})
        if "text" in request.data:
            item.text = str(request.data["text"])[:500]
        if "order" in request.data:
            item.order = int(request.data["order"])
        if "assignee_id" in request.data:
            item.assignee_id = request.data["assignee_id"] or None
        if "is_done" in request.data:
            done = bool(request.data["is_done"])
            if done != item.is_done:
                item.is_done = done
                item.done_by = request.user if done else None
                item.done_at = timezone.now() if done else None
                activity(request.user, "checklist_checked" if done else "checklist_unchecked", task=item.task, text=item.text)
        item.save()
        return Response(ChecklistItemSerializer(item).data)

    def delete(self, request, pk):
        item = self._item(request, pk)
        require(TaskRoles(request.user, item.task).can_edit)
        activity(request.user, "checklist_removed", task=item.task, text=item.text)
        item.delete()
        return Response(status=204)


class CommentView(APIView):
    def _comment(self, request, pk):
        comment = get_object_or_404(Comment.objects.select_related("task"), pk=pk)
        if not visible_tasks(request.user).filter(pk=comment.task_id).exists():
            raise Http404
        return comment

    def patch(self, request, pk):
        comment = self._comment(request, pk)
        require(comment.author_id == request.user.pk and not comment.deleted_at, "Only the author can edit a comment.")
        body = clean_html(request.data.get("body", ""))
        if not html_to_text(body):
            raise ValidationError({"body": "Comment cannot be empty."})
        CommentRevision.objects.create(comment=comment, body=comment.body)
        comment.body = body
        comment.edited_at = timezone.now()
        comment.save()
        _apply_mentions(comment, comment.task, request.user)
        return Response(CommentSerializer(comment).data)

    def delete(self, request, pk):
        comment = self._comment(request, pk)
        require(comment.author_id == request.user.pk or request.user.is_director)
        CommentRevision.objects.create(comment=comment, body=comment.body)
        comment.deleted_at = timezone.now()
        comment.save()
        audit(request, "comment.delete", comment.task, {"comment": comment.pk})
        return Response(status=204)

    def get(self, request, pk):
        comment = self._comment(request, pk)
        return Response([{"body": r.body, "created_at": r.created_at} for r in comment.revisions.order_by("created_at")])


class ExtensionDecisionView(APIView):
    def post(self, request, pk):
        ext = get_object_or_404(DeadlineExtensionRequest, pk=pk)
        if not visible_tasks(request.user).filter(pk=ext.task_id).exists():
            raise Http404
        decision = request.data.get("decision")
        if decision not in ("approve", "reject"):
            raise ValidationError({"decision": "approve or reject"})
        ext = workflow.decide_extension(ext.pk, request.user, decision == "approve", request.data.get("note", ""), request)
        return Response(ExtensionSerializer(ext).data)


class CheckpointView(APIView):
    def post(self, request, pk, op):
        cp = get_object_or_404(Checkpoint.objects.select_related("task"), pk=pk)
        task = cp.task
        if not visible_tasks(request.user).filter(pk=task.pk).exists():
            raise Http404
        roles = TaskRoles(request.user, task)
        if op == "report":
            require(roles.is_executor or roles.can_manage)
            report = (request.data.get("report") or "").strip()
            if not report:
                raise ValidationError({"report": "Required"})
            cp.report, cp.state, cp.reported_by, cp.reported_at = report, "reported", request.user, timezone.now()
            cp.save()
            activity(request.user, "checkpoint_reported", task=task, period=str(cp.period_start))
            notify([task.approver or task.created_by], "task_updated", actor=request.user, task=task)
        elif op == "accept":
            require(roles.can_manage or roles.is_approver)
            if cp.state != "reported":
                from apps.core.exceptions import Conflict

                raise Conflict()
            cp.state, cp.reviewed_by, cp.reviewed_at = "accepted", request.user, timezone.now()
            cp.save()
            activity(request.user, "checkpoint_accepted", task=task, period=str(cp.period_start))
        else:
            raise Http404
        from .serializers import CheckpointSerializer

        return Response(CheckpointSerializer(cp).data)


class RecurringTemplateViewSet(viewsets.ModelViewSet):
    serializer_class = RecurringTemplateSerializer

    def get_queryset(self):
        qs = RecurringTemplate.objects.select_related("primary_executor")
        if self.request.user.is_director:
            return qs
        return qs.filter(Q(primary_executor=self.request.user) | Q(created_by=self.request.user))

    def _check(self):
        require(self.request.user.is_director, "Only the director manages recurring responsibilities.")

    def perform_create(self, serializer):
        self._check()
        start = serializer.validated_data["start_date"]
        tpl = serializer.save(created_by=self.request.user, next_run_date=start)
        audit(self.request, "recurring.create", tpl)

    def perform_update(self, serializer):
        self._check()
        tpl = serializer.save()
        audit(self.request, "recurring.update", tpl, {k: str(v) for k, v in serializer.validated_data.items()})

    def perform_destroy(self, instance):
        self._check()
        audit(self.request, "recurring.delete", instance)
        instance.delete()

    @action(detail=True, methods=["post"])
    def pause(self, request, pk=None):
        self._check()
        tpl = self.get_object()
        tpl.is_paused = request.data.get("paused", True) not in (False, "false")
        if not tpl.is_paused:
            today = timezone.localdate()
            while tpl.next_run_date < today:
                tpl.next_run_date = next_occurrence(tpl.next_run_date, tpl.frequency, tpl.interval)
        tpl.save()
        audit(request, "recurring.pause" if tpl.is_paused else "recurring.resume", tpl)
        return Response(self.get_serializer(tpl).data)


class LabelViewSet(viewsets.ModelViewSet):
    serializer_class = LabelSerializer
    queryset = Label.objects.all()
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete"]

    def perform_destroy(self, instance):
        require(self.request.user.is_director)
        instance.delete()

    def perform_update(self, serializer):
        require(self.request.user.is_director)
        serializer.save()
