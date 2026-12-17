import { describe, expect, it } from "vitest";
import { actionForDrop } from "./board";
import type { TaskAction, TaskDetail } from "./types";

function task(status: string, actions: TaskAction[], extra: Partial<TaskDetail> = {}): TaskDetail {
  return { status, can: { actions }, requires_approval: true, supervisor: null, ...extra } as unknown as TaskDetail;
}

describe("actionForDrop", () => {
  it("publishes drafts and starts new tasks when dropped on In progress", () => {
    expect(actionForDrop(task("draft", ["publish"]), "in_progress")).toBe("publish");
    expect(actionForDrop(task("new", ["start"]), "in_progress")).toBe("start");
  });

  it("maps review columns to submit / supervisor acceptance", () => {
    expect(actionForDrop(task("in_progress", ["submit"]), "under_review")).toBe("submit");
    expect(actionForDrop(task("under_review", ["supervisor_accept"]), "awaiting_approval")).toBe("supervisor_accept");
    expect(actionForDrop(task("under_review", ["request_changes"]), "changes_requested")).toBe("request_changes");
  });

  it("only completes through the stage the task is actually in", () => {
    expect(actionForDrop(task("awaiting_approval", ["approve"]), "completed")).toBe("approve");
    expect(actionForDrop(task("under_review", ["supervisor_accept"], { requires_approval: false }), "completed")).toBe("supervisor_accept");
    expect(actionForDrop(task("in_progress", ["submit"], { requires_approval: false }), "completed")).toBe("submit");
    // Needs approval: a drop straight to Completed must not skip the approver.
    expect(actionForDrop(task("in_progress", ["submit"]), "completed")).toBeNull();
  });

  it("never offers an action the server did not allow", () => {
    expect(actionForDrop(task("awaiting_approval", []), "completed")).toBeNull();
    expect(actionForDrop(task("new", ["cancel"]), "in_progress")).toBeNull();
    expect(actionForDrop(task("new", ["start"]), "new")).toBeNull();
  });
});
