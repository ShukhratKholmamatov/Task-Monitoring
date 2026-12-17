from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q
from django.http import FileResponse, Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.audit import activity, audit, client_ip
from apps.core.exceptions import Conflict
from apps.core.models import ActivityEvent, Sequence
from apps.core.notify import notify
from apps.core.pagination import StandardPagination
from apps.tasks.access import TaskRoles, visible_tasks
from apps.tasks.serializers import mini

from . import storage
from .access import RANK, document_level, visible_documents
from .models import (
    Category,
    Document,
    DocumentNote,
    DocumentPermission,
    DocumentTaskLink,
    DocumentVersion,
    DocVisibility,
    DownloadEvent,
    TaskLinkKind,
)

User = get_user_model()


def version_data(v):
    return {
        "id": v.pk,
        "number": v.number,
        "original_name": v.original_name,
        "size": v.size,
        "mime_type": v.mime_type,
        "sha256": v.sha256,
        "uploaded_by": mini(v.uploaded_by),
        "created_at": v.created_at,
        "change_note": v.change_note,
        "approval_status": v.approval_status,
        "approved_by": mini(v.approved_by),
        "approved_at": v.approved_at,
        "approval_note": v.approval_note,
        "previewable": storage.extension(v.original_name) in storage.INLINE_TYPES,
        "scan_status": v.scan_status,
    }


def doc_list_data(d):
    v = d.current_version
    return {
        "id": d.pk,
        "code": d.code,
        "title": d.title,
        "registration_number": d.registration_number,
        "category": d.category,
        "responsible": mini(d.responsible),
        "uploaded_by": mini(d.uploaded_by),
        "document_date": d.document_date,
        "tags": d.tags,
        "visibility": d.visibility,
        "is_archived": d.is_archived,
        "created_at": d.created_at,
        "updated_at": d.updated_at,
        "current_version": version_data(v) if v else None,
        "version_count": getattr(d, "version_count", None),
        "task_count": getattr(d, "task_count", None),
    }


class DocumentMetaSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=300, required=False)
    registration_number = serializers.CharField(max_length=100, required=False, allow_blank=True)
    description = serializers.CharField(required=False, allow_blank=True, max_length=5000)
    category = serializers.ChoiceField(choices=Category.choices, required=False)
    responsible = serializers.PrimaryKeyRelatedField(queryset=User.objects.filter(is_active=True), required=False, allow_null=True)
    document_date = serializers.DateField(required=False, allow_null=True)
    tags = serializers.ListField(child=serializers.CharField(max_length=40), required=False)
    visibility = serializers.ChoiceField(choices=DocVisibility.choices, required=False)


def _list_qs(user):
    return visible_documents(user).select_related(
        "current_version__uploaded_by", "current_version__approved_by", "responsible", "uploaded_by"
    ).annotate(version_count=Count("versions", distinct=True), task_count=Count("task_links", distinct=True))


def _get_doc(user, key):
    qs = visible_documents(user)
    doc = qs.filter(code=key).first() if not str(key).isdigit() else qs.filter(pk=key).first()
    if doc is None:
        raise Http404
    return doc


def _require_level(user, doc, level):
    if RANK[document_level(user, doc)] < RANK[level]:
        raise PermissionDenied("You do not have permission to change this document.")


def _new_version(doc, uploaded, user, note="", request=None):
    fields = storage.save_upload(uploaded)
    number = (doc.versions.order_by("-number").values_list("number", flat=True).first() or 0) + 1
    v = DocumentVersion.objects.create(document=doc, number=number, uploaded_by=user, change_note=note[:500], **fields)
    doc.current_version = v
    doc.save(update_fields=["current_version", "updated_at"])
    activity(user, "version_uploaded", document=doc, version=number, name=v.original_name)
    audit(request or user, "document.upload", doc, {"version": number, "sha256": v.sha256, "size": v.size})
    for link in doc.task_links.select_related("task"):
        activity(user, "document_version" if number > 1 else "document_linked", task=link.task, code=doc.code,
                 title=doc.title, version=number, kind=link.kind)
    return v


