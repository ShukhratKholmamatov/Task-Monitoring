# PROGRESS

Living status file. Update after every milestone so a new session can continue without transcript archaeology.
The original brief is summarised in `docs/PRODUCT_REQUIREMENTS.md`. Commands are in `CLAUDE.md`.

## Current phase
Phases 1–5 implemented end to end (backend, frontend, infrastructure, docs). Phase 6 (security & polish) largely done;
Docker stack verified end to end on 2026-12-17. See *Remaining*. Nothing has been committed to git yet (repository has no commits).

## Implemented
### Backend (Django 5.2 + DRF)
- Accounts: director/employee, invitations, password reset, lockout, sessions list/revoke, TOTP 2FA, delegations.
- Tasks: quick + advanced create, workflow state machine with supervisor/approver stages and correction loop,
  `expected_status` guard (409), checklist with attribution, subtasks, dependencies (by code or id), deadline history,
  extension requests, recurring templates, permanent responsibilities with checkpoints, bulk actions, Excel export.
- Documents: registry, versions (SHA-256), task links, permissions, notes, approvals, private storage + X-Accel downloads,
  upload validation (allow-list, signature, size, optional ClamAV).
- Weekly planning, Approval Center, notifications (+ i18n), saved views, global search (permission-filtered), audit log.
- Reports (division 9-section, employee, completed, overdue, upcoming, documents, approvals, weekly) in PDF/XLSX/DOCX/CSV;
  analytics with metric definitions; dashboards (director & employee); scheduler (recurrence, checkpoints, reminders,
  summaries, delegation expiry); optional Telegram.

### Frontend (React + TS + Vite)
All routes from the brief: dashboard (director/employee), my work, tasks (list / table / Kanban / timeline, filters,
quick filters, saved views, bulk actions, inline edit, column prefs, Excel), task detail, weekly plan (overview grid +
compact list, plan editing, closing, carry forward), approvals, documents (registry, upload dialog, detail with private
preview & versions & permissions), calendar (month/week/agenda), team, employee profile, reports, analytics, notifications,
archive, settings (profile, security incl. 2FA & sessions, notifications/Telegram, division, recurring templates,
delegations), audit, auth pages (login + 2FA, invitation, password reset). uz/ru/en, light/dark, shortcuts.

### Infrastructure
`docker-compose.yml` (db, backend, scheduler, nginx HTTPS, backup, optional clamav), backend Dockerfile, nginx image
(builds SPA), `infrastructure/backup/backup.sh`, `scripts/backup.sh|restore.sh|make-cert.sh`, `.env.example`.

## Session 2026-12-17
- **Docker end-to-end**: built and ran the full stack (`docker compose up -d --build`) and smoke-tested through nginx/HTTPS
  (details in `TESTING.md`). Fixed two nginx defects found there:
  - Security headers (HSTS, CSP, X-Frame-Options, …) were missing on the SPA, assets and files — nginx drops inherited
    `add_header`s in any location that defines its own. Moved them to `infrastructure/nginx/security-headers.conf`,
    included in every such location; duplicates from Django are hidden on `/api/`.
  - X-Accel keeps only a few upstream headers, so Django's strict `sandbox` CSP for files was replaced by the SPA CSP in
    production. `/_private/` now sends the file policy itself.
- Kanban on touch: `MouseSensor` (6 px) + `TouchSensor` (250 ms long-press) so swipes scroll instead of dragging.
- `window.confirm` replaced by a styled `ConfirmDialog` (`components/ui.tsx`) for deactivation and template deletion.
- Frontend unit tests added (Vitest, 24 tests); Kanban drop logic moved to `src/lib/board.ts` to be testable.
- Results: backend pytest 39 passed; vitest 24 passed; tsc clean; vite build OK; Playwright E2E 1 passed (38 s).

## Tests executed (2026-12-15)
- Backend `pytest`: **39 passed** (auth 9, tasks 15, modules 15).
- Frontend `tsc -b --noEmit`: clean. `vite build`: OK (initial JS ≈175 KB gzip; editor/charts lazy).
- Playwright E2E main scenario (`frontend/e2e/workflow.spec.ts`): **1 passed** (39.6 s), all 24 steps of the brief.
- Backup → restore drill against the dev DB: counts identical, 67/67 files byte-identical.
- `docker compose config`: valid. (Images built and run end to end on 2026-12-17 — see Session 2026-12-17.)
- Visual check in Chrome (1440 px): login, director dashboard, table, Kanban, task detail, weekly plan, approvals,
  document detail. Responsive scan of 27 routes at 390 px / 1024 px via iframes: no page-level overflow.

## Remaining
- [x] `docker compose up --build` + HTTPS smoke test incl. X-Accel downloads (2026-12-17, local Docker Desktop).
- [ ] Visual pass on the employee dashboard, calendar, team/profile, reports, analytics, settings in both themes; dark-mode contrast check.
- [ ] Real-device mobile check (only iframe-simulated so far). Kanban now uses a long-press TouchSensor — confirm on a phone.
- [ ] Russian/English strings were written alongside Uzbek; a native-speaker review of Uzbek wording is advisable.
- [ ] Optional: DB-level audit immutability (grant INSERT/SELECT only), locally processed full-text document search.
- [x] Frontend unit tests (Vitest; pure logic only — no component tests yet).

## Known issues / notes
- HTTP→HTTPS redirect uses `https://$host$request_uri`, i.e. assumes HTTPS on 443. With a non-default `HTTPS_PORT`, open the
  HTTPS URL directly.
- Threaded `runserver` keeps idle DB connections — run dev server with `DB_CONN_MAX_AGE=0` (gunicorn in production is bounded).
- Chrome autofill may pre-fill the login form visually without React state; the Sign-in button stays disabled until typed.

## Bugs fixed this session
- `annotate_overdue` named its annotation `is_overdue`, clashing with the model property → `overdue_flag`.
- Dashboard status counts collapsed to 1 per status (grouping over `visible_tasks().distinct()`) → grouped over a pk subquery; regression test added.
- Dependencies endpoint accepted only numeric ids → accepts task codes.
- Frontend showed document versions and submissions oldest-first and read the *oldest* review for the correction banner → API order (newest first) respected.
- Grid children overflowed at 390 px → global `.grid > * { min-width: 0 }`.
- Uzbek relative times rendered in English (browser lacks `uz` Intl data) → custom phrasing.

## Decisions
- Plane (v1.5.1, AGPL-3.0) used only as UX/architecture reference; no code copied (`PLANE_RESEARCH.md`).
- No Redis/Celery/MinIO: DB-backed scheduler, local private storage with X-Accel.
- Session-cookie auth + CSRF; SPA reads `tracking_csrftoken`.
- E2E uses its own database `tracking_e2e` and the installed Chrome (`channel: chrome`).
