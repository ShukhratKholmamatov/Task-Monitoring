import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ChevronLeft, ChevronRight, FileBarChart, LayoutGrid, List, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { DueLabel, PriorityFlag, PRIORITIES, StatusBadge } from "@/components/task-bits";
import { Avatar, Badge, Button, EmptyState, ErrorState, Field, InlineError, Loading, Modal, PageHeader, ProgressBar, Section, Segmented, useToast } from "@/components/ui";
import { useShell } from "@/layout/AppShell";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { addDays, fmtDate, todayIso, weekdayLong, weekdayShort, weekStart } from "@/lib/format";
import type { Paginated, PlanItem, TaskListItem, WeeklyPlan as Plan } from "@/lib/types";
import { PlanStateBadge } from "./Dashboard";

export default function WeeklyPlan() {
  const { t } = useTranslation();
  const { isDirector, me } = useAuth();
  const [sp, setSp] = useSearchParams();
  const week = weekStart(sp.get("week") || todayIso());
  const userParam = sp.get("user");
  const mode = isDirector && !userParam && sp.get("mode") !== "mine" ? "overview" : "plan";
  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    setSp(n, { replace: true });
  };

  return (
    <div>
      <PageHeader
        title={t("plan.title")}
        actions={
          <>
            <div className="flex items-center gap-1">
              <Button size="sm" aria-label={t("common.prev")} onClick={() => set({ week: addDays(week, -7) })} icon={<ChevronLeft className="h-4 w-4" />} />
              <span className="min-w-[150px] text-center text-sm font-medium">{t("plan.weekOf", { start: fmtDate(week), end: fmtDate(addDays(week, 6)) })}</span>
              <Button size="sm" aria-label={t("common.next")} onClick={() => set({ week: addDays(week, 7) })} icon={<ChevronRight className="h-4 w-4" />} />
              {week !== weekStart(todayIso()) && (
                <Button size="sm" variant="ghost" onClick={() => set({ week: null })}>
                  {t("plan.thisWeek")}
                </Button>
              )}
            </div>
            {isDirector && (
              <Segmented
                value={mode === "overview" ? "overview" : userParam ? "user" : "mine"}
                onChange={(v) => set({ mode: v === "mine" ? "mine" : null, user: null })}
                options={[
                  { value: "overview", label: t("plan.overview") },
                  { value: "mine", label: t("plan.myPlan") },
                  ...(userParam ? [{ value: "user" as const, label: t("filter.employee") }] : []),
                ]}
              />
            )}
            {isDirector && (
              <Link to={`/reports?type=weekly&start=${week}&end=${addDays(week, 6)}`}>
                <Button icon={<FileBarChart className="h-3.5 w-3.5" />}>{t("plan.report")}</Button>
              </Link>
            )}
          </>
        }
      />
      {mode === "overview" ? <Overview week={week} onOpen={(id) => set({ user: String(id) })} /> : <PlanView week={week} userId={userParam ? Number(userParam) : me.id} />}
    </div>
  );
}

