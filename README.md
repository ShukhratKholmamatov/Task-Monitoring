# TRACKING

A private digital workspace for one division: a director and their employees. It brings task assignment,
execution tracking, document management, supervisor review and director approval, weekly work planning,
reminders and management reporting into one place.

- **Director**: sees the whole division in seconds, assigns work, reviews and approves results, generates reports.
- **Employees**: see what to do today, collaborate, upload documents, submit results, plan their week.
- Interface in **Uzbek (Latin, default)**, Russian and English. Light and dark themes.

## Quick start (production-like, private server)

Requirements: Docker with Compose, OpenSSL.

```sh
cp .env.example .env              # set DJANGO_SECRET_KEY, POSTGRES_PASSWORD, hosts
sh scripts/make-cert.sh tracking.local
docker compose up -d --build
docker compose exec backend python manage.py create_director --email boss@example.org --name "Full Name"
```

Open `https://tracking.local` (point the name at the server in your DNS/hosts), sign in as the director and
invite employees from **Xodimlar → Xodimni taklif qilish**. Each employee sets their own password via a single-use link.

Backups run daily into `./backups` (see `docs/DEPLOYMENT.md` for restore). No cloud services are required;
the system works fully offline after installation. Telegram notifications are optional and off by default.

## Development

See `CLAUDE.md` for commands, and `docs/` for architecture, permissions, workflow, security and testing.

| Part | Stack |
|---|---|
| Backend | Python, Django 5.2, Django REST Framework, PostgreSQL 16 |
| Frontend | React 18, TypeScript, Vite, Tailwind, TanStack Query/Table, dnd-kit, Tiptap, Recharts, i18next |
| Deployment | Docker Compose, Nginx (HTTPS), scheduled backups |

## Documentation
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md) · [Progress](docs/PROGRESS.md)
- [Architecture](docs/ARCHITECTURE.md) · [Database schema](docs/DATABASE_SCHEMA.md) · [Permissions](docs/PERMISSIONS.md)
- [Task workflow](docs/TASK_WORKFLOW.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Security](docs/SECURITY.md)
- [Deployment & backups](docs/DEPLOYMENT.md) · [Testing](docs/TESTING.md) · [Plane research](docs/PLANE_RESEARCH.md)
