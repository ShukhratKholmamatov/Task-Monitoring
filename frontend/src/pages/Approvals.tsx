import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { CalendarClock, ExternalLink, FileText, NotebookPen } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { FileTypeIcon } from "@/components/DocRow";
import { PriorityFlag, StatusBadge } from "@/components/task-bits";
import { Avatar, Badge, Button, EmptyState, ErrorState, Loading, PageHeader, Section, Toggle, useToast } from "@/components/ui";
import { WorkflowDialog } from "@/components/WorkflowDialog";
import { api, ApiError, downloadFile, errorMessage } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtSize, relTime } from "@/lib/format";
import type { DocVersion, Priority, Status, Submission, TaskAction, TaskDetail, UserMini } from "@/lib/types";

interface Item {
  type: "task_review" | "task_approval" | "extension" | "weekly_plan" | "document";
  key: string;
  id?: number;
  task?: { code: string; title: string; priority: Priority; due_at: string | null; status: Status; is_overdue?: boolean; supervisor?: UserMini | null };
  employee: UserMini;
  submitted_at: string;
  submission?: Submission | null;
  history?: Submission[];
  mine: boolean;
  current_due_at?: string;
  proposed_due_at?: string;
  reason?: string;
  week_start?: string;
  item_count?: number;
  document?: { code: string; title: string; category: string };
  version?: DocVersion;
}

const ICON = { task_review: FileText, task_approval: FileText, extension: CalendarClock, weekly_plan: NotebookPen, document: FileText };

export default function Approvals() {
  const { t } = useTranslation();
  const [mineOnly, setMineOnly] = useState(false);
  const q = useQuery({ queryKey: ["approvals"], queryFn: () => api.get<{ items: Item[]; returned: { code: string; title: string; employee: UserMini; due_at: string; updated_at: string }[] }>("approvals/") });
  const items = (q.data?.items ?? []).filter((i) => !mineOnly || i.mine);

  return (
    <div>
      <PageHeader title={t("appr.title")} actions={<Toggle checked={mineOnly} onChange={setMineOnly} label={t("appr.mineOnly")} />} />
      {q.isLoading && <Loading rows={6} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-3">
            {items.length === 0 && (
              <div className="card">
                <EmptyState title={t("appr.empty")} />
              </div>
            )}
            {items.map((i) => (
              <ApprovalCard key={i.key} item={i} />
            ))}
          </div>
          <Section title={t("appr.returned")}>
            {q.data.returned.length === 0 && <p className="px-3 py-4 text-sm text-muted">{t("state.empty")}</p>}
            {q.data.returned.map((r) => (
              <Link key={r.code} to={`/tasks/${r.code}`} className="flex items-center gap-2 border-b border-line px-3 py-2 last:border-b-0 hover:bg-subtle">
                <Avatar user={r.employee} size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{r.title}</span>
                  <span className="text-2xs text-muted">
                    {r.code} · {relTime(r.updated_at)}
                  </span>
                </span>
              </Link>
            ))}
          </Section>
        </div>
      )}
    </div>
  );
}

