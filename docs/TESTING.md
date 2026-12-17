# Testing

## Commands
```sh
docker start tracking-pg-dev                                  # Postgres for tests (port 5442)
cd backend && DJANGO_DEBUG=1 .venv/Scripts/python -m pytest -p no:warnings
cd frontend && npx tsc -b --noEmit && npx vite build
cd frontend && npm test                                       # Vitest unit tests (src/**/*.test.ts)
cd frontend && npx playwright test                            # E2E: fresh DB tracking_e2e, ports 8001 / 5174
```
Playwright uses the locally installed Chrome (`channel: chrome`); set `PW_CHANNEL=` and run `npx playwright install chromium`
to use the bundled browser instead. The E2E launcher (`tests/e2e/serve_backend.py`) drops and recreates `tracking_e2e`
and seeds it — it never touches the dev or production database.

## Backend suite (`backend/tests/`) — 39 tests
| File | Covers |
|---|---|
| `test_auth.py` | login/logout & session tracking, wrong password & lockout, CSRF enforced for session clients, revoked session is logged out, invitation flow, employees cannot invite/manage accounts, deactivation keeps history and blocks login, TOTP 2FA login, director-issued password reset link |
| `test_tasks.py` | quick create defaults (director default approver), sequential IDs, full supervisor workflow with correction & resubmission, no-supervisor path, simplified completion, progress 100% ≠ completed, no direct status writes, executor cannot change deadline/assignee, extension preserves deadline history, overdue as flag, multiple executors & checklist attribution, comments/mentions/edit history, immutable history, bulk actions & Excel export, invalid Kanban-like transitions |
| `test_modules.py` | document upload, versioning & checksums, old versions downloadable, download logging, disallowed file types, restricted documents (detail/download/list/search), task-linked document access, duplicate document decision → 409, weekly plan lifecycle (no task duplication, approval, overview, progress from linked task) and weekly report, dashboard counts match DB (regression), division report in PDF/XLSX/DOCX/CSV, employees blocked from division reports, search permissions, recurring generation without duplicates & pause, reminders deduplicated / re-armed on deadline change / stopped on completion |

## Frontend unit tests (Vitest) — 24 tests
Run in Node with `TZ=America/Los_Angeles` so any accidental use of the machine time zone fails.
| File | Covers |
|---|---|
| `src/lib/format.test.ts` | Asia/Tashkent day boundaries & times, datetime-local round trip, day arithmetic across month/year/leap day, Monday week start, Uzbek month names & relative times, `dueInfo` (server overdue flag trusted, hours vs days, completed on time/late, no deadline, tomorrow/N days) |
| `src/lib/board.test.ts` | Kanban drop → workflow action; never skips the approver; never offers an action the server did not allow |
| `src/lib/api.test.ts` | query-string building, error message precedence |
| `src/i18n/strings.test.ts` | every key has uz/ru/en text, same `{{vars}}` in all languages, Uzbek uses o‘/g‘ (not ASCII quotes) |

## End-to-end (`frontend/e2e/workflow.spec.ts`)
The product brief's main scenario, through the real UI and API: director creates a task (executor, supervisor, deadline,
checklist, supporting document) → employee 1 adds it to the weekly plan, starts, completes the checklist, uploads a
result, submits → employee 2 requests corrections → employee 1 uploads v2 and resubmits → employee 2 accepts →
director approves → task completed; asserts the approval references v2 and v1 is preserved, dashboard completed count
+1, weekly plan item done, a report downloads, the audit log has create/status/approve events, and an unauthorized
employee is denied a restricted document in UI and API.

## Other verification
- **Backup/restore**: performed against the dev database (see `DEPLOYMENT.md` → Restore test).
- **Visual check** (Chrome, 2026-12-15): login, director dashboard, table, Kanban (drag start → in progress via server),
  task detail, weekly plan overview, Approval Center, document detail with private PDF preview.
- **Responsive**: all 27 routes rendered at 390 px and 1024 px widths in same-origin iframes; no page-level horizontal
  overflow after the grid `min-width` fix (wide tables/board scroll inside their own containers).

## Docker smoke test (2026-12-17)
`docker compose up -d --build` from a clean `.env`, then over HTTPS through nginx: SPA + deep links, login with CSRF,
document upload, download via X-Accel (bytes identical), anonymous download/`me` → 403, direct `/_private/` → 404,
security headers present exactly once on SPA, assets, API and files; scheduler records job runs; backup container
writes a verified archive.

## Last results
See `PROGRESS.md` → Tests executed.
