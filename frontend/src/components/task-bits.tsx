import clsx from "clsx";
import { ChevronDown, Flag, Repeat, Infinity as InfinityIcon, FileText, MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useUsers } from "@/lib/auth";
import { dueInfo } from "@/lib/format";
import type { Priority, Status, TaskListItem, TaskType, UserMini } from "@/lib/types";
import { Avatar, Menu, MenuCheckbox } from "./ui";

export const STATUS_ORDER: Status[] = [
  "draft",
  "new",
  "in_progress",
  "under_review",
  "changes_requested",
  "awaiting_approval",
  "on_hold",
  "completed",
  "cancelled",
];
export const PRIORITIES: Priority[] = ["urgent", "high", "normal", "low"];

const STATUS_STYLE: Record<Status, string> = {
  draft: "text-muted border-dashed border-line",
  new: "text-fg border-line bg-surface",
  in_progress: "text-accent border-accent/30 bg-accent/5",
  under_review: "text-[#7C3AED] dark:text-[#B69CFA] border-[#7C3AED]/30 bg-[#7C3AED]/5",
  changes_requested: "text-warning border-warning/40 bg-warning/5",
  awaiting_approval: "text-[#0E7490] dark:text-[#5CC8DD] border-[#0E7490]/30 bg-[#0E7490]/5",
  on_hold: "text-muted border-line bg-subtle",
  completed: "text-success border-success/30 bg-success/5",
  cancelled: "text-muted border-line bg-subtle line-through",
};

const STATUS_DOT: Record<Status, string> = {
  draft: "border border-dashed border-muted",
  new: "border-2 border-muted",
  in_progress: "bg-accent",
  under_review: "bg-[#7C3AED]",
  changes_requested: "bg-warning",
  awaiting_approval: "bg-[#0E7490]",
  on_hold: "bg-muted/50",
  completed: "bg-success",
  cancelled: "bg-muted/40",
};

export function StatusDot({ status }: { status: Status }) {
  return <span className={clsx("inline-block h-2 w-2 shrink-0 rounded-full", STATUS_DOT[status])} />;
}

export function StatusBadge({ status, overdue }: { status: Status; overdue?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1">
      <span className={clsx("inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded border px-1.5 text-2xs font-medium", STATUS_STYLE[status])}>
        <StatusDot status={status} />
        {t(`status.${status}`)}
      </span>
      {overdue && (
        <span className="inline-flex h-5 items-center rounded border border-danger/30 bg-danger/5 px-1.5 text-2xs font-medium text-danger">
          {t("status.overdue")}
        </span>
      )}
    </span>
  );
}

const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: "text-danger",
  high: "text-warning",
  normal: "text-accent/70",
  low: "text-muted/60",
};

export function PriorityFlag({ priority, withLabel }: { priority: Priority; withLabel?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs" title={t(`priority.${priority}`)}>
      <Flag className={clsx("h-3.5 w-3.5", PRIORITY_COLOR[priority])} fill={priority === "urgent" || priority === "high" ? "currentColor" : "none"} />
      {withLabel && <span>{t(`priority.${priority}`)}</span>}
      {!withLabel && <span className="sr-only">{t(`priority.${priority}`)}</span>}
    </span>
  );
}

export function TypeIcon({ type }: { type: TaskType }) {
  const { t } = useTranslation();
  if (type === "recurring") return <Repeat className="h-3.5 w-3.5 text-muted" aria-label={t("type.recurring")} />;
  if (type === "permanent") return <InfinityIcon className="h-3.5 w-3.5 text-muted" aria-label={t("type.permanent")} />;
  return null;
}

export function DueLabel({ task, className }: { task: Pick<TaskListItem, "due_at" | "status" | "completed_at" | "is_overdue" | "task_type">; className?: string }) {
  const info = dueInfo(task);
  const tone = { danger: "text-danger font-medium", warning: "text-warning", muted: "text-muted", success: "text-success", normal: "text-fg" }[info.tone];
  return <span className={clsx("whitespace-nowrap text-xs", tone, className)}>{info.text}</span>;
}

