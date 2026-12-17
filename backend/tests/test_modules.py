"""Documents, weekly planning, reports, search, scheduler and dashboard accuracy."""
from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.core.models import AuditEvent, Notification
from apps.documents.models import DownloadEvent
from apps.tasks.models import RecurringTemplate, ReminderLog, Task

from .conftest import upload_file

pytestmark = pytest.mark.django_db


def create(api, user, **data):
    r = api(user).post("/api/v1/tasks/", data, format="json")
    assert r.status_code == 201, r.content
    return r.json()


def upload(api, user, name="doc.pdf", content=b"%PDF-1.4 hello", **extra):
    return api(user).post("/api/v1/documents/", {"file": upload_file(name, content), **extra}, format="multipart")


# ------------------------------------------------------------------ documents
def test_document_upload_versioning_and_checksum(team, api):
    director, emps = team
    r = upload(api, emps[0], title="Financial report")
    assert r.status_code == 201, r.content
    doc = r.json()
    assert doc["code"].startswith("DOC-") and doc["current_version"]["number"] == 1
    sha1 = doc["current_version"]["sha256"]

    r = api(emps[0]).post(f"/api/v1/documents/{doc['code']}/versions/",
                          {"file": upload_file("doc.pdf", b"%PDF-1.4 corrected"), "change_note": "Corrected"},
                          format="multipart")
    assert r.status_code == 201, r.content
    assert r.json()["number"] == 2 and r.json()["sha256"] != sha1

    detail = api(emps[0]).get(f"/api/v1/documents/{doc['code']}/").json()
    assert [v["number"] for v in detail["versions"]] == [2, 1]  # newest first; previous version preserved
    assert detail["current_version"]["number"] == 2
    # the old version stays downloadable
    v1 = detail["versions"][1]["id"]
    resp = api(emps[0]).get(f"/api/v1/document-versions/{v1}/download/")
    assert resp.status_code == 200
    assert b"".join(resp.streaming_content) == b"%PDF-1.4 hello"
    assert resp["Cache-Control"] == "private, no-store"
    assert DownloadEvent.objects.filter(version_id=v1, user=emps[0]).exists()
    assert AuditEvent.objects.filter(action="document.download").exists()


def test_disallowed_file_type_rejected(team, api):
    _, emps = team
    r = upload(api, emps[0], name="virus.exe", content=b"MZ\x90\x00")
    assert r.status_code == 400


def test_restricted_document_is_private(team, api):
    director, emps = team
    doc = upload(api, director, title="Confidential", visibility="restricted").json()
    vid = doc["current_version"]["id"]
    # unauthorized employee: not listed, not readable, not downloadable, not searchable
    assert api(emps[1]).get(f"/api/v1/documents/{doc['code']}/").status_code == 404
    assert api(emps[1]).get(f"/api/v1/document-versions/{vid}/download/").status_code == 404
    codes = [d["code"] for d in api(emps[1]).get("/api/v1/documents/").json()["results"]]
    assert doc["code"] not in codes
    assert api(emps[1]).get("/api/v1/search/", {"q": "Confidential"}).json()["documents"] == []
    # explicit grant opens it
    r = api(director).post(f"/api/v1/documents/{doc['code']}/permissions/",
                           {"permissions": [{"user": emps[1].pk, "level": "viewer"}]}, format="json")
    assert r.status_code == 200
    assert api(emps[1]).get(f"/api/v1/documents/{doc['code']}/").status_code == 200
    # a viewer cannot upload a new version
    r = api(emps[1]).post(f"/api/v1/documents/{doc['code']}/versions/", {"file": upload_file()}, format="multipart")
    assert r.status_code == 403


def test_task_documents_follow_task_access(team, api, due_tomorrow):
    director, emps = team
    t = create(api, director, title="Secret task", primary_executor=emps[0].pk, visibility="participants",
               due_at=due_tomorrow.isoformat())
    r = upload(api, director, task=t["code"], kind="supporting")
    assert r.status_code == 201
    code = r.json()["code"]
    assert api(emps[0]).get(f"/api/v1/documents/{code}/").status_code == 200
    assert api(emps[3]).get(f"/api/v1/documents/{code}/").status_code == 404
    assert api(emps[3]).get(f"/api/v1/tasks/{t['code']}/").status_code == 404
    # a non-participant cannot attach results either
    assert upload(api, emps[3], task=t["code"], kind="result").status_code == 404


