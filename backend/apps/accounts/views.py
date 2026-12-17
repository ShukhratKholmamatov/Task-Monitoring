import io
from datetime import timedelta

import pyotp
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, password_validation
from django.contrib.sessions.models import Session
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.utils.decorators import method_decorator
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.core.audit import audit, client_ip
from apps.core.models import DivisionSettings
from apps.core.notify import notify
from apps.tasks.access import require

from .models import Delegation, Invitation, LoginAttempt, PasswordResetToken, Role, UserSession

User = get_user_model()


class AuthThrottle(AnonRateThrottle):
    rate = "20/min"
    scope = "auth"


def user_data(user, full=False):
    data = {
        "id": user.pk,
        "email": user.email,
        "full_name": user.full_name,
        "position": user.position,
        "phone": user.phone,
        "role": user.role,
        "language": user.language,
        "avatar_color": user.avatar_color,
        "initials": user.initials,
        "is_active": user.is_active,
        "date_joined": user.date_joined,
    }
    if full:
        data.update(
            {
                "preferences": user.preferences,
                "totp_enabled": user.totp_enabled,
                "notify_telegram": user.notify_telegram,
                "daily_summary_enabled": user.daily_summary_enabled,
                "telegram_linked": hasattr(user, "telegram_link"),
            }
        )
    return data


def _locked_out(email, ip):
    since = timezone.now() - timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)
    recent = LoginAttempt.objects.filter(created_at__gte=since, success=False)
    return (
        recent.filter(email=email).count() >= settings.LOGIN_MAX_ATTEMPTS
        or (ip and recent.filter(ip=ip).count() >= settings.LOGIN_MAX_ATTEMPTS * 4)
    )


