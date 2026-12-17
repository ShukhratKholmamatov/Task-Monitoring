# Task workflow

Statuses: `draft, new, in_progress, under_review, changes_requested, awaiting_approval, on_hold, completed, cancelled`.
**Overdue is not a status** — it is computed (`due_at < now`, not closed/draft, not permanent) and shown as a flag.

```
draft ──publish──► new ──start──► in_progress ──submit──► under_review ──accept──► awaiting_approval ──approve──► completed
                    ▲               │      ▲                 │  (supervisor)             │ (approver/director)
                    │             hold     │            changes/reject               changes/reject
                 resume             ▼      └──── changes_requested ◄──┴─────────────────────┘
                                 on_hold          (resubmit allowed)
 any open state ──cancel (reason)──► cancelled        completed/cancelled ──reopen──► in_progress
```

Variants decided at submit time (`workflow.submit`):
- supervisor set → `under_review` (supervisor notified)
- no supervisor, `requires_approval` → `awaiting_approval` (approver notified)
- no approval required → `completed` immediately (simplified workflow)

## Endpoints (all `POST /api/v1/tasks/{code}/…`)
| Action | Endpoint | Body |
|---|---|---|
| publish | `publish/` | |
| start / resume | `start/` | |
| submit | `submit/` | `note`, `version_ids` (defaults to current version of every result document) |
| supervisor decision | `review/` | `decision: accept\|changes\|reject`, `comment` |
| final approval | `approve/` | `comment` |
| request corrections | `request-changes/` | `reason` (required) |
| reject | `reject/` | `reason` (required) → back to `in_progress` |
| hold / cancel / reopen | `hold/`, `cancel/` (reason required), `reopen/` | |

Every action accepts `expected_status`; if the task moved on meanwhile the server answers **409** — this prevents
duplicate approval decisions from two tabs or two reviewers. Status can never be set via `PATCH`.
Kanban drops re-read the task and only offer the action the server lists in `can.actions`; actions needing input open the same dialog as the task page.

## Correction history
Each submission is a `Submission` (number 1, 2, …) referencing the exact `DocumentVersion`s submitted. Reviews are
`Review` rows (stage `supervisor`/`approval`, decision, comment). Requesting changes keeps the submission and its document
versions; the employee uploads a new version (v2) and resubmits as submission #2. The approval is recorded on the
specific submission, so "approved" always points at the exact files that were approved.

## Deadlines
`original_due_at` is kept forever; `due_at` is the current approved deadline. Every change writes `DeadlineChange`
(old, new, actor, reason, optional extension request). Employees request extensions (`POST deadline-extensions/`:
proposed date, reason, optional document); the director/approver decides (`POST /deadline-extensions/{id}/decide/`).
Reminders are keyed by the deadline value, so moving a deadline re-arms reminders automatically.

## Progress
Checklist progress (`done/total`, with who completed each item and when) where a checklist exists; otherwise a
self-reported percentage, labelled as such. Reaching 100% never completes a task — only the workflow does.

## Recurring & permanent work
- Recurring templates (daily/weekly/monthly/quarterly/annually/every N days) generate one task per occurrence with its
  own history, deadline and approval. Unique `(template, occurrence_date)` prevents duplicates; templates can be paused/edited.
- Permanent responsibilities have no endless deadline; they get periodic `Checkpoint`s (report → accept).