function ApprovalCard({ item }: { item: Item }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<{ task: TaskDetail; action: TaskAction } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const Icon = ICON[item.type];

  const done = () => {
    qc.invalidateQueries({ queryKey: ["approvals"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    toast(t("appr.decided"));
  };
  const onErr = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) {
      toast(t("appr.alreadyDecided"), "error");
      qc.invalidateQueries({ queryKey: ["approvals"] });
    } else setError(errorMessage(e, t("state.actionFailed")));
  };

  const openTaskAction = async (action: TaskAction) => {
    try {
      const task = await qc.fetchQuery({ queryKey: ["task", item.task!.code], queryFn: () => api.get<TaskDetail>(`tasks/${item.task!.code}/`), staleTime: 0 });
      if (!task.can.actions.includes(action)) {
        toast(t("appr.alreadyDecided"), "error");
        qc.invalidateQueries({ queryKey: ["approvals"] });
        return;
      }
      setDialog({ task, action });
    } catch (e) {
      onErr(e);
    }
  };

  const ext = useMutation({
    mutationFn: (decision: "approve" | "reject") => api.post(`deadline-extensions/${item.id}/decide/`, { decision, note }),
    onSuccess: done,
    onError: onErr,
  });
  const plan = useMutation({
    mutationFn: (op: "approve" | "request_changes") => api.post(`weekly-plans/${item.id}/${op}/`, { note }),
    onSuccess: done,
    onError: onErr,
  });
  const docv = useMutation({
    mutationFn: (decision: "approve" | "reject") => api.post(`document-versions/${item.id}/decide/`, { decision, note }),
    onSuccess: done,
    onError: onErr,
  });

  const needNote = (fn: () => void) => () => {
    if (!note.trim()) return setError(t("action.reasonRequired"));
    setError("");
    fn();
  };

  return (
    <article className={clsx("card", !item.mine && "opacity-80")}>
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <Icon className="h-4 w-4 text-muted" />
        <Badge tone={item.type === "task_approval" ? "info" : item.type === "extension" ? "warning" : "neutral"}>{t(`appr.type.${item.type}`)}</Badge>
        <Avatar user={item.employee} size={20} />
        <span className="text-sm font-medium">{item.employee.full_name}</span>
        <span className="ml-auto text-xs text-muted" title={fmtDateTime(item.submitted_at)}>
          {t("appr.submitted")}: {relTime(item.submitted_at)}
        </span>
      </header>
      <div className="space-y-2 px-4 py-3">
        {item.task && (
          <div className="flex flex-wrap items-center gap-2">
            <PriorityFlag priority={item.task.priority} />
            <Link to={`/tasks/${item.task.code}`} className="min-w-0 flex-1 truncate font-medium hover:text-accent">
              <span className="mr-2 font-mono text-2xs text-muted">{item.task.code}</span>
              {item.task.title}
            </Link>
            <StatusBadge status={item.task.status} overdue={item.task.is_overdue} />
            <span className="text-xs text-muted">
              {t("task.deadline")}: {fmtDateTime(item.task.due_at)}
            </span>
          </div>
        )}

        {item.submission && (
          <div className="rounded border border-line bg-subtle/40 p-2.5">
            <div className="mb-1 text-xs text-muted">
              {t("task.submissionN", { n: item.submission.number })} · {fmtDateTime(item.submission.submitted_at)}
              {item.task?.supervisor && item.type === "task_approval" ? ` · ${t("task.supervisor")}: ${item.task.supervisor.full_name}` : ""}
            </div>
            {item.submission.note && <p className="mb-1.5 whitespace-pre-wrap text-sm">{item.submission.note}</p>}
            <ul className="space-y-1">
              {item.submission.documents.map((d) => (
                <li key={d.version_id} className="flex items-center gap-2 text-sm">
                  <FileTypeIcon name={d.original_name} />
                  <span className="min-w-0 flex-1 truncate">{d.title}</span>
                  <span className="text-xs text-muted">
                    v{d.number} · {fmtSize(d.size)}
                  </span>
                  <button type="button" className="text-xs text-accent hover:underline" onClick={() => downloadFile(`document-versions/${d.version_id}/download/`, d.original_name)}>
                    {t("common.download")}
                  </button>
                  <Link className="text-xs text-accent hover:underline" to={`/documents/${d.document_code}`}>
                    {t("common.preview")}
                  </Link>
                </li>
              ))}
              {item.submission.documents.length === 0 && <li className="text-xs text-muted">{t("action.submitNoDocs")}</li>}
            </ul>
            {item.submission.reviews.length > 0 && (
              <div className="mt-2 space-y-1 border-t border-line pt-2">
                {item.submission.reviews.map((r) => (
                  <p key={r.id} className="text-xs">
                    <span className="font-medium">{r.reviewer.full_name}</span> ({t(r.stage === "supervisor" ? "appr.supervisorStage" : "appr.approvalStage")}): {r.comment || "✓"}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
        {item.history && item.history.length > 0 && (
          <div>
            <button type="button" className="text-xs text-accent" onClick={() => setShowHistory((s) => !s)}>
              {t("appr.previous")} ({item.history.length})
            </button>
            {showHistory && (
              <ul className="mt-1 space-y-1 text-xs">
                {item.history.map((h) => (
                  <li key={h.id} className="rounded border border-line px-2 py-1">
                    {t("task.submissionN", { n: h.number })} · {fmtDateTime(h.submitted_at)} ·{" "}
                    {h.reviews.map((r) => `${r.reviewer.full_name}: ${r.comment || r.decision}`).join(" · ")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {item.type === "extension" && (
          <div className="text-sm">
            <p>
              {fmtDateTime(item.current_due_at)} → <strong>{fmtDateTime(item.proposed_due_at)}</strong>
            </p>
            <p className="mt-1 whitespace-pre-wrap text-fg/90">{item.reason}</p>
          </div>
        )}
        {item.type === "weekly_plan" && (
          <p className="text-sm">
            {t("plan.weekOf", { start: fmtDate(item.week_start), end: fmtDate(item.week_start && addSix(item.week_start)) })} · {t("appr.itemsN", { n: item.item_count })}{" "}
            <Link to={`/weekly-plan?user=${item.employee.id}&week=${item.week_start}`} className="link inline-flex items-center gap-1">
              {t("appr.openPlan")} <ExternalLink className="h-3 w-3" />
            </Link>
          </p>
        )}
        {item.type === "document" && item.document && item.version && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <FileTypeIcon name={item.version.original_name} />
            <Link to={`/documents/${item.document.code}`} className="font-medium hover:text-accent">
              {item.document.title}
            </Link>
            <span className="text-xs text-muted">
              v{item.version.number} · {fmtSize(item.version.size)}
            </span>
            <button type="button" className="text-xs text-accent hover:underline" onClick={() => downloadFile(`document-versions/${item.version!.id}/download/`, item.version!.original_name)}>
              {t("common.download")}
            </button>
          </div>
        )}

        {item.mine && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
            {(item.type === "extension" || item.type === "weekly_plan" || item.type === "document") && (
              <input className="input h-8 min-w-[200px] flex-1" placeholder={t("common.comment")} value={note} onChange={(e) => setNote(e.target.value)} />
            )}
            {item.type === "task_review" && (
              <>
                <Button variant="success" onClick={() => openTaskAction("supervisor_accept")}>
                  {t("action.supervisor_accept")}
                </Button>
                <Button onClick={() => openTaskAction("request_changes")}>{t("action.request_changes")}</Button>
                <Button variant="ghost" onClick={() => openTaskAction("reject")}>
                  {t("action.reject")}
                </Button>
              </>
            )}
            {item.type === "task_approval" && (
              <>
                <Button variant="success" onClick={() => openTaskAction("approve")}>
                  {t("action.approve")}
                </Button>
                <Button onClick={() => openTaskAction("request_changes")}>{t("action.request_changes")}</Button>
                <Button variant="ghost" onClick={() => openTaskAction("reject")}>
                  {t("action.reject")}
                </Button>
              </>
            )}
            {item.type === "extension" && (
              <>
                <Button variant="success" loading={ext.isPending} onClick={() => ext.mutate("approve")}>
                  {t("common.confirm")}
                </Button>
                <Button variant="ghost" onClick={needNote(() => ext.mutate("reject"))}>
                  {t("action.reject")}
                </Button>
              </>
            )}
            {item.type === "weekly_plan" && (
              <>
                <Button variant="success" loading={plan.isPending} onClick={() => plan.mutate("approve")}>
                  {t("plan.approve")}
                </Button>
                <Button onClick={needNote(() => plan.mutate("request_changes"))}>{t("plan.requestChanges")}</Button>
              </>
            )}
            {item.type === "document" && (
              <>
                <Button variant="success" loading={docv.isPending} onClick={() => docv.mutate("approve")}>
                  {t("doc.approveVersion")}
                </Button>
                <Button variant="ghost" onClick={needNote(() => docv.mutate("reject"))}>
                  {t("doc.rejectVersion")}
                </Button>
              </>
            )}
            {item.task && (
              <Link to={`/tasks/${item.task.code}`} className="ml-auto text-xs text-accent hover:underline">
                {t("common.open")} →
              </Link>
            )}
          </div>
        )}
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
      {dialog && (
        <WorkflowDialog
          task={dialog.task}
          action={dialog.action}
          onClose={() => {
            setDialog(null);
            qc.invalidateQueries({ queryKey: ["approvals"] });
          }}
        />
      )}
    </article>
  );
}

function addSix(d: string) {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + 6);
  return x.toISOString().slice(0, 10);
}
