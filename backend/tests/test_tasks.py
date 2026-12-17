from datetime import timedelta

import pytest
from django.utils import timezone

from apps.core.models import AuditEvent, Notification
from apps.documents.models import DocumentVersion
from apps.tasks.models import DeadlineChange, Review, Submission, Task

from .conftest import upload_file

pytestmark = pytest.mark.django_db


def create(api, user, **data):
    r = api(user).post("/api/v1/tasks/", data, format="json")
    assert r.status_code == 201, r.content
    return r.json()


def test_quick_create_defaults(team, api, due_tomorrow):
    director, emps = team
    t = create(api, director, title="Prepare report", primary_executor=emps[0].pk, due_at=due_tomorrow.isoformat(),
               priority="high")
    assert t["code"].startswith(f"TRK-{timezone.localdate().year}-")
    assert t["status"] == "new"
    assert t["approver"]["id"] == director.pk  # director is the default final approver
    assert t["assigned_by"]["id"] == director.pk
    assert Notification.objects.filter(recipient=emps[0], kind="task_assigned").exists()
    assert AuditEvent.objects.filter(action="task.create", resource_id=str(t["id"])).exists()


def test_identifiers_are_sequential_and_unique(team, api):
    director, emps = team
    codes = [create(api, director, title=f"T{i}", primary_executor=emps[0].pk)["code"] for i in range(3)]
    nums = [int(c.rsplit("-", 1)[1]) for c in codes]
    assert nums == sorted(nums) and len(set(codes)) == 3


def test_full_workflow_with_supervisor_and_correction(team, api, due_tomorrow):
    director, emps = team
    e1, e2 = emps[0], emps[1]
    t = create(api, director, title="Quarterly analysis", primary_executor=e1.pk, supervisor=e2.pk,
               due_at=due_tomorrow.isoformat(), checklist=["Collect", "Analyse"])
    code = t["code"]
    c1, c2, cd = api(e1), api(e2), api(director)

    # supervisor cannot start; executor can
    assert "start" not in c2.get(f"/api/v1/tasks/{code}/").json()["can"]["actions"]
    assert c1.post(f"/api/v1/tasks/{code}/start/").status_code == 200
    for item in c1.get(f"/api/v1/tasks/{code}/").json()["checklist"]:
        r = c1.patch(f"/api/v1/checklist-items/{item['id']}/", {"is_done": True}, format="json")
        assert r.status_code == 200 and r.json()["done_by"]["id"] == e1.pk

    # result V1
    r = c1.post("/api/v1/documents/", {"file": upload_file("report.pdf"), "task": code, "kind": "result",
                                       "title": "Report"}, format="multipart")
    assert r.status_code == 201, r.content
    doc_code = r.json()["code"]
    v1 = r.json()["current_version"]["id"]
    r = c1.post(f"/api/v1/tasks/{code}/submit/", {"note": "Done", "expected_status": "in_progress"}, format="json")
    assert r.json()["status"] == "under_review"
    assert Notification.objects.filter(recipient=e2, kind="review_requested").exists()

    # director cannot approve before supervisor stage completes via the approve endpoint
    assert cd.post(f"/api/v1/tasks/{code}/approve/").status_code in (403, 409)

    # supervisor requests changes — reason required
    assert c2.post(f"/api/v1/tasks/{code}/review/", {"decision": "changes", "comment": ""}, format="json").status_code == 400
    r = c2.post(f"/api/v1/tasks/{code}/review/", {"decision": "changes", "comment": "Fix table 2"}, format="json")
    assert r.json()["status"] == "changes_requested"
    assert Notification.objects.filter(recipient=e1, kind="changes_requested").exists()

    # V2 upload preserves V1
    r = c1.post(f"/api/v1/documents/{doc_code}/versions/", {"file": upload_file("report_v2.pdf"),
                                                           "change_note": "Fixed"}, format="multipart")
    assert r.status_code == 201 and r.json()["number"] == 2
    v2 = r.json()["id"]
    assert DocumentVersion.objects.filter(document__code=doc_code).count() == 2

    r = c1.post(f"/api/v1/tasks/{code}/submit/", {"note": "Corrected"}, format="json")
    assert r.json()["status"] == "under_review"
    r = c2.post(f"/api/v1/tasks/{code}/review/", {"decision": "accept", "comment": "OK"}, format="json")
    assert r.json()["status"] == "awaiting_approval"
    # duplicate decision is rejected
    r = c2.post(f"/api/v1/tasks/{code}/review/", {"decision": "accept", "expected_status": "under_review"}, format="json")
    assert r.status_code in (403, 409)

    r = cd.post(f"/api/v1/tasks/{code}/approve/", {"comment": "Approved", "expected_status": "awaiting_approval"},
                format="json")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "completed" and data["completed_at"]
    # second approval click -> conflict, not a duplicate decision
    assert cd.post(f"/api/v1/tasks/{code}/approve/", {"expected_status": "awaiting_approval"},
                   format="json").status_code == 409

    task = Task.objects.get(code=code)
    subs = list(Submission.objects.filter(task=task).order_by("number"))
    assert [s.decision for s in subs] == ["changes_requested", "approved"]
    # approval references exactly the approved version (V2), V1 stays in the first submission
    assert list(subs[1].document_versions.values_list("pk", flat=True)) == [v2]
    assert list(subs[0].document_versions.values_list("pk", flat=True)) == [v1]
    assert DocumentVersion.objects.get(pk=v2).approval_status == "approved"
    assert DocumentVersion.objects.get(pk=v1).approval_status == "none"
    assert Review.objects.filter(submission__task=task).count() == 3
    verbs = list(task.activity.values_list("verb", flat=True))
    for v in ("created", "started", "submitted", "changes_requested", "supervisor_accepted", "approved"):
        assert v in verbs
    assert AuditEvent.objects.filter(action="task.approve", resource_id=str(task.pk)).exists()


