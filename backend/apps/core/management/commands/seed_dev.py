"""Development-only seed: one fictional division (1 director + 7 employees) with realistic history.

Usage: python manage.py seed_dev --reset
All names, tasks and documents are fictional and generated synthetically.
"""
import io
import random
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.utils import timezone

from apps.core.models import ActivityEvent, DivisionSettings, Sequence
from apps.documents.models import Document, DocumentTaskLink
from apps.documents.views import _new_version
from apps.planning.models import WeeklyPlan, WeeklyPlanItem
from apps.tasks import workflow
from apps.tasks.models import Comment, StatusChange, Task
from apps.tasks.scheduler import generate_checkpoints, generate_recurring
from apps.tasks.services import create_task, local_dt

User = get_user_model()
PASSWORD = "Tracking2026!"

PEOPLE = [
    ("director@tracking.local", "Dilshod Rahimov", "Bo‘lim boshlig‘i", "director", "#183653"),
    ("malika@tracking.local", "Malika Yusupova", "Bosh mutaxassis", "employee", "#2563EB"),
    ("javohir@tracking.local", "Javohir Tursunov", "Yetakchi mutaxassis", "employee", "#0F766E"),
    ("nodira@tracking.local", "Nodira Ismoilova", "Yetakchi mutaxassis", "employee", "#7C3AED"),
    ("sardor@tracking.local", "Sardor Aliyev", "Mutaxassis", "employee", "#B45309"),
    ("gulnora@tracking.local", "Gulnora Sobirova", "Mutaxassis", "employee", "#BE123C"),
    ("bekzod@tracking.local", "Bekzod Nazarov", "Mutaxassis", "employee", "#4D7C0F"),
    ("zarina@tracking.local", "Zarina Qodirova", "Kichik mutaxassis", "employee", "#0369A1"),
]

TITLES = [
    "Choraklik ijro hisobotini tayyorlash", "Kiruvchi xatlar reyestrini yangilash", "Shartnoma loyihasini huquqiy ekspertizadan o‘tkazish",
    "Hududiy bo‘linmalardan ma’lumot yig‘ish", "Yig‘ilish bayonnomasini rasmiylashtirish", "Byudjet ijrosi tahlilini tayyorlash",
    "Ichki yo‘riqnoma loyihasini ishlab chiqish", "Xodimlar malakasini oshirish rejasini tuzish", "Murojaatlarga javob xatlarini tayyorlash",
    "Taqdimot materiallarini tayyorlash", "Yillik ish rejasi loyihasini tuzish", "Monitoring natijalari bo‘yicha ma’lumotnoma",
    "Xarid hujjatlarini tekshirish", "Statistik shakllarni to‘ldirish", "Vazirlikka axborot tayyorlash",
    "Ichki nazorat dalolatnomasini tayyorlash", "Seminar dasturini kelishish", "Hamkor tashkilotlar bilan xat almashish",
    "Arxiv hujjatlarini saralash", "Loyiha bosqichlari bo‘yicha hisobot", "Normativ hujjatlar to‘plamini yangilash",
    "Tahliliy jadvalni yangilash", "Xizmat safari hisobotini tayyorlash", "Ko‘rsatkichlar dinamikasini tahlil qilish",
    "Shartnomalar ijrosini nazorat qilish jadvali", "Kengash yig‘ilishiga materiallar", "Taklif va mulohazalar umumlashmasi",
    "Ish yuritish nomenklaturasini qayta ko‘rib chiqish", "Axborot tizimiga ma’lumot kiritish", "Hisob-kitob ma’lumotlarini solishtirish",
    "Tender hujjatlarini tayyorlash", "Ijro intizomi bo‘yicha ma’lumot", "Xodimlar ta’tili jadvalini kelishish",
    "Ommaviy axborot vositalari uchun press-reliz", "Ichki audit tavsiyalari ijrosi", "Yangi dastur bo‘yicha qo‘llanma",
    "Oylik faoliyat sharhini tayyorlash", "Nazorat kartochkalarini yangilash", "Hujjatlar namunalarini tasdiqlashga kiritish",
    "Hududlarga uslubiy yordam ko‘rsatish rejasi", "Qaror loyihasiga takliflar", "Elektron hujjat aylanishini tahlil qilish",
    "Mehnat muhofazasi yo‘riqnomasini yangilash", "Xalqaro hamkorlik bo‘yicha ma’lumotnoma", "Kadrlar zaxirasi ro‘yxatini yangilash",
    "Moliyaviy hisobot ilovalarini tayyorlash", "Ichki tartib qoidalariga o‘zgartirishlar", "Fuqarolar qabuli natijalari tahlili",
    "Ma’lumotlar bazasini tozalash", "Ish rejasi ijrosi bo‘yicha oraliq hisobot", "Uchrashuv kun tartibini tayyorlash",
    "Texnik topshiriq loyihasini ishlab chiqish", "Davlat dasturi ijrosi bo‘yicha axborot", "Bo‘lim nizomini yangilash",
    "Hujjatlar ijrosini muddatlar bo‘yicha tekshirish", "Yangi xodim uchun moslashuv rejasi", "Ma’ruza matnini tayyorlash",
    "Statistik byulleten loyihasi", "Hisobotlar shablonini yangilash", "Xatlar loyihalarini kelishish",
]
CHECKLISTS = [
    ["Ma’lumotlarni yig‘ish", "Jadval shakllantirish", "Xulosa yozish", "Rahbarga kiritish"],
    ["Loyihani tayyorlash", "Hamkasblar bilan kelishish", "Yakuniy tahrir"],
    ["Hujjatlarni o‘rganish", "Kamchiliklarni qayd etish", "Ma’lumotnoma tayyorlash", "Imzoga kiritish", "Jo‘natish"],
]
COMMENTS = [
    "Ma’lumotlarning bir qismi hududlardan hali kelmadi, ertaga to‘liq bo‘ladi.",
    "Iltimos, oxirgi chorak ko‘rsatkichlarini ham qo‘shing.",
    "Jadvaldagi raqamlarni moliya bo‘limi bilan solishtirdim — mos keladi.",
    "Shablonning yangi versiyasidan foydalaning.",
    "Kelishildi, davom ettiring.",
    "Loyiha bo‘yicha qo‘shimcha savollar bo‘lsa, yozing.",
]


