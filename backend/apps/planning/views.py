from datetime import date, time, timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.audit import audit
from apps.core.exceptions import Conflict
from apps.core.notify import notify
from apps.tasks.access import visible_tasks
from apps.tasks.models import CLOSED_STATUSES, Status, Task
from apps.tasks.serializers import mini

from .models import WeeklyPlan, WeeklyPlanItem, WeeklyPlanReview

User = get_user_model()


def monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def parse_week(value) -> date:
    d = parse_date(value) if value else None
    return monday(d or timezone.localdate())


def item_data(item):
    t = item.task
    task_state = None
    if t:
        task_state = {
            "code": t.code, "title": t.title, "status": t.status, "due_at": t.due_at, "priority": t.priority,
            "progress": t.progress, "completed_at": t.completed_at, "is_overdue": t.is_overdue,
        }
    effective = item.state
    if t and item.state == "planned" and t.status == Status.COMPLETED:
        effective = "done"
    return {
        "id": item.pk,
        "task": task_state,
        "title": t.title if t else item.title,
        "expected_result": item.expected_result,
        "planned_day": item.planned_day,
        "due_date": item.due_date or (timezone.localdate(t.due_at) if t and t.due_at else None),
        "priority": t.priority if t else item.priority,
        "notes": item.notes,
        "state": item.state,
        "effective_state": effective,
        "explanation": item.explanation,
        "is_proposal": item.is_proposal,
        "added_by_director": item.added_by_director,
        "carried": bool(item.carried_from_id),
        "order": item.order,
    }


def plan_data(plan, viewer):
    items = [item_data(i) for i in plan.items.select_related("task")]
    done = sum(1 for i in items if i["effective_state"] == "done")
    return {
        "id": plan.pk,
        "user": mini(plan.user),
        "week_start": plan.week_start,
        "week_end": plan.week_start + timedelta(days=6),
        "state": plan.state,
        "notes": plan.notes,
        "summary": plan.summary,
        "submitted_at": plan.submitted_at,
        "approved_at": plan.approved_at,
        "approved_by": mini(plan.approved_by),
        "closed_at": plan.closed_at,
        "items": items,
        "progress": {"total": len(items), "done": done},
        "reviews": [
            {"decision": r.decision, "note": r.note, "reviewer": mini(r.reviewer), "created_at": r.created_at}
            for r in plan.reviews.select_related("reviewer")
        ],
        "can_edit": plan.user_id == viewer.pk and plan.state in ("draft", "changes_requested", "approved"),
        "can_review": viewer.is_director and plan.state == "submitted",
    }


def _plan_for(user, key, viewer):
    if user.pk != viewer.pk and not viewer.is_director:
        raise PermissionDenied("You can only view your own weekly plan.")
    return key


def get_or_create_plan(user, week_start):
    plan, _ = WeeklyPlan.objects.get_or_create(user=user, week_start=week_start)
    return plan


class WeeklyPlansView(APIView):
    """GET ?week=YYYY-MM-DD -> my plan for that week (or all plans for the director with ?all=1)."""

    def get(self, request):
        week = parse_week(request.query_params.get("week"))
        if request.query_params.get("all") in ("1", "true"):
            if not request.user.is_director:
                raise PermissionDenied()
            users = User.objects.filter(is_active=True, role="employee")
            plans = {p.user_id: p for p in WeeklyPlan.objects.filter(week_start=week).select_related("user", "approved_by")}
            out = []
            for u in users:
                p = plans.get(u.pk)
                out.append(plan_data(p, request.user) if p else {"id": None, "user": mini(u), "week_start": week,
                                                                    "state": "none", "items": [],
                                                                    "progress": {"total": 0, "done": 0}})
            return Response({"week_start": week, "plans": out})
        user = request.user
        if request.query_params.get("user"):
            target = get_object_or_404(User, pk=request.query_params["user"])
            _plan_for(target, None, request.user)
            user = target
        plan = WeeklyPlan.objects.filter(user=user, week_start=week).first()
        if plan is None:
            if user.pk != request.user.pk:
                return Response({"id": None, "user": mini(user), "week_start": week, "state": "none", "items": [],
                                 "progress": {"total": 0, "done": 0}})
            plan = get_or_create_plan(user, week)
        return Response(plan_data(plan, request.user))


def _own_plan(request, pk):
    plan = get_object_or_404(WeeklyPlan, pk=pk)
    if plan.user_id != request.user.pk and not request.user.is_director:
        raise Http404
    return plan


