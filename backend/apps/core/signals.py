from django.contrib.auth.signals import user_logged_in, user_logged_out
from django.dispatch import receiver

from .audit import audit


@receiver(user_logged_in)
def on_login(sender, request, user, **kwargs):
    audit(request, "auth.login", user)


@receiver(user_logged_out)
def on_logout(sender, request, user, **kwargs):
    if user is not None:
        audit(request, "auth.logout", user)