class DocumentListView(APIView):
    def get(self, request):
        qs = _list_qs(request.user)
        p = request.query_params
        if p.get("archived") in ("1", "true"):
            qs = qs.filter(is_archived=True)
        elif p.get("archived") != "all":
            qs = qs.filter(is_archived=False)
        if p.get("q"):
            q = p["q"].strip()
            qs = qs.filter(
                Q(title__icontains=q) | Q(code__icontains=q) | Q(registration_number__icontains=q)
                | Q(description__icontains=q) | Q(uploaded_by__full_name__icontains=q) | Q(tags__icontains=q)
                | Q(versions__original_name__icontains=q)
            )
        if p.get("category"):
            qs = qs.filter(category__in=p["category"].split(","))
        if p.get("uploaded_by"):
            qs = qs.filter(uploaded_by_id=p["uploaded_by"])
        if p.get("responsible"):
            qs = qs.filter(responsible_id=p["responsible"])
        if p.get("tag"):
            qs = qs.filter(tags__contains=[p["tag"]])
        if p.get("task"):
            qs = qs.filter(task_links__task__code=p["task"])
        if p.get("approval_status"):
            qs = qs.filter(current_version__approval_status=p["approval_status"])
        if p.get("date_after"):
            qs = qs.filter(created_at__date__gte=p["date_after"])
        if p.get("date_before"):
            qs = qs.filter(created_at__date__lte=p["date_before"])
        ordering = {"title": "title", "-title": "-title", "created_at": "created_at", "document_date": "document_date",
                    "-document_date": "-document_date"}.get(p.get("ordering"), "-created_at")
        qs = qs.distinct().order_by(ordering, "-id")
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response([doc_list_data(d) for d in page])

    @transaction.atomic
    def post(self, request):
        """Upload a new document (multipart). Optional `task` (code) + `kind` link it to a task."""
        uploaded = request.FILES.get("file")
        if not uploaded:
            raise ValidationError({"file": "Choose a file to upload."})
        meta = DocumentMetaSerializer(data=request.data)
        meta.is_valid(raise_exception=True)
        data = meta.validated_data
        task = None
        kind = request.data.get("kind") or TaskLinkKind.SUPPORTING
        if request.data.get("task"):
            task = visible_tasks(request.user).filter(code=request.data["task"]).first()
            if task is None:
                raise Http404
            roles = TaskRoles(request.user, task)
            if kind == TaskLinkKind.RESULT:
                if not (roles.is_executor or roles.can_manage):
                    raise PermissionDenied("Only executors can upload result documents.")
            elif not roles.can_edit:
                raise PermissionDenied("You cannot add documents to this task.")
        if kind not in TaskLinkKind.values:
            raise ValidationError({"kind": "Invalid kind"})
        tags = request.data.getlist("tags") if hasattr(request.data, "getlist") else data.get("tags", [])
        default_cat = Category.TASK_RESULT if (task and kind == "result") else (
            Category.TASK_SUPPORTING if task else Category.INTERNAL)
        doc = Document.objects.create(
            code=Sequence.next("DOC"),
            title=(data.get("title") or uploaded.name.rsplit(".", 1)[0])[:300],
            registration_number=data.get("registration_number", ""),
            description=data.get("description", ""),
            category=data.get("category") or default_cat,
            responsible=data.get("responsible") or (task.primary_executor if task else request.user),
            uploaded_by=request.user,
            document_date=data.get("document_date"),
            tags=[t.strip() for t in tags if t.strip()][:20],
            visibility=data.get("visibility") or (DocVisibility.TASKS if task else DocVisibility.DIVISION),
        )
        activity(request.user, "created", document=doc)
        _new_version(doc, uploaded, request.user, request.data.get("change_note", ""), request)
        if task:
            DocumentTaskLink.objects.create(document=doc, task=task, kind=kind, linked_by=request.user)
            activity(request.user, "document_linked", task=task, code=doc.code, title=doc.title, kind=kind, version=1)
            from apps.tasks.workflow import executors

            recipients = executors(task) + [task.supervisor, task.created_by]
            notify(recipients, "document_uploaded", actor=request.user, task=task, doc=doc.title)
        doc.refresh_from_db()
        return Response(doc_detail(doc, request.user), status=status.HTTP_201_CREATED)


def doc_detail(doc, user):
    level = document_level(user, doc)
    links = []
    tasks_visible = set(visible_tasks(user).filter(document_links__document=doc).values_list("pk", flat=True))
    for link in doc.task_links.select_related("task__primary_executor"):
        if link.task_id in tasks_visible:
            links.append({"kind": link.kind, "task": {"code": link.task.code, "title": link.task.title,
                                                      "status": link.task.status}})
    data = doc_list_data(doc)
    data.update(
        {
            "description": doc.description,
            "versions": [version_data(v) for v in doc.versions.select_related("uploaded_by", "approved_by")],
            "tasks": links,
            "level": level,
            "can_edit": RANK[level] >= RANK["editor"],
            "can_comment": RANK[level] >= RANK["commenter"],
            "can_manage": user.is_director or doc.uploaded_by_id == user.pk,
            "permissions": [
                {"user": mini(p.user), "level": p.level} for p in doc.permissions.select_related("user")
            ] if (user.is_director or doc.uploaded_by_id == user.pk) else [],
            "notes": [
                {"id": n.pk, "author": mini(n.author), "body": n.body, "created_at": n.created_at}
                for n in doc.notes.select_related("author")
            ],
            "activity": [
                {"id": e.pk, "verb": e.verb, "data": e.data, "created_at": e.created_at, "actor": mini(e.actor)}
                for e in ActivityEvent.objects.filter(document=doc).select_related("actor")
            ],
        }
    )
    return data