def synth_docx(title, body):
    from docx import Document as Docx

    d = Docx()
    d.add_heading(title, level=1)
    for p in body:
        d.add_paragraph(p)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def synth_xlsx(title):
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.append([title])
    ws.append(["Ko‘rsatkich", "Reja", "Amalda", "%"])
    for i in range(1, 9):
        plan = random.randint(50, 200)
        fact = random.randint(30, plan)
        ws.append([f"Ko‘rsatkich {i}", plan, fact, round(fact * 100 / plan, 1)])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def synth_pdf(title, lines):
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    from apps.reports.renderers import _fonts

    regular, bold = _fonts()
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setFont(bold, 14)
    c.drawString(60, 780, title[:80])
    c.setFont(regular, 10)
    y = 750
    for line in lines:
        c.drawString(60, y, line[:100])
        y -= 16
    c.drawString(60, 80, "Sintetik hujjat — faqat ishlab chiqish uchun / Synthetic development document")
    c.save()
    return buf.getvalue()


def make_file(title, kind, version=1):
    safe = "".join(ch if ch.isalnum() else "_" for ch in title)[:40]
    body = [f"Versiya {version}.", "Ushbu hujjat sintetik ma’lumotlar asosida yaratilgan.",
            "Bo‘lim faoliyatini kuzatish tizimini sinash uchun mo‘ljallangan."]
    if kind == "docx":
        return SimpleUploadedFile(f"{safe}_v{version}.docx", synth_docx(title, body))
    if kind == "xlsx":
        return SimpleUploadedFile(f"{safe}_v{version}.xlsx", synth_xlsx(title))
    return SimpleUploadedFile(f"{safe}_v{version}.pdf", synth_pdf(title, body))


