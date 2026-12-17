import pyotp
import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Invitation, LoginAttempt, User, UserSession
from apps.core.models import AuditEvent

from .conftest import PASSWORD

pytestmark = pytest.mark.django_db


def test_login_logout_and_session_tracking(team):
    director, _ = team
    c = APIClient()
    r = c.post("/api/v1/auth/login/", {"email": "director@test.local", "password": PASSWORD}, format="json")
    assert r.status_code == 200, r.content
    assert r.json()["role"] == "director"
    assert UserSession.objects.filter(user=director, revoked_at__isnull=True).count() == 1
    assert c.get("/api/v1/auth/me/").status_code == 200
    assert AuditEvent.objects.filter(action="auth.login", actor=director).exists()
    assert c.post("/api/v1/auth/logout/").status_code == 200
    assert c.get("/api/v1/auth/me/").status_code == 403


def test_wrong_password_and_lockout(team, settings):
    settings.LOGIN_MAX_ATTEMPTS = 3
    c = APIClient()
    for _ in range(3):
        r = c.post("/api/v1/auth/login/", {"email": "emp1@test.local", "password": "wrong"}, format="json")
        assert r.status_code == 400
    r = c.post("/api/v1/auth/login/", {"email": "emp1@test.local", "password": PASSWORD}, format="json")
    assert r.status_code == 429
    assert LoginAttempt.objects.filter(success=False).count() == 3


def test_csrf_enforced_for_session_clients(team):
    c = APIClient(enforce_csrf_checks=True)
    c.get("/api/v1/auth/csrf/")
    token = c.cookies["tracking_csrftoken"].value
    r = c.post("/api/v1/auth/login/", {"email": "director@test.local", "password": PASSWORD}, format="json",
               HTTP_X_CSRFTOKEN=token)
    assert r.status_code == 200
    # an authenticated unsafe request without the CSRF header is rejected
    r = c.post("/api/v1/tasks/", {"title": "x"}, format="json")
    assert r.status_code == 403


def test_revoked_session_is_logged_out(team):
    director, _ = team
    c = APIClient()
    c.post("/api/v1/auth/login/", {"email": "director@test.local", "password": PASSWORD}, format="json")
    UserSession.objects.filter(user=director).update(revoked_at="2026-01-01T00:00:00Z")
    assert c.get("/api/v1/auth/me/").status_code == 403


def test_invitation_flow(team, api):
    director, _ = team
    r = api(director).post("/api/v1/invitations/", {"email": "new@test.local", "full_name": "New Person",
                                                     "position": "Analyst"}, format="json")
    assert r.status_code == 201, r.content
    token = r.json()["link"].split("token=")[1]
    anon = APIClient()
    assert anon.get(f"/api/v1/auth/invitation/?token={token}").json()["email"] == "new@test.local"
    r = anon.post("/api/v1/auth/invitation/", {"token": token, "password": "short"}, format="json")
    assert r.status_code == 400  # password policy
    r = anon.post("/api/v1/auth/invitation/", {"token": token, "password": "Another-Strong-9"}, format="json")
    assert r.status_code == 201
    user = User.objects.get(email="new@test.local")
    assert user.role == "employee" and user.check_password("Another-Strong-9")
    # single use
    r = APIClient().post("/api/v1/auth/invitation/", {"token": token, "password": "Another-Strong-9"}, format="json")
    assert r.status_code == 400
    assert Invitation.objects.get(email="new@test.local").accepted_at is not None


def test_employee_cannot_invite_or_manage_accounts(team, api):
    _, emps = team
    c = api(emps[0])
    assert c.post("/api/v1/invitations/", {"email": "x@test.local", "full_name": "X"}, format="json").status_code == 403
    assert c.patch(f"/api/v1/users/{emps[1].pk}/", {"role": "director"}, format="json").status_code == 403
    assert c.post(f"/api/v1/users/{emps[1].pk}/activation/", {"active": False}, format="json").status_code == 403


def test_deactivation_keeps_history_and_blocks_login(team, api):
    director, emps = team
    r = api(director).post(f"/api/v1/users/{emps[0].pk}/activation/", {"active": False}, format="json")
    assert r.status_code == 200
    r = APIClient().post("/api/v1/auth/login/", {"email": "emp1@test.local", "password": PASSWORD}, format="json")
    assert r.status_code == 400
    assert User.objects.filter(pk=emps[0].pk).exists()


def test_two_factor_login(team):
    director, _ = team
    secret = pyotp.random_base32()
    director.totp_secret, director.totp_enabled = secret, True
    director.save()
    c = APIClient()
    r = c.post("/api/v1/auth/login/", {"email": "director@test.local", "password": PASSWORD}, format="json")
    assert r.json() == {"mfa_required": True}
    assert c.get("/api/v1/auth/me/").status_code == 403
    r = c.post("/api/v1/auth/login/", {"email": "director@test.local", "password": PASSWORD,
                                       "otp": pyotp.TOTP(secret).now()}, format="json")
    assert r.status_code == 200


def test_password_reset_link_by_director(team, api):
    director, emps = team
    link = api(director).post(f"/api/v1/users/{emps[0].pk}/reset-link/").json()["link"]
    token = link.split("token=")[1]
    r = APIClient().post("/api/v1/auth/password-reset/confirm/", {"token": token, "password": "Brand-New-Pass-77"},
                         format="json")
    assert r.status_code == 200
    emps[0].refresh_from_db()
    assert emps[0].check_password("Brand-New-Pass-77")
    r = APIClient().post("/api/v1/auth/password-reset/confirm/", {"token": token, "password": "Brand-New-Pass-78"},
                         format="json")
    assert r.status_code == 400
