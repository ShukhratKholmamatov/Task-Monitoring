import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models
from django.utils import timezone


class Role(models.TextChoices):
    DIRECTOR = "director", "Director"
    EMPLOYEE = "employee", "Employee"


class Language(models.TextChoices):
    UZ = "uz", "O‘zbekcha"
    RU = "ru", "Русский"
    EN = "en", "English"


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra):
        if not email:
            raise ValueError("Email is required")
        user = self.model(email=self.normalize_email(email).lower(), **extra)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra):
        extra.setdefault("role", Role.DIRECTOR)
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        return self.create_user(email, password, **extra)


class User(AbstractBaseUser, PermissionsMixin):
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150)
    position = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    role = models.CharField(max_length=16, choices=Role.choices, default=Role.EMPLOYEE, db_index=True)
    language = models.CharField(max_length=2, choices=Language.choices, default=Language.UZ)
    avatar_color = models.CharField(max_length=7, default="#183653")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(default=timezone.now)
    deactivated_at = models.DateTimeField(null=True, blank=True)
    # Personal UI preferences (theme, sidebar state, table columns …).
    preferences = models.JSONField(default=dict, blank=True)
    # Optional TOTP two-factor authentication.
    totp_secret = models.CharField(max_length=64, blank=True)
    totp_enabled = models.BooleanField(default=False)
    # Notification preferences
    notify_telegram = models.BooleanField(default=True)
    daily_summary_enabled = models.BooleanField(default=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        ordering = ["full_name"]

    def __str__(self):
        return self.full_name or self.email

    @property
    def is_director(self):
        return self.role == Role.DIRECTOR and self.is_active

    @property
    def initials(self):
        parts = [p for p in self.full_name.split() if p]
        return "".join(p[0] for p in parts[:2]).upper() or self.email[:2].upper()


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Invitation(models.Model):
    """Single-use invitation. Only the SHA-256 hash of the token is stored."""

    email = models.EmailField()
    full_name = models.CharField(max_length=150)
    position = models.CharField(max_length=150, blank=True)
    role = models.CharField(max_length=16, choices=Role.choices, default=Role.EMPLOYEE)
    token_hash = models.CharField(max_length=64, unique=True)
    invited_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-created_at"]

    @classmethod
    def issue(cls, **fields):
        token = secrets.token_urlsafe(32)
        hours = settings.INVITATION_TTL_HOURS
        inv = cls.objects.create(token_hash=_hash_token(token), expires_at=timezone.now() + timedelta(hours=hours), **fields)
        return inv, token

    @classmethod
    def find_valid(cls, token: str):
        inv = cls.objects.filter(token_hash=_hash_token(token or "")).first()
        if not inv or inv.accepted_at or inv.revoked_at or inv.expires_at < timezone.now():
            return None
        return inv

    @property
    def state(self):
        if self.accepted_at:
            return "accepted"
        if self.revoked_at:
            return "revoked"
        if self.expires_at < timezone.now():
            return "expired"
        return "pending"


class PasswordResetToken(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    @classmethod
    def issue(cls, user, hours=2):
        cls.objects.filter(user=user, used_at__isnull=True).update(used_at=timezone.now())
        token = secrets.token_urlsafe(32)
        cls.objects.create(user=user, token_hash=_hash_token(token), expires_at=timezone.now() + timedelta(hours=hours))
        return token

    @classmethod
    def find_valid(cls, token: str):
        obj = cls.objects.select_related("user").filter(token_hash=_hash_token(token or "")).first()
        if not obj or obj.used_at or obj.expires_at < timezone.now() or not obj.user.is_active:
            return None
        return obj


class LoginAttempt(models.Model):
    """Used for login rate limiting (per email and per IP)."""

    email = models.CharField(max_length=254, db_index=True)
    ip = models.GenericIPAddressField(null=True, blank=True, db_index=True)
    success = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)


class UserSession(models.Model):
    """Tracks active sessions so users and the director can review and revoke them."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sessions")
    session_key = models.CharField(max_length=64, unique=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-last_seen_at"]


class Delegation(models.Model):
    """Temporary reassignment of an employee's active tasks (leave, business trip…)."""

    class Reason(models.TextChoices):
        LEAVE = "leave", "Leave"
        BUSINESS_TRIP = "business_trip", "Business trip"
        ABSENCE = "absence", "Temporary absence"

    from_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="delegations_out")
    to_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="delegations_in")
    reason = models.CharField(max_length=20, choices=Reason.choices)
    note = models.TextField(blank=True)
    start_date = models.DateField()
    end_date = models.DateField()
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-start_date"]
        constraints = [
            models.CheckConstraint(condition=models.Q(end_date__gte=models.F("start_date")), name="delegation_dates_valid"),
        ]