class DocumentDetailView(APIView):
    def get(self, request, key):
        return Response(doc_detail(_get_doc(request.user, key), request.user))

    def patch(self, request, key):
        doc = _get_doc(request.user, key)
        _require_level(request.user, doc, "editor")
        ser = DocumentMetaSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        changes = {}
        for k, v in ser.validated_data.items():
            if k == "visibility" and not (request.user.is_director or doc.uploaded_by_id == request.user.pk):
                raise PermissionDenied("Only the uploader or the director can change visibility.")
            if getattr(doc, k) != v:
                changes[k] = str(v)[:200]
                setattr(doc, k, v)
        doc.save()
        if changes:
            audit(request, "document.update", doc, changes)
            activity(request.user, "updated", document=doc, fields=sorted(changes))
        return Response(doc_detail(doc, request.user))


class DocumentVersionsView(APIView):
    def get(self, request, key):
        doc = _get_doc(request.user, key)
        return Response([version_data(v) for v in doc.versions.select_related("uploaded_by", "approved_by")])

    @transaction.atomic
    def post(self, request, key):
        doc = _get_doc(request.user, key)
        doc = Document.objects.select_for_update().get(pk=doc.pk)
        _require_level(request.user, doc, "editor")
        if doc.is_archived:
            raise ValidationError({"detail": "Archived documents cannot be changed."})
        uploaded = request.FILES.get("file")
        if not uploaded:
            raise ValidationError({"file": "Choose a file to upload."})
        v = _new_version(doc, uploaded, request.user, request.data.get("change_note", ""), request)
        for link in doc.task_links.select_related("task"):
            from apps.tasks.workflow import executors

            notify(executors(link.task) + [link.task.supervisor], "document_uploaded", actor=request.user,
                   task=link.task, doc=doc.title)
        return Response(version_data(v), status=201)


class DocumentActionView(APIView):
    @transaction.atomic
    def post(self, request, key, op):
        doc = _get_doc(request.user, key)
        user = request.user
        if op == "archive":
            if not (user.is_director or doc.uploaded_by_id == user.pk):
                raise PermissionDenied()
            doc.is_archived = request.data.get("archive", True) not in (False, "false")
            doc.save(update_fields=["is_archived", "updated_at"])
            audit(request, "document.archive" if doc.is_archived else "document.unarchive", doc)
            activity(user, "archived" if doc.is_archived else "unarchived", document=doc)
        elif op == "permissions":
            if not (user.is_director or doc.uploaded_by_id == user.pk):
                raise PermissionDenied()
            entries = request.data.get("permissions", [])
            doc.permissions.all().delete()
            for e in entries:
                if e.get("level") not in RANK:
                    raise ValidationError({"level": "Invalid level"})
                target = get_object_or_404(User, pk=e.get("user"), is_active=True)
                DocumentPermission.objects.create(document=doc, user=target, level=e["level"], granted_by=user)
            audit(request, "document.permissions", doc, {"permissions": entries})
            activity(user, "permissions_changed", document=doc)
        elif op == "notes":
            if RANK[document_level(user, doc)] < RANK["commenter"]:
                raise PermissionDenied()
            body = (request.data.get("body") or "").strip()
            if not body:
                raise ValidationError({"body": "Required"})
            DocumentNote.objects.create(document=doc, author=user, body=body[:5000])
            activity(user, "note_added", document=doc)
        elif op == "link":
            _require_level(user, doc, "editor")
            task = visible_tasks(user).filter(code=request.data.get("task")).first()
            if not task or not TaskRoles(user, task).can_edit:
                raise PermissionDenied("You cannot link documents to this task.")
            kind = request.data.get("kind", "supporting")
            if kind not in TaskLinkKind.values:
                raise ValidationError({"kind": "Invalid kind"})
            if request.data.get("remove"):
                DocumentTaskLink.objects.filter(document=doc, task=task, kind=kind).delete()
                activity(user, "document_unlinked", task=task, code=doc.code, title=doc.title)
            else:
                DocumentTaskLink.objects.get_or_create(document=doc, task=task, kind=kind, defaults={"linked_by": user})
                activity(user, "document_linked", task=task, code=doc.code, title=doc.title, kind=kind,
                         version=doc.current_version.number if doc.current_version else None)
            audit(request, "document.link", doc, {"task": task.code, "kind": kind, "remove": bool(request.data.get("remove"))})
        elif op == "request-approval":
            _require_level(user, doc, "editor")
            v = doc.current_version
            if not v:
                raise ValidationError({"detail": "No version to approve."})
            if v.approval_status == "pending":
                raise Conflict()
            v.approval_status = "pending"
            v.save(update_fields=["approval_status"])
            activity(user, "approval_requested", document=doc, version=v.number)
            directors = User.objects.filter(role="director", is_active=True)
            notify(directors, "document_approval", actor=user, document=doc)
        else:
            raise Http404
        return Response(doc_detail(doc, user))


