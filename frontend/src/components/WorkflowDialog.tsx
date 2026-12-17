import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Info } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, errorMessage } from "@/lib/api";
import { fmtDateTime, fmtSize, fromLocalInput, toLocalInput } from "@/lib/format";
import type { TaskAction, TaskDetail } from "@/lib/types";
import { FileDrop } from "./FileDrop";
import { FileTypeIcon } from "./DocRow";
import { Button, Field, InlineError, Modal, useToast } from "./ui";

/** Actions that execute immediately without a dialog. */
export const DIRECT_ACTIONS: TaskAction[] = ["start", "publish"];

const NEEDS_REASON: TaskAction[] = ["request_changes", "reject", "cancel"];

export function useTaskAction(code: string, onDone?: (t: TaskDetail) => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: ({ action, body }: { action: TaskAction | "review"; body: Record<string, unknown> }) => {
      const path: Record<string, string> = {
        publish: "publish",
        start: "start",
        submit: "submit",
        review: "review",
        supervisor_accept: "review",
        approve: "approve",
        request_changes: "request-changes",
        reject: "reject",
        hold: "hold",
        cancel: "cancel",
        reopen: "reopen",
      };
      if (action === "supervisor_accept") body = { ...body, decision: "accept" };
      return api.post<TaskDetail>(`tasks/${code}/${path[action]}/`, body);
    },
    onSuccess: (task) => {
      qc.setQueryData(["task", task.code], task);
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
      qc.invalidateQueries({ queryKey: ["task-activity", task.code] });
      onDone?.(task);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        toast(t("appr.alreadyDecided"), "error");
        qc.invalidateQueries({ queryKey: ["task", code] });
      }
    },
  });
}

export function WorkflowDialog({ task, action, onClose }: { task: TaskDetail; action: TaskAction | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [versions, setVersions] = useState<number[]>([]);
  const [proposed, setProposed] = useState("");
  const [error, setError] = useState("");
  const run = useTaskAction(task.code, () => {
    toast(t("appr.decided"));
    onClose();
  });

  const resultDocs = task.documents.filter((d) => d.kind === "result");
  useEffect(() => {
    if (action) {
      setText("");
      setError("");
      setProposed(toLocalInput(task.due_at));
      setVersions(resultDocs.map((d) => d.current_version?.id).filter(Boolean) as number[]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, task.code]);

  const extension = useMutation({
    mutationFn: () => api.post(`tasks/${task.code}/deadline-extensions/`, { proposed_due_at: fromLocalInput(proposed), reason: text }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["task", task.code] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
      toast(t("common.saved"));
      onClose();
    },
    onError: (e) => setError(errorMessage(e, t("state.actionFailed"))),
  });

  if (!action) return null;

  const submit = () => {
    setError("");
    if (NEEDS_REASON.includes(action) && !text.trim()) {
      setError(t("action.reasonRequired"));
      return;
    }
    if (action === "request_extension") {
      if (!proposed || !text.trim()) return setError(t("common.required"));
      return extension.mutate();
    }
    const body: Record<string, unknown> = { expected_status: task.status };
    if (action === "submit") Object.assign(body, { note: text, version_ids: versions });
    else if (["approve", "supervisor_accept"].includes(action)) body.comment = text;
    else body.reason = text;
    run.mutate({ action, body }, { onError: (e) => setError(errorMessage(e, t("state.actionFailed"))) });
  };

  const open = action !== null;
  const danger = ["reject", "cancel"].includes(action);
  const openChecklist = task.checklist.filter((c) => !c.is_done).length;
  const pending = task.submissions.find((s) => s.decision === "pending" || s.decision === "supervisor_accepted");

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(`action.${action}`)}
      description={`${task.code} · ${task.title}`}
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant={danger ? "danger" : action === "approve" ? "success" : "primary"} loading={run.isPending || extension.isPending} onClick={submit}>
            {t(`action.${action}`)}
          </Button>
        </>
      }
    >
      <div
        className="space-y-3"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      >
        {action === "submit" && (
          <>
            {openChecklist > 0 && (
              <p className="flex items-center gap-2 rounded border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {t("action.submitChecklistOpen", { n: openChecklist })}
              </p>
            )}
            <div>
              <span className="label">{t("action.submitDocs")}</span>
              {resultDocs.length === 0 && <p className="mb-2 text-sm text-muted">{t("action.submitNoDocs")}</p>}
              <ul className="mb-2 space-y-1">
                {resultDocs.map((d) =>
                  d.current_version ? (
                    <li key={d.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded border border-line px-2.5 py-1.5 text-sm hover:bg-subtle">
                        <input
                          type="checkbox"
                          checked={versions.includes(d.current_version.id)}
                          onChange={(e) =>
                            setVersions((v) => (e.target.checked ? [...v, d.current_version!.id] : v.filter((x) => x !== d.current_version!.id)))
                          }
                        />
                        <FileTypeIcon name={d.current_version.original_name} />
                        <span className="min-w-0 flex-1 truncate">{d.title}</span>
                        <span className="text-xs text-muted">
                          v{d.current_version.number} · {fmtSize(d.current_version.size)}
                        </span>
                      </label>
                    </li>
                  ) : null,
                )}
              </ul>
              <FileDrop
                compact
                path="documents/"
                extra={{ task: task.code, kind: "result" }}
                label={t("common.upload")}
                onUploaded={(doc) => {
                  const v = (doc as { current_version?: { id: number } }).current_version;
                  if (v) setVersions((x) => [...x, v.id]);
                  qc.invalidateQueries({ queryKey: ["task", task.code] });
                }}
              />
            </div>
            <Field label={t("action.submitNote")} htmlFor="wf-note">
              <textarea id="wf-note" rows={3} className="input" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
            </Field>
          </>
        )}

        {["approve", "supervisor_accept", "request_changes", "reject"].includes(action) && pending && (
          <div className="rounded border border-line bg-subtle/60 p-3 text-sm">
            <div className="mb-1 font-medium">
              {t("task.submissionN", { n: pending.number })} · {pending.submitted_by.full_name} · {fmtDateTime(pending.submitted_at)}
            </div>
            {pending.note && <p className="mb-2 whitespace-pre-wrap text-fg/90">{pending.note}</p>}
            <ul className="space-y-1">
              {pending.documents.map((d) => (
                <li key={d.version_id} className="flex items-center gap-2 text-xs">
                  <FileTypeIcon name={d.original_name} className="h-3.5 w-3.5" />
                  <span className="truncate">{d.title}</span>
                  <span className="text-muted">v{d.number}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {action === "approve" && (
          <p className="flex gap-2 text-xs text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {t("action.approveHint")} {t("action.notSignature")}
            </span>
          </p>
        )}

        {action === "request_extension" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("action.currentDeadline")}>
              <input className="input" disabled value={fmtDateTime(task.due_at)} />
            </Field>
            <Field label={t("action.proposedDeadline")} htmlFor="wf-prop">
              <input id="wf-prop" type="datetime-local" className="input" value={proposed} onChange={(e) => setProposed(e.target.value)} />
            </Field>
          </div>
        )}

        {action !== "submit" && (
          <Field
            label={NEEDS_REASON.includes(action) || action === "request_extension" ? t("common.reason") : `${t("common.comment")} (${t("common.optional")})`}
            hint={action === "request_changes" ? t("action.reasonRequired") : undefined}
            htmlFor="wf-text"
          >
            <textarea id="wf-text" rows={4} className="input" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </Field>
        )}
        <InlineError>{error}</InlineError>
      </div>
    </Modal>
  );
}
