import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowRight, CalendarClock, MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ActivityList } from "@/components/activity";
import { DocRow } from "@/components/DocRow";
import { DueLabel, StatusBadge, STATUS_ORDER, TaskRow } from "@/components/task-bits";
import { Avatar, Badge, Button, EmptyState, ErrorState, Loading, ProgressBar, Section } from "@/components/ui";
import { useShell } from "@/layout/AppShell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { greetingKey, relTime } from "@/lib/format";
import type { ActivityEvent, DocumentListItem, Status, TaskListItem, WeeklyPlan, Workload } from "@/lib/types";
import { RichText } from "@/components/RichEditor";

interface DirectorDash {
  mode: "director";
  user: { full_name: string };
  counts: {
    total: number;
    completed: number;
    active: number;
    cancelled: number;
    overdue: number;
    under_review: number;
    awaiting_approval: number;
    changes_requested: number;
    due_today: number;
    by_status: Partial<Record<Status, number>>;
  };
  week: { start: string; end: string; due: number; completed: number; completed_total: number };
  approvals: TaskListItem[];
  approvals_total: number;
  upcoming: TaskListItem[];
  important: TaskListItem[];
  workload: Workload[];
  activity: ActivityEvent[];
  documents: DocumentListItem[];
  extensions_pending: number;
}

interface EmployeeDash {
  mode: "employee";
  user: { full_name: string };
  continue: TaskListItem | null;
  attention: TaskListItem[];
  due_today: TaskListItem[];
  tomorrow: TaskListItem[];
  upcoming: TaskListItem[];
  no_deadline: TaskListItem[];
  waiting: TaskListItem[];
  completed: TaskListItem[];
  to_review: TaskListItem[];
  permanent: TaskListItem[];
  counts: { active: number; overdue: number; returned: number; waiting: number; to_review: number };
  week: { due: number; completed: number };
  plan: WeeklyPlan | null;
  comments: { id: number; author: TaskListItem["primary_executor"]; task: { code: string; title: string }; body: string; created_at: string }[];
  documents: DocumentListItem[];
}

export default function Dashboard() {
  const { me, isDirector } = useAuth();
  const q = useQuery({
    queryKey: ["dashboard", isDirector ? "director" : "employee"],
    queryFn: () => api.get<DirectorDash | EmployeeDash>("dashboard/"),
    refetchInterval: 120_000,
  });
  const { t } = useTranslation();
  const firstName = me.full_name.split(" ")[0];

  return (
    <div>
      <h1 className="mb-4 text-lg font-semibold">{t(greetingKey(), { name: firstName })}</h1>
      {q.isLoading && <Loading rows={8} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data?.mode === "director" && <DirectorView d={q.data} />}
      {q.data?.mode === "employee" && <EmployeeView d={q.data} />}
    </div>
  );
}

// ================================================================== director
function Metric({ label, value, to, tone, note }: { label: string; value: number; to: string; tone?: "danger" | "success" | "accent"; note?: string }) {
  return (
    <Link to={to} className="card group flex flex-col px-4 py-3 hover:border-accent/50">
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className={clsx("mt-1 text-2xl font-semibold tabular-nums", tone === "danger" && value > 0 && "text-danger", tone === "success" && "text-success")}>{value}</span>
      {note && <span className="text-2xs text-muted">{note}</span>}
    </Link>
  );
}

const DIST_COLORS: Record<string, string> = {
  new: "#94A3B8",
  in_progress: "#2563EB",
  under_review: "#7C3AED",
  changes_requested: "#D97706",
  awaiting_approval: "#0E7490",
  on_hold: "#CBD5E1",
  completed: "#059669",
  cancelled: "#E2E8F0",
};

