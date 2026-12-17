import signal
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from apps.tasks.scheduler import run_all


class Command(BaseCommand):
    help = "Runs periodic jobs (recurring tasks, checkpoints, reminders, summaries) every --interval seconds."

    def add_arguments(self, parser):
        parser.add_argument("--interval", type=int, default=60)
        parser.add_argument("--once", action="store_true")

    def handle(self, *args, **opts):
        stop = {"flag": False}
        signal.signal(signal.SIGTERM, lambda *_: stop.update(flag=True))
        signal.signal(signal.SIGINT, lambda *_: stop.update(flag=True))
        while True:
            close_old_connections()
            result = run_all()
            if any(v for v in result.values()):
                self.stdout.write(f"scheduler: {result}")
            if opts["once"] or stop["flag"]:
                break
            for _ in range(opts["interval"]):
                if stop["flag"]:
                    return
                time.sleep(1)
