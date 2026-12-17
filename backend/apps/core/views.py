import hmac

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.tasks.access import require, visible_tasks
from apps.tasks.models import DeadlineExtensionRequest, Status, Submission
from apps.tasks.serializers import mini

from . import telegram
from .audit import audit
from .models import AuditEvent, DivisionSettings, Notification, SavedView
from .pagination import StandardPagination

User = get_user_model()


# ------------------------------------------------------------- notifications
def notification_data(n):
    return {
        "id": n.pk,
        "kind": n.kind,
        "url": n.url,
        "params": n.params,
        "is_read": n.is_read,
        "created_at": n.created_at,
        "actor": mini(n.actor),
        "task_code": n.params.get("code") if n.task_id else None,
    }


class NotificationsView(APIView):
    def get(self, request):
        qs = Notification.objects.filter(recipient=request.user).select_related("actor")
        if request.query_params.get("unread") in ("1", "true"):
            qs = qs.filter(is_read=False)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        resp = paginator.get_paginated_response([notification_data(n) for n in page])
        resp.data["unread"] = Notification.objects.filter(recipient=request.user, is_read=False).count()
        return resp

    def post(self, request):
        """Mark read: {ids: [...]} or {all: true}."""
        qs = Notification.objects.filter(recipient=request.user, is_read=False)
        if not request.data.get("all"):
            qs = qs.filter(pk__in=request.data.get("ids") or [])
        n = qs.update(is_read=True)
        return Response({"updated": n})


class UnreadCountView(APIView):
    def get(self, request):
        return Response({"unread": Notification.objects.filter(recipient=request.user, is_read=False).count()})


# ------------------------------------------------------------- settings
class DivisionSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = DivisionSettings
        exclude = ["id"]
        read_only_fields = ["updated_at"]

    def validate_logo(self, value):
        if value and not value.startswith(("data:image/png;base64,", "data:image/svg+xml;base64,", "data:image/jpeg;base64,")):
            raise serializers.ValidationError("Logo must be a PNG, JPEG or SVG data URL.")
        if len(value) > 300_000:
            raise serializers.ValidationError("Logo is too large (max ~200 KB).")
        return value

    def validate_reminder_offsets(self, value):
        if not isinstance(value, list) or not all(isinstance(v, int) and 5 <= v <= 60 * 24 * 30 for v in value):
            raise serializers.ValidationError("List of minutes between 5 and 43200.")
        return sorted(set(value), reverse=True)

    def validate_division_task_default_access(self, value):
        if value not in ("viewer", "commenter"):
            raise serializers.ValidationError("viewer or commenter")
        return value


class SettingsView(APIView):
    def get(self, request):
        data = DivisionSettingsSerializer(DivisionSettings.load()).data
        data["telegram_available"] = telegram.is_enabled()
        data["telegram_bot_username"] = settings.TELEGRAM_BOT_USERNAME if telegram.is_enabled() else ""
        data["email_configured"] = bool(settings.EMAIL_HOST)
        return Response(data)

    def patch(self, request):
        require(request.user.is_director, "Only the director can change settings.")
        obj = DivisionSettings.load()
        ser = DivisionSettingsSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        changes = {k: str(v)[:100] for k, v in ser.validated_data.items() if k != "logo"}
        ser.save()
        audit(request, "settings.update", obj, changes)
        return self.get(request)


# ------------------------------------------------------------- audit
class AuditView(APIView):
    def get(self, request):
        require(request.user.is_director, "Only the director can view the audit log.")
        qs = AuditEvent.objects.select_related("actor")
        p = request.query_params
        if p.get("actor"):
            qs = qs.filter(actor_id=p["actor"])
        if p.get("action"):
            qs = qs.filter(action__startswith=p["action"])
        if p.get("resource_type"):
            qs = qs.filter(resource_type=p["resource_type"])
        if p.get("q"):
            qs = qs.filter(Q(resource_label__icontains=p["q"]) | Q(resource_id=p["q"]))
        if p.get("date_after") and parse_date(p["date_after"]):
            qs = qs.filter(created_at__date__gte=parse_date(p["date_after"]))
        if p.get("date_before") and parse_date(p["date_before"]):
            qs = qs.filter(created_at__date__lte=parse_date(p["date_before"]))
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(
            [
                {
                    "id": e.pk,
                    "actor": mini(e.actor),
                    "action": e.action,
                    "resource_type": e.resource_type,
                    "resource_id": e.resource_id,
                    "resource_label": e.resource_label,
                    "changes": e.changes,
                    "ip": e.ip,
                    "created_at": e.created_at,
                }
                for e in page
            ]
        )


