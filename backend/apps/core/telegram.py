"""Optional Telegram delivery. Disabled unless TELEGRAM_ENABLED and a bot token are configured.

Messages never include documents. Task titles are included only when the division setting
`telegram_send_titles` is enabled AND the task is shared with the whole division.
"""
import hashlib
import logging
import secrets
from datetime import timedelta

import requests
from django.conf import settings
from django.utils import timezone

from .models import TelegramLink, TelegramLinkCode

log = logging.getLogger(__name__)


def is_enabled():
    return bool(settings.TELEGRAM_ENABLED and settings.TELEGRAM_BOT_TOKEN)


def send_message(chat_id, text):
    if not is_enabled():
        return False
    try:
        resp = requests.post(
            f"https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}/sendMessage",
            json={"chat_id": chat_id, "text": text, "disable_web_page_preview": True},
            timeout=10,
        )
        return resp.ok
    except requests.RequestException:
        log.warning("Telegram delivery failed")  # never log the token or message body
        return False


def issue_link_code(user):
    TelegramLinkCode.objects.filter(user=user, used_at__isnull=True).update(used_at=timezone.now())
    code = secrets.token_hex(4).upper()
    TelegramLinkCode.objects.create(
        user=user,
        code_hash=hashlib.sha256(code.encode()).hexdigest(),
        expires_at=timezone.now() + timedelta(minutes=15),
    )
    return code


def consume_link_code(code, chat_id, username=""):
    digest = hashlib.sha256((code or "").strip().upper().encode()).hexdigest()
    obj = TelegramLinkCode.objects.select_related("user").filter(code_hash=digest).first()
    if not obj or obj.used_at or obj.expires_at < timezone.now() or not obj.user.is_active:
        return None
    obj.used_at = timezone.now()
    obj.save(update_fields=["used_at"])
    TelegramLink.objects.filter(chat_id=str(chat_id)).delete()
    TelegramLink.objects.update_or_create(user=obj.user, defaults={"chat_id": str(chat_id), "username": username[:100]})
    return obj.user
