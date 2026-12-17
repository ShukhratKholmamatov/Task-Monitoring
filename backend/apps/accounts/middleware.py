from django.contrib.auth import logout
from django.utils import timezone

from .models import UserSession


class SessionTrackingMiddleware:
    """Keeps UserSession rows fresh and enforces server-side session revocation."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        key = request.session.session_key if hasattr(request, "session") else None
        if user is not None and user.is_authenticated and key:
            tracked = UserSession.objects.filter(session_key=key).only("pk", "revoked_at", "last_seen_at").first()
            if tracked is None or tracked.revoked_at or not user.is_active:
                logout(request)
            elif (timezone.now() - tracked.last_seen_at).total_seconds() > 300:
                UserSession.objects.filter(pk=tracked.pk).update(last_seen_at=timezone.now())
        return self.get_response(request)