export function Counts({ docs, comments }: { docs: number; comments: number }) {
  return (
    <span className="inline-flex items-center gap-2 text-2xs text-muted">
      {docs > 0 && (
        <span className="inline-flex items-center gap-0.5">
          <FileText className="h-3 w-3" />
          {docs}
        </span>
      )}
      {comments > 0 && (
        <span className="inline-flex items-center gap-0.5">
          <MessageSquare className="h-3 w-3" />
          {comments}
        </span>
      )}
    </span>
  );
}

/** Compact task row used on dashboards, profiles and lists. */
export function TaskRow({ task, showExecutor = true }: { task: TaskListItem; showExecutor?: boolean }) {
  return (
    <Link
      to={`/tasks/${task.code}`}
      className="group flex items-center gap-3 border-b border-line px-3 py-2 last:border-b-0 hover:bg-subtle"
    >
      <PriorityFlag priority={task.priority} />
      <span className="w-[104px] shrink-0 font-mono text-2xs text-muted">{task.code}</span>
      <span className="min-w-0 flex-1 truncate text-sm group-hover:text-accent">{task.title}</span>
      <TypeIcon type={task.task_type} />
      <span className="hidden md:inline">
        <Counts docs={task.document_count} comments={task.comment_count} />
      </span>
      <span className="hidden sm:inline">
        <StatusBadge status={task.status} />
      </span>
      <DueLabel task={task} className="w-[110px] shrink-0 text-right" />
      {showExecutor && <Avatar user={task.primary_executor} size={22} />}
    </Link>
  );
}

// ------------------------------------------------------------------ pickers
export function UserSelect({
  value,
  onChange,
  allowEmpty = true,
  emptyLabel,
  exclude = [],
  id,
  className,
  employeesOnly,
}: {
  value: number | null | undefined;
  onChange: (id: number | null) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  exclude?: number[];
  id?: string;
  className?: string;
  employeesOnly?: boolean;
}) {
  const { t } = useTranslation();
  const users = useUsers();
  return (
    <select
      id={id}
      className={clsx("input", className)}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      {allowEmpty && <option value="">{emptyLabel ?? t("common.notSet")}</option>}
      {(users.data ?? [])
        .filter((u) => !exclude.includes(u.id) && (!employeesOnly || u.role === "employee"))
        .map((u) => (
          <option key={u.id} value={u.id}>
            {u.full_name}
            {u.position ? ` — ${u.position}` : ""}
          </option>
        ))}
    </select>
  );
}

export function MultiUserSelect({ value, onChange, exclude = [], placeholder }: { value: number[]; onChange: (ids: number[]) => void; exclude?: number[]; placeholder?: string }) {
  const { t } = useTranslation();
  const users = useUsers();
  const list = (users.data ?? []).filter((u) => !exclude.includes(u.id));
  const selected = list.filter((u) => value.includes(u.id));
  return (
    <Menu
      align="start"
      trigger={
        <button type="button" className="input flex items-center justify-between gap-2 text-left">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {selected.length ? (
              <>
                <span className="inline-flex -space-x-1">
                  {selected.slice(0, 4).map((u) => (
                    <Avatar key={u.id} user={u} size={18} className="ring-1 ring-surface" />
                  ))}
                </span>
                <span className="truncate">{selected.map((u) => u.full_name.split(" ")[0]).join(", ")}</span>
              </>
            ) : (
              <span className="text-muted/70">{placeholder ?? t("common.notSet")}</span>
            )}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
        </button>
      }
    >
      <div className="max-h-72 overflow-y-auto">
        {list.map((u) => (
          <MenuCheckbox
            key={u.id}
            checked={value.includes(u.id)}
            onChange={(c) => onChange(c ? [...value, u.id] : value.filter((x) => x !== u.id))}
          >
            <Avatar user={u} size={18} />
            <span className="truncate">{u.full_name}</span>
          </MenuCheckbox>
        ))}
      </div>
    </Menu>
  );
}

export function userName(u: UserMini | null | undefined) {
  return u?.full_name ?? "—";
}