// ------------------------------------------------------------------ director overview
function Overview({ week, onOpen }: { week: string; onOpen: (userId: number) => void }) {
  const { t } = useTranslation();
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const q = useQuery({ queryKey: ["plans", "all", week], queryFn: () => api.get<{ plans: Plan[] }>("weekly-plans/", { all: 1, week }) });
  const days = [0, 1, 2, 3, 4].map((i) => addDays(week, i));
  if (q.isLoading) return <Loading rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const plans = q.data!.plans;

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <Segmented
          size="sm"
          value={layout}
          onChange={setLayout}
          options={[
            { value: "grid", label: t("plan.grid"), icon: <LayoutGrid className="h-3.5 w-3.5" /> },
            { value: "list", label: t("plan.compact"), icon: <List className="h-3.5 w-3.5" /> },
          ]}
        />
      </div>
      {layout === "grid" ? (
        <div className="card overflow-x-auto">
          <table className="table-base min-w-[980px] table-fixed">
            <thead>
              <tr>
                <th className="w-[200px]">{t("filter.employee")}</th>
                {days.map((d) => (
                  <th key={d} className={clsx(d === todayIso() && "text-accent")}>
                    {weekdayShort(days.indexOf(d))} {fmtDate(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => {
                const heavy = p.items.filter((i) => i.effective_state === "planned").length > 8 || p.items.some((i) => i.task?.is_overdue);
                return (
                  <tr key={p.user.id} className="align-top">
                    <td>
                      <button type="button" className="flex w-full items-start gap-2 text-left" onClick={() => onOpen(p.user.id)}>
                        <Avatar user={p.user} size={24} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium hover:text-accent">{p.user.full_name}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1">
                            <PlanStateBadge state={p.state} />
                            {heavy && (
                              <span title={t("plan.conflict")}>
                                <AlertTriangle className="h-3.5 w-3.5 text-warning" />
                              </span>
                            )}
                          </span>
                          <ProgressBar value={p.progress.total ? (p.progress.done / p.progress.total) * 100 : 0} tone="success" className="mt-1" />
                          <span className="text-2xs text-muted">
                            {p.progress.done}/{p.progress.total}
                          </span>
                        </span>
                      </button>
                    </td>
                    {days.map((d, i) => {
                      const items = p.items.filter((it) => it.planned_day === d || (!it.planned_day && i === 4 && false));
                      return (
                        <td key={d} className="space-y-1">
                          {items.map((it) => (
                            <MiniItem key={it.id} item={it} />
                          ))}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="px-3 py-2 text-xs text-muted">
            {t("plan.unscheduled")}: {plans.reduce((a, p) => a + p.items.filter((i) => !i.planned_day).length, 0)}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {plans.map((p) => (
            <Section
              key={p.user.id}
              title={
                <button type="button" className="flex items-center gap-2 hover:text-accent" onClick={() => onOpen(p.user.id)}>
                  <Avatar user={p.user} size={20} /> {p.user.full_name} <PlanStateBadge state={p.state} />
                </button>
              }
              action={<span className="text-xs text-muted">{p.progress.done}/{p.progress.total}</span>}
            >
              {p.items.length === 0 ? <p className="px-3 py-2 text-sm text-muted">{t("plan.state.none")}</p> : p.items.map((it) => <ItemLine key={it.id} item={it} />)}
            </Section>
          ))}
        </div>
      )}
    </div>
  );
}

function MiniItem({ item }: { item: PlanItem }) {
  const done = item.effective_state === "done";
  const body = (
    <div className={clsx("rounded border px-1.5 py-1 text-xs leading-4", done ? "border-success/30 bg-success/5 text-muted line-through" : item.task?.is_overdue ? "border-danger/30 bg-danger/5" : "border-line bg-surface")}>
      <span className="line-clamp-2">{item.title}</span>
    </div>
  );
  return item.task ? <Link to={`/tasks/${item.task.code}`}>{body}</Link> : body;
}

function ItemLine({ item }: { item: PlanItem }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-sm last:border-b-0">
      <PriorityFlag priority={item.priority} />
      {item.task ? (
        <Link to={`/tasks/${item.task.code}`} className="min-w-0 flex-1 truncate hover:text-accent">
          {item.title}
        </Link>
      ) : (
        <span className="min-w-0 flex-1 truncate">
          {item.title} <Badge>{t("plan.proposal")}</Badge>
        </span>
      )}
      {item.planned_day && <span className="text-2xs text-muted">{weekdayLong(item.planned_day)}</span>}
      <ItemState item={item} />
    </div>
  );
}

function ItemState({ item }: { item: PlanItem }) {
  const { t } = useTranslation();
  const s = item.effective_state;
  const tone = s === "done" ? "success" : s === "not_done" ? "danger" : s === "carried" ? "info" : "neutral";
  return <Badge tone={tone}>{t(`plan.item.${s}`)}</Badge>;
}

// ------------------------------------------------------------------ single plan
function PlanView({ week, userId }: { week: string; userId: number }) {
  const { t } = useTranslation();
  const { me, isDirector } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { createTask } = useShell();
  const [adding, setAdding] = useState<"task" | "proposal" | null>(null);
  const [note, setNote] = useState("");
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState("");
  const isOwner = userId === me.id;
  const key = ["plan", userId, week];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Plan>("weekly-plans/", { week, user: isOwner ? undefined : userId }) });
  const closing = useQuery({
    queryKey: ["plan-closing", q.data?.id],
    queryFn: () => api.get<Plan & { closing: Closing }>(`weekly-plans/${q.data!.id}/closing/`),
    enabled: !!q.data?.id && (q.data.state === "approved" || q.data.state === "closed" || week < weekStart(todayIso())),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["plan"] });
    qc.invalidateQueries({ queryKey: ["plans"] });
    qc.invalidateQueries({ queryKey: ["plan-closing"] });
    qc.invalidateQueries({ queryKey: ["approvals"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const op = useMutation({
    mutationFn: ({ name, body }: { name: string; body?: unknown }) => api.post<Plan | { moved: number }>(`weekly-plans/${q.data!.id}/${name}/`, body ?? {}),
    onSuccess: (r) => {
      setError("");
      setNote("");
      if (r && "moved" in r) toast(t("plan.carried", { n: r.moved }));
      else toast(t("common.saved"));
      refresh();
    },
    onError: (e) => setError(errorMessage(e, t("state.actionFailed"))),
  });
  const patchItem = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api.patch(`weekly-plan-items/${id}/`, body),
    onSuccess: refresh,
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  const delItem = useMutation({ mutationFn: (id: number) => api.del(`weekly-plan-items/${id}/`), onSuccess: refresh, onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error") });
  const patchPlan = useMutation({ mutationFn: (body: Record<string, unknown>) => api.patch(`weekly-plans/${q.data!.id}/`, body), onSuccess: refresh });

  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const plan = q.data!;
  const editable = !!plan.can_edit && plan.state !== "closed" && plan.state !== "submitted";
  const directorAdds = isDirector && !isOwner && plan.id && plan.state !== "closed";
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(week, i));
  const unscheduled = plan.items.filter((i) => !i.planned_day);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-3">
        <div className="card flex flex-wrap items-center gap-3 p-3">
          <Avatar user={plan.user} size={28} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{plan.user.full_name}</div>
            <div className="flex items-center gap-2 text-xs text-muted">
              <PlanStateBadge state={plan.state} />
              {plan.progress.done}/{plan.progress.total}
            </div>
          </div>
          <ProgressBar value={plan.progress.total ? (plan.progress.done / plan.progress.total) * 100 : 0} tone="success" className="w-40" />
          {(editable || directorAdds) && (
            <>
              <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdding("task")}>
                {t("plan.addTask")}
              </Button>
              <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdding("proposal")}>
                {t("plan.propose")}
              </Button>
            </>
          )}
          {directorAdds && (
            <Button size="sm" onClick={() => createTask({ primary_executor: userId })}>
              {t("plan.assign")}
            </Button>
          )}
        </div>

        {plan.items.length === 0 && (
          <div className="card">
            <EmptyState title={plan.id ? t("plan.empty") : t("plan.state.none")} />
          </div>
        )}

        {days.map((d) => {
          const items = plan.items.filter((i) => i.planned_day === d);
          if (!items.length) return null;
          return (
            <Section key={d} title={<span className={clsx(d === todayIso() && "text-accent")}>{weekdayLong(d)} · {fmtDate(d)}</span>} action={<span className="text-xs text-muted">{t("plan.dayItems", { n: items.length })}</span>}>
              {items.map((i) => (
                <ItemRow key={i.id} item={i} editable={editable} canExplain={!!plan.can_edit || isOwner} days={days} isDirector={isDirector} planId={plan.id!} onPatch={(body) => patchItem.mutate({ id: i.id, body })} onDelete={() => delItem.mutate(i.id)} onConvert={() => op.mutate({ name: "convert", body: { item: i.id } })} />
              ))}
            </Section>
          );
        })}
        {unscheduled.length > 0 && (
          <Section title={t("plan.unscheduled")}>
            {unscheduled.map((i) => (
              <ItemRow key={i.id} item={i} editable={editable} canExplain={isOwner} days={days} isDirector={isDirector} planId={plan.id!} onPatch={(body) => patchItem.mutate({ id: i.id, body })} onDelete={() => delItem.mutate(i.id)} onConvert={() => op.mutate({ name: "convert", body: { item: i.id } })} />
            ))}
          </Section>
        )}

        {closing.data && <ClosingPanel c={closing.data.closing} />}
      </div>

      <aside className="space-y-3">
        <Section title={t("common.view")} bodyClass="p-3 space-y-3">
          {isOwner && plan.id && (plan.state === "draft" || plan.state === "changes_requested") && (
            <Button variant="primary" className="w-full" loading={op.isPending} disabled={!plan.items.length} onClick={() => op.mutate({ name: "submit" })}>
              {t("plan.submit")}
            </Button>
          )}
          {plan.can_review && (
            <div className="space-y-2">
              <textarea className="input" rows={3} placeholder={t("plan.reviewNote")} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2">
                <Button variant="success" className="flex-1" loading={op.isPending} onClick={() => op.mutate({ name: "approve", body: { note } })}>
                  {t("plan.approve")}
                </Button>
                <Button className="flex-1" onClick={() => (note.trim() ? op.mutate({ name: "request_changes", body: { note } }) : setError(t("action.reasonRequired")))}>
                  {t("plan.requestChanges")}
                </Button>
              </div>
            </div>
          )}
          {plan.id && plan.state !== "closed" && (isOwner || isDirector) && plan.items.length > 0 && (
            <div className="space-y-2 border-t border-line pt-3">
              <Field label={t("plan.summary")}>
                <textarea className="input" rows={3} placeholder={t("plan.summaryPh")} value={summary ?? plan.summary ?? ""} onChange={(e) => setSummary(e.target.value)} />
              </Field>
              <Button className="w-full" onClick={() => op.mutate({ name: "close", body: { summary: summary ?? plan.summary } })}>
                {t("plan.close")}
              </Button>
            </div>
          )}
          {plan.id && plan.items.some((i) => i.effective_state === "planned" || i.effective_state === "not_done") && (isOwner || isDirector) && (
            <Button className="w-full" onClick={() => op.mutate({ name: "carry_forward" })}>
              {t("plan.carryForward")}
            </Button>
          )}
          {plan.state === "closed" && plan.summary && (
            <div>
              <div className="section-title mb-1">{t("plan.summary")}</div>
              <p className="whitespace-pre-wrap text-sm">{plan.summary}</p>
            </div>
          )}
          <InlineError>{error}</InlineError>
        </Section>

        {isOwner && plan.id && (
          <Section title={t("plan.notes")} bodyClass="p-3">
            <textarea className="input" rows={3} defaultValue={plan.notes} onBlur={(e) => e.target.value !== plan.notes && patchPlan.mutate({ notes: e.target.value })} />
          </Section>
        )}

        {plan.reviews && plan.reviews.length > 0 && (
          <Section title={t("appr.previous")} bodyClass="p-3 space-y-2">
            {plan.reviews.map((r, i) => (
              <div key={i} className="text-sm">
                <div className="text-xs text-muted">
                  {r.reviewer.full_name} · {fmtDate(r.created_at)} · {t(`plan.state.${r.decision}`)}
                </div>
                {r.note && <p className="whitespace-pre-wrap">{r.note}</p>}
              </div>
            ))}
          </Section>
        )}
      </aside>

      {adding && plan.id && <AddItemDialog planId={plan.id} kind={adding} week={week} userId={userId} existing={plan.items.map((i) => i.task?.code).filter(Boolean) as string[]} onClose={() => setAdding(null)} onAdded={refresh} />}
    </div>
  );
}

function ItemRow({ item, editable, canExplain, days, isDirector, onPatch, onDelete, onConvert }: { item: PlanItem; editable: boolean; canExplain: boolean; days: string[]; isDirector: boolean; planId: number; onPatch: (b: Record<string, unknown>) => void; onDelete: () => void; onConvert: () => void }) {
  const { t } = useTranslation();
  const notDone = item.effective_state === "not_done";
  return (
    <div className="border-b border-line px-3 py-2 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <PriorityFlag priority={item.priority} />
        {item.task ? (
          <Link to={`/tasks/${item.task.code}`} className="min-w-0 flex-1 truncate text-sm hover:text-accent">
            <span className="mr-1.5 font-mono text-2xs text-muted">{item.task.code}</span>
            {item.title}
          </Link>
        ) : (
          <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
        )}
        {item.is_proposal && <Badge tone="warning">{t("plan.proposal")}</Badge>}
        {item.added_by_director && <Badge tone="brand">{t("plan.byDirector")}</Badge>}
        {item.carried && <Badge tone="info">{t("plan.item.carried")}</Badge>}
        {item.task && <StatusBadge status={item.task.status} overdue={item.task.is_overdue} />}
        {item.task && <DueLabel task={{ ...item.task, task_type: "one_time" }} />}
        <ItemState item={item} />
        {editable && (
          <select className="input h-7 w-32 text-xs" value={item.planned_day ?? ""} onChange={(e) => onPatch({ planned_day: e.target.value || null })} aria-label={t("plan.plannedDay")}>
            <option value="">{t("plan.unscheduled")}</option>
            {days.map((d) => (
              <option key={d} value={d}>
                {weekdayLong(d)}
              </option>
            ))}
          </select>
        )}
        {!item.task && editable && (
          <select className="input h-7 w-28 text-xs" value={item.state} onChange={(e) => onPatch({ state: e.target.value })} aria-label={t("task.status")}>
            {(["planned", "done", "not_done", "dropped"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`plan.item.${s}`)}
              </option>
            ))}
          </select>
        )}
        {isDirector && item.is_proposal && (
          <Button size="sm" onClick={onConvert}>
            {t("plan.convert")}
          </Button>
        )}
        {editable && (
          <button type="button" className="text-muted hover:text-danger" onClick={onDelete} aria-label={t("common.delete")}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {item.expected_result && <p className="mt-0.5 pl-5 text-xs text-muted">{t("plan.expectedResult")}: {item.expected_result}</p>}
      {(notDone || item.explanation || (item.task?.is_overdue && canExplain)) && (
        <div className="mt-1 pl-5">
          {canExplain ? (
            <input className="input h-7 text-xs" placeholder={t("plan.explanation")} defaultValue={item.explanation} onBlur={(e) => e.target.value !== item.explanation && onPatch({ explanation: e.target.value })} />
          ) : (
            <p className="text-xs text-warning">
              {t("plan.explanation")}: {item.explanation || "—"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface Closing {
  planned: number;
  completed: PlanItem[];
  unfinished: PlanItem[];
  carried: PlanItem[];
  unplanned_assigned: { code: string; title: string; status: string; due_at: string | null; completed_at: string | null }[];
  unplanned_completed: { code: string; title: string; status: string; due_at: string | null; completed_at: string | null }[];
}

function ClosingPanel({ c }: { c: Closing }) {
  const { t } = useTranslation();
  const col = (title: string, items: { title: string; code?: string; explanation?: string }[], tone?: string) => (
    <div>
      <div className={clsx("section-title mb-1", tone)}>
        {title} · {items.length}
      </div>
      <ul className="space-y-0.5 text-sm">
        {items.map((i, k) => (
          <li key={k} className="truncate">
            {i.code ? (
              <Link to={`/tasks/${i.code}`} className="hover:text-accent">
                {i.title}
              </Link>
            ) : (
              i.title
            )}
            {i.explanation && <span className="block pl-2 text-xs text-warning">↳ {i.explanation}</span>}
          </li>
        ))}
        {items.length === 0 && <li className="text-muted">—</li>}
      </ul>
    </div>
  );
  return (
    <Section title={`${t("plan.closing")} · ${t("plan.plannedN", { n: c.planned })}`} bodyClass="grid gap-4 p-3 sm:grid-cols-2">
      {col(t("plan.completedList"), c.completed.map((i) => ({ title: i.title, code: i.task?.code })), "text-success")}
      {col(t("plan.unfinished"), c.unfinished.map((i) => ({ title: i.title, code: i.task?.code, explanation: i.explanation })), "text-danger")}
      {col(t("plan.unplanned"), c.unplanned_assigned)}
      {col(t("plan.unplannedDone"), c.unplanned_completed)}
      {c.carried.length > 0 && col(t("plan.carriedList"), c.carried.map((i) => ({ title: i.title, code: i.task?.code })))}
    </Section>
  );
}

function AddItemDialog({ planId, kind, week, userId, existing, onClose, onAdded }: { planId: number; kind: "task" | "proposal"; week: string; userId: number; existing: string[]; onClose: () => void; onAdded: () => void }) {
  const { t } = useTranslation();
  const [task, setTask] = useState("");
  const [title, setTitle] = useState("");
  const [expected, setExpected] = useState("");
  const [day, setDay] = useState("");
  const [priority, setPriority] = useState("normal");
  const [error, setError] = useState("");
  const tasks = useQuery({
    queryKey: ["tasks", "plan-candidates", userId],
    queryFn: () => api.get<Paginated<TaskListItem>>("tasks/", { executor: userId, active: 1, page_size: 100, ordering: "due_at" }),
    enabled: kind === "task",
  });
  const add = useMutation({
    mutationFn: () => api.post(`weekly-plans/${planId}/items/`, kind === "task" ? { task, expected_result: expected, planned_day: day || null } : { title, expected_result: expected, planned_day: day || null, priority }),
    onSuccess: () => {
      onAdded();
      onClose();
    },
    onError: (e) => setError(errorMessage(e, t("state.saveFailed"))),
  });
  const candidates = (tasks.data?.results ?? []).filter((x) => !existing.includes(x.code));
  return (
    <Modal
      open
      onClose={onClose}
      title={kind === "task" ? t("plan.addTask") : t("plan.propose")}
      footer={
        <Button variant="primary" loading={add.isPending} disabled={kind === "task" ? !task : !title.trim()} onClick={() => add.mutate()}>
          {t("common.add")}
        </Button>
      }
    >
      <div className="space-y-3">
        {kind === "task" ? (
          <Field label={t("task.task")}>
            {tasks.isLoading ? (
              <Loading rows={2} />
            ) : (
              <select className="input" value={task} onChange={(e) => setTask(e.target.value)} size={Math.min(8, Math.max(3, candidates.length))}>
                {candidates.map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.code} · {x.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : (
          <>
            <Field label={t("task.title")}>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
            </Field>
            <Field label={t("task.priority")}>
              <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {t(`priority.${p}`)}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field label={t("plan.expectedResult")}>
          <textarea className="input" rows={2} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </Field>
        <Field label={t("plan.plannedDay")}>
          <select className="input" value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">{t("plan.unscheduled")}</option>
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <option key={i} value={addDays(week, i)}>
                {weekdayLong(addDays(week, i))} · {fmtDate(addDays(week, i))}
              </option>
            ))}
          </select>
        </Field>
        <InlineError>{error}</InlineError>
      </div>
    </Modal>
  );
}