def _start_session(request, user):
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    request.session.cycle_key()
    UserSession.objects.create(
        user=user,
        session_key=request.session.session_key,
        ip=client_ip(request),
        user_agent=request.META.get("HTTP_USER_AGENT", "")[:300],
    )


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        division = DivisionSettings.load()
        return Response(
            {
                "ok": True,
                "app_name": division.app_name,
                "division_name": division.division_name,
                "organization_name": division.organization_name,
                "logo": division.logo,
                "default_language": division.default_language,
            }
        )


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [AuthThrottle]

    def post(self, request):
        email = (request.data.get("email") or "").strip().lower()
        password = request.data.get("password") or ""
        ip = client_ip(request)
        if _locked_out(email, ip):
            return Response(
                {"detail": "Too many failed attempts. Try again later.", "code": "locked"},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        user = authenticate(request, email=email, password=password)
        if user is None or not user.is_active:
            LoginAttempt.objects.create(email=email, ip=ip, success=False)
            audit(request, "auth.login_failed", resource_type="user", label=email[:100])
            return Response({"detail": "Invalid email or password.", "code": "invalid_credentials"}, status=400)
        if user.totp_enabled:
            code = (request.data.get("otp") or "").replace(" ", "")
            if not code:
                return Response({"mfa_required": True}, status=200)
            if not pyotp.TOTP(user.totp_secret).verify(code, valid_window=1):
                LoginAttempt.objects.create(email=email, ip=ip, success=False)
                return Response({"detail": "Invalid verification code.", "code": "invalid_otp", "mfa_required": True},
                                status=400)
        LoginAttempt.objects.create(email=email, ip=ip, success=True)
        _start_session(request, user)
        return Response(user_data(user, full=True))


class LogoutView(APIView):
    def post(self, request):
        key = request.session.session_key
        UserSession.objects.filter(session_key=key).update(revoked_at=timezone.now())
        logout(request)
        return Response({"ok": True})


class MeView(APIView):
    def get(self, request):
        return Response(user_data(request.user, full=True))

    def patch(self, request):
        user = request.user
        for field in ("full_name", "phone"):
            if field in request.data:
                value = str(request.data[field]).strip()[:150]
                if field == "full_name" and not value:
                    raise ValidationError({"full_name": "Required"})
                setattr(user, field, value)
        if "language" in request.data:
            if request.data["language"] not in ("uz", "ru", "en"):
                raise ValidationError({"language": "Invalid"})
            user.language = request.data["language"]
        if "preferences" in request.data and isinstance(request.data["preferences"], dict):
            prefs = dict(user.preferences)
            prefs.update(request.data["preferences"])
            if len(str(prefs)) > 20000:
                raise ValidationError({"preferences": "Too large"})
            user.preferences = prefs
        for flag in ("notify_telegram", "daily_summary_enabled"):
            if flag in request.data:
                setattr(user, flag, bool(request.data[flag]))
        user.save()
        return Response(user_data(user, full=True))


class ChangePasswordView(APIView):
    def post(self, request):
        user = request.user
        if not user.check_password(request.data.get("current_password") or ""):
            raise ValidationError({"current_password": "Current password is incorrect."})
        new = request.data.get("new_password") or ""
        password_validation.validate_password(new, user)
        user.set_password(new)
        user.save()
        # revoke all other sessions
        current = request.session.session_key
        others = UserSession.objects.filter(user=user, revoked_at__isnull=True).exclude(session_key=current)
        Session.objects.filter(session_key__in=others.values("session_key")).delete()
        others.update(revoked_at=timezone.now())
        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
        UserSession.objects.filter(session_key=current).update(session_key=request.session.session_key)
        audit(request, "auth.password_changed", user)
        return Response({"ok": True})


class SessionsView(APIView):
    def get(self, request):
        target = request.user
        if request.query_params.get("user") and request.user.is_director:
            target = get_object_or_404(User, pk=request.query_params["user"])
        current = request.session.session_key
        qs = UserSession.objects.filter(user=target, revoked_at__isnull=True)
        live = set(Session.objects.filter(session_key__in=qs.values("session_key"), expire_date__gt=timezone.now())
                   .values_list("session_key", flat=True))
        return Response(
            [
                {
                    "id": s.pk,
                    "ip": s.ip,
                    "user_agent": s.user_agent,
                    "created_at": s.created_at,
                    "last_seen_at": s.last_seen_at,
                    "current": s.session_key == current,
                }
                for s in qs
                if s.session_key in live
            ]
        )

    def delete(self, request):
        """Revoke one session (?id=) or all other sessions."""
        qs = UserSession.objects.filter(revoked_at__isnull=True)
        if request.user.is_director and request.query_params.get("user"):
            qs = qs.filter(user_id=request.query_params["user"])
        else:
            qs = qs.filter(user=request.user)
        if request.query_params.get("id"):
            qs = qs.filter(pk=request.query_params["id"])
        else:
            qs = qs.exclude(session_key=request.session.session_key)
        Session.objects.filter(session_key__in=list(qs.values_list("session_key", flat=True))).delete()
        n = qs.update(revoked_at=timezone.now())
        audit(request, "auth.sessions_revoked", request.user, {"count": n})
        return Response({"revoked": n})


class TotpView(APIView):
    """Optional two-factor authentication (TOTP, RFC 6238)."""

    def get(self, request):
        user = request.user
        if user.totp_enabled:
            return Response({"enabled": True})
        secret = pyotp.random_base32()
        request.session["pending_totp"] = secret
        uri = pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name=DivisionSettings.load().app_name)
        import qrcode
        import qrcode.image.svg

        img = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage, box_size=8)
        buf = io.BytesIO()
        img.save(buf)
        return Response({"enabled": False, "secret": secret, "uri": uri, "qr_svg": buf.getvalue().decode()})

    def post(self, request):
        user = request.user
        secret = request.session.get("pending_totp")
        code = (request.data.get("code") or "").replace(" ", "")
        if not secret or not pyotp.TOTP(secret).verify(code, valid_window=1):
            raise ValidationError({"code": "Invalid verification code."})
        user.totp_secret, user.totp_enabled = secret, True
        user.save(update_fields=["totp_secret", "totp_enabled"])
        del request.session["pending_totp"]
        audit(request, "auth.2fa_enabled", user)
        return Response({"enabled": True})

    def delete(self, request):
        user = request.user
        if not user.check_password(request.data.get("password") or ""):
            raise ValidationError({"password": "Password is incorrect."})
        user.totp_secret, user.totp_enabled = "", False
        user.save(update_fields=["totp_secret", "totp_enabled"])
        audit(request, "auth.2fa_disabled", user)
        return Response({"enabled": False})


