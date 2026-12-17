export type Role = "director" | "employee";
export type Lang = "uz" | "ru" | "en";

export interface UserMini {
  id: number;
  full_name: string;
  initials: string;
  avatar_color: string;
  position?: string;
  is_active?: boolean;
  role?: Role;
}

export interface Me extends UserMini {
  email: string;
  phone: string;
  role: Role;
  language: Lang;
  date_joined: string;
  preferences: Record<string, unknown>;
  totp_enabled: boolean;
  notify_telegram: boolean;
  daily_summary_enabled: boolean;
  telegram_linked: boolean;
}

export interface User extends UserMini {
  email: string;
  phone: string;
  role: Role;
  language: Lang;
  date_joined: string;
}

export type Status =
  | "draft"
  | "new"
  | "in_progress"
  | "under_review"
  | "changes_requested"
  | "awaiting_approval"
  | "on_hold"
  | "completed"
  | "cancelled";
export type Priority = "urgent" | "high" | "normal" | "low";
export type TaskType = "one_time" | "recurring" | "permanent";
export type Visibility = "division" | "participants" | "restricted";
export type Level = "editor" | "commenter" | "viewer" | "none";

export interface Label {
  id: number;
  name: string;
  color: string;
}

export interface TaskListItem {
  id: number;
  code: string;
  title: string;
  status: Status;
  priority: Priority;
  task_type: TaskType;
  category: string;
  labels: Label[];
  visibility: Visibility;
  primary_executor: UserMini | null;
  additional_executors: UserMini[];
  supervisor: UserMini | null;
  approver: UserMini | null;
  assigned_by: UserMini | null;
  created_by: UserMini | null;
  start_date: string | null;
  due_at: string | null;
  original_due_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  is_overdue: boolean;
  progress: number;
  requires_approval: boolean;
  comment_count: number;
  document_count: number;
  checklist_total: number;
  checklist_done: number;
  parent_code: string | null;
  is_archived: boolean;
  estimate_hours: string | null;
}

export interface ChecklistItem {
  id: number;
  text: string;
  is_done: boolean;
  done_by: UserMini | null;
  done_at: string | null;
  order: number;
  assignee_id: number | null;
}

export interface Review {
  id: number;
  stage: "supervisor" | "approval";
  reviewer: UserMini;
  decision: string;
  comment: string;
  created_at: string;
}

export interface SubmissionDoc {
  version_id: number;
  document_id: number;
  document_code: string;
  title: string;
  number: number;
  original_name: string;
  size: number;
  approval_status: string;
}

export interface Submission {
  id: number;
  number: number;
  submitted_by: UserMini;
  submitted_at: string;
  note: string;
  decision: string;
  reviews: Review[];
  documents: SubmissionDoc[];
}

export interface Extension {
  id: number;
  task_code: string;
  task_title: string;
  requested_by: UserMini;
  current_due_at: string;
  proposed_due_at: string;
  reason: string;
  state: "pending" | "approved" | "rejected" | "withdrawn";
  decided_by: UserMini | null;
  decided_at: string | null;
  decision_note: string;
  created_at: string;
}

export interface DeadlineChange {
  id: number;
  old_due_at: string | null;
  new_due_at: string | null;
  actor: UserMini | null;
  reason: string;
  created_at: string;
}

export interface Checkpoint {
  id: number;
  period_start: string;
  period_end: string;
  due_date: string;
  state: string;
  report: string;
  reported_by: UserMini | null;
  reported_at: string | null;
  reviewed_at: string | null;
}

export interface TaskMini {
  id: number;
  code: string;
  title: string;
  status: Status;
  due_at: string | null;
  primary_executor: UserMini | null;
  priority: Priority;
}

export type TaskAction =
  | "publish"
  | "start"
  | "submit"
  | "supervisor_accept"
  | "request_changes"
  | "reject"
  | "approve"
  | "hold"
  | "cancel"
  | "reopen"
  | "request_extension";

export interface TaskDetail extends TaskListItem {
  description: string;
  watchers: UserMini[];
  checklist: ChecklistItem[];
  subtasks: TaskMini[];
  dependencies: TaskMini[];
  dependents: TaskMini[];
  submissions: Submission[];
  extension_requests: Extension[];
  deadline_history: DeadlineChange[];
  checkpoints: Checkpoint[];
  permissions: { user: UserMini; level: Level }[];
  can: {
    level: Level;
    manage: boolean;
    edit: boolean;
    comment: boolean;
    update_progress: boolean;
    upload_result: boolean;
    actions: TaskAction[];
    is_executor: boolean;
    is_supervisor: boolean;
    is_approver: boolean;
    decide_extension: boolean;
  };
  parent: { code: string; title: string } | null;
  review_due_at: string | null;
  approval_due_at: string | null;
  started_at: string | null;
  submitted_at: string | null;
  cancellation_reason: string;
  reminders_enabled: boolean;
  reminder_offsets: number[] | null;
  checkpoint_frequency: string;
  recurring: { id: number; frequency: string; interval: number; is_paused: boolean } | null;
  occurrence_date: string | null;
  documents: (DocumentListItem & { kind: "supporting" | "result"; versions: DocVersion[] })[];
}