def test_document_approval_cannot_be_decided_twice(team, api):
    director, emps = team
    doc = upload(api, emps[0]).json()
    assert api(emps[0]).post(f"/api/v1/documents/{doc['code']}/request-approval/").status_code == 200
    vid = doc["current_version"]["id"]
    assert api(emps[0]).post(f"/api/v1/document-versions/{vid}/decide/", {"decision": "approve"}).status_code == 403
    assert api(director).post(f"/api/v1/document-versions/{vid}/decide/", {"decision": "approve"}).status_code == 200
    assert api(director).post(f"/api/v1/document-versions/{vid}/decide/", {"decision": "approve"}).status_code == 409


# ------------------------------------------------------------------ weekly planning
def test_weekly_plan_lifecycle_and_report(team, api, due_tomorrow):
    director, emps = team
    t = create(api, director, title="Planned work", primary_executor=emps[0].pk, due_at=due_tomorrow.isoformat())
    plan = api(emps[0]).get("/api/v1/weekly-plans/").json()
    assert plan["state"] == "draft" and plan["items"] == []

    # submitting an empty plan is refused
    assert api(emps[0]).post(f"/api/v1/weekly-plans/{plan['id']}/submit/").status_code == 400
    r = api(emps[0]).post(f"/api/v1/weekly-plans/{plan['id']}/items/", {"task": t["code"]}, format="json")
    assert r.status_code == 201
    # the same task cannot be added twice, and no task copy is created
    assert api(emps[0]).post(f"/api/v1/weekly-plans/{plan['id']}/items/", {"task": t["code"]}, format="json").status_code == 400
    assert Task.objects.filter(title="Planned work").count() == 1
    api(emps[0]).post(f"/api/v1/weekly-plans/{plan['id']}/items/", {"title": "Proposed idea"}, format="json")

    assert api(emps[0]).post(f"/api/v1/weekly-plans/{plan['id']}/submit/").status_code == 200
    assert Notification.objects.filter(recipient=director, kind="plan_submitted").exists()
    # only the director approves; changes need a note
    assert api(emps[1]).post(f"/api/v1/weekly-plans/{plan['id']}/approve/").status_code in (403, 404)
    assert api(director).post(f"/api/v1/weekly-plans/{plan['id']}/request_changes/", {"note": ""}).status_code == 400
    r = api(director).post(f"/api/v1/weekly-plans/{plan['id']}/approve/", {"note": "OK"}, format="json")
    assert r.status_code == 200 and r.json()["state"] == "approved"

    overview = api(director).get("/api/v1/weekly-plans/", {"all": 1}).json()
    assert len(overview["plans"]) == 7
    assert api(emps[0]).get("/api/v1/weekly-plans/", {"all": 1}).status_code == 403

    # the plan item reflects task completion (linked, not copied)
    task = Task.objects.get(code=t["code"])
    task.status, task.completed_at = "completed", timezone.now()
    task.save()
    plan = api(emps[0]).get("/api/v1/weekly-plans/").json()
    assert plan["progress"] == {"total": 2, "done": 1}

    r = api(director).post("/api/v1/reports/", {"report_type": "weekly", "format": "xlsx"}, format="json")
    assert r.status_code == 201, r.content
    assert api(director).get(f"/api/v1/reports/{r.json()['id']}/download/").status_code == 200


# ------------------------------------------------------------------ reports & dashboard
def test_dashboard_counts_match_database(team, api, due_tomorrow):
    """Regression: grouping over a distinct queryset used to collapse every status to 1."""
    director, emps = team
    for i in range(4):
        create(api, director, title=f"A{i}", primary_executor=emps[i % 2].pk, due_at=due_tomorrow.isoformat())
    past = (timezone.now() - timedelta(days=2)).isoformat()
    create(api, director, title="Late", primary_executor=emps[2].pk, due_at=past)
    counts = api(director).get("/api/v1/dashboard/").json()["counts"]
    assert counts["total"] == 5
    assert counts["by_status"] == {"new": 5}
    assert counts["active"] == 5
    assert counts["overdue"] == 1  # overlapping flag, not a status
    assert sum(counts["by_status"].values()) == counts["total"]


