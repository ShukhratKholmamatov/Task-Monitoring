# Plane research

## Revision inspected
`makeplane/plane`, latest release **v1.5.1** at the time of inspection (December 2026), default branch `preview`,
license file **AGPL-3.0** (Community Edition). Inspected via the public GitHub API: repository metadata, release list,
`apps/api/plane/db/models/` and the web app's top-level structure. Docs at docs.plane.so / developers.plane.so were
used for UX behaviour.

## Architectural findings
- Backend: Django + DRF, PostgreSQL, Redis + Celery workers, RabbitMQ, MinIO/S3 for files, separate live/collab server.
- Frontend: React/Next.js monorepo (`apps/web`, `apps/space`, `apps/admin`), MobX stores, Tiptap-based editor package.
- Data model is workspace → project → issue (work item) with states per project, cycles, modules, labels, estimates,
  activities, comments with reactions, attachments, views, notifications, many integrations.
- Multi-tenant (workspaces, members, roles), designed for large teams and public SaaS.

## Useful UX patterns adopted
- Compact collapsible sidebar; global command/search (Ctrl+K); `N` to create.
- Issue list with ID + title + properties at a glance; spreadsheet view with resizable/hideable columns; Kanban with
  drag between state columns; calendar; simple Gantt-like timeline.
- Detail page = main content (title, rich description, sub-items, comments, activity) + right-hand properties panel.
- Human-readable identifiers (Plane: `PROJ-123`; TRACKING: `TRK-2026-00001`).
- Activity feed merged with comments; quick filters + saved views.

## What we deliberately did not take
Workspaces/projects/multi-tenancy, cycles/modules/estimates, per-project custom states, integrations, real-time collab
server, Redis/Celery/RabbitMQ/MinIO. TRACKING has one division, a fixed approval workflow (supervisor → director),
document registry with versioning, weekly plans and reports — none of which Plane has in this form.

## Reusable dependencies
Same permissive-licensed building blocks Plane uses, chosen independently: Django/DRF (BSD), PostgreSQL, Tiptap (MIT),
dnd-kit-style drag & drop (MIT), Lucide icons (ISC). Additional: TanStack Query/Table (MIT), Radix (MIT), Recharts (MIT),
i18next (MIT), reportlab (BSD), openpyxl (MIT), python-docx (MIT), nh3 (MIT), argon2-cffi (MIT), PyOTP (MIT).

## Licensing considerations
Plane CE is AGPL-3.0. Copying its code into this (internal, potentially proprietary) product would impose AGPL
obligations. **No Plane source code was copied.** Plane served only as UX and architectural reference; all code here
was written independently. Plane's commercial-only features were not reproduced.

## Recommended approach (followed)
Independent modular monolith on Django/DRF + React, PostgreSQL only, DB-backed scheduler, private local file storage,
Docker Compose deployment.