def test_no_supervisor_goes_straight_to_director(team, api):
    director, emps = team
    t = create(api, director, title="Simple", primary_executor=emps[0].pk)
    c = api(emps[0])
    c.post(f"/api/v1/tasks/{t['code']}/start/")
    assert c.post(f"/api/v1/tasks/{t['code']}/submit/").json()["status"] == "awaiting_approval"
    assert api(director).post(f"/api/v1/tasks/{t['code']}/approve/").json()["status"] == "completed"


def test_simplified_completion_without_approval(team, api):
    _, emps = team
    t = create(api, emps[0], title="My personal note task")
    assert t["requires_approval"] is False
    c = api(emps[0])
    c.post(f"/api/v1/tasks/{t['code']}/start/")
    assert c.post(f"/api/v1/tasks/{t['code']}/submit/").json()["status"] == "completed"


def test_progress_100_does_not_complete(team, api):
    director, emps = team
    t = create(api, director, title="Progress", primary_executor=emps[0].pk)
    c = api(emps[0])
    c.post(f"/api/v1/tasks/{t['code']}/start/")
    r = c.patch(f"/api/v1/tasks/{t['code']}/", {"progress": 100}, format="json")
    assert r.json()["progress"] == 100 and r.json()["status"] == "in_progress"


def test_status_cannot_be_set_directly(team, api):
    director, emps = team
    t = create(api, director, title="Direct", primary_executor=emps[0].pk)
    api(director).patch(f"/api/v1/tasks/{t['code']}/", {"status": "completed"}, format="json")
    assert Task.objects.get(code=t["code"]).status == "new"


def test_executor_cannot_change_deadline_or_assignee(team, api, due_tomorrow):
    director, emps = team
    t = create(api, director, title="Guarded", primary_executor=emps[0].pk, due_at=due_tomorrow.isoformat())
    c = api(emps[0])
    assert c.patch(f"/api/v1/tasks/{t['code']}/", {"due_at": (due_tomorrow + timedelta(days=9)).isoformat()},
                   format="json").status_code == 403
    assert c.patch(f"/api/v1/tasks/{t['code']}/", {"primary_executor": emps[1].pk}, format="json").status_code == 403


def test_deadline_extension_preserves_history(team, api, due_tomorrow):
    director, emps = team
    t = create(api, director, title="Extend me", primary_executor=emps[0].pk, due_at=due_tomorrow.isoformat())
    code = t["code"]
    c = api(emps[0])
    c.post(f"/api/v1/tasks/{code}/start/")
    proposed = due_tomorrow + timedelta(days=5)
    r = c.post(f"/api/v1/tasks/{code}/deadline-extensions/", {"proposed_due_at": proposed.isoformat(), "reason": ""},
               format="json")
    assert r.status_code == 400
    r = c.post(f"/api/v1/tasks/{code}/deadline-extensions/", {"proposed_due_at": proposed.isoformat(),
                                                             "reason": "Waiting for data"}, format="json")
    assert r.status_code == 201
    ext_id = r.json()["id"]
    # a second pending request is rejected
    assert c.post(f"/api/v1/tasks/{code}/deadline-extensions/", {"proposed_due_at": proposed.isoformat(),
                                                                "reason": "again"}, format="json").status_code == 409
    # employee cannot decide
    assert c.post(f"/api/v1/deadline-extensions/{ext_id}/decide/", {"decision": "approve"}, format="json").status_code == 403
    r = api(director).post(f"/api/v1/deadline-extensions/{ext_id}/decide/", {"decision": "approve"}, format="json")
    assert r.status_code == 200
    task = Task.objects.get(code=code)
    assert task.due_at == proposed
    assert task.original_due_at == due_tomorrow  # original never overwritten
    assert DeadlineChange.objects.filter(task=task, extension_request_id=ext_id).exists()
    assert api(director).post(f"/api/v1/deadline-extensions/{ext_id}/decide/", {"decision": "approve"},
                              format="json").status_code == 409


