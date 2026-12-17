from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.views import user_data
from apps.core.audit import audit
from apps.core.models import ActivityEvent
from apps.documents import storage
from apps.documents.access import visible_documents
from apps.documents.views import doc_list_data
from apps.tasks.access import require, visible_tasks
from apps.tasks.models import ACTIVE_STATUSES, Comment, Status, Task, TaskType
from apps.tasks.serializers import TaskListSerializer, mini
from apps.tasks.services import annotate_list, overdue_q

from .builder import REPORT_TYPES, build_report
from .data import analytics, base_tasks, overview_counts, workload
from .models import ReportExport
from .renderers import CONTENT_TYPES, RENDERERS

User = get_user_model()


def _tasks(request, qs, limit=10):
    return TaskListSerializer(annotate_list(qs)[:limit], many=True, context={"request": request}).data


def _activity_feed(user, limit=15, actor=None):
    tasks = visible_tasks(user).values("pk")
    docs = visible_documents(user).values("pk")
    qs = ActivityEvent.objects.filter(Q(task__in=tasks) | Q(document__in=docs)).select_related("actor", "task", "document")
    if actor:
        qs = qs.filter(actor=actor)
    out = []
    for e in qs.order_by("-created_at", "-id")[:limit]:
        out.append({
            "id": e.pk, "verb": e.verb, "data": e.data, "created_at": e.created_at, "actor": mini(e.actor),
            "task": {"code": e.task.code, "title": e.task.title} if e.task_id else None,
            "document": {"code": e.document.code, "title": e.document.title} if e.document_id else None,
        })
    return out


