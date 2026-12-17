# Architecture

TRACKING is a **modular monolith** sized for one division (≈8 users). No microservices, queues, Redis or Celery:
PostgreSQL plus a private file directory is the whole state.

```
Browser (director + employees)
        │ HTTPS (private network / VPN)
      Nginx ── serves the built SPA, proxies /api, serves private files only via X-Accel (internal location)
        │
   Django + DRF (gunicorn)          Scheduler (same image, `manage.py run_scheduler`)
        │                                   │
   PostgreSQL 16  ◄─────────────────────────┘
   Private file volume (/data/private)      Backup container → ./backups (pg_dump + tar + config, verified)
```

## Backend apps (`backend/apps/`)
| App | Responsibility |
|---|---|
| `accounts` | User (role director/employee), invitations, password reset tokens, login attempts/lockout, session registry & revocation, TOTP 2FA, temporary delegations |
| `core` | Division settings (singleton), human-readable sequences (`TRK-YYYY-NNNNN`, `DOC-YYYY-NNNNN`), audit log, activity timeline, notifications (+ server-side i18n for outbound text), saved views, labels, global search, approvals inbox, Telegram link/webhook, scheduled-job run ledger |
| `tasks` | Tasks, participants, explicit permissions, checklist, dependencies, submissions & reviews, status/deadline history, extension requests, recurring templates, permanent-responsibility checkpoints, reminder log. `access.py` = authorization, `workflow.py` = state machine, `services.py` = create/update/annotations, `scheduler.py` = periodic jobs |
| `documents` | Registry, versions (SHA-256, size, mime), task links (supporting/result), permissions, notes, download events. `storage.py` validates (extension allow-list, magic-byte signature, size, optional ClamAV) and writes to private storage |
| `planning` | Weekly plans, items linked to tasks (never copies), reviews, closing and carry-forward |
| `reports` | Dashboard/team/calendar/analytics data (`data.py`), localized report builder (`builder.py`), PDF/XLSX/DOCX/CSV renderers (reportlab, openpyxl, python-docx — all local, no external services) |

Cross-cutting rules:
- **Authorization** is computed per request from the user and the resource (`TaskRoles`, `visible_tasks`, `visible_documents`). See `PERMISSIONS.md`.
- **Workflow** changes only via explicit endpoints that call `workflow.*` inside a transaction with a row lock and an optional `expected_status` guard (409 on stale decisions). See `TASK_WORKFLOW.md`.
- **Requests are atomic** (`ATOMIC_REQUESTS=True`).
- **History** (`StatusChange`, `DeadlineChange`, `Review`, `Submission`, `ActivityEvent`, `AuditEvent`, `CommentRevision`) is append-only.

## Scheduler
`python manage.py run_scheduler --interval 60` loops over `scheduler.run_all()`:
recurring task generation (idempotent; unique `(template, occurrence_date)`), checkpoint creation, deadline reminders
(deduplicated by `ReminderLog (task, user, kind, due_at)`), delegation expiry, director daily summary and weekly summary
(once per period via `ScheduledJobRun (job, period_key)` unique constraint). Safe to restart at any time.

## Frontend (`frontend/src/`)
- `App.tsx` routes (pages lazy-loaded), `layout/AppShell.tsx` (sidebar, header, search, notifications, shortcuts).
- `lib/api.ts` fetch wrapper (session cookie + `X-CSRFToken`), `lib/auth.tsx` (`/auth/me` is the source of truth), `lib/format.ts` (Asia/Tashkent formatting).
- Server state via TanStack Query; no business data in localStorage (only UI prefs: theme, language, sidebar).
- `components/WorkflowDialog.tsx` is the single path for workflow actions (task page, Kanban drop, Approval Center).
- Bundle: initial ≈175 KB gzip; editor (Tiptap) and charts (Recharts) load only on pages that need them.

## Decisions
- **Django + DRF** over Node: mature auth/sessions/CSRF/migrations/admin-free ORM; matches Plane's backend choice.
- **Session cookies** (HttpOnly, SameSite=Lax) instead of JWT: simplest secure option for a same-origin SPA; enables server-side revocation.
- **DB-backed scheduler** instead of Celery/Redis: jobs are light, idempotent and per-minute granularity is enough.
- **Local private storage** instead of MinIO: one server, X-Accel-Redirect gives efficient permission-checked downloads.
- **Previews in-browser** from authenticated blobs (PDF/images/text); no conversion services (documents never leave the server).
