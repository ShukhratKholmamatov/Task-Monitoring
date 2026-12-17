"""Builds report documents as a neutral structure (sections with metrics / tables / charts).
Renderers turn the same structure into Excel, PDF, Word or CSV."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.utils import timezone

from apps.core.models import DivisionSettings
from apps.documents.access import visible_documents
from apps.tasks.models import ACTIVE_STATUSES, DeadlineExtensionRequest, Review, Status, Task
from apps.tasks.services import overdue_q

from .data import analytics, base_tasks, day_bounds, workload

User = get_user_model()

L = {
    "uz": {
        "division_report": "Bo‘lim faoliyati to‘g‘risida hisobot", "employee_report": "Xodim faoliyati to‘g‘risida hisobot",
        "completed_report": "Bajarilgan vazifalar", "overdue_report": "Muddati o‘tgan vazifalar",
        "upcoming_report": "Yaqinlashayotgan muddatlar", "documents_report": "Hujjatlar reyestri",
        "approvals_report": "Tasdiqlash tarixi", "weekly_report": "Haftalik ish rejalar bo‘yicha hisobot",
        "period": "Hisobot davri", "generated": "Tuzilgan sana", "s1": "1. Umumiy ijro holati",
        "s2": "2. Xodimlar mas’uliyati", "s3": "3. Bajarilgan vazifalar", "s4": "4. Faol vazifalar",
        "s5": "5. Muddati o‘tgan vazifalar", "s6": "6. Tayyorlangan hujjatlar", "s7": "7. Hal etilmagan masalalar",
        "s8": "8. Yaqinlashayotgan muddatlar", "s9": "9. Rahbar izohlari",
        "code": "ID", "task": "Vazifa", "executor": "Ijrochi", "deadline": "Muddat", "completed_at": "Bajarilgan",
        "status": "Holat", "priority": "Muhimlik", "employee": "Xodim", "active": "Faol", "completed": "Bajarilgan",
        "overdue": "Muddati o‘tgan", "high_priority": "Muhim", "in_review": "Tekshiruvda", "title": "Nomi",
        "category": "Turkum", "uploaded_by": "Yuklagan", "date": "Sana", "version": "Versiya",
        "completion_rate": "Ijro darajasi", "on_time_rate": "Muddatida bajarilgan", "due_in_period": "Davrda muddati",
        "completed_in_period": "Davrda bajarilgan", "active_now": "Faol vazifalar", "overdue_now": "Muddati o‘tgan",
        "corrections": "Qayta ishlashga qaytarishlar", "avg_exec": "O‘rtacha ijro vaqti (soat)",
        "avg_wait": "O‘rtacha tasdiq kutish (soat)", "days_overdue": "Kechikish (kun)", "issue": "Masala",
        "reviewer": "Ko‘rib chiqqan", "decision": "Qaror", "comment": "Izoh", "planned": "Rejada",
        "done": "Bajarildi", "unfinished": "Bajarilmagan", "summary": "Xulosa", "plan_state": "Reja holati",
        "registration_number": "Ro‘yxat raqami", "none": "Ma’lumot yo‘q", "chart": "Bajarilgan vazifalar (xodimlar kesimida)",
        "changes_requested": "Qayta ishlashda", "extension_pending": "Muddatni uzaytirish so‘rovi", "on_hold": "To‘xtatilgan",
        "signature": "Imzo",
    },
    "ru": {
        "division_report": "Отчёт о деятельности отдела", "employee_report": "Отчёт о деятельности сотрудника",
        "completed_report": "Выполненные задачи", "overdue_report": "Просроченные задачи",
        "upcoming_report": "Приближающиеся сроки", "documents_report": "Реестр документов",
        "approvals_report": "История утверждений", "weekly_report": "Отчёт по недельным планам",
        "period": "Отчётный период", "generated": "Дата формирования", "s1": "1. Общее состояние исполнения",
        "s2": "2. Ответственность сотрудников", "s3": "3. Выполненные задачи", "s4": "4. Активные задачи",
        "s5": "5. Просроченные задачи", "s6": "6. Подготовленные документы", "s7": "7. Нерешённые вопросы",
        "s8": "8. Ближайшие сроки", "s9": "9. Примечания руководителя",
        "code": "ID", "task": "Задача", "executor": "Исполнитель", "deadline": "Срок", "completed_at": "Выполнено",
        "status": "Статус", "priority": "Приоритет", "employee": "Сотрудник", "active": "Активные", "completed": "Выполнено",
        "overdue": "Просрочено", "high_priority": "Важные", "in_review": "На проверке", "title": "Название",
        "category": "Категория", "uploaded_by": "Загрузил", "date": "Дата", "version": "Версия",
        "completion_rate": "Уровень исполнения", "on_time_rate": "Выполнено в срок", "due_in_period": "Срок в периоде",
        "completed_in_period": "Выполнено в периоде", "active_now": "Активные задачи", "overdue_now": "Просрочено",
        "corrections": "Возвраты на доработку", "avg_exec": "Среднее время исполнения (ч)",
        "avg_wait": "Среднее ожидание утверждения (ч)", "days_overdue": "Просрочка (дн.)", "issue": "Вопрос",
        "reviewer": "Рассмотрел", "decision": "Решение", "comment": "Комментарий", "planned": "В плане",
        "done": "Выполнено", "unfinished": "Не выполнено", "summary": "Итоги", "plan_state": "Статус плана",
        "registration_number": "Рег. номер", "none": "Нет данных", "chart": "Выполненные задачи по сотрудникам",
        "changes_requested": "На доработке", "extension_pending": "Запрос продления срока", "on_hold": "Приостановлено",
        "signature": "Подпись",
    },
    "en": {
        "division_report": "Division activity report", "employee_report": "Employee activity report",
        "completed_report": "Completed tasks", "overdue_report": "Overdue tasks",
        "upcoming_report": "Upcoming deadlines", "documents_report": "Document registry",
        "approvals_report": "Approval history", "weekly_report": "Weekly plans report",
        "period": "Reporting period", "generated": "Generated", "s1": "1. General execution overview",
        "s2": "2. Employee responsibilities", "s3": "3. Completed tasks", "s4": "4. Active tasks",
        "s5": "5. Overdue responsibilities", "s6": "6. Documents prepared", "s7": "7. Unresolved issues",
        "s8": "8. Upcoming deadlines", "s9": "9. Director's notes",
        "code": "ID", "task": "Task", "executor": "Executor", "deadline": "Deadline", "completed_at": "Completed",
        "status": "Status", "priority": "Priority", "employee": "Employee", "active": "Active", "completed": "Completed",
        "overdue": "Overdue", "high_priority": "High priority", "in_review": "In review", "title": "Title",
        "category": "Category", "uploaded_by": "Uploaded by", "date": "Date", "version": "Version",
        "completion_rate": "Completion rate", "on_time_rate": "On-time completion", "due_in_period": "Due in period",
        "completed_in_period": "Completed in period", "active_now": "Active tasks", "overdue_now": "Overdue",
        "corrections": "Correction requests", "avg_exec": "Avg. execution time (h)",
        "avg_wait": "Avg. approval wait (h)", "days_overdue": "Days overdue", "issue": "Issue",
        "reviewer": "Reviewer", "decision": "Decision", "comment": "Comment", "planned": "Planned",
        "done": "Done", "unfinished": "Unfinished", "summary": "Summary", "plan_state": "Plan state",
        "registration_number": "Reg. number", "none": "No data", "chart": "Completed tasks by employee",
        "changes_requested": "Returned for corrections", "extension_pending": "Extension request", "on_hold": "On hold",
        "signature": "Signature",
    },
}

STATUS = {
    "uz": {"draft": "Qoralama", "new": "Yangi", "in_progress": "Bajarilmoqda", "under_review": "Tekshiruvda",
           "changes_requested": "Qayta ishlashga yuborilgan", "awaiting_approval": "Tasdiq kutilmoqda",
           "on_hold": "To‘xtatilgan", "completed": "Bajarilgan", "cancelled": "Bekor qilingan"},
    "ru": {"draft": "Черновик", "new": "Новая", "in_progress": "В работе", "under_review": "На проверке",
           "changes_requested": "На доработке", "awaiting_approval": "Ожидает утверждения",
           "on_hold": "Приостановлена", "completed": "Выполнена", "cancelled": "Отменена"},
    "en": {"draft": "Draft", "new": "New", "in_progress": "In progress", "under_review": "Under review",
           "changes_requested": "Changes requested", "awaiting_approval": "Awaiting approval",
           "on_hold": "On hold", "completed": "Completed", "cancelled": "Cancelled"},
}
PRIORITY = {
    "uz": {"urgent": "Tezkor", "high": "Muhim", "normal": "Oddiy", "low": "Past"},
    "ru": {"urgent": "Срочно", "high": "Высокий", "normal": "Обычный", "low": "Низкий"},
    "en": {"urgent": "Urgent", "high": "High", "normal": "Normal", "low": "Low"},
}
REPORT_TYPES = ["division", "employee", "completed", "overdue", "upcoming", "documents", "approvals", "weekly"]


def fmt_dt(dt, with_time=False):
    if not dt:
        return "—"
    local = timezone.localtime(dt)
    return local.strftime("%d.%m.%Y %H:%M" if with_time else "%d.%m.%Y")


def fmt_d(d):
    return d.strftime("%d.%m.%Y") if d else "—"


def _task_rows(tasks, lang, cols):
    rows = []
    now = timezone.now()
    for t in tasks:
        row = []
        for c in cols:
            if c == "code":
                row.append(t.code)
            elif c == "task":
                row.append(t.title)
            elif c == "executor":
                row.append(t.primary_executor.full_name if t.primary_executor else "—")
            elif c == "deadline":
                row.append(fmt_dt(t.due_at))
            elif c == "completed_at":
                row.append(fmt_dt(t.completed_at))
            elif c == "status":
                row.append(STATUS[lang].get(t.status, t.status))
            elif c == "priority":
                row.append(PRIORITY[lang].get(t.priority, t.priority))
            elif c == "days_overdue":
                row.append((now - t.due_at).days if t.due_at else "")
        rows.append(row)
    return rows


def _table(lang, cols, rows):
    return {"columns": [L[lang][c] for c in cols], "rows": rows}


def build_report(user, report_type, start, end, lang="uz", employee=None, notes=""):
    lang = lang if lang in L else "uz"
    tr = L[lang]
    division = DivisionSettings.load()
    start_dt, end_dt = day_bounds(start, end)
    now = timezone.now()
    tasks = base_tasks(user, employee).select_related("primary_executor")
    title_key = {"division": "division_report", "employee": "employee_report"}.get(report_type, f"{report_type}_report")
    report = {
        "organization": division.organization_name,
        "division": division.division_name,
        "header": division.report_header,
        "footer": division.report_footer,
        "signatures": division.report_signature_lines or [],
        "logo": division.logo,
        "title": tr[title_key] + (f" — {employee.full_name}" if employee else ""),
        "period": f"{tr['period']}: {fmt_d(start)} — {fmt_d(end)}",
        "generated": f"{tr['generated']}: {fmt_dt(now, True)}",
        "signature_label": tr["signature"],
        "sections": [],
    }
    S = report["sections"]
    completed = tasks.filter(status=Status.COMPLETED, completed_at__range=(start_dt, end_dt)).order_by("completed_at")
    active = tasks.filter(status__in=ACTIVE_STATUSES, is_archived=False).order_by("due_at")
    overdue = tasks.filter(overdue_q(now)).order_by("due_at")
    upcoming = tasks.filter(status__in=ACTIVE_STATUSES, due_at__gte=now, due_at__lte=now + timedelta(days=14)).order_by("due_at")

    if report_type in ("division", "employee"):
        a = analytics(user, start, end, employee)
        S.append({
            "heading": tr["s1"],
            "metrics": [
                (tr["completion_rate"], f"{a['completion_rate']}%" if a["completion_rate"] is not None else "—"),
                (tr["on_time_rate"], f"{a['on_time_rate']}%" if a["on_time_rate"] is not None else "—"),
                (tr["due_in_period"], a["due_in_period"]),
                (tr["completed_in_period"], a["completed_in_period"]),
                (tr["active_now"], a["active_now"]),
                (tr["overdue_now"], a["overdue_now"]),
                (tr["corrections"], a["correction_requests"]),
                (tr["avg_exec"], a["avg_execution_hours"] if a["avg_execution_hours"] is not None else "—"),
                (tr["avg_wait"], a["avg_review_wait_hours"] if a["avg_review_wait_hours"] is not None else "—"),
            ],
        })
        wl = workload(user)
        if employee:
            wl = [w for w in wl if w["user"]["id"] == employee.pk]
        completed_by = {p["user"]["id"]: p["completed"] for p in a["per_employee"]}
        S.append({
            "heading": tr["s2"],
            "table": _table(lang, ["employee", "active", "completed", "overdue", "high_priority", "in_review"], [
                [w["user"]["full_name"], w["active"], completed_by.get(w["user"]["id"], 0), w["overdue"],
                 w["high_priority"], w["in_review"]] for w in wl
            ]),
            "chart": {"title": tr["chart"], "labels": [w["user"]["full_name"] for w in wl],
                      "values": [completed_by.get(w["user"]["id"], 0) for w in wl]} if not employee else None,
        })
        cols = ["code", "task", "executor", "deadline", "completed_at"]
        S.append({"heading": tr["s3"], "table": _table(lang, cols, _task_rows(completed, lang, cols))})
        cols = ["code", "task", "executor", "priority", "status", "deadline"]
        S.append({"heading": tr["s4"], "table": _table(lang, cols, _task_rows(active, lang, cols))})
        cols = ["code", "task", "executor", "deadline", "days_overdue"]
        S.append({"heading": tr["s5"], "table": _table(lang, cols, _task_rows(overdue, lang, cols))})
        docs = visible_documents(user).filter(created_at__range=(start_dt, end_dt)).select_related("uploaded_by", "current_version")
        if employee:
            docs = docs.filter(Q(uploaded_by=employee) | Q(responsible=employee))
        S.append({"heading": tr["s6"], "table": _table(lang, ["code", "title", "category", "uploaded_by", "date"], [
            [d.code, d.title, d.get_category_display(), d.uploaded_by.full_name, fmt_dt(d.created_at)] for d in docs
        ])})
        issues = []
        for t in active.filter(status__in=[Status.CHANGES_REQUESTED, Status.ON_HOLD]):
            issues.append([t.code, t.title, t.primary_executor.full_name if t.primary_executor else "—",
                           tr["changes_requested"] if t.status == Status.CHANGES_REQUESTED else tr["on_hold"]])
        for e in DeadlineExtensionRequest.objects.filter(state="pending", task__in=tasks).select_related("task", "requested_by"):
            issues.append([e.task.code, e.task.title, e.requested_by.full_name,
                           f"{tr['extension_pending']}: {fmt_dt(e.proposed_due_at)}"])
        S.append({"heading": tr["s7"], "table": _table(lang, ["code", "task", "executor", "issue"], issues)})
        cols = ["code", "task", "executor", "priority", "deadline"]
        S.append({"heading": tr["s8"], "table": _table(lang, cols, _task_rows(upcoming, lang, cols))})
        S.append({"heading": tr["s9"], "paragraphs": [p for p in (notes or "").split("\n") if p.strip()] or ["—"]})
    elif report_type == "completed":
        cols = ["code", "task", "executor", "deadline", "completed_at"]
        S.append({"heading": tr["completed_report"], "table": _table(lang, cols, _task_rows(completed, lang, cols))})
    elif report_type == "overdue":
        cols = ["code", "task", "executor", "priority", "deadline", "days_overdue"]
        S.append({"heading": tr["overdue_report"], "table": _table(lang, cols, _task_rows(overdue, lang, cols))})
    elif report_type == "upcoming":
        cols = ["code", "task", "executor", "priority", "status", "deadline"]
        S.append({"heading": tr["upcoming_report"], "table": _table(lang, cols, _task_rows(upcoming, lang, cols))})
    elif report_type == "documents":
        docs = visible_documents(user).filter(created_at__range=(start_dt, end_dt)).select_related("uploaded_by", "current_version")
        S.append({"heading": tr["documents_report"], "table": _table(
            lang, ["code", "registration_number", "title", "category", "uploaded_by", "date", "version"], [
                [d.code, d.registration_number or "—", d.title, d.get_category_display(), d.uploaded_by.full_name,
                 fmt_dt(d.created_at), f"V{d.current_version.number}" if d.current_version else "—"] for d in docs
            ])})
    elif report_type == "approvals":
        reviews = Review.objects.filter(submission__task__in=tasks, created_at__range=(start_dt, end_dt)).select_related(
            "submission__task", "reviewer").order_by("created_at")
        S.append({"heading": tr["approvals_report"], "table": _table(
            lang, ["date", "code", "task", "reviewer", "decision", "comment"], [
                [fmt_dt(r.created_at, True), r.submission.task.code, r.submission.task.title, r.reviewer.full_name,
                 r.get_decision_display(), r.comment] for r in reviews
            ])})
    elif report_type == "weekly":
        from apps.planning.models import WeeklyPlan
        from apps.planning.views import item_data

        week = start - timedelta(days=start.weekday())
        plans = WeeklyPlan.objects.filter(week_start=week).select_related("user").prefetch_related("items__task")
        if employee:
            plans = plans.filter(user=employee)
        rows = []
        for p in plans:
            items = [item_data(i) for i in p.items.all()]
            done = [i for i in items if i["effective_state"] == "done"]
            unfinished = [i for i in items if i["effective_state"] in ("planned", "not_done")]
            rows.append([p.user.full_name, p.get_state_display(), len(items), len(done),
                         "; ".join(f"{i['title']}{(' — ' + i['explanation']) if i['explanation'] else ''}" for i in unfinished) or "—",
                         p.summary or "—"])
        report["period"] = f"{tr['period']}: {fmt_d(week)} — {fmt_d(week + timedelta(days=6))}"
        S.append({"heading": tr["weekly_report"], "table": _table(
            lang, ["employee", "plan_state", "planned", "done", "unfinished", "summary"], rows)})
        cols = ["code", "task", "executor", "completed_at"]
        ws, we = day_bounds(week, week + timedelta(days=6))
        S.append({"heading": tr["s3"], "table": _table(lang, cols, _task_rows(
            tasks.filter(status=Status.COMPLETED, completed_at__range=(ws, we)), lang, cols))})
    for s in S:
        if s.get("table") is not None and not s["table"]["rows"]:
            s["empty"] = tr["none"]
    return report
