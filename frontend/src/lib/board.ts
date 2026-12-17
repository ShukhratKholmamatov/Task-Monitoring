/** Kanban columns and the workflow action a drop means. The server still decides; this only picks the intent. */
import type { Status, TaskAction, TaskDetail } from "@/lib/types";

export const BOARD: { id: string; statuses: Status[] }[] = [
  { id: "new", statuses: ["new", "on_hold", "draft"] },
  { id: "in_progress", statuses: ["in_progress"] },
  { id: "under_review", statuses: ["under_review"] },
  { id: "changes_requested", statuses: ["changes_requested"] },
  { id: "awaiting_approval", statuses: ["awaiting_approval"] },
  { id: "completed", statuses: ["completed"] },
];

/** Which workflow action a drop into a column means, given the task's current state. */
export function actionForDrop(task: TaskDetail, column: string): TaskAction | null {
  const acts = task.can.actions;
  const s = task.status;
  const want: TaskAction | null =
    column === "in_progress"
      ? s === "draft"
        ? "publish"
        : "start"
      : column === "under_review" || column === "awaiting_approval"
        ? s === "under_review" && column === "awaiting_approval"
          ? "supervisor_accept"
          : "submit"
        : column === "changes_requested"
          ? "request_changes"
          : column === "completed"
            ? s === "awaiting_approval"
              ? "approve"
              : s === "under_review" && !task.requires_approval
                ? "supervisor_accept"
                : !task.requires_approval && !task.supervisor
                  ? "submit"
                  : null
            : null;
  return want && acts.includes(want) ? want : null;
}