# ------------------------------------------------------------- saved views
class SavedViewSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedView
        fields = ["id", "page", "name", "filters", "layout", "created_at"]


class SavedViewsView(APIView):
    def get(self, request):
        qs = SavedView.objects.filter(user=request.user, page=request.query_params.get("page", "tasks"))
        return Response(SavedViewSerializer(qs, many=True).data)

    def post(self, request):
        ser = SavedViewSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        if SavedView.objects.filter(user=request.user).count() >= 50:
            raise ValidationError({"detail": "Too many saved views."})
        ser.save(user=request.user)
        return Response(ser.data, status=201)


class SavedViewDetail(APIView):
    def delete(self, request, pk):
        get_object_or_404(SavedView, pk=pk, user=request.user).delete()
        return Response(status=204)


# ------------------------------------------------------------- search
class SearchView(APIView):
    """Permission-filtered global search. Restricted resources never appear in results."""

    def get(self, request):
        from apps.documents.access import visible_documents

        q = (request.query_params.get("q") or "").strip()
        if len(q) < 2:
            return Response({"tasks": [], "documents": [], "people": []})
        tasks = (
            visible_tasks(request.user)
            .filter(Q(title__icontains=q) | Q(code__icontains=q))
            .select_related("primary_executor")
            .order_by("-updated_at")[:8]
        )
        docs = (
            visible_documents(request.user)
            .filter(Q(title__icontains=q) | Q(code__icontains=q) | Q(registration_number__icontains=q) | Q(tags__icontains=q))
            .order_by("-created_at")[:8]
        )
        people = User.objects.filter(is_active=True).filter(Q(full_name__icontains=q) | Q(position__icontains=q))[:6]
        return Response(
            {
                "tasks": [
                    {"code": t.code, "title": t.title, "status": t.status, "priority": t.priority,
                     "executor": mini(t.primary_executor)}
                    for t in tasks
                ],
                "documents": [
                    {"code": d.code, "title": d.title, "category": d.category,
                     "registration_number": d.registration_number}
                    for d in docs
                ],
                "people": [{"id": u.pk, "full_name": u.full_name, "position": u.position, "initials": u.initials,
                            "avatar_color": u.avatar_color} for u in people],
            }
        )


