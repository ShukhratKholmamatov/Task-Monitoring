# Product requirements (summary of the master brief)

**TRACKING** is a private platform for exactly one division: one director and ~7 employees (more can be invited; no
hard limit). Not an enterprise / multi-tenant product: no organizations, workspaces, departments, billing or public sign-up.

Goals: no forgotten assignments, no scattered documents, no repetitive manual reporting, clear responsibilities.
The director understands the division's state within 10 seconds; an employee knows what to do today without hunting.

## Scope (status in `PROGRESS.md`)
1. **Accounts & security** — director invites employees; secure passwords, sessions, CSRF, rate limiting, optional 2FA,
   password reset, session revocation, audit log.
2. **Roles** — account types director/employee + task-specific responsibilities (creator, assigner, primary/additional
   executors, supervisor, final approver = director by default, watchers). Resource levels editor/commenter/viewer/none.
3. **Tasks** — IDs `TRK-YYYY-NNNNN`; quick create (title, description, executor, deadline, priority) + advanced settings;
   one-time, recurring (daily…annually, every N days; no duplicates; pausable), permanent responsibilities with
   checkpoints; priorities Tezkor/Muhim/Oddiy/Past; lifecycle with supervisor review and director approval, correction
   loop preserving history, simplified completion; overdue as a computed flag; deadline extensions with history.
4. **Views** — list (grouping), table (resizable/hideable columns, sorting, filters, multi-select, bulk actions, saved
   column prefs, inline edit, Excel export), Kanban (permission-respecting drag & drop), calendar (month/week/agenda,
   per employee), timeline (by employee); rich filters, quick filters and personal saved views.
5. **Task detail** — main content + properties, state-aware primary action, checklist with attribution, subtasks,
   dependencies, supporting vs result documents, submission history, comments (replies, mentions, rich text, edit
   history), activity timeline.
6. **Weekly planning** — employee plans linked to existing tasks (no copies), proposals, submit/approve/adjust, director
   overview grid (employees × days) and compact list, weekly closing (planned/completed/unfinished/unplanned/carried,
   explanations, summary), consolidated weekly report.
7. **Documents** — registry `DOC-YYYY-NNNNN` with categories, metadata, versions (author, time, note, checksum,
   approval), task links without file duplication, drag & drop multi-upload with progress, server validation, private
   storage, secure downloads, in-browser preview, optional malware scanning.
8. **Approval Center** — task reviews/approvals, extension requests, weekly plans, document approvals, returned items;
   approve / request changes / reject with required reasons; duplicate-decision protection.
9. **Team** — directory cards, employee profile (responsibilities, stats, plan, documents, activity), workload overview,
   assign from profile, deactivation without losing history; no surveillance or rankings.
10. **Dashboards** — director (metrics clickable to filtered lists, execution, approvals, workload, deadlines, activity,
    documents, weekly plans); employee (action-focused sections, continue-working action).
11. **Reports & analytics** — weekly/monthly/quarterly/annual/custom, per employee or division, completed/overdue/upcoming,
    document registry, approval history; Excel/PDF/Word/CSV; standard 9-section division report with configurable
    header/footer/signatures; analytics with documented metric definitions.
12. **Notifications** — in-app center with unread counter for all listed events; reminders (3 d, 1 d, 1 h, overdue;
    customizable; deduplicated; follow deadline changes; stop when closed); director daily summary; optional Telegram.
13. **UX** — Uzbek (default) / Russian / English, light/dark, keyboard shortcuts, loading/empty/error/denied states,
    responsive down to 390 px, works on modest office PCs.
14. **Deployment** — Docker Compose, Nginx, HTTPS, local/private server, offline-capable, automated verified backups
    with documented and tested restore.
15. **Testing** — seed data (fictional division), backend tests for all critical workflows, Playwright E2E main scenario.
