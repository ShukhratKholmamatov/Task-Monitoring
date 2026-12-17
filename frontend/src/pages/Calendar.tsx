import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { PriorityFlag } from "@/components/task-bits";
import { Avatar, Button, EmptyState, ErrorState, Loading, PageHeader, Segmented } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth, useUsers } from "@/lib/auth";
import { addDays, fmtDate, monthTitle, parseDay, todayIso, weekdayLong, weekdayShort, weekStart } from "@/lib/format";
import type { Priority, UserMini } from "@/lib/types";

interface CalEvent {
  type: "deadline" | "review" | "checkpoint" | "plan" | "recurring";
  date: string;
  time?: string;
  code?: string | null;
  title: string;
  status: string;
  priority?: Priority;
  executor: UserMini | null;
  is_overdue?: boolean;
}

type Mode = "month" | "week" | "agenda";

const TYPE_STYLE: Record<CalEvent["type"], string> = {
  deadline: "border-l-accent",
  review: "border-l-[#7C3AED]",
  checkpoint: "border-l-warning",
  plan: "border-l-success",
  recurring: "border-l-muted border-dashed",
};

export default function Calendar() {
  const { t } = useTranslation();
  const { isDirector } = useAuth();
  const users = useUsers();
  const [sp, setSp] = useSearchParams();
  const mode = (sp.get("mode") as Mode) || "month";
  const anchor = sp.get("date") || todayIso();
  const executor = sp.get("executor") || "";
  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    setSp(n, { replace: true });
  };

  const [y, m] = anchor.split("-").map(Number);
  const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const gridStart = weekStart(monthStart);
  const range =
    mode === "month"
      ? { start: gridStart, end: addDays(gridStart, 41) }
      : mode === "week"
        ? { start: weekStart(anchor), end: addDays(weekStart(anchor), 6) }
        : { start: anchor, end: addDays(anchor, 30) };

  const q = useQuery({
    queryKey: ["calendar", range, executor],
    queryFn: () => api.get<{ events: CalEvent[] }>("calendar/", { start: range.start, end: range.end, executor: executor || undefined }),
    placeholderData: (p) => p,
  });
  const byDay = new Map<string, CalEvent[]>();
  for (const e of q.data?.events ?? []) {
    if (!byDay.has(e.date)) byDay.set(e.date, []);
    byDay.get(e.date)!.push(e);
  }

  const shift = (dir: number) => {
    if (mode === "month") {
      const d = new Date(Date.UTC(y, m - 1 + dir, 1));
      set({ date: d.toISOString().slice(0, 10) });
    } else set({ date: addDays(anchor, dir * (mode === "week" ? 7 : 30)) });
  };
  const title = mode === "month" ? monthTitle(y, m) : `${fmtDate(range.start)} – ${fmtDate(range.end)}`;

  return (
    <div>
      <PageHeader
        title={t("nav.calendar")}
        actions={
          <>
            {isDirector && (
              <select className="input w-52" value={executor} onChange={(e) => set({ executor: e.target.value || null })} aria-label={t("filter.employee")}>
                <option value="">{t("cal.allEmployees")}</option>
                {(users.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            )}
            <Segmented<Mode>
              value={mode}
              onChange={(v) => set({ mode: v })}
              options={[
                { value: "month", label: t("common.month") },
                { value: "week", label: t("common.week") },
                { value: "agenda", label: t("common.agenda") },
              ]}
            />
          </>
        }
      />
      <div className="mb-3 flex items-center gap-2">
        <Button size="sm" aria-label={t("common.prev")} icon={<ChevronLeft className="h-4 w-4" />} onClick={() => shift(-1)} />
        <Button size="sm" onClick={() => set({ date: null })}>
          {t("common.today")}
        </Button>
        <Button size="sm" aria-label={t("common.next")} icon={<ChevronRight className="h-4 w-4" />} onClick={() => shift(1)} />
        <h2 className="ml-2 text-base font-semibold">{title}</h2>
        <div className="ml-auto hidden flex-wrap gap-3 text-2xs text-muted md:flex">
          {(["deadline", "review", "checkpoint", "plan", "recurring"] as const).map((ty) => (
            <span key={ty} className="inline-flex items-center gap-1">
              <span className={clsx("h-3 w-1 border-l-2", TYPE_STYLE[ty])} />
              {t(`cal.${ty}`)}
            </span>
          ))}
        </div>
      </div>
      {q.isLoading && <Loading rows={6} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && mode === "month" && (
        <div className="card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line bg-subtle text-center text-xs font-medium text-muted">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="py-1.5">
                {weekdayShort(i)}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 42 }).map((_, i) => {
              const d = addDays(gridStart, i);
              const inMonth = parseDay(d).getUTCMonth() === m - 1;
              const evs = byDay.get(d) ?? [];
              return (
                <div key={d} className={clsx("min-h-[104px] border-b border-r border-line p-1", !inMonth && "bg-subtle/50", (i + 1) % 7 === 0 && "border-r-0")}>
                  <button type="button" onClick={() => set({ mode: "agenda", date: d })} className={clsx("mb-0.5 grid h-5 w-5 place-items-center rounded-full text-xs", d === todayIso() ? "bg-accent font-semibold text-white" : inMonth ? "text-fg" : "text-muted")}>
                    {parseDay(d).getUTCDate()}
                  </button>
                  <div className="space-y-0.5">
                    {evs.slice(0, 3).map((e, k) => (
                      <EventChip key={k} e={e} />
                    ))}
                    {evs.length > 3 && (
                      <button type="button" className="px-1 text-2xs text-muted hover:text-fg" onClick={() => set({ mode: "agenda", date: d })}>
                        {t("cal.moreN", { n: evs.length - 3 })}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {q.data && mode === "week" && (
        <div className="grid gap-2 md:grid-cols-7">
          {Array.from({ length: 7 }).map((_, i) => {
            const d = addDays(range.start, i);
            const evs = byDay.get(d) ?? [];
            return (
              <div key={d} className={clsx("card min-h-[200px] p-2", d === todayIso() && "border-accent/50")}>
                <div className={clsx("mb-1.5 text-xs font-medium", d === todayIso() ? "text-accent" : "text-muted")}>
                  {weekdayShort(i)} {fmtDate(d)}
                </div>
                <div className="space-y-1">
                  {evs.map((e, k) => (
                    <EventChip key={k} e={e} full />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {q.data && mode === "agenda" && (
        <div className="space-y-3">
          {[...byDay.entries()].length === 0 && (
            <div className="card">
              <EmptyState title={t("cal.noEvents")} />
            </div>
          )}
          {[...byDay.entries()].map(([d, evs]) => (
            <section key={d} className="card">
              <header className={clsx("border-b border-line px-3 py-1.5 text-sm font-medium", d === todayIso() && "text-accent")}>
                {weekdayLong(d)}, {fmtDate(d, { year: true })}
              </header>
              {evs.map((e, k) => (
                <AgendaRow key={k} e={e} />
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function EventChip({ e, full }: { e: CalEvent; full?: boolean }) {
  const { t } = useTranslation();
  const done = e.status === "completed" || e.status === "done" || e.status === "accepted";
  const body = (
    <div
      title={`${t(`cal.${e.type}`)} · ${e.title}${e.executor ? ` · ${e.executor.full_name}` : ""}`}
      className={clsx(
        "truncate rounded-sm border-l-2 bg-subtle px-1 py-0.5 text-2xs leading-4 hover:bg-line/60",
        TYPE_STYLE[e.type],
        e.is_overdue && "bg-danger/10 text-danger",
        done && "text-muted line-through",
        full && "whitespace-normal",
      )}
    >
      {e.time && <span className="mr-1 tabular-nums text-muted">{e.time}</span>}
      {e.title}
    </div>
  );
  return e.code ? <Link to={`/tasks/${e.code}`}>{body}</Link> : body;
}

function AgendaRow({ e }: { e: CalEvent }) {
  const { t } = useTranslation();
  const content = (
    <div className={clsx("flex items-center gap-3 border-b border-l-2 border-b-line px-3 py-2 text-sm last:border-b-0 hover:bg-subtle", TYPE_STYLE[e.type])}>
      <span className="w-12 text-xs tabular-nums text-muted">{e.time ?? ""}</span>
      <span className="w-28 text-2xs text-muted">{t(`cal.${e.type}`)}</span>
      {e.priority && <PriorityFlag priority={e.priority} />}
      <span className={clsx("min-w-0 flex-1 truncate", e.is_overdue && "text-danger")}>{e.title}</span>
      {e.code && <span className="hidden font-mono text-2xs text-muted sm:inline">{e.code}</span>}
      <Avatar user={e.executor} size={20} />
    </div>
  );
  return e.code ? <Link to={`/tasks/${e.code}`}>{content}</Link> : content;
}
