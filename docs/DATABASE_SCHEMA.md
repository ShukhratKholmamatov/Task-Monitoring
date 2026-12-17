# Database schema

PostgreSQL 16. Generated from the Django models (`backend/apps/*/models.py`); migrations in `apps/*/migrations/`.
All timestamps are `timestamptz` (UTC). `->Model` is a foreign key, `->Model[]` a many-to-many table.
No organization/workspace/department tables: one `core_divisionsettings` row configures the division.


## accounts

**`accounts_user`** — id, password:Char, last_login:DateTime, is_superuser:Boolean, email:Char, full_name:Char, position:Char, phone:Char, role:Char, language:Char, avatar_color:Char, is_active:Boolean, is_staff:Boolean, date_joined:DateTime, deactivated_at:DateTime, preferences:JSON, totp_secret:Char, totp_enabled:Boolean, notify_telegram:Boolean, daily_summary_enabled:Boolean, groups:->Group[], user_permissions:->Permission[]

**`accounts_invitation`** — id, email:Char, full_name:Char, position:Char, role:Char, token_hash:Char, invited_by:->User, created_at:DateTime, expires_at:DateTime, accepted_at:DateTime, revoked_at:DateTime, user:->User

**`accounts_passwordresettoken`** — id, user:->User, token_hash:Char, created_at:DateTime, expires_at:DateTime, used_at:DateTime

**`accounts_loginattempt`** — id, email:Char, ip:GenericIPAddress, success:Boolean, created_at:DateTime

**`accounts_usersession`** — id, user:->User, session_key:Char, ip:GenericIPAddress, user_agent:Char, created_at:DateTime, last_seen_at:DateTime, revoked_at:DateTime

**`accounts_delegation`** — id, from_user:->User, to_user:->User, reason:Char, note:Text, start_date:Date, end_date:Date, created_by:->User, created_at:DateTime, ended_at:DateTime  
  _constraints:_ delegation_dates_valid


## core

**`core_divisionsettings`** — id, organization_name:Char, division_name:Char, app_name:Char, primary_color:Char, logo:Text, report_header:Text, report_footer:Text, report_signature_lines:JSON, default_language:Char, timezone:Char, max_upload_mb:PositiveInteger, allowed_extensions:JSON, reminder_offsets:JSON, overdue_reminder_enabled:Boolean, daily_summary_enabled:Boolean, daily_summary_time:Time, weekly_summary_enabled:Boolean, division_task_default_access:Char, employees_can_create_shared_tasks:Boolean, telegram_send_titles:Boolean, updated_at:DateTime

**`core_sequence`** — key:Char, value:PositiveInteger

**`core_label`** — id, name:Char, color:Char

**`core_auditevent`** — id, actor:->User, action:Char, resource_type:Char, resource_id:Char, resource_label:Char, changes:JSON, ip:GenericIPAddress, created_at:DateTime

**`core_activityevent`** — id, task:->Task, document:->Document, actor:->User, verb:Char, data:JSON, created_at:DateTime

**`core_notification`** — id, recipient:->User, actor:->User, kind:Char, task:->Task, document:->Document, url:Char, params:JSON, is_read:Boolean, created_at:DateTime

**`core_savedview`** — id, user:->User, page:Char, name:Char, filters:JSON, layout:Char, created_at:DateTime

**`core_scheduledjobrun`** — id, job:Char, period_key:Char, started_at:DateTime, finished_at:DateTime, result:JSON  
  _constraints:_ unique_job_period

**`core_telegramlink`** — id, user:->User, chat_id:Char, username:Char, linked_at:DateTime

**`core_telegramlinkcode`** — id, user:->User, code_hash:Char, expires_at:DateTime, used_at:DateTime


## tasks

**`tasks_recurringtemplate`** — id, title:Char, description:Text, primary_executor:->User, supervisor:->User, approver:->User, priority:Char, category:Char, requires_approval:Boolean, visibility:Char, frequency:Char, interval:PositiveInteger, start_date:Date, end_date:Date, next_run_date:Date, due_after_days:PositiveInteger, due_time:Time, lead_days:PositiveInteger, checklist:JSON, is_paused:Boolean, created_by:->User, created_at:DateTime, updated_at:DateTime

**`tasks_task`** — id, code:Char, title:Char, description:Text, task_type:Char, category:Char, priority:Char, status:Char, created_by:->User, assigned_by:->User, primary_executor:->User, supervisor:->User, approver:->User, requires_approval:Boolean, visibility:Char, parent:->Task, recurring_template:->RecurringTemplate, occurrence_date:Date, checkpoint_frequency:Char, created_at:DateTime, updated_at:DateTime, start_date:Date, original_due_at:DateTime, due_at:DateTime, review_due_at:DateTime, approval_due_at:DateTime, started_at:DateTime, submitted_at:DateTime, completed_at:DateTime, cancelled_at:DateTime, cancellation_reason:Text, progress:PositiveSmallInteger, estimate_hours:Decimal, reminders_enabled:Boolean, reminder_offsets:JSON, is_archived:Boolean, archived_at:DateTime, labels:->Label[]  
  _constraints:_ unique_recurring_occurrence, task_progress_max_100

**`tasks_taskparticipant`** — id, task:->Task, user:->User, role:Char, added_at:DateTime  
  _constraints:_ unique_task_participant

**`tasks_taskpermission`** — id, task:->Task, user:->User, level:Char, granted_by:->User, granted_at:DateTime  
  _constraints:_ unique_task_permission