class Command(BaseCommand):
    help = "Seed a fictional division for development (refuses to run when DEBUG is off unless --force)."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Delete all existing data first")
        parser.add_argument("--force", action="store_true")
        parser.add_argument("--seed", type=int, default=2026)

    def handle(self, *args, **opts):
        if not settings.DEBUG and not opts["force"]:
            raise CommandError("seed_dev is for development only (set DJANGO_DEBUG=1 or pass --force).")
        random.seed(opts["seed"])
        if User.objects.exists():
            if not opts["reset"]:
                raise CommandError("Data already exists. Use --reset to wipe it.")
            self._wipe()
        with transaction.atomic():
            self._seed()
        self.stdout.write(self.style.SUCCESS(f"Seeded. Login: director@tracking.local / {PASSWORD}"))

    def _wipe(self):
        tables = connection.introspection.django_table_names(only_existing=True, include_views=False)
        keep = {"django_migrations"}
        with connection.cursor() as c:
            c.execute("TRUNCATE " + ", ".join(f'"{t}"' for t in tables if t not in keep) + " RESTART IDENTITY CASCADE")
        import shutil

        shutil.rmtree(settings.PRIVATE_STORAGE_ROOT, ignore_errors=True)

    def _seed(self):
        now = timezone.now()
        today = timezone.localdate()
        s = DivisionSettings.load()
        s.organization_name = "Namuna davlat qo‘mitasi"
        s.division_name = "Strategik rejalashtirish va monitoring bo‘limi"
        s.report_footer = "TRACKING — ichki foydalanish uchun"
        s.report_signature_lines = ["Bo‘lim boshlig‘i D. Rahimov"]
        s.save()
        users = []
        for email, name, pos, role, color in PEOPLE:
            u = User.objects.create_user(email=email, password=PASSWORD, full_name=name, position=pos, role=role,
                                         avatar_color=color, is_staff=role == "director")
            users.append(u)
        director, emps = users[0], users[1:]

        doc_count = 0

        def upload(task, actor, kind_link, title, fmt=None, version_of=None):
            nonlocal doc_count
            fmt = fmt or random.choice(["docx", "pdf", "xlsx"])
            if version_of:
                n = version_of.versions.count() + 1
                _new_version(version_of, make_file(title, fmt, n), actor, "Tuzatilgan variant")
                return version_of
            doc = Document.objects.create(
                code=Sequence.next("DOC"),
                title=title, category="task_result" if kind_link == "result" else "task_supporting",
                responsible=task.primary_executor if task else actor, uploaded_by=actor,
                visibility="tasks" if task else "division", document_date=today,
            )
            _new_version(doc, make_file(title, fmt), actor, "Dastlabki variant")
            if task:
                DocumentTaskLink.objects.create(document=doc, task=task, kind=kind_link, linked_by=actor)
            doc_count += 1
            return doc

        plan_dist = (["completed"] * 22 + ["in_progress"] * 13 + ["new"] * 7 + ["under_review"] * 4
                     + ["awaiting_approval"] * 5 + ["changes_requested"] * 4 + ["on_hold"] * 2 + ["cancelled"] * 2
                     + ["overdue"] * 6)
        random.shuffle(plan_dist)
        timelines = []
        tasks = []
        for i, target in enumerate(plan_dist):
            title = TITLES[i % len(TITLES)]
            executor = emps[i % len(emps)]
            supervisor = None
            if i % 4 == 0:
                supervisor = random.choice([e for e in emps if e != executor])
            created_days_ago = random.randint(3, 45)
            if target in ("completed", "cancelled"):
                due = now - timedelta(days=random.randint(0, created_days_ago - 1), hours=random.randint(0, 8))
            elif target == "overdue":
                due = now - timedelta(days=random.randint(1, 9), hours=random.randint(1, 6))
            elif target == "new":
                due = now + timedelta(days=random.randint(0, 20), hours=random.randint(1, 8))
            else:
                due = now + timedelta(days=random.randint(-2, 14), hours=random.randint(1, 8))
            data = {
                "title": title,
                "description": f"<p>{title}. Natija bo‘lim rahbariga taqdim etilsin.</p>",
                "primary_executor": executor,
                "due_at": due.replace(minute=0, second=0, microsecond=0),
                "priority": random.choice(["urgent", "high", "normal", "normal", "normal", "low"]),
                "supervisor": supervisor,
                "category": random.choice(["Hisobot", "Xat", "Tahlil", "Ichki hujjat", "Monitoring"]),
                "checklist": random.choice(CHECKLISTS) if i % 3 else [],
                "additional_executors": [emps[(i + 3) % len(emps)]] if i % 9 == 0 else [],
                "visibility": "participants" if i % 11 == 0 else "division",
            }
            task = create_task(data, director)
            if i % 5 == 0:
                upload(task, director, "supporting", f"Topshiriq materiallari — {title}", "pdf")
            tasks.append(task)
            steps = [created_days_ago]

            def act(fn, actor, **kw):
                fn(Task.objects.get(pk=task.pk), actor, **kw)

            if target != "new":
                act(workflow.start, executor)
                for item in task.checklist.all():
                    if target not in ("in_progress", "overdue") or random.random() < 0.5:
                        item.is_done, item.done_by, item.done_at = True, executor, now
                        item.save()
                if target in ("in_progress", "overdue"):
                    Task.objects.filter(pk=task.pk).update(progress=random.choice([10, 30, 50, 70]))
            if target in ("completed", "under_review", "awaiting_approval", "changes_requested"):
                res = upload(task, executor, "result", f"Natija — {title}")
                act(workflow.submit, executor, note="Natija ilova qilindi.")
                correction = target == "changes_requested" or (target == "completed" and i % 4 == 1)
                if correction:
                    reviewer = Task.objects.get(pk=task.pk)
                    r = reviewer.supervisor or director
                    act(workflow.request_changes, r, reason="Jadvaldagi ko‘rsatkichlarni oxirgi ma’lumotlar bilan yangilang.")
                    if target == "completed":
                        upload(task, executor, "result", res.title, version_of=res)
                        act(workflow.submit, executor, note="Tuzatishlar kiritildi.")
                if target in ("completed", "awaiting_approval"):
                    t = Task.objects.get(pk=task.pk)
                    if t.status == "under_review":
                        act(workflow.supervisor_accept, t.supervisor, comment="Tekshirildi, tasdiqlashga tavsiya etiladi.")
                if target == "completed":
                    act(workflow.approve, director, comment="Tasdiqlandi.")
                if target == "awaiting_approval":
                    t = Task.objects.get(pk=task.pk)
                    if t.status == "under_review":
                        act(workflow.supervisor_accept, t.supervisor, comment="Ko‘rib chiqildi.")
            if target == "on_hold":
                act(workflow.hold, director, reason="Qo‘shimcha ma’lumot kutilmoqda.")
            if target == "cancelled":
                act(workflow.cancel, director, reason="Topshiriq dolzarbligini yo‘qotdi.")
            if random.random() < 0.45:
                for k in range(random.randint(1, 3)):
                    author = random.choice([executor, director] + ([supervisor] if supervisor else []))
                    Comment.objects.create(task=task, author=author, body=f"<p>{random.choice(COMMENTS)}</p>")
            timelines.append((task.pk, created_days_ago, target))

        # Backdate histories so analytics and timelines look realistic.
        for pk, days_ago, target in timelines:
            start = now - timedelta(days=days_ago, hours=random.randint(0, 6))
            t = Task.objects.get(pk=pk)
            end = t.completed_at and min(now - timedelta(hours=1), max(start + timedelta(hours=6), t.due_at - timedelta(hours=random.randint(-30, 30))))
            span_end = end or (now - timedelta(hours=random.randint(1, 30)))
            if span_end <= start:
                span_end = start + timedelta(hours=8)
            changes = list(StatusChange.objects.filter(task_id=pk).order_by("id").values_list("id", flat=True))
            acts = list(ActivityEvent.objects.filter(task_id=pk).order_by("id").values_list("id", flat=True))
            n = max(len(changes), 1)
            stamps = [start + (span_end - start) * (k / max(n - 1, 1)) for k in range(n)]
            for cid, ts in zip(changes, stamps):
                StatusChange.objects.filter(pk=cid).update(created_at=ts)
            for k, aid in enumerate(acts):
                ts = start + (span_end - start) * (k / max(len(acts) - 1, 1))
                ActivityEvent.objects.filter(pk=aid).update(created_at=ts)
            upd = {"created_at": start, "start_date": timezone.localdate(start)}
            if t.started_at:
                upd["started_at"] = stamps[1] if len(stamps) > 1 else start
            if t.completed_at:
                upd["completed_at"] = span_end
            if t.cancelled_at:
                upd["cancelled_at"] = span_end
            if t.submitted_at:
                upd["submitted_at"] = stamps[-2] if len(stamps) > 2 else span_end
            Task.objects.filter(pk=pk).update(**upd)
            t.submissions.update(submitted_at=upd.get("submitted_at", span_end))

        # Extension requests
        for t in Task.objects.filter(status="in_progress", due_at__gt=now)[:2]:
            workflow.request_extension(t, t.primary_executor, t.due_at + timedelta(days=5),
                                       "Hududlardan ma’lumotlar kechikib kelmoqda.")

        # Permanent responsibilities
        for title, emp, freq in [
            ("Kiruvchi hujjatlar reyestrini yuritish", emps[0], "weekly"),
            ("Amaldagi shartnomalar ijrosini monitoring qilish", emps[2], "monthly"),
            ("Haftalik operativ ma’lumotlarni yuritish", emps[4], "weekly"),
        ]:
            create_task({"title": title, "primary_executor": emp, "task_type": "permanent", "checkpoint_frequency": freq,
                         "priority": "high", "description": "<p>Doimiy mas’uliyat. Davriy hisobot taqdim etiladi.</p>"},
                        director)

        # Recurring templates (first occurrences generated by the scheduler)
        from apps.tasks.models import RecurringTemplate
        from datetime import time

        monday = today - timedelta(days=today.weekday())
        for title, emp, freq, start in [
            ("Haftalik ijro holati bo‘yicha ma’lumot", emps[1], "weekly", monday - timedelta(days=14) + timedelta(days=4)),
            ("Oylik faoliyat hisobotini taqdim etish", emps[3], "monthly", today.replace(day=1) - timedelta(days=1)),
            ("Choraklik statistik hisobot", emps[5], "quarterly", today.replace(day=1)),
        ]:
            RecurringTemplate.objects.create(
                title=title, primary_executor=emp, approver=director, frequency=freq, interval=1, start_date=start,
                next_run_date=start, due_time=time(18, 0), created_by=director, priority="normal",
            )
        generate_recurring(today)
        generate_checkpoints(today)

        # Standalone registry documents
        for title, cat, reg in [
            ("Vazirlikdan kelgan xat — hisobot muddatlari to‘g‘risida", "incoming", "01-12/4581"),
            ("Hududiy boshqarmalarga yuborilgan xat", "outgoing", "02-07/1190"),
            ("Bo‘lim yig‘ilishi bayonnomasi", "minutes", ""),
            ("Ish yuritish bo‘yicha yo‘riqnoma", "instruction", ""),
            ("Hisobot shabloni (choraklik)", "template", ""),
            ("Oylik faoliyat hisoboti", "report", ""),
            ("Hamkor tashkilotdan kelgan taklif", "incoming", "01-12/4620"),
            ("Ichki xizmat yozuvi", "internal", "ИХ-77"),
        ]:
            doc = upload(None, random.choice(users), "", title, random.choice(["pdf", "docx"]))
            doc.category, doc.registration_number = cat, reg
            doc.tags = random.sample(["muhim", "2026", "hisobot", "xat", "shablon"], 2)
            doc.save()
        # A restricted document visible only to its uploader + director (used by the e2e permission test)
        confidential = upload(None, director, "", "Maxfiy: kadrlar masalasi bo‘yicha ma’lumotnoma", "pdf")
        confidential.visibility, confidential.category = "restricted", "internal"
        confidential.save()
        # One version pending director approval
        tmpl = Document.objects.filter(category="template").first()
        _new_version(tmpl, make_file(tmpl.title, "docx", 2), emps[1], "Yangilangan shablon")
        v = tmpl.current_version
        v.approval_status = "pending"
        v.save()

        # Weekly plans: last week closed, this week mixed states
        for idx, emp in enumerate(emps):
            for week, state in [(monday - timedelta(days=7), "closed"), (monday, ["draft", "submitted", "approved"][idx % 3])]:
                plan = WeeklyPlan.objects.create(user=emp, week_start=week, state=state,
                                                 submitted_at=now if state != "draft" else None,
                                                 approved_at=now if state in ("approved", "closed") else None,
                                                 approved_by=director if state in ("approved", "closed") else None,
                                                 summary="Rejadagi ishlar asosan bajarildi." if state == "closed" else "")
                mine = list(Task.objects.filter(primary_executor=emp).exclude(task_type="permanent").order_by("due_at")[:4])
                for k, t in enumerate(mine):
                    st = "planned"
                    if state == "closed":
                        st = "done" if t.status == "completed" else "not_done"
                    WeeklyPlanItem.objects.create(plan=plan, task=t, planned_day=week + timedelta(days=k % 5),
                                                  expected_result="Natija tasdiqlangan holda taqdim etiladi.", state=st,
                                                  explanation="Ma’lumotlar to‘liq kelmadi." if st == "not_done" else "", order=k)
                if state != "closed" and idx % 2 == 0:
                    WeeklyPlanItem.objects.create(plan=plan, title="Hamkasblar bilan uslubiy uchrashuv", is_proposal=True,
                                                  planned_day=week + timedelta(days=3), expected_result="Kelishilgan takliflar",
                                                  order=9)
        self.stdout.write(f"Users: {User.objects.count()}  Tasks: {Task.objects.count()}  Documents: {Document.objects.count()}")
