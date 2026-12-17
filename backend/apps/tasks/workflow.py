"""Explicit task workflow actions. Status is never changed through generic updates.

Each action:
  * locks the task row (select_for_update) and checks the status the client expected,
    so double clicks / two reviewers cannot record duplicate decisions (HTTP 409);
  * checks the caller's task-specific role;
  * records StatusChange, ActivityEvent, AuditEvent and notifications.
"""
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.audit import activity, audit
from apps.core.exceptions import Conflict, WorkflowError
from apps.core.notify import notify

from .access import TaskRoles, require
from .models import (
    DeadlineChange,
    DeadlineExtensionRequest,
    Review,
    StatusChange,
    Status,
    Submission,
    Task,
)


def _lock(task_id, expected_status=None):
    task = Task.objects.select_for_update(of=("self",)).select_related(
        "created_by", "primary_executor", "supervisor", "approver", "assigned_by"
    ).get(pk=task_id)
    if expected_status and task.status != expected_status:
        raise Conflict()
    return task


def _set_status(task, new_status, actor, note="", request=None):
    old = task.status
    task.status = new_status
    now = timezone.now()
    if new_status == Status.IN_PROGRESS and not task.started_at:
        task.started_at = now
    if new_status == Status.COMPLETED:
        task.completed_at = now
    if new_status == Status.CANCELLED:
        task.cancelled_at = now
    task.save()
    StatusChange.objects.create(task=task, from_status=old, to_status=new_status, actor=actor, note=note)
    audit(request or actor, "task.status", task, {"from": old, "to": new_status, "note": note[:500]})


def executors(task):
    users = [task.primary_executor] if task.primary_executor else []
    users += [p.user for p in task.participants.select_related("user").filter(role="executor")]
    return users


def _pending_submission(task):
    sub = task.submissions.filter(decision__in=[Submission.Decision.PENDING, "supervisor_accepted"]).first()
    if not sub:
        raise WorkflowError("No pending submission")
    return sub


def _require_reason(reason):
    if not reason or not reason.strip():
        raise ValidationError({"reason": "A reason or comment is required."})


@transaction.atomic
def publish(task, actor, request=None, expected_status=None):
    task = _lock(task.pk, expected_status or Status.DRAFT)
    require("publish" in TaskRoles(actor, task).actions())
    _set_status(task, Status.NEW, actor, request=request)
    activity(actor, "published", task=task)
    notify(executors(task) + [task.supervisor], "task_assigned", actor=actor, task=task)
    return task


@transaction.atomic
def start(task, actor, request=None, expected_status=None):
    task = _lock(task.pk, expected_status)
    require("start" in TaskRoles(actor, task).actions())
    was = task.status
    _set_status(task, Status.IN_PROGRESS, actor, request=request)
    activity(actor, "resumed" if was == Status.ON_HOLD else "started", task=task)
    return task


@transaction.atomic
def submit(task, actor, note="", version_ids=None, request=None, expected_status=None):
    from apps.documents.models import DocumentVersion

    task = _lock(task.pk, expected_status)
    require("submit" in TaskRoles(actor, task).actions())
    # Default: the current version of every result document linked to the task.
    if version_ids is None:
        versions = DocumentVersion.objects.filter(
            document__task_links__task=task,
            document__task_links__kind="result",
            pk=F("document__current_version_id"),
        ).distinct()
    else:
        versions = DocumentVersion.objects.filter(pk__in=version_ids, document__task_links__task=task).distinct()
    number = (task.submissions.order_by("-number").values_list("number", flat=True).first() or 0) + 1
    sub = Submission.objects.create(task=task, number=number, submitted_by=actor, note=note)
    sub.document_versions.set(list(versions))
    task.submitted_at = timezone.now()
    if task.supervisor_id:
        target, kind, recipients = Status.UNDER_REVIEW, "review_requested", [task.supervisor]
    elif task.requires_approval:
        target, kind, recipients = Status.AWAITING_APPROVAL, "approval_requested", [task.approver]
    else:
        target, kind, recipients = Status.COMPLETED, "result_submitted", [task.created_by, task.assigned_by]
        sub.decision = Submission.Decision.APPROVED
        sub.save(update_fields=["decision"])
        task.progress = 100
    _set_status(task, target, actor, note=note, request=request)
    activity(actor, "submitted", task=task, submission=number, documents=[v.pk for v in versions])
    notify(recipients, kind, actor=actor, task=task)
    return task