# ------------------------------------------------------------- approvals inbox
class ApprovalsView(APIView):
    """Everything waiting for the current user's decision, in one place."""

    def get(self, request):
        from apps.documents.access import visible_documents
        from apps.documents.models import DocumentVersion
        from apps.documents.views import version_data
        from apps.planning.models import WeeklyPlan
        from apps.tasks.serializers import SubmissionSerializer

        user = request.user
        visible = visible_tasks(user)
        task_q = Q(status=Status.UNDER_REVIEW, supervisor=user) | Q(status=Status.AWAITING_APPROVAL, approver=user)
        if user.is_director:
            task_q |= Q(status=Status.AWAITING_APPROVAL) | Q(status=Status.UNDER_REVIEW)
        tasks = visible.filter(task_q).select_related("primary_executor", "supervisor", "approver").order_by("submitted_at")
        items = []
        for t in tasks:
            sub = t.submissions.filter(decision__in=["pending", "supervisor_accepted"]).prefetch_related(
                "document_versions__document", "reviews__reviewer").first()
            history = Submission.objects.filter(task=t).exclude(pk=getattr(sub, "pk", None)).prefetch_related(
                "reviews__reviewer", "document_versions__document")
            items.append(
                {
                    "type": "task_review" if t.status == Status.UNDER_REVIEW else "task_approval",
                    "key": f"task-{t.pk}-{t.status}",
                    "task": {"code": t.code, "title": t.title, "priority": t.priority, "due_at": t.due_at,
                             "status": t.status, "is_overdue": t.is_overdue, "supervisor": mini(t.supervisor)},
                    "employee": mini(t.primary_executor),
                    "submitted_at": t.submitted_at,
                    "submission": SubmissionSerializer(sub).data if sub else None,
                    "history": SubmissionSerializer(history, many=True).data,
                    "mine": t.supervisor_id == user.pk if t.status == Status.UNDER_REVIEW else (t.approver_id == user.pk or user.is_director),
                }
            )
        ext_q = Q(state="pending")
        if not user.is_director:
            ext_q &= Q(task__approver=user)
        for e in DeadlineExtensionRequest.objects.filter(ext_q, task__in=visible).select_related("task", "requested_by"):
            items.append(
                {
                    "type": "extension",
                    "key": f"ext-{e.pk}",
                    "id": e.pk,
                    "task": {"code": e.task.code, "title": e.task.title, "priority": e.task.priority,
                             "due_at": e.task.due_at, "status": e.task.status},
                    "employee": mini(e.requested_by),
                    "submitted_at": e.created_at,
                    "current_due_at": e.current_due_at,
                    "proposed_due_at": e.proposed_due_at,
                    "reason": e.reason,
                    "mine": True,
                }
            )
        if user.is_director:
            for p in WeeklyPlan.objects.filter(state="submitted").select_related("user"):
                items.append(
                    {
                        "type": "weekly_plan",
                        "key": f"plan-{p.pk}",
                        "id": p.pk,
                        "employee": mini(p.user),
                        "submitted_at": p.submitted_at,
                        "week_start": p.week_start,
                        "item_count": p.items.count(),
                        "mine": True,
                    }
                )
            versions = DocumentVersion.objects.filter(
                approval_status="pending", document__in=visible_documents(user)
            ).select_related("document", "uploaded_by", "approved_by")
            for v in versions:
                items.append(
                    {
                        "type": "document",
                        "key": f"docv-{v.pk}",
                        "id": v.pk,
                        "document": {"code": v.document.code, "title": v.document.title,
                                     "category": v.document.category},
                        "version": version_data(v),
                        "employee": mini(v.uploaded_by),
                        "submitted_at": v.created_at,
                        "mine": True,
                    }
                )
        # Recently returned (history) for context
        returned = visible.filter(status=Status.CHANGES_REQUESTED)
        if not user.is_director:
            returned = returned.filter(Q(supervisor=user) | Q(approver=user))
        returned = returned.select_related("primary_executor").order_by("-updated_at")[:20]
        items.sort(key=lambda i: i.get("submitted_at") or timezone.now())
        return Response(
            {
                "items": items,
                "returned": [
                    {"code": t.code, "title": t.title, "employee": mini(t.primary_executor), "due_at": t.due_at,
                     "updated_at": t.updated_at}
                    for t in returned
                ],
            }
        )


# ------------------------------------------------------------- telegram
class TelegramLinkView(APIView):
    def get(self, request):
        link = getattr(request.user, "telegram_link", None) if hasattr(request.user, "telegram_link") else None
        return Response({"available": telegram.is_enabled(), "linked": bool(link),
                         "username": getattr(link, "username", ""), "bot": settings.TELEGRAM_BOT_USERNAME})

    def post(self, request):
        if not telegram.is_enabled():
            raise ValidationError({"detail": "Telegram integration is disabled."})
        code = telegram.issue_link_code(request.user)
        audit(request, "telegram.link_code", request.user)
        return Response({"code": code, "bot": settings.TELEGRAM_BOT_USERNAME, "expires_minutes": 15})

    def delete(self, request):
        from .models import TelegramLink

        TelegramLink.objects.filter(user=request.user).delete()
        audit(request, "telegram.unlinked", request.user)
        return Response({"linked": False})


class TelegramWebhookView(APIView):
    """Receives bot updates. Validated with the secret token Telegram echoes in a header."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        secret = settings.TELEGRAM_WEBHOOK_SECRET
        header = request.META.get("HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN", "")
        if not telegram.is_enabled() or not secret or not hmac.compare_digest(header, secret):
            raise PermissionDenied()
        message = (request.data or {}).get("message") or {}
        text = (message.get("text") or "").strip()
        chat = message.get("chat") or {}
        if text.startswith("/start") and chat.get("id"):
            parts = text.split(maxsplit=1)
            user = telegram.consume_link_code(parts[1] if len(parts) > 1 else "", chat["id"],
                                              (message.get("from") or {}).get("username", ""))
            reply = {
                "uz": "Hisobingiz TRACKING bilan bog‘landi.",
                "ru": "Аккаунт связан с TRACKING.",
                "en": "Your account is now linked to TRACKING.",
            }
            if user:
                audit(user, "telegram.linked", user)
                telegram.send_message(chat["id"], reply.get(user.language, reply["uz"]))
            else:
                telegram.send_message(chat["id"], "Kod noto‘g‘ri yoki muddati o‘tgan. / Invalid or expired code.")
        return Response({"ok": True})
