from django.conf import settings
from django.db import transaction

from . import telegram
from .i18n import t
from .models import DivisionSettings, Notification, TelegramLink

TELEGRAM_KINDS = {
    "task_assigned", "deadline_soon", "deadline_overdue", "approval_requested", "review_requested",
    "changes_requested", "result_approved", "result_rejected", "extension_requested", "extension_approved",
    "extension_rejected", "plan_submitted", "mentioned", "checkpoint_due", "delegated",
}


def notify(recipients, kind, actor=None, task=None, document=None, url="", **params):
    """Create in-app notifications (and Telegram messages if enabled) for each recipient except the actor."""
    seen = set()
    created = []
    if task is not None:
        url = url or f"/tasks/{task.code}"
        params.setdefault("title", task.title)
        params.setdefault("code", task.code)
    if document is not None:
        url = url or f"/documents/{document.code}"
        params.setdefault("title", document.title)
        params.setdefault("code", document.code)
    for user in recipients:
        if user is None or not user.is_active or user.pk in seen:
            continue
        if actor is not None and user.pk == actor.pk:
            continue
        seen.add(user.pk)
        created.append(
            Notification(recipient=user, actor=actor, kind=kind, task=task, document=document, url=url, params=params)
        )
    Notification.objects.bulk_create(created)
    if telegram.is_enabled() and kind in TELEGRAM_KINDS and created:
        transaction.on_commit(lambda: send_telegram([n.recipient for n in created], kind, task, url, params))
    return created


def send_telegram(users, kind, task=None, url="", params=None):
    division = DivisionSettings.load()
    include_title = division.telegram_send_titles and (task is None or task.visibility == "division")
    links = {link.user_id: link for link in TelegramLink.objects.filter(user__in=users)}
    for user in users:
        link = links.get(user.pk)
        if not link or not user.notify_telegram:
            continue
        p = dict(params or {})
        if not include_title:
            p["title"] = p.get("code", "")
        text = t(kind, user.language, **p)
        if url:
            # The link opens the web app, which requires authentication.
            text += f"\n\n{t('open_link', user.language)}: {settings.APP_BASE_URL}{url}"
        telegram.send_message(link.chat_id, text)