class VersionDecisionView(APIView):
    @transaction.atomic
    def post(self, request, pk):
        v = get_object_or_404(DocumentVersion.objects.select_for_update(of=("self",)).select_related("document"), pk=pk)
        if not request.user.is_director:
            raise PermissionDenied("Only the director approves documents.")
        if v.approval_status != "pending":
            raise Conflict()
        decision = request.data.get("decision")
        note = (request.data.get("note") or "").strip()
        if decision not in ("approve", "reject"):
            raise ValidationError({"decision": "approve or reject"})
        if decision == "reject" and not note:
            raise ValidationError({"note": "A reason is required."})
        v.approval_status = "approved" if decision == "approve" else "rejected"
        v.approved_by, v.approved_at, v.approval_note = request.user, timezone.now(), note
        v.save()
        activity(request.user, f"version_{v.approval_status}", document=v.document, version=v.number, note=note)
        audit(request, "document.approval", v.document, {"version": v.number, "decision": v.approval_status})
        notify([v.uploaded_by, v.document.responsible], "document_decided", actor=request.user, document=v.document,
               decision=v.approval_status)
        return Response(version_data(v))


class DownloadView(APIView):
    """Authenticated, permission-checked file delivery. Never exposes storage paths."""

    def get(self, request, pk):
        v = get_object_or_404(DocumentVersion.objects.select_related("document"), pk=pk)
        doc = v.document
        if not visible_documents(request.user).filter(pk=doc.pk).exists():
            raise Http404
        inline = request.query_params.get("inline") in ("1", "true") and (
            storage.extension(v.original_name) in storage.INLINE_TYPES
        )
        DownloadEvent.objects.create(version=v, user=request.user, inline=inline, ip=client_ip(request))
        audit(request, "document.download", doc, {"version": v.number, "inline": inline})
        path = storage.absolute(v.storage_path)
        if not path.exists():
            raise Http404
        from urllib.parse import quote

        from django.conf import settings

        disposition = "inline" if inline else "attachment"
        filename = quote(v.original_name)
        content_type = v.mime_type if inline else "application/octet-stream"
        if v.mime_type.startswith("text/") and inline:
            content_type = "text/plain; charset=utf-8"
        if settings.PRIVATE_STORAGE_ACCEL_PREFIX:
            resp = HttpResponse(content_type=content_type)
            resp["X-Accel-Redirect"] = f"{settings.PRIVATE_STORAGE_ACCEL_PREFIX.rstrip('/')}/{v.storage_path}"
        else:
            resp = FileResponse(open(path, "rb"), content_type=content_type)
        resp["Content-Disposition"] = f"{disposition}; filename*=UTF-8''{filename}"
        resp["X-Content-Type-Options"] = "nosniff"
        resp["Content-Security-Policy"] = "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"
        resp["Cache-Control"] = "private, no-store"
        return resp


def task_documents(task, user):
    """Documents linked to a task that `user` may see, grouped by kind."""
    docs = visible_documents(user).filter(task_links__task=task).select_related(
        "current_version__uploaded_by", "current_version__approved_by", "responsible", "uploaded_by"
    ).prefetch_related("versions__uploaded_by").distinct()
    by_doc = {d.pk: d for d in docs}
    out = []
    for doc_id, kind in DocumentTaskLink.objects.filter(task=task).values_list("document_id", "kind"):
        d = by_doc.get(doc_id)
        if d:
            item = doc_list_data(d)
            item["kind"] = kind
            item["versions"] = [version_data(v) for v in d.versions.all()]
            out.append(item)
    return out