def test_overdue_is_a_flag_not_a_status(team, api):
    director, emps = team
    past = (timezone.now() - timedelta(days=2)).isoformat()
    t = create(api, director, title="Late", primary_executor=emps[0].pk, due_at=past)
    create(api, director, title="Done late", primary_executor=emps[0].pk, due_at=past)
    data = api(director).get(f"/api/v1/tasks/{t['code']}/").json()
    assert data["is_overdue"] is True and data["status"] == "new"
    r = api(director).get("/api/v1/tasks/?overdue=1").json()
    assert r["count"] == 2
    # completing removes the flag
    done = Task.objects.get(title="Done late")
    Task.objects.filter(pk=done.pk).update(status="completed", completed_at=timezone.now())
    assert api(director).get("/api/v1/tasks/?overdue=1").json()["count"] == 1
    dash = api(director).get("/api/v1/dashboard/").json()
    counts = dash["counts"]
    assert counts["overdue"] == 1
    # status distribution is exclusive and sums to the total; overdue is not added on top
    assert sum(counts["by_status"].values()) == counts["total"] == 2


def test_multiple_executors_and_checklist_attribution(team, api):
    director, emps = team
    t = create(api, director, title="Team task", primary_executor=emps[0].pk, additional_executors=[emps[1].pk],
               checklist=["A"])
    c2 = api(emps[1])
    detail = c2.get(f"/api/v1/tasks/{t['code']}/").json()
    assert detail["can"]["is_executor"] is True
    assert "submit" not in detail["can"]["actions"]  # only the primary executor submits
    item = detail["checklist"][0]
    c2.post(f"/api/v1/tasks/{t['code']}/start/")
    r = c2.patch(f"/api/v1/checklist-items/{item['id']}/", {"is_done": True}, format="json")
    assert r.json()["done_by"]["id"] == emps[1].pk


def test_comments_mentions_and_edit_history(team, api):
    director, emps = team
    t = create(api, director, title="Discuss", primary_executor=emps[0].pk)
    c = api(emps[0])
    body = f'<p>Hi <span data-type="mention" data-id="{emps[2].pk}">@E3</span><script>alert(1)</script></p>'
    r = c.post(f"/api/v1/tasks/{t['code']}/comments/", {"body": body}, format="json")
    assert r.status_code == 201
    assert "<script>" not in r.json()["body"]
    assert Notification.objects.filter(recipient=emps[2], kind="mentioned").exists()
    cid = r.json()["id"]
    r = c.patch(f"/api/v1/comments/{cid}/", {"body": "<p>Edited</p>"}, format="json")
    assert r.json()["revision_count"] == 1
    assert api(emps[1]).patch(f"/api/v1/comments/{cid}/", {"body": "<p>x</p>"}, format="json").status_code == 403
    r = api(emps[1]).post(f"/api/v1/tasks/{t['code']}/comments/", {"parent": cid, "body": "<p>reply</p>"}, format="json")
    assert r.status_code == 201 and r.json()["parent"] == cid


def test_history_records_are_immutable(team, api):
    from django.core.exceptions import PermissionDenied

    from apps.core.models import ActivityEvent

    director, emps = team
    create(api, director, title="Immutable", primary_executor=emps[0].pk)
    ev = ActivityEvent.objects.first()
    ev.verb = "tampered"
    with pytest.raises(PermissionDenied):
        ev.save()
    with pytest.raises(PermissionDenied):
        ev.delete()
    a = AuditEvent.objects.first()
    with pytest.raises(PermissionDenied):
        a.delete()


def test_bulk_and_export(team, api):
    director, emps = team
    ids = [create(api, director, title=f"B{i}", primary_executor=emps[0].pk)["id"] for i in range(3)]
    r = api(director).post("/api/v1/tasks/bulk/", {"ids": ids, "action": "priority", "value": "urgent"}, format="json")
    assert r.json()["updated"] == 3
    assert Task.objects.filter(priority="urgent").count() == 3
    # employees cannot bulk-change tasks they don't manage
    r = api(emps[0]).post("/api/v1/tasks/bulk/", {"ids": ids, "action": "priority", "value": "low"}, format="json")
    assert r.json()["updated"] == 0
    r = api(director).get("/api/v1/tasks/export/")
    assert r.status_code == 200 and r["Content-Type"].startswith("application/vnd.openxml")


def test_kanban_like_invalid_transition_rejected(team, api):
    director, emps = team
    t = create(api, director, title="Board", primary_executor=emps[0].pk)
    # cannot approve a task that was never submitted (e.g. drag from New to Completed)
    r = api(director).post(f"/api/v1/tasks/{t['code']}/approve/")
    assert r.status_code in (403, 409)
    assert Task.objects.get(code=t["code"]).status == "new"
