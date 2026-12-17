# CLAUDE.md — working on TRACKING

Private task/document/approval platform for ONE division (1 director + ~7 employees). Not multi-tenant, by design.
Read `docs/PROGRESS.md` first: it says what is done, what is left, and how things were verified.

## Layout
- `backend/` — Django 5.2 + DRF modular monolith. Apps: `accounts`, `core`, `tasks`, `documents`, `planning`, `reports`.
- `frontend/` — React 18 + TS + Vite + Tailwind + TanStack Query/Table + dnd-kit + Tiptap + Recharts + i18next.
- `infrastructure/` — nginx image (builds SPA), backup script. `scripts/` — backup/restore/cert helpers.
- `tests/e2e/` — Playwright scenario (runs from `frontend/`). Backend tests live in `backend/tests/`.
- `docs/` — architecture, schema, permissions, workflow, security, deployment, testing, design system.

## Local dev
```
docker start tracking-pg-dev            # Postgres 16 on 127.0.0.1:5442 (tracking/tracking_dev)
cd backend && DJANGO_DEBUG=1 .venv/Scripts/python manage.py runserver 127.0.0.1:8000
cd frontend && npx vite                  # http://localhost:5173, proxies /api to :8000
```
Seed (dev only): `DJANGO_DEBUG=1 .venv/Scripts/python manage.py seed_dev --reset --force` → `director@tracking.local` / `Tracking2026!`
(also malika, javohir, nodira, sardor, gulnora, bekzod, zarina @tracking.local).

## Verify before claiming done
- `cd backend && DJANGO_DEBUG=1 .venv/Scripts/python -m pytest -p no:warnings`
- `cd frontend && npx tsc -b --noEmit && npx vite build && npm test`
- `cd frontend && npx playwright test` (own DB `tracking_e2e`, ports 8001/5174, installed Chrome)

## Rules that matter
- Every permission check is server-side (`apps/tasks/access.py`, `apps/documents/access.py`). The UI only hides what the API already forbids.
- Status changes only through explicit workflow actions in `apps/tasks/workflow.py` (pass `expected_status` to avoid double decisions → 409).
- Overdue is a computed flag (`services.overdue_q`), never a status; don't double count it.
- `visible_tasks()` returns a `.distinct()` queryset — never `values().annotate(Count)` on it directly (see `reports/data.status_counts`).
- Files live in private storage; downloads go through `DownloadView` (X-Accel in production). Never add public media URLs.
- UI strings: `frontend/src/i18n/strings.ts`, one entry `[uz, ru, en]` per key. Uzbek (Latin) is the default.
- Timestamps stored UTC, shown in Asia/Tashkent (`frontend/src/lib/format.ts`). Avoid `Array.prototype.at` etc. (older office browsers).
- Audit events are append-only; don't log secrets or document contents.