class DashboardView(APIView):
    def get(self, request):
        user = request.user
        mode = request.query_params.get("mode") or ("director" if user.is_director else "employee")
        if mode == "director" and user.is_director:
            return Response(self.director(request))
        return Response(self.employee(request))

    def director(self, request):
        user = request.user
        now = timezone.now()
        today = timezone.localdate()
        week_start = today - timedelta(days=today.weekday())
        week_end = week_start + timedelta(days=6)
        qs = base_tasks(user)
        counts = overview_counts(qs, now)
        live = qs.filter(is_archived=False)
        week_due = live.filter(due_at__date__gte=week_start, due_at__date__lte=week_end).exclude(status=Status.CANCELLED)
        approvals = live.filter(status__in=[Status.AWAITING_APPROVAL, Status.UNDER_REVIEW]).order_by("submitted_at")
        upcoming = live.filter(status__in=ACTIVE_STATUSES, due_at__gte=now, due_at__date__lte=today + timedelta(days=7)).order_by("due_at")
        important = live.filter(status__in=ACTIVE_STATUSES, priority__in=["urgent", "high"]).filter(
            Q(due_at__lte=now + timedelta(days=3)) | Q(status=Status.CHANGES_REQUESTED)).order_by("due_at")
        docs = visible_documents(user).filter(is_archived=False).select_related(
            "current_version__uploaded_by", "current_version__approved_by", "responsible", "uploaded_by").order_by("-updated_at")[:6]
        from apps.planning.models import WeeklyPlan

        plans = {p.user_id: p for p in WeeklyPlan.objects.filter(week_start=week_start)}
        wl = workload(user, now)
        for w in wl:
            p = plans.get(w["user"]["id"])
            w["plan"]["id"] = p.pk if p else None
        return {
            "mode": "director",
            "user": {"full_name": user.full_name},
            "counts": counts,
            "week": {
                "start": week_start, "end": week_end,
                "due": week_due.count(),
                "completed": week_due.filter(status=Status.COMPLETED).count(),
                "completed_total": live.filter(status=Status.COMPLETED, completed_at__date__gte=week_start).count(),
            },
            "approvals": _tasks(request, approvals, 6),
            "approvals_total": approvals.count(),
            "upcoming": _tasks(request, upcoming, 8),
            "important": _tasks(request, important, 6),
            "workload": wl,
            "activity": _activity_feed(user, 12),
            "documents": [doc_list_data(d) for d in docs],
            "extensions_pending": live.filter(extension_requests__state="pending").distinct().count(),
        }

    def employee(self, request):
        user = request.user
        now = timezone.now()
        today = timezone.localdate()
        week_start = today - timedelta(days=today.weekday())
        visible = visible_tasks(user).exclude(status=Status.DRAFT).filter(is_archived=False)
        mine = visible.filter(Q(primary_executor=user) | Q(participants__user=user, participants__role="executor")).distinct()
        active = mine.filter(status__in=ACTIVE_STATUSES)
        attention = active.filter(Q(status=Status.CHANGES_REQUESTED) | overdue_q(now)).order_by("due_at")
        due_today = active.filter(due_at__date=today).exclude(pk__in=attention.values("pk")).order_by("due_at")
        tomorrow = active.filter(due_at__date=today + timedelta(days=1)).order_by("due_at")
        upcoming = active.filter(due_at__date__gt=today + timedelta(days=1), due_at__date__lte=today + timedelta(days=10)).order_by("due_at")
        no_deadline = active.filter(due_at__isnull=True, status__in=[Status.NEW, Status.IN_PROGRESS]).order_by("-updated_at")
        waiting = mine.filter(status__in=[Status.UNDER_REVIEW, Status.AWAITING_APPROVAL]).order_by("submitted_at")
        completed = mine.filter(status=Status.COMPLETED, completed_at__gte=now - timedelta(days=7)).order_by("-completed_at")
        to_review = visible.filter(Q(status=Status.UNDER_REVIEW, supervisor=user) | Q(status=Status.AWAITING_APPROVAL, approver=user))
        cont = active.filter(status__in=[Status.IN_PROGRESS, Status.CHANGES_REQUESTED]).order_by("-updated_at").first()
        week_due = mine.filter(due_at__date__gte=week_start, due_at__date__lte=week_start + timedelta(days=6)).exclude(status=Status.CANCELLED)
        comments = Comment.objects.filter(task__in=mine.values("pk") , deleted_at__isnull=True).exclude(author=user).select_related(
            "author", "task").order_by("-created_at")[:6]
        docs = visible_documents(user).filter(task_links__task__in=mine.values("pk"), is_archived=False).distinct().select_related(
            "current_version__uploaded_by", "current_version__approved_by", "responsible", "uploaded_by").order_by("-updated_at")[:6]
        permanent = active.filter(task_type=TaskType.PERMANENT)
        from apps.planning.models import WeeklyPlan
        from apps.planning.views import plan_data

        plan = WeeklyPlan.objects.filter(user=user, week_start=week_start).first()
        return {
            "mode": "employee",
            "user": {"full_name": user.full_name},
            "continue": _tasks(request, Task.objects.filter(pk=cont.pk), 1)[0] if cont else None,
            "attention": _tasks(request, attention, 20),
            "due_today": _tasks(request, due_today, 20),
            "tomorrow": _tasks(request, tomorrow, 20),
            "upcoming": _tasks(request, upcoming, 10),
            "no_deadline": _tasks(request, no_deadline, 5),
            "waiting": _tasks(request, waiting, 10),
            "completed": _tasks(request, completed, 6),
            "to_review": _tasks(request, to_review, 10),
            "permanent": _tasks(request, permanent, 10),
            "counts": {
                "active": active.count(),
                "overdue": active.filter(overdue_q(now)).count(),
                "returned": active.filter(status=Status.CHANGES_REQUESTED).count(),
                "waiting": waiting.count(),
                "to_review": to_review.count(),
            },
            "week": {"due": week_due.count(), "completed": week_due.filter(status=Status.COMPLETED).count()},
            "plan": plan_data(plan, user) if plan else None,
            "comments": [{"id": c.pk, "author": mini(c.author), "task": {"code": c.task.code, "title": c.task.title},
                          "body": c.body, "created_at": c.created_at} for c in comments],
            "documents": [doc_list_data(d) for d in docs],
        }


class TeamView(APIView):
    def get(self, request):
        wl = {w["user"]["id"]: w for w in workload(request.user)}
        out = []
        for u in User.objects.filter(is_active=True).order_by("-role", "full_name"):
            d = user_data(u)
            d["workload"] = wl.get(u.pk)
            out.append(d)
        inactive = []
        if request.user.is_director:
            inactive = [user_data(u) for u in User.objects.filter(is_active=False)]
        return Response({"members": out, "inactive": inactive})