**`tasks_checklistitem`** — id, task:->Task, text:Char, is_done:Boolean, done_by:->User, done_at:DateTime, assignee:->User, order:PositiveInteger, created_at:DateTime

**`tasks_taskdependency`** — id, task:->Task, depends_on:->Task, created_at:DateTime  
  _constraints:_ unique_task_dependency, no_self_dependency

**`tasks_submission`** — id, task:->Task, number:PositiveInteger, submitted_by:->User, submitted_at:DateTime, note:Text, decision:Char, document_versions:->DocumentVersion[]  
  _constraints:_ unique_submission_number

**`tasks_review`** — id, submission:->Submission, stage:Char, reviewer:->User, decision:Char, comment:Text, created_at:DateTime

**`tasks_statuschange`** — id, task:->Task, from_status:Char, to_status:Char, actor:->User, note:Text, created_at:DateTime

**`tasks_deadlinechange`** — id, task:->Task, old_due_at:DateTime, new_due_at:DateTime, actor:->User, reason:Text, extension_request:->DeadlineExtensionRequest, created_at:DateTime

**`tasks_deadlineextensionrequest`** — id, task:->Task, requested_by:->User, current_due_at:DateTime, proposed_due_at:DateTime, reason:Text, document_version:->DocumentVersion, state:Char, decided_by:->User, decided_at:DateTime, decision_note:Text, created_at:DateTime  
  _constraints:_ one_pending_extension_per_task

**`tasks_comment`** — id, task:->Task, author:->User, parent:->Comment, body:Text, created_at:DateTime, edited_at:DateTime, deleted_at:DateTime, mentions:->User[], document_versions:->DocumentVersion[]

**`tasks_commentrevision`** — id, comment:->Comment, body:Text, created_at:DateTime

**`tasks_checkpoint`** — id, task:->Task, period_start:Date, period_end:Date, due_date:Date, state:Char, report:Text, reported_by:->User, reported_at:DateTime, reviewed_by:->User, reviewed_at:DateTime  
  _constraints:_ unique_checkpoint_period

**`tasks_reminderlog`** — id, task:->Task, user:->User, kind:Char, due_at:DateTime, sent_at:DateTime  
  _constraints:_ unique_reminder

**`tasks_delegatedtask`** — id, delegation:->Delegation, task:->Task, original_executor:->User, restored_at:DateTime


## documents

**`documents_document`** — id, code:Char, title:Char, registration_number:Char, description:Text, category:Char, responsible:->User, uploaded_by:->User, document_date:Date, tags:JSON, visibility:Char, current_version:->DocumentVersion, is_archived:Boolean, created_at:DateTime, updated_at:DateTime

**`documents_documentversion`** — id, document:->Document, number:PositiveInteger, storage_path:Char, original_name:Char, size:PositiveBigInteger, mime_type:Char, sha256:Char, uploaded_by:->User, created_at:DateTime, change_note:Char, approval_status:Char, approved_by:->User, approved_at:DateTime, approval_note:Text, scan_status:Char  
  _constraints:_ unique_document_version

**`documents_documenttasklink`** — id, document:->Document, task:->Task, kind:Char, linked_by:->User, linked_at:DateTime  
  _constraints:_ unique_doc_task_link

**`documents_documentpermission`** — id, document:->Document, user:->User, level:Char, granted_by:->User, granted_at:DateTime  
  _constraints:_ unique_document_permission

**`documents_documentnote`** — id, document:->Document, author:->User, body:Text, created_at:DateTime

**`documents_downloadevent`** — id, version:->DocumentVersion, user:->User, inline:Boolean, ip:GenericIPAddress, created_at:DateTime


## planning

**`planning_weeklyplan`** — id, user:->User, week_start:Date, state:Char, notes:Text, summary:Text, submitted_at:DateTime, approved_at:DateTime, approved_by:->User, closed_at:DateTime, created_at:DateTime, updated_at:DateTime  
  _constraints:_ unique_weekly_plan

**`planning_weeklyplanitem`** — id, plan:->WeeklyPlan, task:->Task, title:Char, expected_result:Text, planned_day:Date, due_date:Date, priority:Char, notes:Text, state:Char, explanation:Text, is_proposal:Boolean, added_by_director:Boolean, carried_from:->WeeklyPlanItem, order:PositiveInteger, created_at:DateTime  
  _constraints:_ unique_task_per_plan

**`planning_weeklyplanreview`** — id, plan:->WeeklyPlan, reviewer:->User, decision:Char, note:Text, created_at:DateTime


## reports

**`reports_reportexport`** — id, report_type:Char, format:Char, params:JSON, storage_path:Char, file_name:Char, size:PositiveBigInteger, created_by:->User, created_at:DateTime

## Key invariants

- `tasks_task.code` / `documents_document.code` unique, issued by `core_sequence` (row-locked counter per prefix+year).
- `tasks_task(recurring_template, occurrence_date)` unique → recurring generation cannot duplicate.
- `tasks_reminderlog(task, user, kind, due_at)` unique → reminders are sent once per deadline value.
- `tasks_submission(task, number)` unique; submissions reference exact `documents_documentversion` rows.
- `planning_weeklyplan(user, week_start)` unique; plan items reference `tasks_task` (no copies).
- `core_scheduledjobrun(job, period_key)` unique → daily/weekly summaries run once per period.
- History tables (`tasks_statuschange`, `tasks_deadlinechange`, `tasks_review`, `tasks_commentrevision`, `core_activityevent`, `core_auditevent`) are append-only.
- Users are deactivated, never deleted (`PROTECT` foreign keys keep history intact).