@transaction.atomic
def supervisor_accept(task, actor, comment="", request=None, expected_status=None):
    task = _lock(task.pk, expected_status or Status.UNDER_REVIEW)
    roles = TaskRoles(actor, task)
    require("supervisor_accept" in roles.actions())
    sub = _pending_submission(task)
    Review.objects.create(
        submission=sub, stage=Review.Stage.SUPERVISOR, reviewer=actor, decision="supervisor_accepted", comment=comment
    )
    if task.requires_approval and task.approver_id:
        sub.decision = Submission.Decision.ACCEPTED_BY_SUPERVISOR
        sub.save(update_fields=["decision"])
        _set_status(task, Status.AWAITING_APPROVAL, actor, note=comment, request=request)
        activity(actor, "supervisor_accepted", task=task, submission=sub.number, comment=comment)
        notify([task.approver], "approval_requested", actor=actor, task=task)
        notify([task.primary_executor], "task_updated", actor=actor, task=task)
    else:
        sub.decision = Submission.Decision.APPROVED
        sub.save(update_fields=["decision"])
        task.progress = 100
        _set_status(task, Status.COMPLETED, actor, note=comment, request=request)
        activity(actor, "approved", task=task, submission=sub.number, comment=comment)
        notify(executors(task), "result_approved", actor=actor, task=task)
    return task


@transaction.atomic
def approve(task, actor, comment="", request=None, expected_status=None):
    task = _lock(task.pk, expected_status or Status.AWAITING_APPROVAL)
    require("approve" in TaskRoles(actor, task).actions())
    sub = _pending_submission(task)
    Review.objects.create(
        submission=sub, stage=Review.Stage.APPROVAL, reviewer=actor, decision="approved", comment=comment
    )
    sub.decision = Submission.Decision.APPROVED
    sub.save(update_fields=["decision"])
    # Mark exactly the submitted document versions as approved.
    now = timezone.now()
    sub.document_versions.filter(approval_status__in=["none", "pending"]).update(
        approval_status="approved", approved_by=actor, approved_at=now
    )
    task.progress = 100
    _set_status(task, Status.COMPLETED, actor, note=comment, request=request)
    activity(
        actor,
        "approved",
        task=task,
        submission=sub.number,
        documents=list(sub.document_versions.values_list("pk", flat=True)),
        comment=comment,
    )
    audit(request or actor, "task.approve", task, {"submission": sub.number})
    notify(executors(task) + [task.supervisor], "result_approved", actor=actor, task=task)
    return task


@transaction.atomic
def request_changes(task, actor, reason, request=None, expected_status=None, reject=False):
    _require_reason(reason)
    task = _lock(task.pk, expected_status)
    roles = TaskRoles(actor, task)
    require(("reject" if reject else "request_changes") in roles.actions())
    sub = _pending_submission(task)
    stage = Review.Stage.SUPERVISOR if task.status == Status.UNDER_REVIEW else Review.Stage.APPROVAL
    decision = Submission.Decision.REJECTED if reject else Submission.Decision.CHANGES_REQUESTED
    Review.objects.create(submission=sub, stage=stage, reviewer=actor, decision=decision, comment=reason)
    sub.decision = decision
    sub.save(update_fields=["decision"])
    target = Status.IN_PROGRESS if reject else Status.CHANGES_REQUESTED
    _set_status(task, target, actor, note=reason, request=request)
    activity(actor, "rejected" if reject else "changes_requested", task=task, submission=sub.number, reason=reason)
    notify(executors(task), "result_rejected" if reject else "changes_requested", actor=actor, task=task, reason=reason)
    return task


@transaction.atomic
def hold(task, actor, reason="", request=None, expected_status=None):
    task = _lock(task.pk, expected_status)
    require("hold" in TaskRoles(actor, task).actions())
    _set_status(task, Status.ON_HOLD, actor, note=reason, request=request)
    activity(actor, "put_on_hold", task=task, reason=reason)
    notify(executors(task), "task_updated", actor=actor, task=task)
    return task