# --------------------------------------------------------------- invitations
class InvitationSerializer(serializers.Serializer):
    email = serializers.EmailField()
    full_name = serializers.CharField(max_length=150)
    position = serializers.CharField(max_length=150, required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=Role.choices, default=Role.EMPLOYEE)


def invitation_data(inv):
    return {
        "id": inv.pk,
        "email": inv.email,
        "full_name": inv.full_name,
        "position": inv.position,
        "role": inv.role,
        "state": inv.state,
        "created_at": inv.created_at,
        "expires_at": inv.expires_at,
    }


class InvitationsView(APIView):
    def get(self, request):
        require(request.user.is_director)
        return Response([invitation_data(i) for i in Invitation.objects.all()[:100]])

    @transaction.atomic
    def post(self, request):
        require(request.user.is_director, "Only the director can invite employees.")
        ser = InvitationSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        email = data["email"].lower()
        if User.objects.filter(email=email).exists():
            raise ValidationError({"email": "An account with this email already exists."})
        Invitation.objects.filter(email=email, accepted_at__isnull=True, revoked_at__isnull=True).update(
            revoked_at=timezone.now()
        )
        inv, token = Invitation.issue(invited_by=request.user, **{**data, "email": email})
        link = f"{settings.APP_BASE_URL}/accept-invitation?token={token}"
        audit(request, "account.invite", resource_type="invitation", resource_id=inv.pk, label=email)
        if settings.EMAIL_HOST:
            send_mail("TRACKING", f"{inv.full_name}, you are invited to TRACKING: {link}", None, [email],
                      fail_silently=True)
        # The link is returned once so the director can pass it on through a trusted channel.
        return Response({**invitation_data(inv), "link": link}, status=201)


class InvitationRevokeView(APIView):
    def post(self, request, pk):
        require(request.user.is_director)
        inv = get_object_or_404(Invitation, pk=pk, accepted_at__isnull=True)
        inv.revoked_at = timezone.now()
        inv.save(update_fields=["revoked_at"])
        audit(request, "account.invite_revoked", resource_type="invitation", resource_id=inv.pk, label=inv.email)
        return Response(invitation_data(inv))


class AcceptInvitationView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [AuthThrottle]

    def get(self, request):
        inv = Invitation.find_valid(request.query_params.get("token"))
        if not inv:
            return Response({"detail": "This invitation is invalid or has expired.", "code": "invalid_token"}, status=400)
        return Response({"email": inv.email, "full_name": inv.full_name, "position": inv.position})

    @transaction.atomic
    def post(self, request):
        inv = Invitation.find_valid(request.data.get("token"))
        if not inv:
            return Response({"detail": "This invitation is invalid or has expired.", "code": "invalid_token"}, status=400)
        if User.objects.filter(email=inv.email).exists():
            raise ValidationError({"detail": "Account already exists."})
        password = request.data.get("password") or ""
        candidate = User(email=inv.email, full_name=inv.full_name)
        password_validation.validate_password(password, candidate)
        language = request.data.get("language") if request.data.get("language") in ("uz", "ru", "en") else "uz"
        palette = ["#183653", "#2563EB", "#0F766E", "#7C3AED", "#B45309", "#BE123C", "#4D7C0F", "#0369A1"]
        user = User.objects.create_user(
            email=inv.email,
            password=password,
            full_name=(request.data.get("full_name") or inv.full_name).strip()[:150],
            position=inv.position,
            role=inv.role,
            language=language,
            avatar_color=palette[User.objects.count() % len(palette)],
        )
        inv.accepted_at, inv.user = timezone.now(), user
        inv.save(update_fields=["accepted_at", "user"])
        audit(user, "account.created", user, {"via": "invitation"})
        _start_session(request, user)
        return Response(user_data(user, full=True), status=201)