@pytest.mark.parametrize("fmt", ["pdf", "xlsx", "docx", "csv"])
def test_division_report_exports(team, api, due_tomorrow, fmt):
    director, emps = team
    create(api, director, title="Report me", primary_executor=emps[0].pk, due_at=due_tomorrow.isoformat())
    r = api(director).post("/api/v1/reports/", {"report_type": "division", "format": fmt}, format="json")
    assert r.status_code == 201, r.content
    resp = api(director).get(f"/api/v1/reports/{r.json()['id']}/download/")
    assert resp.status_code == 200
    body = b"".join(resp.streaming_content)
    assert len(body) > 100
    if fmt == "csv":
        assert "Report me".encode() in body
    assert AuditEvent.objects.filter(action="report.export").exists()


def test_employee_cannot_export_division_report(team, api):
    _, emps = team
    r = api(emps[0]).post("/api/v1/reports/", {"report_type": "division", "format": "pdf"}, format="json")
    assert r.status_code == 403


def test_search_respects_permissions(team, api):
    director, emps = team
    create(api, director, title="Budget restricted plan", primary_executor=emps[0].pk, visibility="restricted")
    create(api, director, title="Budget shared plan", primary_executor=emps[0].pk)
    titles = [t["title"] for t in api(emps[4]).get("/api/v1/search/", {"q": "Budget"}).json()["tasks"]]
    assert titles == ["Budget shared plan"]
    titles = {t["title"] for t in api(emps[0]).get("/api/v1/search/", {"q": "Budget"}).json()["tasks"]}
    assert titles == {"Budget restricted plan", "Budget shared plan"}


# ------------------------------------------------------------------ scheduler
def test_recurring_generation_has_no_duplicates(team):
    from apps.tasks.scheduler import generate_recurring

    director, emps = team
    tpl = RecurringTemplate.objects.create(
        title="Weekly status", primary_executor=emps[0], approver=director, created_by=director,
        frequency="weekly", interval=1, start_date=date(2026, 1, 5), next_run_date=date(2026, 1, 5),
    )
    first = generate_recurring(today=date(2026, 1, 20))
    assert first == 3  # Jan 5, 12, 19
    assert generate_recurring(today=date(2026, 1, 20)) == 0
    occ = Task.objects.filter(recurring_template=tpl).order_by("occurrence_date")
    assert [t.occurrence_date for t in occ] == [date(2026, 1, 5), date(2026, 1, 12), date(2026, 1, 19)]
    assert len({t.code for t in occ}) == 3  # each occurrence is its own task with its own history

    tpl.is_paused = True
    tpl.save()
    assert generate_recurring(today=date(2026, 2, 20)) == 0


def test_reminders_are_deduplicated_and_follow_deadline(team, api):
    from apps.tasks.scheduler import send_reminders

    director, emps = team
    now = timezone.now()
    t = create(api, director, title="Remind me", primary_executor=emps[0].pk,
               due_at=(now + timedelta(minutes=50)).isoformat())
    assert send_reminders(now) == 1  # the 1-hour reminder
    assert send_reminders(now) == 0  # no duplicate
    assert send_reminders(now + timedelta(minutes=5)) == 0

    # moving the deadline re-arms reminders for the new deadline
    r = api(director).patch(f"/api/v1/tasks/{t['code']}/", {"due_at": (now + timedelta(minutes=40)).isoformat(),
                                                             "deadline_reason": "Moved"}, format="json")
    assert r.status_code == 200
    assert send_reminders(now) == 1

    # overdue: executor and creator are told once
    assert send_reminders(now + timedelta(hours=2)) == 2
    assert send_reminders(now + timedelta(hours=3)) == 0

    # completed tasks get no reminders
    Task.objects.filter(code=t["code"]).update(status="completed", completed_at=now)
    ReminderLog.objects.all().delete()
    assert send_reminders(now + timedelta(hours=4)) == 0
    assert Notification.objects.filter(recipient=emps[0], kind="deadline_soon").count() == 2