class WeeklyPlanDetailView(APIView):
    def get(self, request, pk):
        return Response(plan_data(_own_plan(request, pk), request.user))

    def patch(self, request, pk):
        plan = _own_plan(request, pk)
        if plan.user_id != request.user.pk:
            raise PermissionDenied()
        for f in ("notes", "summary"):
            if f in request.data:
                setattr(plan, f, str(request.data[f])[:5000])
        plan.save()
        return Response(plan_data(plan, request.user))


class WeeklyPlanItemsView(APIView):
    """Add an existing task (task=CODE) or propose a new task (title=...)."""

    @transaction.atomic
    def post(self, request, pk):
        plan = _own_plan(request, pk)
        is_owner = plan.user_id == request.user.pk
        if not is_owner and not request.user.is_director:
            raise PermissionDenied()
        if plan.state == "closed":
            raise ValidationError({"detail": "This week is closed."})
        task = None
        if request.data.get("task"):
            task = visible_tasks(request.user).filter(code=request.data["task"]).first()
            if task is None:
                raise Http404
            if plan.items.filter(task=task).exists():
                raise ValidationError({"task": "This task is already in the plan."})
        elif not (request.data.get("title") or "").strip():
            raise ValidationError({"title": "Enter a title or choose a task."})
        planned_day = parse_date(request.data.get("planned_day") or "") if request.data.get("planned_day") else None
        if planned_day and not (plan.week_start <= planned_day <= plan.week_start + timedelta(days=6)):
            raise ValidationError({"planned_day": "Day must be inside the plan week."})
        item = WeeklyPlanItem.objects.create(
            plan=plan,
            task=task,
            title="" if task else request.data["title"].strip()[:300],
            expected_result=(request.data.get("expected_result") or "")[:2000],
            planned_day=planned_day,
            due_date=parse_date(request.data.get("due_date") or "") if request.data.get("due_date") else None,
            priority=request.data.get("priority") if request.data.get("priority") in ("urgent", "high", "normal", "low") else "normal",
            notes=(request.data.get("notes") or "")[:2000],
            is_proposal=task is None,
            added_by_director=not is_owner,
            order=plan.items.count(),
        )
        if not is_owner:
            notify([plan.user], "task_updated", actor=request.user, url="/weekly-plan", title="Weekly plan")
        return Response(item_data(item), status=201)


class WeeklyPlanItemView(APIView):
    def _item(self, request, pk):
        item = get_object_or_404(WeeklyPlanItem.objects.select_related("plan", "task"), pk=pk)
        if item.plan.user_id != request.user.pk and not request.user.is_director:
            raise Http404
        return item

    def patch(self, request, pk):
        item = self._item(request, pk)
        if item.plan.state == "closed" and set(request.data) - {"explanation"}:
            raise ValidationError({"detail": "This week is closed."})
        for f in ("expected_result", "notes", "explanation"):
            if f in request.data:
                setattr(item, f, str(request.data[f])[:2000])
        if "title" in request.data and not item.task_id:
            item.title = str(request.data["title"])[:300]
        if "planned_day" in request.data:
            d = parse_date(request.data["planned_day"] or "") if request.data["planned_day"] else None
            if d and not (item.plan.week_start <= d <= item.plan.week_start + timedelta(days=6)):
                raise ValidationError({"planned_day": "Day must be inside the plan week."})
            item.planned_day = d
        if "state" in request.data:
            if request.data["state"] not in WeeklyPlanItem.State.values:
                raise ValidationError({"state": "Invalid"})
            item.state = request.data["state"]
        if "priority" in request.data and request.data["priority"] in ("urgent", "high", "normal", "low"):
            item.priority = request.data["priority"]
        item.save()
        return Response(item_data(item))

    def delete(self, request, pk):
        item = self._item(request, pk)
        if item.plan.state in ("submitted", "closed") and not request.user.is_director:
            raise ValidationError({"detail": "Submitted plans cannot be changed."})
        item.delete()
        return Response(status=204)


