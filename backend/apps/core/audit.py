from .models import ActivityEvent, AuditEvent


def client_ip(request):
    if request is None:
        return None
    forwarded = request.META.get("HTTP_X_REAL_IP") or request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip()
    return forwarded or request.META.get("REMOTE_ADDR")


def audit(request_or_user, action, obj=None, changes=None, resource_type="", resource_id="", label=""):
    """Write an immutable audit record. Never pass secrets or document contents in `changes`."""
    request = getattr(request_or_user, "META", None) and request_or_user
    actor = request.user if request is not None else request_or_user
    if actor is not None and not getattr(actor, "is_authenticated", False):
        actor = None
    if obj is not None:
        resource_type = resource_type or obj._meta.model_name
        resource_id = resource_id or str(obj.pk)
        label = label or str(obj)[:300]
    AuditEvent.objects.create(
        actor=actor,
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id),
        resource_label=label[:300],
        changes=changes or {},
        ip=client_ip(request),
    )


def activity(actor, verb, task=None, document=None, **data):
    return ActivityEvent.objects.create(actor=actor, verb=verb, task=task, document=document, data=data)