@transaction.atomic
def cancel(task, actor, reason, request=None, expected_status=None):
    _require_reason(reason)
    task = _lock(task.pk, expected_status)
    require("cancel" in TaskRoles(actor, task).actions())
    task.cancellation_reason = reason
    task.submissions.filter(decision=Submission.Decision.PENDING).update(decision=Submission.Decision.WITHDRAWN)
    task.extension_requests.filter(state="pending").update(state="withdrawn")
    _set_status(task, Status.CANCELLED, actor, note=reason, request=request)
    activity(actor, "cancelled", task=task, reason=reason)
    notify(executors(task) + [task.supervisor], "task_updated", actor=actor, task=task)
    return task


@transaction.atomic
def reopen(task, actor, reason="", request=None, expected_status=None):
    task = _lock(task.pk, expected_status)
    require("reopen" in TaskRoles(actor, task).actions())
    task.completed_at = None
    task.cancelled_at = None
    task.cancellation_reason = ""
    _set_status(task, Status.IN_PROGRESS, actor, note=reason, request=request)
    activity(actor, "reopened", task=task, reason=reason)
    notify(executors(task), "task_updated", actor=actor, task=task)
    return task


def change_deadline(task, actor, new_due_at, reason="", extension_request=None, request=None):
    """Record a deadline change. The original deadline is never overwritten."""
    if task.due_at == new_due_at:
        return
    DeadlineChange.objects.create(
        task=task,
        old_due_at=task.due_at,
        new_due_at=new_due_at,
        actor=actor,
        reason=reason,
        extension_request=extension_request,
    )
    audit(request or actor, "task.deadline", task, {"from": str(task.due_at), "to": str(new_due_at), "reason": reason})
    activity(actor, "deadline_changed", task=task, old=str(task.due_at) if task.due_at else None, new=str(new_due_at))
    if task.original_due_at is None:
        task.original_due_at = new_due_at
    task.due_at = new_due_at


@transaction.atomic
def request_extension(task, actor, proposed_due_at, reason, version_id=None, request=None):
    _require_reason(reason)
    task = _lock(task.pk)
    require("request_extension" in TaskRoles(actor, task).actions())
    if proposed_due_at <= task.due_at:
        raise ValidationError({"proposed_due_at": "The proposed deadline must be later than the current one."})
    if task.extension_requests.filter(state="pending").exists():
        raise Conflict("An extension request is already pending for this task.")
    ext = DeadlineExtensionRequest.objects.create(
        task=task,
        requested_by=actor,
        current_due_at=task.due_at,
        proposed_due_at=proposed_due_at,
        reason=reason,
        document_version_id=version_id,
    )
    activity(actor, "extension_requested", task=task, proposed=str(proposed_due_at), reason=reason)
    audit(request or actor, "task.extension_request", task, {"proposed": str(proposed_due_at)})
    notify([task.approver or task.created_by], "extension_requested", actor=actor, task=task)
    return ext


def can_decide_extension(user, task):
    return user.is_director or task.approver_id == user.pk or (
        task.created_by_id == user.pk and task.created_by_id != task.primary_executor_id
    )


@transaction.atomic
def decide_extension(ext_id, actor, approve_it, note="", request=None):
    ext = DeadlineExtensionRequest.objects.select_for_update(of=("self",)).select_related("task").get(pk=ext_id)
    if ext.state != DeadlineExtensionRequest.State.PENDING:
        raise Conflict()
    task = _lock(ext.task_id)
    require(can_decide_extension(actor, task))
    if not approve_it:
        _require_reason(note)
    ext.state = "approved" if approve_it else "rejected"
    ext.decided_by = actor
    ext.decided_at = timezone.now()
    ext.decision_note = note
    ext.save()
    if approve_it:
        change_deadline(task, actor, ext.proposed_due_at, reason=ext.reason, extension_request=ext, request=request)
        task.save()
    activity(actor, "extension_approved" if approve_it else "extension_rejected", task=task, note=note)
    audit(request or actor, "task.extension_decision", task, {"approved": approve_it, "note": note[:300]})
    notify([ext.requested_by], "extension_approved" if approve_it else "extension_rejected", actor=actor, task=task)
    return ext