export interface Comment {
  id: number;
  parent: number | null;
  author: UserMini;
  body: string;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  revision_count: number;
}

export interface ActivityEvent {
  id: number;
  verb: string;
  data: Record<string, unknown>;
  created_at: string;
  actor: UserMini | null;
  task?: { code: string; title: string } | null;
  document?: { code: string; title: string } | null;
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export type DocCategory =
  | "incoming"
  | "outgoing"
  | "internal"
  | "task_supporting"
  | "task_result"
  | "report"
  | "instruction"
  | "template"
  | "minutes"
  | "other";

export interface DocVersion {
  id: number;
  number: number;
  original_name: string;
  size: number;
  mime_type: string;
  sha256: string;
  uploaded_by: UserMini;
  created_at: string;
  change_note: string;
  approval_status: "none" | "pending" | "approved" | "rejected";
  approved_by: UserMini | null;
  approved_at: string | null;
  approval_note: string;
  previewable: boolean;
  scan_status: string;
}

export interface DocumentListItem {
  id: number;
  code: string;
  title: string;
  registration_number: string;
  category: DocCategory;
  responsible: UserMini | null;
  uploaded_by: UserMini;
  document_date: string | null;
  tags: string[];
  visibility: "division" | "tasks" | "restricted";
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  current_version: DocVersion | null;
  version_count: number;
  task_count: number;
}

export interface DocumentDetail extends DocumentListItem {
  description: string;
  versions: DocVersion[];
  tasks: { kind: string; task: { code: string; title: string; status: Status } }[];
  level: Level;
  can_edit: boolean;
  can_comment: boolean;
  can_manage: boolean;
  permissions: { user: UserMini; level: Level }[];
  notes: { id: number; author: UserMini; body: string; created_at: string }[];
  activity: ActivityEvent[];
}

export interface Notification {
  id: number;
  kind: string;
  url: string;
  params: Record<string, string>;
  is_read: boolean;
  created_at: string;
  actor: UserMini | null;
  task_code: string | null;
}

export interface Workload {
  user: UserMini;
  active: number;
  due_today: number;
  due_week: number;
  overdue: number;
  high_priority: number;
  in_review: number;
  returned: number;
  estimate_hours: number | null;
  plan: { state: string; total: number; done: number; id?: number | null };
}

export interface PlanItem {
  id: number;
  task: {
    code: string;
    title: string;
    status: Status;
    due_at: string | null;
    priority: Priority;
    progress: number;
    completed_at: string | null;
    is_overdue: boolean;
  } | null;
  title: string;
  expected_result: string;
  planned_day: string | null;
  due_date: string | null;
  priority: Priority;
  notes: string;
  state: "planned" | "done" | "not_done" | "carried" | "dropped";
  effective_state: string;
  explanation: string;
  is_proposal: boolean;
  added_by_director: boolean;
  carried: boolean;
  order: number;
}

export interface WeeklyPlan {
  id: number | null;
  user: UserMini;
  week_start: string;
  week_end?: string;
  state: "none" | "draft" | "submitted" | "approved" | "changes_requested" | "closed";
  notes?: string;
  summary?: string;
  submitted_at?: string | null;
  approved_at?: string | null;
  approved_by?: UserMini | null;
  closed_at?: string | null;
  items: PlanItem[];
  progress: { total: number; done: number };
  reviews?: { decision: string; note: string; reviewer: UserMini; created_at: string }[];
  can_edit?: boolean;
  can_review?: boolean;
}

export interface DivisionSettings {
  organization_name: string;
  division_name: string;
  app_name: string;
  primary_color: string;
  logo: string;
  report_header: string;
  report_footer: string;
  report_signature_lines: string[];
  default_language: Lang;
  timezone: string;
  max_upload_mb: number;
  allowed_extensions: string[];
  reminder_offsets: number[];
  overdue_reminder_enabled: boolean;
  daily_summary_enabled: boolean;
  daily_summary_time: string;
  weekly_summary_enabled: boolean;
  division_task_default_access: Level;
  employees_can_create_shared_tasks: boolean;
  telegram_send_titles: boolean;
  updated_at: string;
  telegram_available: boolean;
  telegram_bot_username: string;
  email_configured: boolean;
}