class TeamMemberView(APIView):
    def get(self, request, pk):
        member = get_object_or_404(User, pk=pk)
        viewer = request.user
        if not member.is_active and not viewer.is_director:
            raise Http404
        now = timezone.now()
        visible = visible_tasks(viewer).exclude(status=Status.DRAFT)
        mine = visible.filter(Q(primary_executor=member) | Q(participants__user=member, participants__role="executor")).distinct()
        active = mine.filter(status__in=ACTIVE_STATUSES, is_archived=False)
        today = timezone.localdate()
        from apps.planning.models import WeeklyPlan
        from apps.planning.views import plan_data

        plan = WeeklyPlan.objects.filter(user=member, week_start=today - timedelta(days=today.weekday())).first()
        stats = analytics(viewer, today - timedelta(days=90), today, member) if (viewer.is_director or viewer == member) else None
        docs = visible_documents(viewer).filter(Q(uploaded_by=member) | Q(responsible=member)).select_related(
            "current_version__uploaded_by", "current_version__approved_by", "responsible", "uploaded_by").order_by("-created_at")[:8]
        wl = next((w for w in workload(viewer) if w["user"]["id"] == member.pk), None)
        return Response({
            "user": user_data(member),
            "workload": wl,
            "active": _tasks(request, active.exclude(task_type=TaskType.PERMANENT).order_by("due_at"), 50),
            "overdue": _tasks(request, active.filter(overdue_q(now)).order_by("due_at"), 20),
            "completed": _tasks(request, mine.filter(status=Status.COMPLETED).order_by("-completed_at"), 15),
            "permanent": _tasks(request, active.filter(task_type=TaskType.PERMANENT), 20),
            "supervising": _tasks(request, visible.filter(supervisor=member, status__in=ACTIVE_STATUSES), 10),
            "plan": plan_data(plan, viewer) if plan and (viewer.is_director or viewer == member) else None,
            "stats": stats,
            "documents": [doc_list_data(d) for d in docs],
            "activity": _activity_feed(viewer, 20, actor=member),
        })


class CalendarView(APIView):
    """Deadlines, review deadlines, recurring occurrences, checkpoints and weekly-plan days in a date range."""

    def get(self, request):
        start = parse_date(request.query_params.get("start") or "") or timezone.localdate().replace(day=1)
        end = parse_date(request.query_params.get("end") or "") or start + timedelta(days=42)
        if (end - start).days > 120:
            raise ValidationError({"end": "Range too large"})
        from apps.tasks.views import filter_tasks

        qs = visible_tasks(request.user).exclude(status=Status.DRAFT)
        qs = filter_tasks(qs, request.query_params, request.user).select_related("primary_executor")
        events = []
        for t in qs.filter(due_at__date__gte=start, due_at__date__lte=end):
            events.append({
                "type": "deadline", "date": timezone.localtime(t.due_at).date(), "time": timezone.localtime(t.due_at).strftime("%H:%M"),
                "code": t.code, "title": t.title, "status": t.status, "priority": t.priority, "task_type": t.task_type,
                "executor": mini(t.primary_executor), "is_overdue": t.is_overdue,
            })
        for t in qs.filter(review_due_at__date__gte=start, review_due_at__date__lte=end, status__in=ACTIVE_STATUSES):
            events.append({"type": "review", "date": timezone.localtime(t.review_due_at).date(), "code": t.code,
                           "title": t.title, "status": t.status, "priority": t.priority, "executor": mini(t.primary_executor)})
        from apps.tasks.models import Checkpoint

        for cp in Checkpoint.objects.filter(task__in=qs, due_date__gte=start, due_date__lte=end).select_related("task__primary_executor"):
            events.append({"type": "checkpoint", "date": cp.due_date, "code": cp.task.code, "title": cp.task.title,
                           "status": cp.state, "priority": cp.task.priority, "executor": mini(cp.task.primary_executor)})
        from apps.planning.models import WeeklyPlanItem

        items = WeeklyPlanItem.objects.filter(planned_day__gte=start, planned_day__lte=end).select_related("plan__user", "task")
        if not request.user.is_director:
            items = items.filter(plan__user=request.user)
        elif request.query_params.get("executor"):
            items = items.filter(plan__user_id__in=[int(x) for x in request.query_params["executor"].split(",") if x.isdigit()])
        for it in items:
            if it.task_id and not visible_tasks(request.user).filter(pk=it.task_id).exists():
                continue
            events.append({"type": "plan", "date": it.planned_day, "code": it.task.code if it.task else None,
                           "title": it.task.title if it.task else it.title, "status": it.state,
                           "executor": mini(it.plan.user)})
        # upcoming recurring occurrences not yet generated
        from apps.tasks.models import RecurringTemplate
        from apps.tasks.services import next_occurrence

        tpls = RecurringTemplate.objects.filter(is_paused=False).select_related("primary_executor")
        if not request.user.is_director:
            tpls = tpls.filter(primary_executor=request.user)
        for tpl in tpls:
            d = tpl.next_run_date
            n = 0
            while d <= end and n < 60:
                n += 1
                if tpl.end_date and d > tpl.end_date:
                    break
                if d >= start:
                    events.append({"type": "recurring", "date": d + timedelta(days=tpl.due_after_days), "title": tpl.title,
                                   "priority": tpl.priority, "executor": mini(tpl.primary_executor), "status": "planned"})
                d = next_occurrence(d, tpl.frequency, tpl.interval)
        events.sort(key=lambda e: (e["date"], e.get("time") or ""))
        return Response({"start": start, "end": end, "events": events})