class WeeklyPlanActionView(APIView):
    @transaction.atomic
    def post(self, request, pk, op):
        plan = WeeklyPlan.objects.select_for_update().get(pk=_own_plan(request, pk).pk)
        user = request.user
        if op == "submit":
            if plan.user_id != user.pk:
                raise PermissionDenied()
            if plan.state not in ("draft", "changes_requested"):
                raise Conflict()
            if not plan.items.exists():
                raise ValidationError({"detail": "Add at least one item before submitting."})
            plan.state, plan.submitted_at = "submitted", timezone.now()
            plan.save()
            directors = User.objects.filter(role="director", is_active=True)
            notify(directors, "plan_submitted", actor=user, url=f"/weekly-plan?user={plan.user_id}&week={plan.week_start}",
                   name=user.full_name)
        elif op in ("approve", "request_changes"):
            if not user.is_director:
                raise PermissionDenied()
            if plan.state != "submitted":
                raise Conflict()
            note = (request.data.get("note") or "").strip()
            if op == "request_changes" and not note:
                raise ValidationError({"note": "Explain what should be adjusted."})
            WeeklyPlanReview.objects.create(plan=plan, reviewer=user, decision="approved" if op == "approve" else "changes_requested", note=note)
            if op == "approve":
                plan.state, plan.approved_at, plan.approved_by = "approved", timezone.now(), user
            else:
                plan.state = "changes_requested"
            plan.save()
            notify([plan.user], "plan_approved" if op == "approve" else "plan_changes", actor=user,
                   url=f"/weekly-plan?week={plan.week_start}", note=note)
            audit(request, f"plan.{op}", plan, {"user": plan.user_id, "week": str(plan.week_start)})
        elif op == "convert":
            # Director turns a proposed item into a real task assigned to the plan owner.
            if not user.is_director:
                raise PermissionDenied()
            from apps.tasks.services import create_task, local_dt

            item = get_object_or_404(plan.items, pk=request.data.get("item"), task__isnull=True)
            due = local_dt(item.due_date or item.planned_day or plan.week_start + timedelta(days=4),
                           time(18, 0))
            task = create_task({"title": item.title, "description": item.expected_result, "primary_executor": plan.user,
                                "priority": item.priority, "due_at": due}, user, request)
            item.task, item.is_proposal = task, False
            item.save()
        elif op == "close":
            if plan.user_id != user.pk and not user.is_director:
                raise PermissionDenied()
            if plan.state == "closed":
                raise Conflict()
            plan.summary = (request.data.get("summary") or plan.summary)[:5000]
            for item in plan.items.select_related("task"):
                if item.state == "planned":
                    item.state = "done" if (item.task and item.task.status == Status.COMPLETED) else "not_done"
                    item.save(update_fields=["state"])
            plan.state, plan.closed_at = "closed", timezone.now()
            plan.save()
        elif op == "carry_forward":
            if plan.user_id != user.pk and not user.is_director:
                raise PermissionDenied()
            nxt = get_or_create_plan(plan.user, plan.week_start + timedelta(days=7))
            moved = 0
            for item in plan.items.select_related("task"):
                unfinished = item.state in ("planned", "not_done") and not (
                    item.task and item.task.status in CLOSED_STATUSES
                )
                if not unfinished:
                    continue
                if item.task and nxt.items.filter(task=item.task).exists():
                    continue
                WeeklyPlanItem.objects.create(
                    plan=nxt, task=item.task, title=item.title, expected_result=item.expected_result,
                    priority=item.priority, notes=item.notes, is_proposal=item.is_proposal, carried_from=item,
                    order=nxt.items.count(),
                )
                item.state = "carried"
                item.save(update_fields=["state"])
                moved += 1
            return Response({"moved": moved, "next_plan": nxt.pk})
        else:
            raise Http404
        return Response(plan_data(plan, user))


class WeeklyClosingView(APIView):
    """Planned vs actual for one employee and week."""

    def get(self, request, pk):
        plan = _own_plan(request, pk)
        start = plan.week_start
        end = start + timedelta(days=6)
        items = list(plan.items.select_related("task"))
        planned_ids = {i.task_id for i in items if i.task_id}
        mine = Task.objects.filter(Q(primary_executor=plan.user) | Q(participants__user=plan.user, participants__role="executor")).distinct()
        unplanned = mine.filter(created_at__date__gte=start, created_at__date__lte=end).exclude(pk__in=planned_ids)
        completed_unplanned = mine.filter(completed_at__date__gte=start, completed_at__date__lte=end).exclude(pk__in=planned_ids)
        data = plan_data(plan, request.user)

        def t(task):
            return {"code": task.code, "title": task.title, "status": task.status, "due_at": task.due_at,
                    "completed_at": task.completed_at}

        data["closing"] = {
            "planned": len(items),
            "completed": [item_data(i) for i in items if item_data(i)["effective_state"] == "done"],
            "unfinished": [item_data(i) for i in items if item_data(i)["effective_state"] in ("planned", "not_done")],
            "carried": [item_data(i) for i in items if i.state == "carried"],
            "unplanned_assigned": [t(x) for x in unplanned],
            "unplanned_completed": [t(x) for x in completed_unplanned],
        }
        return Response(data)
