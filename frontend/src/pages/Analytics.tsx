import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Avatar, ErrorState, Field, Loading, PageHeader, Section } from "@/components/ui";
import { api } from "@/lib/api";
import { useUsers } from "@/lib/auth";
import { addDays, fmtDate, todayIso } from "@/lib/format";
import type { UserMini, Workload } from "@/lib/types";

interface Data {
  period: { start: string; end: string };
  completion_rate: number;
  due_in_period: number;
  due_completed: number;
  completed_in_period: number;
  on_time_rate: number;
  on_time_rate_original: number;
  active_now: number;
  overdue_now: number;
  avg_total_days: number | null;
  avg_execution_hours: number | null;
  avg_review_wait_hours: number | null;
  correction_requests: number;
  deadline_changed: number;
  recurring_total: number;
  recurring_completed: number;
  recurring_rate: number;
  per_employee: { user: UserMini; completed: number; active: number; overdue: number; high_priority: number }[];
  weekly_trend: { week: string; created: number; completed: number; due: number }[];
  workload: Workload[];
}

const AXIS = { fontSize: 11, fill: "rgb(var(--muted))" };

export default function Analytics() {
  const { t } = useTranslation();
  const users = useUsers();
  const [start, setStart] = useState(addDays(todayIso(), -90));
  const [end, setEnd] = useState(todayIso());
  const [user, setUser] = useState("");
  const q = useQuery({ queryKey: ["analytics", start, end, user], queryFn: () => api.get<Data>("analytics/", { start, end, user: user || undefined }), placeholderData: (p) => p });
  const d = q.data;

  return (
    <div>
      <PageHeader title={t("an.title")} subtitle={t("an.notRanking")}>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label={t("common.from")}>
            <input type="date" className="input w-40" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label={t("common.to")}>
            <input type="date" className="input w-40" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
          <Field label={t("filter.employee")}>
            <select className="input w-56" value={user} onChange={(e) => setUser(e.target.value)}>
              <option value="">{t("cal.allEmployees")}</option>
              {(users.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </PageHeader>
      {q.isLoading && <Loading rows={8} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {d && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <Kpi label={t("an.completionRate")} value={`${d.completion_rate}%`} sub={`${d.due_completed}/${d.due_in_period}`} />
            <Kpi label={t("an.onTimeRate")} value={`${d.on_time_rate}%`} sub={`${t("an.onTimeOriginal")}: ${d.on_time_rate_original}%`} />
            <Kpi label={t("an.active")} value={d.active_now} />
            <Kpi label={t("an.overdue")} value={d.overdue_now} danger />
            <Kpi label={t("an.avgTotal")} value={d.avg_total_days != null ? t("an.days", { n: d.avg_total_days }) : "—"} />
            <Kpi label={t("an.corrections")} value={d.correction_requests} />
            <Kpi label={t("an.avgExecution")} value={d.avg_execution_hours != null ? t("an.hours", { n: d.avg_execution_hours }) : "—"} />
            <Kpi label={t("an.avgReviewWait")} value={d.avg_review_wait_hours != null ? t("an.hours", { n: d.avg_review_wait_hours }) : "—"} />
            <Kpi label={t("an.deadlineChanged")} value={d.deadline_changed} />
            <Kpi label={t("an.recurring")} value={`${d.recurring_rate}%`} sub={`${d.recurring_completed}/${d.recurring_total}`} />
            <Kpi label={t("dash.completed")} value={d.completed_in_period} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Section title={t("an.trend")} bodyClass="p-3 h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={d.weekly_trend.map((w) => ({ ...w, label: fmtDate(w.week) }))} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="rgb(var(--line))" vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ background: "rgb(var(--surface))", border: "1px solid rgb(var(--line))", fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="created" name={t("an.created")} stroke="#94A3B8" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="due" name={t("an.due")} stroke="#2563EB" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="completed" name={t("dash.completed")} stroke="#059669" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </Section>
            <Section title={t("an.perEmployee")} bodyClass="p-3 h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.per_employee.map((p) => ({ ...p, name: p.user.full_name.split(" ")[0] }))} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="rgb(var(--line))" vertical={false} />
                  <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ background: "rgb(var(--surface))", border: "1px solid rgb(var(--line))", fontSize: 12 }} cursor={{ fill: "rgb(var(--subtle))" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="completed" name={t("dash.completed")} fill="#059669" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="active" name={t("dash.active")} fill="#2563EB" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="overdue" name={t("dash.overdue")} fill="#DC2626" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </Section>
          </div>

          <Section title={t("an.workload")}>
            <div className="overflow-x-auto">
              <table className="table-base min-w-[640px]">
                <thead>
                  <tr>
                    <th>{t("filter.employee")}</th>
                    <th className="text-right">{t("team.activeTasks")}</th>
                    <th className="text-right">{t("team.highPriority")}</th>
                    <th className="text-right">{t("team.dueWeek")}</th>
                    <th className="text-right">{t("team.overdue")}</th>
                    <th className="text-right">{t("team.inReview")}</th>
                    <th className="text-right">{t("status.changes_requested")}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.workload.map((w) => (
                    <tr key={w.user.id}>
                      <td>
                        <span className="flex items-center gap-2">
                          <Avatar user={w.user} size={20} /> {w.user.full_name}
                        </span>
                      </td>
                      <td className="text-right tabular-nums">{w.active}</td>
                      <td className="text-right tabular-nums">{w.high_priority}</td>
                      <td className="text-right tabular-nums">{w.due_week}</td>
                      <td className="text-right tabular-nums">{w.overdue}</td>
                      <td className="text-right tabular-nums">{w.in_review}</td>
                      <td className="text-right tabular-nums">{w.returned}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title={<span className="inline-flex items-center gap-1.5"><Info className="h-4 w-4 text-muted" />{t("an.definitions")}</span>} bodyClass="p-4">
            <dl className="grid gap-3 text-sm md:grid-cols-2">
              {(
                [
                  ["an.completionRate", "an.def.completion"],
                  ["an.onTimeRate", "an.def.ontime"],
                  ["an.avgExecution", "an.def.execution"],
                  ["an.avgReviewWait", "an.def.wait"],
                  ["an.overdue", "an.def.overdue"],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="font-medium">{t(k)}</dt>
                  <dd className="text-muted">{t(v)}</dd>
                </div>
              ))}
            </dl>
          </Section>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, danger }: { label: string; value: string | number; sub?: string; danger?: boolean }) {
  return (
    <div className="card px-3 py-2.5">
      <div className="truncate text-xs text-muted" title={label}>
        {label}
      </div>
      <div className={`mt-0.5 text-xl font-semibold tabular-nums ${danger && Number(value) > 0 ? "text-danger" : ""}`}>{value}</div>
      {sub && <div className="truncate text-2xs text-muted">{sub}</div>}
    </div>
  );
}