function DirectorView({ d }: { d: DirectorDash }) {
  const { t } = useTranslation();
  const c = d.counts;
  const weekPct = d.week.due ? Math.round((d.week.completed / d.week.due) * 100) : 0;
  const dist = STATUS_ORDER.filter((s) => s !== "draft" && (c.by_status[s] ?? 0) > 0);
  const totalDist = dist.reduce((a, s) => a + (c.by_status[s] ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label={t("dash.total")} value={c.total} to="/tasks" />
        <Metric label={t("dash.completed")} value={c.completed} to="/tasks?preset=completed" tone="success" />
        <Metric label={t("dash.active")} value={c.active} to="/tasks?preset=active" />
        <Metric label={t("dash.overdue")} value={c.overdue} to="/tasks?preset=overdue" tone="danger" note={t("dash.overdueNote")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Section title={t("dash.execution")} className="lg:col-span-2" bodyClass="space-y-4 p-4">
          <div>
            <div className="mb-1.5 flex items-baseline justify-between text-sm">
              <span>{t("dash.weekProgress", { done: d.week.completed, due: d.week.due })}</span>
              <span className="font-semibold tabular-nums">{weekPct}%</span>
            </div>
            <ProgressBar value={weekPct} tone="success" />
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ["dash.dueToday", c.due_today, "/tasks?preset=today"],
              ["dash.underReview", c.under_review, "/tasks?preset=awaiting_review"],
              ["dash.awaitingApproval", c.awaiting_approval, "/tasks?preset=awaiting_approval"],
            ].map(([k, v, to]) => (
              <Link key={k as string} to={to as string} className="rounded border border-line px-2 py-2 hover:bg-subtle">
                <div className="text-lg font-semibold tabular-nums">{v as number}</div>
                <div className="text-2xs leading-tight text-muted">{t(k as string)}</div>
              </Link>
            ))}
          </div>
          {totalDist > 0 && (
            <div>
              <div className="section-title mb-1.5">{t("dash.statusDistribution")}</div>
              <div className="flex h-2.5 overflow-hidden rounded-full">
                {dist.map((s) => (
                  <Link key={s} to={`/tasks?status=${s}`} title={`${t(`status.${s}`)}: ${c.by_status[s]}`} style={{ width: `${((c.by_status[s] ?? 0) / totalDist) * 100}%`, background: DIST_COLORS[s] }} />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-2xs text-muted">
                {dist.map((s) => (
                  <Link key={s} to={`/tasks?status=${s}`} className="inline-flex items-center gap-1 hover:text-fg">
                    <span className="h-2 w-2 rounded-full" style={{ background: DIST_COLORS[s] }} />
                    {t(`status.${s}`)} <span className="tabular-nums text-fg">{c.by_status[s]}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
          {d.extensions_pending > 0 && (
            <Link to="/approvals" className="flex items-center gap-2 rounded border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">
              <CalendarClock className="h-4 w-4" />
              {t("dash.extensionsPending", { n: d.extensions_pending })}
            </Link>
          )}
        </Section>

        <Section
          title={
            <span className="inline-flex items-center gap-2">
              {t("dash.approvalsAttention")}
              {d.approvals_total > 0 && <Badge tone="info">{d.approvals_total}</Badge>}
            </span>
          }
          action={
            <Link to="/approvals" className="text-xs text-accent hover:underline">
              {t("common.showAll")}
            </Link>
          }
          className="lg:col-span-3"
        >
          {d.approvals.length === 0 ? (
            <EmptyState title={t("dash.allClear")} />
          ) : (
            d.approvals.map((task) => (
              <Link key={task.id} to={`/tasks/${task.code}`} className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-b-0 hover:bg-subtle">
                <Avatar user={task.primary_executor} size={24} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{task.title}</span>
                  <span className="text-2xs text-muted">
                    {task.code} · {task.primary_executor?.full_name}
                  </span>
                </span>
                <StatusBadge status={task.status} />
                <DueLabel task={task} className="hidden w-24 text-right sm:inline" />
              </Link>
            ))
          )}
        </Section>
      </div>

      <Section
        title={t("dash.workload")}
        action={
          <Link to="/team" className="text-xs text-accent hover:underline">
            {t("nav.team")}
          </Link>
        }
        bodyClass="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7"
      >
        {d.workload.map((w) => (
          <Link key={w.user.id} to={`/team/${w.user.id}`} className="bg-surface p-3 hover:bg-subtle">
            <div className="flex items-center gap-2">
              <Avatar user={w.user} size={26} />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{w.user.full_name}</div>
                <div className="truncate text-2xs text-muted">{w.user.position}</div>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-1 text-center">
              <Stat n={w.active} label={t("team.activeTasks")} />
              <Stat n={w.overdue} label={t("team.overdue")} danger />
              <Stat n={w.in_review} label={t("team.inReview")} />
            </div>
            <div className="mt-2">
              <div className="mb-0.5 flex justify-between text-2xs text-muted">
                <span>{t("team.weekPlan")}</span>
                <span>{w.plan.total ? `${w.plan.done}/${w.plan.total}` : t(`plan.state.${w.plan.state}`)}</span>
              </div>
              <ProgressBar value={w.plan.total ? (w.plan.done / w.plan.total) * 100 : 0} tone="success" />
            </div>
          </Link>
        ))}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("dash.upcoming")} action={<Link to="/tasks?preset=due_week" className="text-xs text-accent hover:underline">{t("common.showAll")}</Link>}>
          {d.upcoming.length ? d.upcoming.map((x) => <TaskRow key={x.id} task={x} />) : <EmptyState title={t("state.empty")} />}
        </Section>
        <Section title={t("dash.recentActivity")} bodyClass="max-h-[420px] overflow-y-auto">
          <ActivityList events={d.activity} showTarget />
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("dash.important")}>
          {d.important.length ? d.important.map((x) => <TaskRow key={x.id} task={x} />) : <EmptyState title={t("dash.allClear")} />}
        </Section>
        <Section title={t("dash.recentDocs")} action={<Link to="/documents" className="text-xs text-accent hover:underline">{t("common.showAll")}</Link>}>
          {d.documents.length ? d.documents.map((doc) => <DocRow key={doc.id} doc={doc} />) : <EmptyState title={t("doc.empty")} />}
        </Section>
      </div>

      <Section title={t("dash.weeklyPlans")} action={<Link to="/weekly-plan" className="text-xs text-accent hover:underline">{t("plan.overview")}</Link>}>
        <div className="divide-y divide-line">
          {d.workload.map((w) => (
            <Link key={w.user.id} to={`/weekly-plan?user=${w.user.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-subtle">
              <Avatar user={w.user} size={22} />
              <span className="w-44 truncate text-sm">{w.user.full_name}</span>
              <PlanStateBadge state={w.plan.state} />
              <ProgressBar value={w.plan.total ? (w.plan.done / w.plan.total) * 100 : 0} tone="success" className="max-w-xs flex-1" />
              <span className="w-12 text-right text-xs tabular-nums text-muted">{w.plan.total ? `${w.plan.done}/${w.plan.total}` : "—"}</span>
            </Link>
          ))}
        </div>
      </Section>
    </div>
  );
}

function Stat({ n, label, danger }: { n: number; label: string; danger?: boolean }) {
  return (
    <div>
      <div className={clsx("text-base font-semibold tabular-nums", danger && n > 0 && "text-danger")}>{n}</div>
      <div className="truncate text-2xs text-muted">{label}</div>
    </div>
  );
}

export function PlanStateBadge({ state }: { state: string }) {
  const { t } = useTranslation();
  const tone = ({ approved: "success", submitted: "info", changes_requested: "warning", closed: "neutral", draft: "neutral", none: "neutral" } as const)[state as "approved"] ?? "neutral";
  return <Badge tone={tone}>{t(`plan.state.${state}`)}</Badge>;
}

// ================================================================== employee
function EmployeeView({ d }: { d: EmployeeDash }) {
  const { t } = useTranslation();
  const { createTask } = useShell();
  const groups: [string, TaskListItem[], string?][] = [
    ["dash.attention", d.attention, "danger"],
    ["dash.dueTodayMine", d.due_today],
    ["dash.tomorrow", d.tomorrow],
    ["dash.toReview", d.to_review],
    ["dash.upcomingMine", d.upcoming],
    ["dash.waiting", d.waiting],
    ["dash.permanent", d.permanent],
    ["dash.noDeadline", d.no_deadline],
    ["dash.completedRecently", d.completed],
  ];
  const nothingUrgent = !d.attention.length && !d.due_today.length;
  const weekPct = d.week.due ? Math.round((d.week.completed / d.week.due) * 100) : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {d.continue ? (
          <div className="card flex flex-wrap items-center gap-3 border-accent/30 p-4">
            <div className="min-w-0 flex-1">
              <div className="section-title mb-1">{t("dash.continue")}</div>
              <Link to={`/tasks/${d.continue.code}`} className="block truncate text-base font-medium hover:text-accent">
                {d.continue.title}
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="font-mono">{d.continue.code}</span>
                <StatusBadge status={d.continue.status} overdue={d.continue.is_overdue} />
                <DueLabel task={d.continue} />
                {d.continue.checklist_total > 0 && <span>{t("task.checklistOf", { done: d.continue.checklist_done, total: d.continue.checklist_total })}</span>}
              </div>
            </div>
            <Link to={`/tasks/${d.continue.code}`}>
              <Button variant="primary" icon={<ArrowRight className="h-4 w-4" />}>
                {t("common.open")}
              </Button>
            </Link>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label={t("dash.active")} value={d.counts.active} to="/my-work" />
          <Metric label={t("dash.overdue")} value={d.counts.overdue} to="/tasks?preset=overdue&mine=1" tone="danger" />
          <Metric label={t("status.changes_requested")} value={d.counts.returned} to="/tasks?status=changes_requested&mine=1" tone="danger" />
          <Metric label={t("dash.waiting")} value={d.counts.waiting} to="/tasks?status=under_review,awaiting_approval&mine=1" />
        </div>

        {nothingUrgent && <div className="card px-4 py-3 text-sm text-muted">{t("dash.nothingToday")}</div>}

        {groups.map(([key, list, tone]) =>
          list.length ? (
            <Section
              key={key}
              title={
                <span className={clsx("inline-flex items-center gap-2", tone === "danger" && "text-danger")}>
                  {t(key)} <Badge tone={tone === "danger" ? "danger" : "neutral"}>{list.length}</Badge>
                </span>
              }
            >
              {list.map((x) => (
                <TaskRow key={x.id} task={x} showExecutor={key === "dash.toReview"} />
              ))}
            </Section>
          ) : null,
        )}
        {!d.continue && groups.every(([, l]) => !l.length) && (
          <EmptyState title={t("task.empty")} action={<Button variant="primary" onClick={() => createTask()}>{t("header.newTask")}</Button>} />
        )}
      </div>

      <div className="space-y-4">
        <Section title={t("dash.myWeek")} action={<Link to="/weekly-plan" className="text-xs text-accent hover:underline">{t("nav.weeklyPlan")}</Link>} bodyClass="p-3 space-y-3">
          <div>
            <div className="mb-1 flex justify-between text-sm">
              <span>{t("dash.weekMine", { done: d.week.completed, due: d.week.due })}</span>
              <span className="font-semibold tabular-nums">{weekPct}%</span>
            </div>
            <ProgressBar value={weekPct} tone="success" />
          </div>
          {d.plan ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <PlanStateBadge state={d.plan.state} />
                <span className="text-xs text-muted">
                  {d.plan.progress.done}/{d.plan.progress.total}
                </span>
              </div>
              <ul className="space-y-1">
                {d.plan.items.slice(0, 6).map((i) => (
                  <li key={i.id} className="flex items-center gap-2 text-sm">
                    <span className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", i.effective_state === "done" ? "bg-success" : "bg-line")} />
                    <span className={clsx("truncate", i.effective_state === "done" && "text-muted line-through")}>{i.title}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="text-sm text-muted">
              {t("dash.noPlan")}{" "}
              <Link to="/weekly-plan" className="link">
                {t("dash.makePlan")}
              </Link>
            </div>
          )}
        </Section>

        <Section title={t("dash.recentComments")}>
          {d.comments.length === 0 && <p className="px-3 py-4 text-sm text-muted">{t("state.empty")}</p>}
          {d.comments.map((c) => (
            <Link key={c.id} to={`/tasks/${c.task.code}`} className="block border-b border-line px-3 py-2 last:border-b-0 hover:bg-subtle">
              <div className="flex items-center gap-1.5 text-xs text-muted">
                <MessageSquare className="h-3 w-3" />
                <span className="font-medium text-fg">{c.author?.full_name}</span> · {relTime(c.created_at)}
              </div>
              <RichText html={c.body} className="line-clamp-2 text-fg/90" />
              <div className="truncate text-2xs text-accent">{c.task.title}</div>
            </Link>
          ))}
        </Section>

        <Section title={t("dash.relevantDocs")}>
          {d.documents.length ? d.documents.map((doc) => <DocRow key={doc.id} doc={doc} />) : <p className="px-3 py-4 text-sm text-muted">{t("doc.empty")}</p>}
        </Section>
      </div>
    </div>
  );
}

