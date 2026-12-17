import getpass

from django.contrib.auth import get_user_model, password_validation
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Creates the first director account (production bootstrap). Employees are then invited from the UI."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--name", required=True)
        parser.add_argument("--position", default="")
        parser.add_argument("--password", help="Prompted if omitted (recommended)")

    def handle(self, *args, **opts):
        User = get_user_model()
        email = opts["email"].strip().lower()
        if User.objects.filter(email=email).exists():
            raise CommandError("A user with this email already exists.")
        password = opts["password"] or getpass.getpass("Password: ")
        candidate = User(email=email, full_name=opts["name"])
        password_validation.validate_password(password, candidate)
        User.objects.create_superuser(email=email, password=password, full_name=opts["name"], position=opts["position"])
        self.stdout.write(self.style.SUCCESS(f"Director {email} created."))
