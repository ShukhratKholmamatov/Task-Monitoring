"""Document access rules (enforced for listing, search, detail and every download).

  division    – every active user (commenter)
  tasks       – users who can view at least one linked task (editor if they can edit that task)
  restricted  – only the uploader, the responsible employee and explicitly authorized users
The director, the uploader and the responsible employee are always editors.
An explicit DocumentPermission overrides the defaults ("none" hides the document).
"""
from django.db.models import Q

from apps.tasks.access import TaskRoles, visible_tasks

from .models import Document, DocumentPermission, DocVisibility

RANK = {"none": 0, "viewer": 1, "commenter": 2, "editor": 3}


def visible_documents_q(user):
    if user.is_director:
        return Q()
    granted = DocumentPermission.objects.filter(user=user).exclude(level="none").values("document_id")
    denied = DocumentPermission.objects.filter(user=user, level="none").values("document_id")
    task_ids = visible_tasks(user).values("pk")
    return (
        Q(uploaded_by=user)
        | Q(responsible=user)
        | Q(pk__in=granted)
        | (Q(visibility=DocVisibility.DIVISION) & ~Q(pk__in=denied))
        | (Q(visibility=DocVisibility.TASKS) & Q(task_links__task__in=task_ids) & ~Q(pk__in=denied))
    )


def visible_documents(user, qs=None):
    qs = Document.objects.all() if qs is None else qs
    return qs.filter(visible_documents_q(user)).distinct()


def document_level(user, doc):
    if user.is_director or doc.uploaded_by_id == user.pk or doc.responsible_id == user.pk:
        return "editor"
    explicit = DocumentPermission.objects.filter(document=doc, user=user).values_list("level", flat=True).first()
    if explicit:
        return explicit
    if doc.visibility == DocVisibility.DIVISION:
        return "commenter"
    if doc.visibility == DocVisibility.TASKS:
        best = "none"
        for link in doc.task_links.select_related("task"):
            roles = TaskRoles(user, link.task)
            if not roles.can_view:
                continue
            level = "editor" if roles.can_edit else "viewer"
            if RANK[level] > RANK[best]:
                best = level
        return best
    return "none"


def can_view_document(user, doc):
    return document_level(user, doc) != "none"