class PasswordResetRequestView(APIView):
    """Self-service reset (needs SMTP). Always returns 200 to avoid account enumeration."""

    permission_classes = [AllowAny]
    throttle_classes = [AuthThrottle]

    def post(self, request):
        email = (request.data.get("email") or "").strip().lower()
        user = User.objects.filter(email=email, is_active=True).first()
        if user and settings.EMAIL_HOST:
            token = PasswordResetToken.issue(user)
            link = f"{settings.APP_BASE_URL}/reset-password?token={token}"
            send_mail("TRACKING", f"Password reset link (valid 2 hours): {link}", None, [email], fail_silently=True)
            audit(user, "auth.password_reset_requested", user)
        return Response({"ok": True, "email_configured": bool(settings.EMAIL_HOST)})


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [AuthThrottle]

    @transaction.atomic
    def post(self, request):
        obj = PasswordResetToken.find_valid(request.data.get("token"))
        if not obj:
            return Response({"detail": "This link is invalid or has expired.", "code": "invalid_token"}, status=400)
        user = obj.user
        password = request.data.get("password") or ""
        password_validation.validate_password(password, user)
        user.set_password(password)
        user.save()
        obj.used_at = timezone.now()
        obj.save(update_fields=["used_at"])
        sessions = UserSession.objects.filter(user=user, revoked_at__isnull=True)
        Session.objects.filter(session_key__in=sessions.values("session_key")).delete()
        sessions.update(revoked_at=timezone.now())
        audit(user, "auth.password_reset", user)
        return Response({"ok": True})


# --------------------------------------------------------------- users / team
class UserUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, required=False)
    position = serializers.CharField(max_length=150, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=40, required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=Role.choices, required=False)
    avatar_color = serializers.RegexField(r"^#[0-9A-Fa-f]{6}$", required=False)


class UsersView(APIView):
    def get(self, request):
        qs = User.objects.all()
        if request.query_params.get("include_inactive") not in ("1", "true") or not request.user.is_director:
            qs = qs.filter(is_active=True)
        if request.query_params.get("q"):
            q = request.query_params["q"]
            qs = qs.filter(Q(full_name__icontains=q) | Q(position__icontains=q))
        return Response([user_data(u) for u in qs.order_by("-role", "full_name")])


class UserDetailView(APIView):
    def get(self, request, pk):
        user = get_object_or_404(User, pk=pk)
        if not user.is_active and not request.user.is_director:
            raise PermissionDenied()
        return Response(user_data(user))

    @transaction.atomic
    def patch(self, request, pk):
        require(request.user.is_director, "Only the director manages employee accounts.")
        user = get_object_or_404(User, pk=pk)
        ser = UserUpdateSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        changes = {}
        for k, v in ser.validated_data.items():
            if getattr(user, k) != v:
                changes[k] = {"from": getattr(user, k), "to": v}
                setattr(user, k, v)
        if "role" in changes and user.pk == request.user.pk:
            raise ValidationError({"role": "You cannot change your own role."})
        if "role" in changes and changes["role"]["from"] == "director" and not User.objects.filter(
            role="director", is_active=True
        ).exclude(pk=user.pk).exists():
            raise ValidationError({"role": "At least one active director is required."})
        user.is_staff = user.role == Role.DIRECTOR
        user.save()
        if changes:
            audit(request, "account.update", user, changes)
        return Response(user_data(user))


