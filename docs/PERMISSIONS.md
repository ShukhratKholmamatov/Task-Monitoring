# Permissions

All checks are enforced by the backend (`apps/tasks/access.py`, `apps/documents/access.py`). The frontend only hides
controls the API would reject; it never grants anything. Resources a user cannot see return **404** (not 403) so their
existence is not revealed — including through search, autocomplete, notifications and calendar.

## Account types
| | Director | Employee |
|---|---|---|
| See tasks | all non-draft tasks (+ own drafts) | per visibility rules below |
| Create tasks | yes | yes (shared tasks only if *Employees can create shared tasks* is on) |
| Manage accounts, invitations, settings, recurring templates, delegations | yes | no |
| Audit log, Analytics, division reports | yes | no (own reports only) |
| Approve weekly plans, document versions | yes | no |

At least one active director must always exist (role changes and deactivation are guarded). No public registration —
accounts are created only from invitations (single-use, hashed token, 72 h TTL).

## Task-specific responsibilities
Independent of account type: **creator, assigner, primary executor, additional executors, supervisor, final approver
(default: director), watchers**. One person can be executor on one task and supervisor on another.

## Task visibility
| Visibility | Who can see |
|---|---|
| `division` | everyone, except users with an explicit `none` permission |
| `participants` | executors, supervisor, approver, creator, assigner, watchers, explicitly granted users |
| `restricted` | the core participants and explicitly granted users only |

Drafts are visible only to their creator.

## Access levels (`TaskPermission`, `DocumentPermission`)
`editor` > `commenter` > `viewer` > `none`. Effective level for a task:
- director, creator, assigner → **manage** (edit everything, workflow management, permissions)
- executors → edit progress/checklist, upload results, submit, request extensions
- supervisor/approver → review/approve at their stage
- others on division tasks → the division default (`division_task_default_access`, default *commenter*), overridden by an explicit grant

Workflow actions are additionally gated by role **and** status (`TaskRoles.actions()`), e.g. only the primary executor
submits, only the supervisor (or director) decides at *Under review*, only the approver (or director) at *Awaiting approval*.

## Documents
| Visibility | Who can see |
|---|---|
| `division` | everyone (minus explicit `none`) |
| `tasks` | anyone who can see at least one linked task |
| `restricted` | uploader, responsible employee, director, explicit grants |

Uploading a new version requires `editor`. Changing visibility/permissions or archiving: uploader or director.
Downloads are permission-checked on every request, logged (`DownloadEvent` + audit) and served with
`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and a sandbox CSP.

## Delegation
A temporary delegation reassigns the from-user's active tasks (as primary executor) to the to-user for the period and
restores them afterwards. It grants **no** additional document access beyond what the reassigned tasks imply.

## Tests
`backend/tests/test_auth.py`, `test_tasks.py`, `test_modules.py` cover role checks, task visibility, restricted documents,
search filtering, and the E2E scenario verifies an unauthorized employee is denied in UI and API.
