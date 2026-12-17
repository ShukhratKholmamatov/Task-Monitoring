import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  Archive,
  CalendarClock,
  Check,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  History,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Reply,
  Shield,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { ActivityList } from "@/components/activity";
import { ApprovalBadge, FileTypeIcon } from "@/components/DocRow";
import { FileDrop } from "@/components/FileDrop";
import { RichEditor, RichText } from "@/components/RichEditor";
import { DueLabel, MultiUserSelect, PRIORITIES, PriorityFlag, StatusBadge, UserSelect } from "@/components/task-bits";
import {
  Avatar,
  Badge,
  Button,
  ErrorState,
  Field,
  Loading,
  Menu,
  MenuItem,
  MenuSeparator,
  Modal,
  ProgressBar,
  UserChip,
  useToast,
} from "@/components/ui";
import { DIRECT_ACTIONS, useTaskAction, WorkflowDialog } from "@/components/WorkflowDialog";
import { useShell } from "@/layout/AppShell";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useAuth, useUsers } from "@/lib/auth";
import { fmtDate, fmtDateTime, fmtSize, fromLocalInput, relTime, toLocalInput } from "@/lib/format";
import type { ActivityEvent, Comment, Level, TaskAction, TaskDetail as Task } from "@/lib/types";

const PRIMARY_ORDER: TaskAction[] = ["approve", "supervisor_accept", "submit", "start", "publish", "reopen"];

export default function TaskDetailPage() {
  const { code = "" } = useParams();
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ["task", code], queryFn: () => api.get<Task>(`tasks/${code}/`) });

  if (q.isLoading) return <Loading rows={10} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} notFoundText={t("task.notFound")} />;
  return <TaskView task={q.data} />;
}

