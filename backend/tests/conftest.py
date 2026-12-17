import os
import shutil
import tempfile
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

os.environ.setdefault("DJANGO_DEBUG", "1")

PASSWORD = "Str0ng-Test-Pass!"


@pytest.fixture(autouse=True)
def private_storage(settings):
    path = tempfile.mkdtemp(prefix="tracking-test-")
    settings.PRIVATE_STORAGE_ROOT = path
    settings.TELEGRAM_ENABLED = False
    yield path
    shutil.rmtree(path, ignore_errors=True)


@pytest.fixture(autouse=True)
def no_throttle(settings):
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_CLASSES": []}
    from apps.accounts import views

    views.LoginView.throttle_classes = []
    views.AcceptInvitationView.throttle_classes = []


@pytest.fixture
def make_user(db):
    from apps.accounts.models import User

    def _make(name, role="employee", email=None):
        return User.objects.create_user(
            email=email or f"{name.lower()}@test.local", password=PASSWORD, full_name=name.title(), role=role
        )

    return _make


@pytest.fixture
def team(make_user):
    director = make_user("director", role="director")
    emps = [make_user(f"emp{i}") for i in range(1, 8)]
    return director, emps


def client_for(user):
    c = APIClient(enforce_csrf_checks=False)
    c.force_authenticate(user)
    return c


@pytest.fixture
def api():
    return client_for


@pytest.fixture
def due_tomorrow():
    return (timezone.now() + timedelta(days=1)).replace(microsecond=0)


def upload_file(name="result.pdf", content=b"%PDF-1.4 test document"):
    from django.core.files.uploadedfile import SimpleUploadedFile

    return SimpleUploadedFile(name, content, content_type="application/octet-stream")