def _period(request):
    today = timezone.localdate()
    start = parse_date(request.query_params.get("start") or "") or today.replace(day=1)
    end = parse_date(request.query_params.get("end") or "") or today
    if end < start:
        raise ValidationError({"end": "End date must be after start date."})
    return start, end


class AnalyticsView(APIView):
    def get(self, request):
        employee = None
        if request.query_params.get("user"):
            employee = get_object_or_404(User, pk=request.query_params["user"])
            if employee != request.user and not request.user.is_director:
                raise Http404
        elif not request.user.is_director:
            employee = request.user
        start, end = _period(request)
        data = analytics(request.user, start, end, employee)
        data["workload"] = workload(request.user) if request.user.is_director else None
        return Response(data)


class ReportsView(APIView):
    def get(self, request):
        qs = ReportExport.objects.select_related("created_by")
        if not request.user.is_director:
            qs = qs.filter(created_by=request.user)
        return Response([
            {"id": r.pk, "report_type": r.report_type, "format": r.format, "params": r.params, "file_name": r.file_name,
             "size": r.size, "created_at": r.created_at, "created_by": mini(r.created_by)}
            for r in qs[:50]
        ])

    def post(self, request):
        report_type = request.data.get("report_type")
        fmt = request.data.get("format", "pdf")
        if report_type not in REPORT_TYPES:
            raise ValidationError({"report_type": "Unknown report"})
        if fmt not in RENDERERS:
            raise ValidationError({"format": "Unknown format"})
        employee = None
        if request.data.get("user"):
            employee = get_object_or_404(User, pk=request.data["user"])
        if report_type == "employee" and employee is None:
            employee = request.user
        if not request.user.is_director:
            # employees may only export reports about their own work
            require(employee == request.user and report_type in ("employee", "completed", "overdue", "upcoming", "weekly"),
                    "Only the director can export division reports.")
        today = timezone.localdate()
        start = parse_date(str(request.data.get("start") or "")) or today.replace(day=1)
        end = parse_date(str(request.data.get("end") or "")) or today
        if end < start:
            raise ValidationError({"end": "End date must be after start date."})
        lang = request.data.get("language") or request.user.language
        report = build_report(request.user, report_type, start, end, lang, employee, (request.data.get("notes") or "")[:5000])
        content = RENDERERS[fmt](report)
        now = timezone.now()
        rel = f"reports/{now:%Y/%m}/{report_type}-{now:%Y%m%d-%H%M%S}-{request.user.pk}.{fmt}"
        path = storage.root() / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        file_name = f"{report_type}_{start.isoformat()}_{end.isoformat()}.{fmt}"
        export = ReportExport.objects.create(
            report_type=report_type, format=fmt, storage_path=rel, file_name=file_name, size=len(content),
            created_by=request.user,
            params={"start": str(start), "end": str(end), "user": getattr(employee, "pk", None), "language": lang},
        )
        audit(request, "report.export", export, {"type": report_type, "format": fmt, "start": str(start), "end": str(end)},
              label=file_name)
        return Response({"id": export.pk, "file_name": file_name, "size": len(content)}, status=201)


class ReportDownloadView(APIView):
    def get(self, request, pk):
        export = get_object_or_404(ReportExport, pk=pk)
        if export.created_by_id != request.user.pk and not request.user.is_director:
            raise Http404
        path = storage.absolute(export.storage_path)
        if not path.exists():
            raise Http404
        resp = FileResponse(open(path, "rb"), content_type=CONTENT_TYPES[export.format], as_attachment=True,
                            filename=export.file_name)
        resp["Cache-Control"] = "private, no-store"
        return resp