function usePatch(task: Task) {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<Task>(`tasks/${task.code}/`, body),
    onSuccess: (data) => {
      qc.setQueryData(["task", task.code], data);
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-activity", task.code] });
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
}

function TaskView({ task }: { task: Task }) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { createTask } = useShell();
  const [dialog, setDialog] = useState<TaskAction | null>(null);
  const [permOpen, setPermOpen] = useState(false);
  const can = task.can;
  const direct = useTaskAction(task.code);

  const run = (a: TaskAction) => {
    if (DIRECT_ACTIONS.includes(a)) {
      direct.mutate({ action: a, body: { expected_status: task.status } }, { onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error") });
    } else setDialog(a);
  };

  const primary = PRIMARY_ORDER.find((a) => can.actions.includes(a));
  const secondary = can.actions.filter((a) => a !== primary);
  const isWatching = task.watchers.some((w) => w.id === me.id);

  const watch = useMutation({
    mutationFn: () => api.post<Task>(`tasks/${task.code}/watch/`, { watch: !isWatching }),
    onSuccess: (d) => qc.setQueryData(["task", task.code], d),
  });
  const archive = useMutation({
    mutationFn: () => api.post<Task>(`tasks/${task.code}/archive/`, { archive: !task.is_archived }),
    onSuccess: (d) => {
      qc.setQueryData(["task", task.code], d);
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error"),
  });

  const primaryLabel = primary === "supervisor_accept" ? t("action.supervisor_accept") : primary ? t(`action.${primary}`) : "";

  return (
    <div>
      {/* breadcrumbs + actions */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <nav className="flex min-w-0 items-center gap-1 text-sm text-muted" aria-label="breadcrumb">
          <Link to="/tasks" className="hover:text-fg">
            {t("nav.tasks")}
          </Link>
          {task.parent && (
            <>
              <ChevronRight className="h-3.5 w-3.5" />
              <Link to={`/tasks/${task.parent.code}`} className="truncate hover:text-fg">
                {task.parent.code}
              </Link>
            </>
          )}
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-mono text-fg">{task.code}</span>
        </nav>
        {task.is_archived && <Badge>{t("task.archived")}</Badge>}
        {task.visibility !== "division" && (
          <Badge tone="brand">
            <Lock className="h-3 w-3" /> {t(`visibility.${task.visibility}`)}
          </Badge>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {secondary
            .filter((a) => ["request_changes", "reject", "request_extension"].includes(a))
            .map((a) => (
              <Button key={a} variant={a === "reject" ? "ghost" : "secondary"} onClick={() => run(a)}>
                {t(`action.${a}`)}
              </Button>
            ))}
          {primary && (
            <Button variant={primary === "approve" ? "success" : "primary"} onClick={() => run(primary)} loading={direct.isPending}>
              {primaryLabel}
            </Button>
          )}
          <Menu trigger={<Button aria-label={t("common.more")} icon={<MoreHorizontal className="h-4 w-4" />} />}>
            {secondary
              .filter((a) => ["hold", "cancel", "reopen", "start"].includes(a))
              .map((a) => (
                <MenuItem key={a} onSelect={() => run(a)} danger={a === "cancel"}>
                  {t(task.status === "on_hold" && a === "start" ? "action.resume" : `action.${a}`)}
                </MenuItem>
              ))}
            <MenuItem icon={isWatching ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} onSelect={() => watch.mutate()}>
              {isWatching ? t("task.unwatch") : t("task.watch")}
            </MenuItem>
            {can.edit && (
              <MenuItem icon={<Plus className="h-3.5 w-3.5" />} onSelect={() => createTask({ parent: task.code, primary_executor: task.primary_executor?.id ?? null })}>
                {t("task.addSubtask")}
              </MenuItem>
            )}
            {can.manage && (
              <>
                <MenuSeparator />
                <MenuItem icon={<Shield className="h-3.5 w-3.5" />} onSelect={() => setPermOpen(true)}>
                  {t("task.permissions")}
                </MenuItem>
                {["completed", "cancelled"].includes(task.status) && (
                  <MenuItem icon={<Archive className="h-3.5 w-3.5" />} onSelect={() => archive.mutate()}>
                    {task.is_archived ? t("task.unarchive") : t("task.archive")}
                  </MenuItem>
                )}
              </>
            )}
          </Menu>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          <TitleAndDescription task={task} />
          {can.is_executor && !["completed", "cancelled"].includes(task.status) && <Expectations task={task} />}
          <Checklist task={task} />
          {(task.subtasks.length > 0 || task.dependencies.length > 0 || task.dependents.length > 0) && <Relations task={task} />}
          <Documents task={task} />
          {task.submissions.length > 0 && <Submissions task={task} />}
          {task.extension_requests.length > 0 && <Extensions task={task} />}
          {task.task_type === "permanent" && <Checkpoints task={task} />}
          <Comments task={task} />
          <ActivitySection task={task} />
        </div>
        <Properties task={task} />
      </div>

      <WorkflowDialog task={task} action={dialog} onClose={() => setDialog(null)} />
      {can.manage && <PermissionsDialog task={task} open={permOpen} onClose={() => setPermOpen(false)} />}
    </div>
  );
}

function Block({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx("card", className)}>
      <header className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </header>
      <div className="px-4 pb-3">{children}</div>
    </section>
  );
}

// ------------------------------------------------------------------ title & description
function TitleAndDescription({ task }: { task: Task }) {
  const { t } = useTranslation();
  const users = useUsers();
  const patch = usePatch(task);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description);
  useEffect(() => {
    setTitle(task.title);
    setDesc(task.description);
  }, [task.title, task.description]);

  return (
    <section className="card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <StatusBadge status={task.status} overdue={task.is_overdue} />
        <PriorityFlag priority={task.priority} withLabel />
        {task.task_type !== "one_time" && <Badge>{t(`type.${task.task_type}`)}</Badge>}
        {task.recurring && <span className="text-xs text-muted">{t(`freq.${task.recurring.frequency}`)}{task.recurring.is_paused ? ` · ${t("task.paused")}` : ""}</span>}
      </div>
      {editing ? (
        <div className="space-y-2">
          <input className="input h-9 text-base font-semibold" value={title} onChange={(e) => setTitle(e.target.value)} aria-label={t("task.title")} />
          <RichEditor value={desc} onChange={setDesc} users={users.data} placeholder={t("task.descriptionPh")} onSubmit={() => patch.mutate({ title, description: desc }, { onSuccess: () => setEditing(false) })} />
          <div className="flex gap-2">
            <Button variant="primary" size="sm" loading={patch.isPending} disabled={!title.trim()} onClick={() => patch.mutate({ title, description: desc }, { onSuccess: () => setEditing(false) })}>
              {t("common.save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="group">
          <div className="flex items-start gap-2">
            <h1 className="flex-1 text-xl font-semibold leading-7">{task.title}</h1>
            {task.can.edit && (
              <button type="button" onClick={() => setEditing(true)} className="mt-1 rounded p-1 text-muted opacity-60 hover:bg-subtle hover:text-fg group-hover:opacity-100" aria-label={t("common.edit")}>
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="mt-2">{task.description ? <RichText html={task.description} /> : <p className="text-sm text-muted">{t("task.noDescription")}</p>}</div>
        </div>
      )}
    </section>
  );
}

function Expectations({ task }: { task: Task }) {
  const { t } = useTranslation();
  const steps: string[] = [];
  if (task.checklist.length) steps.push(t("task.checklistOf", { done: task.checklist.filter((c) => c.is_done).length, total: task.checklist.length }));
  if (task.supervisor) steps.push(`${t("task.supervisor")}: ${task.supervisor.full_name}`);
  steps.push(`${t("task.approver")}: ${task.approver?.full_name ?? t("team.director")}`);
  const lastSub = task.submissions[0]; // newest first
  const lastReview = lastSub?.reviews[lastSub.reviews.length - 1];
  return (
    <section className={clsx("rounded-lg border px-4 py-3", task.status === "changes_requested" ? "border-warning/40 bg-warning/5" : "border-accent/25 bg-accent/[0.03]")}>
      <h2 className="mb-1 text-sm font-semibold">{t("task.expectations")}</h2>
      {task.status === "changes_requested" && lastReview && (
        <div className="mb-2 rounded border border-warning/30 bg-surface px-3 py-2 text-sm">
          <div className="text-xs font-medium text-warning">
            {lastReview.reviewer.full_name} · {fmtDateTime(lastReview.created_at)}
          </div>
          <p className="whitespace-pre-wrap">{lastReview.comment}</p>
        </div>
      )}
      <ul className="list-inside list-disc space-y-0.5 text-sm text-fg/90">
        <li>
          {t("task.deadline")}: <strong>{fmtDateTime(task.due_at)}</strong> (<DueLabel task={task} />)
        </li>
        <li>
          {t("task.resultDocs")}: {task.documents.filter((d) => d.kind === "result").length}
        </li>
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ checklist & progress
function Checklist({ task }: { task: Task }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const patch = usePatch(task);
  const [text, setText] = useState("");
  const done = task.checklist.filter((c) => c.is_done).length;
  const total = task.checklist.length;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["task", task.code] });
    qc.invalidateQueries({ queryKey: ["task-activity", task.code] });
  };
  const add = useMutation({
    mutationFn: () => api.post(`tasks/${task.code}/checklist/`, { text }),
    onSuccess: () => {
      setText("");
      refresh();
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  const toggle = useMutation({
    mutationFn: ({ id, is_done }: { id: number; is_done: boolean }) => api.patch(`checklist-items/${id}/`, { is_done }),
    onSuccess: refresh,
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  const remove = useMutation({ mutationFn: (id: number) => api.del(`checklist-items/${id}/`), onSuccess: refresh });
  const closed = ["completed", "cancelled"].includes(task.status);
  const canToggle = (task.can.is_executor || task.can.edit) && !closed;

  return (
    <Block
      title={
        <span className="flex items-center gap-2">
          {total ? t("task.checklist") : t("task.progress")}
          {total > 0 && <span className="text-xs font-normal text-muted">{t("task.checklistOf", { done, total })}</span>}
        </span>
      }
    >
      {total > 0 ? (
        <>
          <ProgressBar value={(done / total) * 100} tone="success" className="mb-2" />
          <ul className="divide-y divide-line">
            {task.checklist.map((c) => (
              <li key={c.id} className="group flex items-start gap-2.5 py-1.5">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={c.is_done}
                  disabled={!canToggle}
                  onClick={() => toggle.mutate({ id: c.id, is_done: !c.is_done })}
                  className={clsx("mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border", c.is_done ? "border-success bg-success text-white" : "border-muted/50 hover:border-accent")}
                >
                  {c.is_done && <Check className="h-3 w-3" />}
                </button>
                <span className={clsx("min-w-0 flex-1 text-sm", c.is_done && "text-muted line-through")}>{c.text}</span>
                {c.done_by && (
                  <span className="inline-flex items-center gap-1 text-2xs text-muted" title={fmtDateTime(c.done_at)}>
                    <Avatar user={c.done_by} size={16} />
                    {fmtDate(c.done_at)}
                  </span>
                )}
                {task.can.edit && !closed && (
                  <button type="button" onClick={() => remove.mutate(c.id)} className="text-muted opacity-0 hover:text-danger group-hover:opacity-100" aria-label={t("common.delete")}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="flex items-center gap-3">
          <ProgressBar value={task.progress} className="flex-1" />
          <span className="text-sm tabular-nums">{task.progress}%</span>
          {task.can.update_progress && !closed ? (
            <select
              className="input h-7 w-24 text-xs"
              value={Math.round(task.progress / 10) * 10}
              onChange={(e) => patch.mutate({ progress: Number(e.target.value) })}
              aria-label={t("task.progress")}
            >
              {Array.from({ length: 11 }).map((_, i) => (
                <option key={i} value={i * 10}>
                  {i * 10}%
                </option>
              ))}
            </select>
          ) : null}
          <span className="text-2xs text-muted">{task.status === "completed" ? t("task.verified") : t("task.selfReported")}</span>
        </div>
      )}
      {task.can.edit && !closed && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) add.mutate();
          }}
        >
          <input className="input h-7 text-sm" placeholder={t("task.checklistAdd")} value={text} onChange={(e) => setText(e.target.value)} />
          <Button size="sm" type="submit" disabled={!text.trim()} loading={add.isPending}>
            {t("common.add")}
          </Button>
        </form>
      )}
    </Block>
  );
}

function Relations({ task }: { task: Task }) {
  const { t } = useTranslation();
  const row = (x: Task["subtasks"][0]) => (
    <Link key={x.code} to={`/tasks/${x.code}`} className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-subtle">
      <span className="w-[104px] font-mono text-2xs text-muted">{x.code}</span>
      <span className="min-w-0 flex-1 truncate">{x.title}</span>
      <StatusBadge status={x.status} />
      <Avatar user={x.primary_executor} size={18} />
    </Link>
  );
  return (
    <Block title={t("task.subtasks")}>
      {task.subtasks.length > 0 && <div className="mb-2">{task.subtasks.map(row)}</div>}
      {task.dependencies.length > 0 && (
        <div className="mb-2">
          <div className="section-title mb-1">{t("task.dependsOn")}</div>
          {task.dependencies.map(row)}
        </div>
      )}
      {task.dependents.length > 0 && (
        <div>
          <div className="section-title mb-1">{t("task.blocks")}</div>
          {task.dependents.map(row)}
        </div>
      )}
    </Block>
  );
}

// ------------------------------------------------------------------ documents
function Documents({ task }: { task: Task }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["task", task.code] });
    qc.invalidateQueries({ queryKey: ["task-activity", task.code] });
  };
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<{ max_upload_mb: number }>("settings/"), staleTime: 600_000 });
  const maxMb = settings.data?.max_upload_mb ?? 25;
  const closed = ["completed", "cancelled"].includes(task.status);

  const group = (kind: "supporting" | "result") => {
    const docs = task.documents.filter((d) => d.kind === kind);
    const canUpload = !closed && (kind === "result" ? task.can.upload_result : task.can.edit);
    return (
      <div>
        <div className="mb-1 flex items-baseline justify-between">
          <h3 className="text-sm font-semibold">
            {t(kind === "result" ? "task.resultDocs" : "task.supportingDocs")} <span className="font-normal text-muted">{docs.length}</span>
          </h3>
          <span className="text-2xs text-muted">{t(kind === "result" ? "task.resultHint" : "task.supportingHint")}</span>
        </div>
        <ul className="mb-2 space-y-1.5">
          {docs.map((d) => (
            <DocItem key={d.id} doc={d} onChange={refresh} maxMb={maxMb} canVersion={canUpload} />
          ))}
        </ul>
        {canUpload && <FileDrop compact path="documents/" extra={{ task: task.code, kind }} maxMb={maxMb} onUploaded={refresh} />}
      </div>
    );
  };
  return (
    <Block title={t("task.docs")}>
      <div className="grid gap-4 md:grid-cols-2">
        {group("supporting")}
        {group("result")}
      </div>
    </Block>
  );
}

function DocItem({ doc, onChange, maxMb, canVersion }: { doc: Task["documents"][0]; onChange: () => void; maxMb: number; canVersion: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [showVersions, setShowVersions] = useState(false);
  const [newVersion, setNewVersion] = useState(false);
  const v = doc.current_version;
  return (
    <li className="rounded border border-line">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <FileTypeIcon name={v?.original_name} />
        <Link to={`/documents/${doc.code}`} className="min-w-0 flex-1 truncate text-sm hover:text-accent" title={v?.original_name}>
          {doc.title}
        </Link>
        {v && <ApprovalBadge status={v.approval_status} />}
        {v && (
          <button type="button" className="text-2xs text-muted hover:text-fg" onClick={() => setShowVersions((s) => !s)} title={t("doc.versions")}>
            v{v.number}
          </button>
        )}
        {v && (
          <button
            type="button"
            className="rounded p-1 text-muted hover:bg-subtle hover:text-fg"
            aria-label={t("common.download")}
            onClick={() => downloadFile(`document-versions/${v.id}/download/`, v.original_name).catch((e) => toast(errorMessage(e, t("state.actionFailed")), "error"))}
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        )}
        {canVersion && (
          <button type="button" className="rounded p-1 text-muted hover:bg-subtle hover:text-fg" aria-label={t("doc.newVersion")} title={t("doc.newVersion")} onClick={() => setNewVersion((s) => !s)}>
            <Upload className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {newVersion && (
        <div className="border-t border-line p-2">
          <FileDrop
            compact
            multiple={false}
            path={`documents/${doc.code}/versions/`}
            maxMb={maxMb}
            label={t("doc.newVersion")}
            onUploaded={() => {
              setNewVersion(false);
              onChange();
            }}
          />
        </div>
      )}
      {showVersions && (
        <ul className="border-t border-line bg-subtle/40 px-2.5 py-1">
          {doc.versions.map((ver) => (
              <li key={ver.id} className="flex items-center gap-2 py-0.5 text-xs">
                <span className="w-6 font-medium">v{ver.number}</span>
                <span className="min-w-0 flex-1 truncate text-muted">
                  {ver.uploaded_by.full_name} · {fmtDateTime(ver.created_at)} · {fmtSize(ver.size)}
                  {ver.change_note ? ` · ${ver.change_note}` : ""}
                </span>
                <ApprovalBadge status={ver.approval_status} />
                <button type="button" className="text-accent hover:underline" onClick={() => downloadFile(`document-versions/${ver.id}/download/`, ver.original_name)}>
                  {t("common.download")}
                </button>
              </li>
            ))}
        </ul>
      )}
    </li>
  );
}

// ------------------------------------------------------------------ submissions / extensions / checkpoints
const DECISION_TONE: Record<string, "success" | "warning" | "danger" | "info" | "neutral"> = {
  approved: "success",
  supervisor_accepted: "info",
  changes_requested: "warning",
  rejected: "danger",
  pending: "neutral",
  withdrawn: "neutral",
};

function decisionLabel(t: (k: string) => string, d: string) {
  return (
    {
      approved: t("doc.approval.approved"),
      supervisor_accepted: t("verb.supervisor_accepted"),
      changes_requested: t("status.changes_requested"),
      rejected: t("doc.approval.rejected"),
      pending: t("team.pending"),
      withdrawn: "—",
    } as Record<string, string>
  )[d] ?? d;
}

function Submissions({ task }: { task: Task }) {
  const { t } = useTranslation();
  return (
    <Block title={t("task.submissions")}>
      <ol className="space-y-3">
        {task.submissions.map((s) => (
          <li key={s.id} className="rounded border border-line">
            <div className="flex flex-wrap items-center gap-2 border-b border-line bg-subtle/50 px-3 py-1.5 text-sm">
              <span className="font-medium">{t("task.submissionN", { n: s.number })}</span>
              <span className="text-muted">
                {s.submitted_by.full_name} · {fmtDateTime(s.submitted_at)}
              </span>
              <span className="ml-auto">
                <Badge tone={DECISION_TONE[s.decision]}>{decisionLabel(t, s.decision)}</Badge>
              </span>
            </div>
            <div className="space-y-2 px-3 py-2">
              {s.note && <p className="whitespace-pre-wrap text-sm">{s.note}</p>}
              {s.documents.length > 0 && (
                <ul className="space-y-0.5">
                  {s.documents.map((d) => (
                    <li key={d.version_id} className="flex items-center gap-2 text-xs">
                      <FileTypeIcon name={d.original_name} className="h-3.5 w-3.5" />
                      <Link to={`/documents/${d.document_code}`} className="truncate hover:text-accent">
                        {d.title}
                      </Link>
                      <span className="text-muted">v{d.number}</span>
                      <button type="button" className="text-accent hover:underline" onClick={() => downloadFile(`document-versions/${d.version_id}/download/`, d.original_name)}>
                        {t("common.download")}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {s.reviews.map((r) => (
                <div key={r.id} className="flex gap-2 border-l-2 border-line pl-2 text-sm">
                  <Avatar user={r.reviewer} size={18} />
                  <div className="min-w-0">
                    <div className="text-xs">
                      <span className="font-medium">{r.reviewer.full_name}</span> · {t(r.stage === "supervisor" ? "appr.supervisorStage" : "appr.approvalStage")} ·{" "}
                      <Badge tone={DECISION_TONE[r.decision]}>{decisionLabel(t, r.decision)}</Badge> · <span className="text-muted">{fmtDateTime(r.created_at)}</span>
                    </div>
                    {r.comment && <p className="whitespace-pre-wrap">{r.comment}</p>}
                  </div>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </Block>
  );
}

function Extensions({ task }: { task: Task }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: "approve" | "reject" }) => api.post(`deadline-extensions/${id}/decide/`, { decision, note }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["task", task.code] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
      setNote("");
    },
    onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error"),
  });
  return (
    <Block title={t("task.extensions")}>
      <ul className="space-y-2">
        {task.extension_requests.map((e) => (
          <li key={e.id} className="rounded border border-line px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarClock className="h-4 w-4 text-muted" />
              <span>
                {fmtDateTime(e.current_due_at)} → <strong>{fmtDateTime(e.proposed_due_at)}</strong>
              </span>
              <Badge tone={e.state === "approved" ? "success" : e.state === "rejected" ? "danger" : "warning"}>{t(e.state === "pending" ? "team.pending" : `doc.approval.${e.state}`)}</Badge>
              <span className="ml-auto text-xs text-muted">
                {e.requested_by.full_name} · {relTime(e.created_at)}
              </span>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-fg/90">{e.reason}</p>
            {e.decision_note && <p className="mt-1 text-xs text-muted">{e.decided_by?.full_name}: {e.decision_note}</p>}
            {e.state === "pending" && task.can.decide_extension && (
              <div className="mt-2 flex flex-wrap gap-2">
                <input className="input h-7 flex-1 text-xs" placeholder={t("common.comment")} value={note} onChange={(ev) => setNote(ev.target.value)} />
                <Button size="sm" variant="success" loading={decide.isPending} onClick={() => decide.mutate({ id: e.id, decision: "approve" })}>
                  {t("common.confirm")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: e.id, decision: "reject" })}>
                  {t("action.reject")}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Checkpoints({ task }: { task: Task }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [report, setReport] = useState<Record<number, string>>({});
  const act = useMutation({
    mutationFn: ({ id, op, body }: { id: number; op: "report" | "accept"; body?: unknown }) => api.post(`checkpoints/${id}/${op}/`, body ?? {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["task", task.code] }),
    onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error"),
  });
  if (!task.checkpoints.length) {
    return (
      <Block title={t("task.checkpoints")}>
        <p className="text-sm text-muted">{t("state.empty")}</p>
      </Block>
    );
  }
  return (
    <Block title={t("task.checkpoints")}>
      <ul className="divide-y divide-line">
        {task.checkpoints.map((c) => (
          <li key={c.id} className="py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {fmtDate(c.period_start)} – {fmtDate(c.period_end)}
              </span>
              <Badge tone={c.state === "accepted" ? "success" : c.state === "reported" ? "info" : c.state === "missed" ? "danger" : "neutral"}>{c.state}</Badge>
              <span className="ml-auto text-xs text-muted">
                {t("task.deadline")}: {fmtDate(c.due_date)}
              </span>
            </div>
            {c.report && <p className="mt-1 whitespace-pre-wrap text-fg/90">{c.report}</p>}
            {c.state !== "accepted" && c.state !== "reported" && (task.can.is_executor || task.can.manage) && (
              <div className="mt-1.5 flex gap-2">
                <input className="input h-7 text-xs" value={report[c.id] ?? ""} onChange={(e) => setReport({ ...report, [c.id]: e.target.value })} placeholder={t("plan.summaryPh")} />
                <Button size="sm" disabled={!report[c.id]?.trim()} onClick={() => act.mutate({ id: c.id, op: "report", body: { report: report[c.id] } })}>
                  {t("comment.send")}
                </Button>
              </div>
            )}
            {c.state === "reported" && (task.can.manage || task.can.is_approver) && (
              <Button size="sm" className="mt-1.5" variant="success" onClick={() => act.mutate({ id: c.id, op: "accept" })}>
                {t("common.confirm")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

// ------------------------------------------------------------------ comments
function Comments({ task }: { task: Task }) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const users = useUsers();
  const qc = useQueryClient();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const q = useQuery({ queryKey: ["comments", task.code], queryFn: () => api.get<Comment[]>(`tasks/${task.code}/comments/`) });
  const send = useMutation({
    mutationFn: () => api.post(`tasks/${task.code}/comments/`, { body, parent: replyTo?.id }),
    onSuccess: () => {
      setBody("");
      setReplyTo(null);
      qc.invalidateQueries({ queryKey: ["comments", task.code] });
      qc.invalidateQueries({ queryKey: ["task-activity", task.code] });
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  const roots = (q.data ?? []).filter((c) => !c.parent);
  const replies = (id: number) => (q.data ?? []).filter((c) => c.parent === id);

  return (
    <Block title={`${t("task.comments")}${q.data?.length ? ` · ${q.data.length}` : ""}`}>
      {q.isLoading && <Loading rows={2} />}
      {q.data && q.data.length === 0 && <p className="mb-2 text-sm text-muted">{t("comment.empty")}</p>}
      <ul className="space-y-3">
        {roots.map((c) => (
          <li key={c.id}>
            <CommentItem c={c} task={task} meId={me.id} onReply={() => setReplyTo(c)} />
            {replies(c.id).length > 0 && (
              <ul className="ml-8 mt-2 space-y-2 border-l-2 border-line pl-3">
                {replies(c.id).map((r) => (
                  <li key={r.id}>
                    <CommentItem c={r} task={task} meId={me.id} onReply={() => setReplyTo(c)} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {task.can.comment ? (
        <div className="mt-3">
          {replyTo && (
            <div className="mb-1 flex items-center gap-2 text-xs text-muted">
              <Reply className="h-3 w-3" /> {replyTo.author.full_name}
              <button type="button" className="text-accent" onClick={() => setReplyTo(null)}>
                {t("common.cancel")}
              </button>
            </div>
          )}
          <RichEditor value={body} onChange={setBody} users={users.data} placeholder={t("comment.placeholder")} onSubmit={() => body && send.mutate()} minimal />
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-2xs text-muted">{t("common.ctrlEnter")}</span>
            <Button size="sm" variant="primary" disabled={!body} loading={send.isPending} onClick={() => send.mutate()}>
              {t("comment.send")}
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">{t("level.viewer")}</p>
      )}
    </Block>
  );
}

function CommentItem({ c, task, meId, onReply }: { c: Comment; task: Task; meId: number; onReply: () => void }) {
  const { t } = useTranslation();
  const users = useUsers();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(c.body);
  const [history, setHistory] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["comments", task.code] });
  const save = useMutation({ mutationFn: () => api.patch(`comments/${c.id}/`, { body }), onSuccess: () => { setEditing(false); refresh(); } });
  const del = useMutation({ mutationFn: () => api.del(`comments/${c.id}/`), onSuccess: refresh });
  const revs = useQuery({ queryKey: ["comment-revs", c.id], queryFn: () => api.get<{ body: string; created_at: string }[]>(`comments/${c.id}/`), enabled: history });
  const mine = c.author.id === meId;

  if (c.deleted_at) return <p className="text-sm italic text-muted">{t("comment.deleted")}</p>;
  return (
    <div className="group flex gap-2.5">
      <Avatar user={c.author} size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-xs">
          <span className="font-medium text-fg">{c.author.full_name}</span>
          <time className="text-muted" title={fmtDateTime(c.created_at)}>
            {relTime(c.created_at)}
          </time>
          {c.edited_at && (
            <button type="button" className="text-muted hover:text-fg" onClick={() => setHistory(true)}>
              ({t("comment.edited")})
            </button>
          )}
          <span className="ml-auto flex gap-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {task.can.comment && (
              <button type="button" className="text-muted hover:text-fg" onClick={onReply}>
                {t("comment.reply")}
              </button>
            )}
            {mine && (
              <button type="button" className="text-muted hover:text-fg" onClick={() => setEditing(true)}>
                {t("common.edit")}
              </button>
            )}
            {(mine || task.can.manage) && (
              <button type="button" className="text-muted hover:text-danger" onClick={() => del.mutate()}>
                {t("common.delete")}
              </button>
            )}
          </span>
        </div>
        {editing ? (
          <div className="mt-1">
            <RichEditor value={body} onChange={setBody} users={users.data} minimal onSubmit={() => save.mutate()} />
            <div className="mt-1 flex gap-2">
              <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
                {t("common.save")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        ) : (
          <RichText html={c.body} />
        )}
      </div>
      <Modal open={history} onClose={() => setHistory(false)} title={t("comment.history")}>
        {revs.isLoading && <Loading rows={2} />}
        <ol className="space-y-3">
          {(revs.data ?? []).map((r, i) => (
            <li key={i} className="rounded border border-line p-2">
              <div className="mb-1 text-2xs text-muted">{fmtDateTime(r.created_at)}</div>
              <RichText html={r.body} />
            </li>
          ))}
        </ol>
      </Modal>
    </div>
  );
}

function ActivitySection({ task }: { task: Task }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const q = useQuery({ queryKey: ["task-activity", task.code], queryFn: () => api.get<ActivityEvent[]>(`tasks/${task.code}/activity/`), enabled: open });
  return (
    <Block
      title={
        <span className="inline-flex items-center gap-1.5">
          <History className="h-4 w-4 text-muted" />
          {t("task.activity")}
        </span>
      }
      action={
        <button type="button" className="text-xs text-accent" onClick={() => setOpen((o) => !o)}>
          {open ? t("common.close") : t("common.open")}
        </button>
      }
    >
      {open && (q.isLoading ? <Loading rows={3} /> : <div className="-mx-3"><ActivityList events={q.data ?? []} /></div>)}
      {open && task.deadline_history.length > 0 && (
        <div className="mt-2 border-t border-line pt-2">
          <div className="section-title mb-1">{t("task.deadlineHistory")}</div>
          <ul className="space-y-1 text-sm">
            {task.deadline_history.map((d) => (
              <li key={d.id}>
                {fmtDateTime(d.old_due_at)} → <strong>{fmtDateTime(d.new_due_at)}</strong>{" "}
                <span className="text-xs text-muted">
                  · {d.actor?.full_name} · {fmtDateTime(d.created_at)}
                  {d.reason ? ` · ${d.reason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Block>
  );
}

// ------------------------------------------------------------------ properties panel
function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2 py-1.5 text-sm">
      <span className="text-xs text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Properties({ task }: { task: Task }) {
  const { t } = useTranslation();
  const patch = usePatch(task);
  const can = task.can;
  const closed = ["completed", "cancelled"].includes(task.status);
  const editable = can.manage && !closed;
  const [dueEdit, setDueEdit] = useState(false);
  const [due, setDue] = useState(toLocalInput(task.due_at));
  const [reason, setReason] = useState("");
  const extras = useMemo(() => task.additional_executors.map((u) => u.id), [task.additional_executors]);

  return (
    <aside className="card h-fit p-4 lg:sticky lg:top-0">
      <h2 className="section-title mb-1">{t("task.properties")}</h2>
      <div className="divide-y divide-line">
        <Prop label={t("task.status")}>
          <StatusBadge status={task.status} overdue={task.is_overdue} />
        </Prop>
        <Prop label={t("task.priority")}>
          {editable ? (
            <select className="input h-7" value={task.priority} onChange={(e) => patch.mutate({ priority: e.target.value })}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`priority.${p}`)}
                </option>
              ))}
            </select>
          ) : (
            <PriorityFlag priority={task.priority} withLabel />
          )}
        </Prop>
        <Prop label={t("task.executor")}>
          {editable ? <UserSelect className="h-7" value={task.primary_executor?.id} onChange={(v) => patch.mutate({ primary_executor: v })} /> : <UserChip user={task.primary_executor} />}
        </Prop>
        <Prop label={t("task.additionalExecutors")}>
          {editable ? (
            <MultiUserSelect value={extras} onChange={(ids) => patch.mutate({ additional_executors: ids })} />
          ) : task.additional_executors.length ? (
            <div className="space-y-1">{task.additional_executors.map((u) => <UserChip key={u.id} user={u} />)}</div>
          ) : (
            <span className="text-muted">—</span>
          )}
        </Prop>
        <Prop label={t("task.supervisor")}>
          {editable ? <UserSelect className="h-7" value={task.supervisor?.id} onChange={(v) => patch.mutate({ supervisor: v })} /> : <UserChip user={task.supervisor} />}
        </Prop>
        <Prop label={t("task.approver")}>
          {editable && task.can.level === "editor" && task.can.manage ? (
            <UserSelect className="h-7" value={task.approver?.id} onChange={(v) => patch.mutate({ approver: v })} />
          ) : (
            <UserChip user={task.approver} />
          )}
        </Prop>
        <Prop label={t("task.deadline")}>
          {dueEdit ? (
            <div className="space-y-1.5">
              <input type="datetime-local" className="input h-7" value={due} onChange={(e) => setDue(e.target.value)} />
              <input className="input h-7" placeholder={t("common.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-1">
                <Button size="sm" variant="primary" loading={patch.isPending} onClick={() => patch.mutate({ due_at: fromLocalInput(due), deadline_reason: reason }, { onSuccess: () => setDueEdit(false) })}>
                  {t("common.save")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDueEdit(false)}>
                  {t("common.cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={!editable} onClick={() => setDueEdit(true)} className={clsx("text-left", editable && "hover:text-accent")}>
              <div>{task.due_at ? fmtDateTime(task.due_at) : t("due.none")}</div>
              <DueLabel task={task} />
            </button>
          )}
        </Prop>
        {task.original_due_at && task.original_due_at !== task.due_at && (
          <Prop label={t("task.originalDeadline")}>
            <span className="text-muted line-through">{fmtDateTime(task.original_due_at)}</span>
          </Prop>
        )}
        <Prop label={t("task.startDate")}>{fmtDate(task.start_date)}</Prop>
        {task.review_due_at && <Prop label={t("task.reviewDue")}>{fmtDateTime(task.review_due_at)}</Prop>}
        {task.approval_due_at && <Prop label={t("task.approvalDue")}>{fmtDateTime(task.approval_due_at)}</Prop>}
        <Prop label={t("task.type")}>{t(`type.${task.task_type}`)}</Prop>
        <Prop label={t("task.visibility")}>
          {editable ? (
            <select className="input h-7" value={task.visibility} onChange={(e) => patch.mutate({ visibility: e.target.value })}>
              {(["division", "participants", "restricted"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`visibility.${v}`)}
                </option>
              ))}
            </select>
          ) : (
            t(`visibility.${task.visibility}`)
          )}
        </Prop>
        <Prop label={t("task.watchers")}>
          {editable ? (
            <MultiUserSelect value={task.watchers.map((w) => w.id)} onChange={(ids) => patch.mutate({ watchers: ids })} />
          ) : task.watchers.length ? (
            <div className="flex flex-wrap gap-1">{task.watchers.map((w) => <Avatar key={w.id} user={w} size={20} />)}</div>
          ) : (
            <span className="text-muted">—</span>
          )}
        </Prop>
        {task.category && <Prop label={t("task.category")}>{task.category}</Prop>}
        {task.labels.length > 0 && (
          <Prop label={t("task.labels")}>
            <div className="flex flex-wrap gap-1">{task.labels.map((l) => <Badge key={l.id}>{l.name}</Badge>)}</div>
          </Prop>
        )}
        <Prop label={t("task.requiresApproval")}>{task.requires_approval ? t("common.yes") : t("common.no")}</Prop>
        <Prop label={t("task.reminders")}>{task.reminders_enabled ? t("common.yes") : t("common.no")}</Prop>
        {task.estimate_hours && <Prop label={t("task.estimate")}>{task.estimate_hours}</Prop>}
        <Prop label={t("task.assignedBy")}>
          <UserChip user={task.assigned_by} />
        </Prop>
        <Prop label={t("task.createdAt")}>{fmtDateTime(task.created_at)}</Prop>
        {task.completed_at && <Prop label={t("task.completedAt")}>{fmtDateTime(task.completed_at)}</Prop>}
        {task.cancellation_reason && <Prop label={t("task.cancelReason")}>{task.cancellation_reason}</Prop>}
      </div>
    </aside>
  );
}

function PermissionsDialog({ task, open, onClose }: { task: Task; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useState<{ user: number; level: Level }[]>([]);
  const [add, setAdd] = useState<number | null>(null);
  const users = useUsers();
  useEffect(() => {
    if (open) setRows(task.permissions.map((p) => ({ user: p.user.id, level: p.level })));
  }, [open, task.permissions]);
  const save = useMutation({
    mutationFn: () => api.put<Task>(`tasks/${task.code}/permissions/`, { permissions: rows }),
    onSuccess: (d) => {
      qc.setQueryData(["task", task.code], d);
      toast(t("common.saved"));
      onClose();
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  const name = (id: number) => users.data?.find((u) => u.id === id);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("task.permissions")}
      description={t(`visibility.hint.${task.visibility}`)}
      footer={
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
          {t("common.save")}
        </Button>
      }
    >
      <ul className="mb-3 divide-y divide-line">
        {rows.map((r, i) => (
          <li key={r.user} className="flex items-center gap-2 py-1.5">
            <UserChip user={name(r.user)} />
            <select className="input ml-auto h-7 w-40" value={r.level} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, level: e.target.value as Level } : x)))}>
              {(["editor", "commenter", "viewer", "none"] as const).map((l) => (
                <option key={l} value={l}>
                  {t(`level.${l}`)}
                </option>
              ))}
            </select>
            <button type="button" className="text-muted hover:text-danger" aria-label={t("common.delete")} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <Field label={t("task.addPermission")}>
        <div className="flex gap-2">
          <UserSelect value={add} onChange={setAdd} exclude={rows.map((r) => r.user)} />
          <Button
            disabled={!add}
            onClick={() => {
              if (add) setRows([...rows, { user: add, level: "viewer" }]);
              setAdd(null);
            }}
          >
            {t("common.add")}
          </Button>
        </div>
      </Field>
    </Modal>
  );
}