class UserActivationView(APIView):
    @transaction.atomic
    def post(self, request, pk):
        require(request.user.is_director)
        user = get_object_or_404(User, pk=pk)
        active = request.data.get("active") in (True, "true", 1)
        if user.pk == request.user.pk:
            raise ValidationError({"detail": "You cannot deactivate yourself."})
        user.is_active = active
        user.deactivated_at = None if active else timezone.now()
        user.save(update_fields=["is_active", "deactivated_at"])
        if not active:
            sessions = UserSession.objects.filter(user=user, revoked_at__isnull=True)
            Session.objects.filter(session_key__in=sessions.values("session_key")).delete()
            sessions.update(revoked_at=timezone.now())
        audit(request, "account.activate" if active else "account.deactivate", user)
        return Response(user_data(user))


class UserResetLinkView(APIView):
    """Director generates a one-time password setup link for an employee (no e-mail needed)."""

    def post(self, request, pk):
        require(request.user.is_director)
        user = get_object_or_404(User, pk=pk, is_active=True)
        token = PasswordResetToken.issue(user, hours=24)
        audit(request, "account.reset_link", user)
        return Response({"link": f"{settings.APP_BASE_URL}/reset-password?token={token}"})


# --------------------------------------------------------------- delegation
def delegation_data(d):
    from apps.tasks.serializers import mini

    return {
        "id": d.pk,
        "from_user": mini(d.from_user),
        "to_user": mini(d.to_user),
        "reason": d.reason,
        "note": d.note,
        "start_date": d.start_date,
        "end_date": d.end_date,
        "ended_at": d.ended_at,
        "task_count": d.tasks.count(),
        "created_at": d.created_at,
    }


class DelegationsView(APIView):
    def get(self, request):
        qs = Delegation.objects.select_related("from_user", "to_user")
        if not request.user.is_director:
            qs = qs.filter(Q(from_user=request.user) | Q(to_user=request.user))
        return Response([delegation_data(d) for d in qs[:100]])

    @transaction.atomic
    def post(self, request):
        from apps.core.audit import activity
        from apps.tasks.models import ACTIVE_STATUSES, DelegatedTask, Task

        require(request.user.is_director, "Only the director can reassign responsibilities.")
        from_user = get_object_or_404(User, pk=request.data.get("from_user"), is_active=True)
        to_user = get_object_or_404(User, pk=request.data.get("to_user"), is_active=True)
        if from_user == to_user:
            raise ValidationError({"to_user": "Choose a different employee."})
        reason = request.data.get("reason")
        if reason not in Delegation.Reason.values:
            raise ValidationError({"reason": "Invalid reason"})
        start = serializers.DateField().to_internal_value(request.data.get("start_date"))
        end = serializers.DateField().to_internal_value(request.data.get("end_date"))
        if end < start:
            raise ValidationError({"end_date": "End date must be after start date."})
        d = Delegation.objects.create(
            from_user=from_user, to_user=to_user, reason=reason, note=(request.data.get("note") or "")[:1000],
            start_date=start, end_date=end, created_by=request.user,
        )
        task_ids = request.data.get("task_ids")
        tasks = Task.objects.filter(primary_executor=from_user, status__in=ACTIVE_STATUSES)
        if isinstance(task_ids, list) and task_ids:
            tasks = tasks.filter(pk__in=task_ids)
        for task in tasks:
            DelegatedTask.objects.create(delegation=d, task=task, original_executor=from_user)
            task.primary_executor = to_user
            task.save(update_fields=["primary_executor", "updated_at"])
            activity(request.user, "delegated", task=task, from_user=from_user.full_name, to_user=to_user.full_name,
                     reason=reason, until=str(end))
        audit(request, "account.delegation", d, {"from": from_user.pk, "to": to_user.pk, "tasks": tasks.count(),
                                                  "reason": reason, "start": str(start), "end": str(end)})
        notify([to_user], "delegated", actor=request.user, url="/my-work", name=from_user.full_name)
        return Response(delegation_data(d), status=201)


class DelegationEndView(APIView):
    def post(self, request, pk):
        from apps.tasks.scheduler import end_delegation

        require(request.user.is_director)
        d = get_object_or_404(Delegation, pk=pk, ended_at__isnull=True)
        restored = end_delegation(d, request.user)
        audit(request, "account.delegation_ended", d, {"restored": restored})
        return Response(delegation_data(d))
