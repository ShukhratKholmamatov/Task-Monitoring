import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Plus, UserX } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { ActivityList } from "@/components/activity";
import { DocRow } from "@/components/DocRow";
import { TaskRow } from "@/components/task-bits";
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, Loading, Modal, ProgressBar, Section, Tabs, useToast } from "@/components/ui";
import { useShell } from "@/layout/AppShell";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { ActivityEvent, DocumentListItem, TaskListItem, User, WeeklyPlan, Workload } from "@/lib/types";
import { PlanStateBadge } from "./Dashboard";

interface Profile {
  user: User;
  workload: Workload | null;
  active: TaskListItem[];
  overdue: TaskListItem[];
  completed: TaskListItem[];
  permanent: TaskListItem[];
  supervising: TaskListItem[];
  plan: WeeklyPlan | null;
  stats: { completion_rate: number; on_time_rate: number; completed_in_period: number; avg_execution_hours: number | null; avg_review_wait_hours: number | null; correction_requests: number } | null;
  documents: DocumentListItem[];
  activity: ActivityEvent[];
}

type Tab = "active" | "overdue" | "completed" | "permanent" | "supervising";

export default function TeamMember() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const { isDirector, me } = useAuth();
  const { createTask } = useShell();
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("active");
  const [edit, setEdit] = useState(false);
  const [link, setLink] = useState("");
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const q = useQuery({ queryKey: ["team-member", id], queryFn: () => api.get<Profile>(`team/${id}/`) });
  const activation = useMutation({
    mutationFn: (active: boolean) => api.post(`users/${id}/activation/`, { active }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["team-member", id] });
      qc.invalidateQueries({ queryKey: ["team"] });
      qc.invalidateQueries({ queryKey: ["users"] });
      setConfirmDeactivate(false);
    },
    onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error"),
  });
  const reset = useMutation({ mutationFn: () => api.post<{ link: string }>(`users/${id}/reset-link/`), onSuccess: (r) => setLink(r.link), onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error") });

  if (q.isLoading) return <Loading rows={8} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data;
  const u = p.user;
  const lists: Record<Tab, TaskListItem[]> = { active: p.active, overdue: p.overdue, completed: p.completed, permanent: p.permanent, supervising: p.supervising };

  return (
    <div>
      <div className="card mb-4 flex flex-wrap items-center gap-4 p-4">
        <Avatar user={u} size={56} />
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold">{u.full_name}</h1>
          <p className="text-sm text-muted">
            {u.position || t(u.role === "director" ? "team.director" : "team.employee")} · {u.email}
            {u.phone ? ` · ${u.phone}` : ""}
          </p>
          {!u.is_active && <Badge tone="danger">{t("common.inactive")}</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          {isDirector && u.is_active && (
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => createTask({ primary_executor: u.id })}>
              {t("team.assignTask")}
            </Button>
          )}
          {isDirector && u.id !== me.id && (
            <>
              <Button onClick={() => setEdit(true)}>{t("common.edit")}</Button>
              {u.is_active && (
                <Button icon={<KeyRound className="h-3.5 w-3.5" />} onClick={() => reset.mutate()}>
                  {t("team.resetLink")}
                </Button>
              )}
              <Button
                variant={u.is_active ? "ghost" : "secondary"}
                icon={<UserX className="h-3.5 w-3.5" />}
                onClick={() => (u.is_active ? setConfirmDeactivate(true) : activation.mutate(true))}
              >
                {u.is_active ? t("team.deactivate") : t("team.activate")}
              </Button>
              <ConfirmDialog
                open={confirmDeactivate}
                onClose={() => setConfirmDeactivate(false)}
                onConfirm={() => activation.mutate(false)}
                loading={activation.isPending}
                title={`${t("team.deactivate")}: ${u.full_name}`}
                message={t("team.deactivateConfirm")}
                confirmLabel={t("team.deactivate")}
              />
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {p.workload && (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {[
                [p.workload.active, "team.activeTasks"],
                [p.workload.due_today, "team.dueToday"],
                [p.workload.due_week, "team.dueWeek"],
                [p.workload.overdue, "team.overdue"],
                [p.workload.in_review, "team.inReview"],
                [p.workload.high_priority, "team.highPriority"],
              ].map(([n, k]) => (
                <div key={k as string} className="card px-3 py-2">
                  <div className="text-xl font-semibold tabular-nums">{n as number}</div>
                  <div className="truncate text-2xs text-muted">{t(k as string)}</div>
                </div>
              ))}
            </div>
          )}
          <div>
            <Tabs<Tab>
              value={tab}
              onChange={setTab}
              tabs={[
                { value: "active", label: t("team.responsibilities"), count: p.active.length },
                { value: "overdue", label: t("team.overdue"), count: p.overdue.length },
                { value: "permanent", label: t("type.permanent"), count: p.permanent.length },
                { value: "supervising", label: t("team.supervising"), count: p.supervising.length },
                { value: "completed", label: t("status.completed"), count: p.completed.length },
              ]}
            />
            <div className="card mt-3 overflow-hidden">
              {lists[tab].length ? lists[tab].map((x) => <TaskRow key={x.id} task={x} showExecutor={tab === "supervising"} />) : <EmptyState title={t("task.empty")} />}
            </div>
          </div>
          <Section title={t("team.activity")} bodyClass="max-h-[420px] overflow-y-auto">
            <ActivityList events={p.activity} showTarget />
          </Section>
        </div>

        <div className="space-y-4">
          {p.stats && (
            <Section title={t("team.stats")} bodyClass="p-3 space-y-2 text-sm">
              <Stat label={t("an.completionRate")} value={`${p.stats.completion_rate}%`} />
              <Stat label={t("an.onTimeRate")} value={`${p.stats.on_time_rate}%`} />
              <Stat label={t("dash.completed")} value={p.stats.completed_in_period} />
              <Stat label={t("an.avgExecution")} value={p.stats.avg_execution_hours != null ? t("an.hours", { n: p.stats.avg_execution_hours }) : "—"} />
              <Stat label={t("an.avgReviewWait")} value={p.stats.avg_review_wait_hours != null ? t("an.hours", { n: p.stats.avg_review_wait_hours }) : "—"} />
              <Stat label={t("an.corrections")} value={p.stats.correction_requests} />
              <p className="pt-1 text-2xs text-muted">{t("team.workloadNote")}</p>
            </Section>
          )}
          {p.plan && (
            <Section title={t("team.weekPlan")} action={<Link to={`/weekly-plan?user=${u.id}`} className="text-xs text-accent hover:underline">{t("common.open")}</Link>} bodyClass="p-3">
              <div className="mb-2 flex items-center justify-between">
                <PlanStateBadge state={p.plan.state} />
                <span className="text-xs text-muted">
                  {p.plan.progress.done}/{p.plan.progress.total}
                </span>
              </div>
              <ProgressBar value={p.plan.progress.total ? (p.plan.progress.done / p.plan.progress.total) * 100 : 0} tone="success" />
            </Section>
          )}
          <Section title={t("dash.recentDocs")}>{p.documents.length ? p.documents.map((d) => <DocRow key={d.id} doc={d} />) : <p className="px-3 py-3 text-sm text-muted">{t("doc.empty")}</p>}</Section>
        </div>
      </div>

      {isDirector && <EditUser user={u} open={edit} onClose={() => setEdit(false)} />}
      <Modal open={!!link} onClose={() => setLink("")} title={t("team.resetLink")}>
        <p className="mb-2 text-sm">{t("team.resetLinkHint")}</p>
        <div className="flex gap-2">
          <input className="input font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
          <Button icon={<Copy className="h-3.5 w-3.5" />} onClick={() => navigator.clipboard?.writeText(link).then(() => toast(t("common.copied")))}>
            {t("common.copy")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

function EditUser({ user, open, onClose }: { user: User; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ full_name: user.full_name, position: user.position ?? "", phone: user.phone, role: user.role, avatar_color: user.avatar_color });
  const save = useMutation({
    mutationFn: () => api.patch(`users/${user.id}/`, form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["team-member"] });
      qc.invalidateQueries({ queryKey: ["team"] });
      qc.invalidateQueries({ queryKey: ["users"] });
      toast(t("common.saved"));
      onClose();
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={user.full_name}
      footer={
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
          {t("common.save")}
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("auth.fullName")} className="sm:col-span-2">
          <input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        </Field>
        <Field label={t("team.position")}>
          <input className="input" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
        </Field>
        <Field label={t("team.phone")}>
          <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
        <Field label={t("team.role")}>
          <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as User["role"] })}>
            <option value="employee">{t("team.employee")}</option>
            <option value="director">{t("team.director")}</option>
          </select>
        </Field>
        <Field label="Avatar">
          <input type="color" className="input h-8 p-0.5" value={form.avatar_color} onChange={(e) => setForm({ ...form, avatar_color: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
