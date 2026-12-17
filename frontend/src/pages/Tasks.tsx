import { DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnSizingState,
  type RowSelectionState,
  type VisibilityState,
} from "@tanstack/react-table";
import clsx from "clsx";
import { Bookmark, Columns3, Download, GanttChartSquare, Kanban, LayoutList, Plus, SlidersHorizontal, Table2, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import {
  Counts,
  DueLabel,
  PRIORITIES,
  PriorityFlag,
  StatusBadge,
  StatusDot,
  STATUS_ORDER,
  TaskRow,
  TypeIcon,
  UserSelect,
} from "@/components/task-bits";
import { Avatar, Button, EmptyState, ErrorState, Field, Loading, Menu, MenuCheckbox, MenuItem, MenuLabel, MenuSeparator, Modal, PageHeader, ProgressBar, Segmented, useToast } from "@/components/ui";
import { WorkflowDialog } from "@/components/WorkflowDialog";
import { useShell } from "@/layout/AppShell";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useAuth, useUsers } from "@/lib/auth";
import { addDays, dayDiff, fmtDate, fromLocalInput, isoDay, parseDay, todayIso, toLocalInput } from "@/lib/format";
import { actionForDrop, BOARD } from "@/lib/board";
import type { Paginated, Status, TaskAction, TaskDetail, TaskListItem } from "@/lib/types";

type ViewMode = "list" | "table" | "board" | "timeline";

const FILTER_KEYS = [
  "q",
  "preset",
  "status",
  "priority",
  "task_type",
  "executor",
  "created_by",
  "assigned_by",
  "supervisor",
  "approver",
  "label",
  "due_after",
  "due_before",
  "created_after",
  "created_before",
  "completed_after",
  "completed_before",
  "overdue",
  "has_documents",
  "mine",
  "ordering",
] as const;

const PRESETS = ["my", "today", "overdue", "awaiting_approval", "week", "completed_month", "recurring"] as const;

export function useTaskFilters() {
  const [sp, setSp] = useSearchParams();
  const filters = useMemo(() => {
    const f: Record<string, string> = {};
    for (const k of FILTER_KEYS) {
      const v = sp.get(k);
      if (v) f[k] = v;
    }
    return f;
  }, [sp]);
  const set = (patch: Record<string, string | null | undefined>, replaceAll = false) => {
    const next = new URLSearchParams(replaceAll ? {} : sp);
    if (replaceAll && sp.get("view")) next.set("view", sp.get("view")!);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    setSp(next, { replace: true });
  };
  return { filters, set, sp, setSp };
}

export default function Tasks({ archived = false, embedded = false }: { archived?: boolean; embedded?: boolean }) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const { createTask } = useShell();
  const { filters, set, sp, setSp } = useTaskFilters();
  const [showFilters, setShowFilters] = useState(false);
  const prefView = (me.preferences?.tasks_view as ViewMode) || "list";
  const view = (sp.get("view") as ViewMode) || (archived ? "list" : prefView);
  const page = Number(sp.get("page") || 1);
  const pageSize = view === "board" || view === "timeline" ? 200 : 50;

  const q = useQuery({
    queryKey: ["tasks", filters, page, pageSize, archived],
    queryFn: () =>
      api.get<Paginated<TaskListItem>>("tasks/", {
        ...filters,
        archived: archived ? 1 : undefined,
        page,
        page_size: pageSize,
        ordering: filters.ordering ?? (view === "timeline" ? "start_date" : undefined),
      }),
    placeholderData: (p) => p,
  });

  const setView = (v: ViewMode) => {
    const next = new URLSearchParams(sp);
    next.set("view", v);
    setSp(next, { replace: true });
    api.patch("auth/me/", { preferences: { tasks_view: v } }).catch(() => undefined);
  };

  const activeFilterCount = Object.keys(filters).filter((k) => !["q", "preset", "ordering"].includes(k)).length;

  return (
    <div>
      {!embedded && (
        <PageHeader
          title={archived ? t("archive.tasks") : t("nav.tasks")}
          actions={
            <>
              {!archived && (
                <Segmented<ViewMode>
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "list", label: t("views.list"), icon: <LayoutList className="h-3.5 w-3.5" /> },
                    { value: "table", label: t("views.table"), icon: <Table2 className="h-3.5 w-3.5" /> },
                    { value: "board", label: t("views.board"), icon: <Kanban className="h-3.5 w-3.5" /> },
                    { value: "timeline", label: t("views.timeline"), icon: <GanttChartSquare className="h-3.5 w-3.5" /> },
                  ]}
                />
              )}
              <Button icon={<Download className="h-3.5 w-3.5" />} onClick={() => downloadFile("tasks/export/", "tasks.xlsx", { ...filters, archived: archived ? 1 : undefined })}>
                Excel
              </Button>
              {!archived && (
                <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => createTask()}>
                  {t("header.newTask")}
                </Button>
              )}
            </>
          }
        />
      )}

      {/* toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          className="input w-56"
          placeholder={t("common.search")}
          defaultValue={filters.q ?? ""}
          onKeyDown={(e) => e.key === "Enter" && set({ q: (e.target as HTMLInputElement).value })}
          onBlur={(e) => e.target.value !== (filters.q ?? "") && set({ q: e.target.value })}
        />
        {!archived && (
          <div className="flex flex-wrap gap-1">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => set({ preset: filters.preset === p ? null : p })}
                className={clsx(
                  "h-7 rounded-full border px-2.5 text-xs",
                  filters.preset === p ? "border-accent bg-accent/10 font-medium text-accent" : "border-line text-muted hover:text-fg",
                )}
              >
                {t(`preset.${p}`)}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" icon={<SlidersHorizontal className="h-3.5 w-3.5" />} onClick={() => setShowFilters((s) => !s)}>
            {t("common.filters")}
            {activeFilterCount > 0 && <span className="rounded bg-accent px-1 text-2xs text-white">{activeFilterCount}</span>}
          </Button>
          <SavedViews filters={filters} view={view} onApply={(f, v) => setSp(new URLSearchParams({ ...f, view: v }), { replace: true })} />
          {(Object.keys(filters).length > 0) && (
            <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => set({}, true)}>
              {t("common.clear")}
            </Button>
          )}
        </div>
      </div>
      {showFilters && <FilterPanel filters={filters} set={set} />}

      {q.isLoading && <Loading rows={8} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.count === 0 && (
        <div className="card">
          <EmptyState
            title={Object.keys(filters).length ? t("task.emptyFiltered") : t("task.empty")}
            action={!archived && <Button variant="primary" onClick={() => createTask()}>{t("header.newTask")}</Button>}
          />
        </div>
      )}
      {q.data && q.data.count > 0 && (
        <>
          {view === "list" && <ListView tasks={q.data.results} />}
          {view === "table" && <TableView tasks={q.data.results} ordering={filters.ordering} onSort={(o) => set({ ordering: o })} />}
          {view === "board" && <BoardView tasks={q.data.results} />}
          {view === "timeline" && <TimelineView tasks={q.data.results} />}
          {q.data.count > pageSize && (
            <Pager page={page} total={q.data.count} size={pageSize} onPage={(p) => {
              const next = new URLSearchParams(sp);
              next.set("page", String(p));
              setSp(next);
            }} />
          )}
        </>
      )}
    </div>
  );
}

function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const { t } = useTranslation();
  const pages = Math.ceil(total / size);
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-muted">
      <span>{t("common.page", { from: (page - 1) * size + 1, to: Math.min(page * size, total), total })}</span>
      <div className="flex gap-1">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t("common.prev")}
        </Button>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          {t("common.next")}
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ filters
function FilterPanel({ filters, set }: { filters: Record<string, string>; set: (p: Record<string, string | null>) => void }) {
  const { t } = useTranslation();
  const multi = (key: string, value: string) => {
    const cur = (filters[key] ?? "").split(",").filter(Boolean);
    const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
    set({ [key]: next.join(",") || null });
  };
  const userField = (key: string, label: string) => (
    <Field label={label}>
      <UserSelect value={filters[key] ? Number(filters[key]) : null} onChange={(v) => set({ [key]: v ? String(v) : null })} emptyLabel={t("filter.any")} />
    </Field>
  );
  const date = (key: string, label: string) => (
    <Field label={label}>
      <input type="date" className="input" value={filters[key] ?? ""} onChange={(e) => set({ [key]: e.target.value || null })} />
    </Field>
  );
  return (
    <div className="card mb-3 space-y-3 p-3">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <div>
          <span className="label">{t("task.status")}</span>
          <div className="flex flex-wrap gap-1">
            {STATUS_ORDER.map((s) => (
              <Chip key={s} on={(filters.status ?? "").split(",").includes(s)} onClick={() => multi("status", s)}>
                <StatusDot status={s} /> {t(`status.${s}`)}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <span className="label">{t("task.priority")}</span>
          <div className="flex flex-wrap gap-1">
            {PRIORITIES.map((p) => (
              <Chip key={p} on={(filters.priority ?? "").split(",").includes(p)} onClick={() => multi("priority", p)}>
                <PriorityFlag priority={p} /> {t(`priority.${p}`)}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <span className="label">{t("task.type")}</span>
          <div className="flex flex-wrap gap-1">
            {(["one_time", "recurring", "permanent"] as const).map((x) => (
              <Chip key={x} on={(filters.task_type ?? "").split(",").includes(x)} onClick={() => multi("task_type", x)}>
                {t(`type.${x}`)}
              </Chip>
            ))}
          </div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {userField("executor", t("filter.employee"))}
        {userField("created_by", t("filter.creator"))}
        {userField("assigned_by", t("filter.assigner"))}
        {userField("supervisor", t("task.supervisor"))}
        {userField("approver", t("task.approver"))}
        <Field label={t("task.labels")}>
          <input className="input" defaultValue={filters.label ?? ""} onBlur={(e) => set({ label: e.target.value || null })} />
        </Field>
        {date("due_after", t("filter.dueFrom"))}
        {date("due_before", t("filter.dueTo"))}
        {date("created_after", t("filter.createdFrom"))}
        {date("created_before", t("filter.createdTo"))}
        {date("completed_after", t("filter.completedFrom"))}
        {date("completed_before", t("filter.completedTo"))}
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={filters.overdue === "1"} onChange={(e) => set({ overdue: e.target.checked ? "1" : null })} />
          {t("filter.overdueOnly")}
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={filters.has_documents === "1"} onChange={(e) => set({ has_documents: e.target.checked ? "1" : null })} />
          {t("filter.hasDocs")}
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={filters.mine === "1"} onChange={(e) => set({ mine: e.target.checked ? "1" : null })} />
          {t("preset.my")}
        </label>
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={clsx("inline-flex h-6 items-center gap-1 rounded border px-2 text-xs", on ? "border-accent bg-accent/10 text-accent" : "border-line text-muted hover:text-fg")}
    >
      {children}
    </button>
  );
}

function SavedViews({ filters, view, onApply }: { filters: Record<string, string>; view: string; onApply: (f: Record<string, string>, v: string) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const list = useQuery({ queryKey: ["saved-views"], queryFn: () => api.get<{ id: number; name: string; filters: Record<string, string>; layout: string }[]>("saved-views/", { page: "tasks" }) });
  const save = useMutation({
    mutationFn: () => api.post("saved-views/", { page: "tasks", name, filters, layout: view }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["saved-views"] });
      setNaming(false);
      setName("");
    },
  });
  const del = useMutation({ mutationFn: (id: number) => api.del(`saved-views/${id}/`), onSuccess: () => qc.invalidateQueries({ queryKey: ["saved-views"] }) });
  return (
    <>
      <Menu trigger={<Button size="sm" icon={<Bookmark className="h-3.5 w-3.5" />}>{t("views.saved")}</Button>}>
        {(list.data ?? []).map((v) => (
          <div key={v.id} className="flex items-center">
            <MenuItem onSelect={() => onApply(v.filters, v.layout)}>
              <span className="flex-1 truncate">{v.name}</span>
            </MenuItem>
            <button type="button" className="ml-auto p-1 text-muted hover:text-danger" aria-label={t("common.delete")} onClick={() => del.mutate(v.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {(list.data ?? []).length > 0 && <MenuSeparator />}
        <MenuItem onSelect={() => setNaming(true)} icon={<Plus className="h-3.5 w-3.5" />}>
          {t("views.saveCurrent")}
        </MenuItem>
      </Menu>
      <Modal
        open={naming}
        onClose={() => setNaming(false)}
        title={t("views.saveCurrent")}
        width="max-w-sm"
        footer={
          <Button variant="primary" disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>
            {t("common.save")}
          </Button>
        }
      >
        <Field label={t("views.viewName")}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && name.trim() && save.mutate()} />
        </Field>
      </Modal>
    </>
  );
}

// ------------------------------------------------------------------ list view
function ListView({ tasks }: { tasks: TaskListItem[] }) {
  const { t } = useTranslation();
  const [group, setGroup] = useState<"status" | "executor" | "priority" | "none">("status");
  const groups = useMemo(() => {
    if (group === "none") return [{ key: "all", label: "", items: tasks }];
    const map = new Map<string, { key: string; label: React.ReactNode; items: TaskListItem[]; order: number }>();
    for (const task of tasks) {
      let key: string, label: React.ReactNode, order: number;
      if (group === "status") {
        key = task.status;
        label = <StatusBadge status={task.status} />;
        order = STATUS_ORDER.indexOf(task.status);
      } else if (group === "priority") {
        key = task.priority;
        label = <PriorityFlag priority={task.priority} withLabel />;
        order = PRIORITIES.indexOf(task.priority);
      } else {
        key = String(task.primary_executor?.id ?? 0);
        label = (
          <span className="inline-flex items-center gap-1.5">
            <Avatar user={task.primary_executor} size={18} />
            {task.primary_executor?.full_name ?? t("common.notSet")}
          </span>
        );
        order = 0;
      }
      if (!map.has(key)) map.set(key, { key, label, items: [], order });
      map.get(key)!.items.push(task);
    }
    return [...map.values()].sort((a, b) => a.order - b.order);
  }, [tasks, group, t]);

  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted">
        {t("views.groupBy")}:
        <select className="input h-7 w-auto text-xs" value={group} onChange={(e) => setGroup(e.target.value as typeof group)}>
          <option value="status">{t("task.status")}</option>
          <option value="executor">{t("task.executor")}</option>
          <option value="priority">{t("task.priority")}</option>
          <option value="none">{t("views.noGroup")}</option>
        </select>
      </div>
      <div className="space-y-3">
        {groups.map((g) => (
          <section key={g.key} className="card overflow-hidden">
            {group !== "none" && (
              <header className="flex items-center gap-2 border-b border-line bg-subtle/60 px-3 py-1.5 text-sm">
                {g.label}
                <span className="text-xs text-muted">{g.items.length}</span>
              </header>
            )}
            {g.items.map((task) => (
              <TaskRow key={task.id} task={task} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ table view
const SORTABLE: Record<string, string> = {
  code: "code",
  title: "title",
  executor: "executor",
  priority: "priority",
  status: "status",
  start_date: "start_date",
  due_at: "due_at",
  progress: "progress",
  updated_at: "updated_at",
};

function TableView({ tasks, ordering, onSort }: { tasks: TaskListItem[]; ordering?: string; onSort: (o: string | null) => void }) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const users = useUsers();
  const prefs = (me.preferences?.tasks_table as { hidden?: VisibilityState; sizes?: ColumnSizingState }) ?? {};
  const [visibility, setVisibility] = useState<VisibilityState>(prefs.hidden ?? { supervisor: false, start_date: false });
  const [sizing, setSizing] = useState<ColumnSizingState>(prefs.sizes ?? {});
  const [selection, setSelection] = useState<RowSelectionState>({});

  // persist column preferences on the server (per user)
  useEffect(() => {
    const h = setTimeout(() => {
      api.patch("auth/me/", { preferences: { tasks_table: { hidden: visibility, sizes: sizing } } }).catch(() => undefined);
    }, 800);
    return () => clearTimeout(h);
  }, [visibility, sizing]);

  const patch = useMutation({
    mutationFn: ({ code, body }: { code: string; body: Record<string, unknown> }) => api.patch<TaskDetail>(`tasks/${code}/`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  const bulk = useMutation({
    mutationFn: (body: { action: string; value?: unknown }) => api.post<{ updated: number; skipped: number }>("tasks/bulk/", { ids: Object.keys(selection).map(Number), ...body }),
    onSuccess: (r) => {
      toast(t("bulk.result", r));
      setSelection({});
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error"),
  });

  const columns = useMemo<ColumnDef<TaskListItem>[]>(
    () => [
      {
        id: "select",
        size: 32,
        enableResizing: false,
        enableHiding: false,
        header: ({ table }) => (
          <input type="checkbox" aria-label={t("common.all")} checked={table.getIsAllRowsSelected()} onChange={table.getToggleAllRowsSelectedHandler()} />
        ),
        cell: ({ row }) => <input type="checkbox" aria-label={row.original.code} checked={row.getIsSelected()} onChange={row.getToggleSelectedHandler()} />,
      },
      { id: "code", header: t("task.id"), size: 120, cell: ({ row }) => <span className="font-mono text-2xs text-muted">{row.original.code}</span> },
      {
        id: "title",
        header: t("task.task"),
        size: 320,
        enableHiding: false,
        cell: ({ row }) => (
          <Link to={`/tasks/${row.original.code}`} className="flex min-w-0 items-center gap-1.5 hover:text-accent">
            <TypeIcon type={row.original.task_type} />
            <span className="truncate">{row.original.title}</span>
          </Link>
        ),
      },
      { id: "assigned_by", header: t("task.assignedBy"), size: 150, cell: ({ row }) => <Person u={row.original.assigned_by} /> },
      {
        id: "executor",
        header: t("task.executor"),
        size: 170,
        cell: ({ row }) =>
          row.original.status === "completed" || row.original.status === "cancelled" ? (
            <Person u={row.original.primary_executor} />
          ) : (
            <select
              className="w-full truncate rounded border border-transparent bg-transparent py-0.5 text-sm hover:border-line"
              value={row.original.primary_executor?.id ?? ""}
              onChange={(e) => patch.mutate({ code: row.original.code, body: { primary_executor: e.target.value ? Number(e.target.value) : null } })}
              aria-label={t("task.executor")}
            >
              <option value="">{t("common.notSet")}</option>
              {(users.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          ),
      },
      { id: "supervisor", header: t("task.supervisor"), size: 150, cell: ({ row }) => <Person u={row.original.supervisor} /> },
      {
        id: "priority",
        header: t("task.priority"),
        size: 110,
        cell: ({ row }) => (
          <span className="flex items-center gap-1">
            <PriorityFlag priority={row.original.priority} />
            <select
              className="w-full rounded border border-transparent bg-transparent py-0.5 text-sm hover:border-line"
              value={row.original.priority}
              onChange={(e) => patch.mutate({ code: row.original.code, body: { priority: e.target.value } })}
              aria-label={t("task.priority")}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`priority.${p}`)}
                </option>
              ))}
            </select>
          </span>
        ),
      },
      { id: "status", header: t("task.status"), size: 190, cell: ({ row }) => <StatusBadge status={row.original.status} overdue={row.original.is_overdue} /> },
      { id: "start_date", header: t("task.startDate"), size: 110, cell: ({ row }) => <span className="text-xs">{fmtDate(row.original.start_date)}</span> },
      {
        id: "due_at",
        header: t("task.deadline"),
        size: 160,
        cell: ({ row }) => (
          <div className="flex flex-col">
            <input
              type="datetime-local"
              className="rounded border border-transparent bg-transparent py-0.5 text-xs hover:border-line"
              defaultValue={toLocalInput(row.original.due_at)}
              disabled={["completed", "cancelled"].includes(row.original.status)}
              onBlur={(e) => {
                if (e.target.value && e.target.value !== toLocalInput(row.original.due_at))
                  patch.mutate({ code: row.original.code, body: { due_at: fromLocalInput(e.target.value) } });
              }}
              aria-label={t("task.deadline")}
            />
            <DueLabel task={row.original} className="pl-0.5 text-2xs" />
          </div>
        ),
      },
      {
        id: "progress",
        header: t("task.progress"),
        size: 110,
        cell: ({ row }) => (
          <span className="flex items-center gap-1.5">
            <ProgressBar value={row.original.progress} className="w-12" />
            <span className="text-2xs tabular-nums text-muted">{row.original.progress}%</span>
          </span>
        ),
      },
      { id: "documents", header: t("task.docs"), size: 80, cell: ({ row }) => <Counts docs={row.original.document_count} comments={row.original.comment_count} /> },
      { id: "updated_at", header: t("task.updatedAt"), size: 110, cell: ({ row }) => <span className="text-xs text-muted">{fmtDate(row.original.updated_at)}</span> },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, users.data],
  );

  const table = useReactTable({
    data: tasks,
    columns,
    getRowId: (r) => String(r.id),
    state: { columnVisibility: visibility, columnSizing: sizing, rowSelection: selection },
    onColumnVisibilityChange: setVisibility,
    onColumnSizingChange: setSizing,
    onRowSelectionChange: setSelection,
    columnResizeMode: "onChange",
    getCoreRowModel: getCoreRowModel(),
  });
  const selected = Object.keys(selection).length;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {selected > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded border border-accent/30 bg-accent/5 px-2 py-1 text-sm">
            <span className="font-medium">{t("common.selected", { n: selected })}</span>
            <Menu trigger={<Button size="sm">{t("bulk.setPriority")}</Button>}>
              {PRIORITIES.map((p) => (
                <MenuItem key={p} onSelect={() => bulk.mutate({ action: "priority", value: p })}>
                  <PriorityFlag priority={p} withLabel />
                </MenuItem>
              ))}
            </Menu>
            <Menu trigger={<Button size="sm">{t("bulk.setExecutor")}</Button>}>
              <div className="max-h-72 overflow-y-auto">
                {(users.data ?? []).map((u) => (
                  <MenuItem key={u.id} onSelect={() => bulk.mutate({ action: "primary_executor", value: u.id })}>
                    <Avatar user={u} size={18} /> {u.full_name}
                  </MenuItem>
                ))}
              </div>
            </Menu>
            <Button size="sm" onClick={() => bulk.mutate({ action: "archive" })}>
              {t("bulk.archive")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelection({})}>
              {t("common.clear")}
            </Button>
          </div>
        ) : (
          <span className="text-xs text-muted">{t("views.sortBy")}: {t("task.deadline")}</span>
        )}
        <div className="ml-auto">
          <Menu trigger={<Button size="sm" icon={<Columns3 className="h-3.5 w-3.5" />}>{t("common.columns")}</Button>}>
            <MenuLabel>{t("common.columns")}</MenuLabel>
            {table
              .getAllLeafColumns()
              .filter((c) => c.getCanHide())
              .map((c) => (
                <MenuCheckbox key={c.id} checked={c.getIsVisible()} onChange={(v) => c.toggleVisibility(v)}>
                  {typeof c.columnDef.header === "string" ? c.columnDef.header : c.id}
                </MenuCheckbox>
              ))}
          </Menu>
        </div>
      </div>
      <div className="card max-h-[calc(100vh-230px)] overflow-auto">
        <table className="table-base" style={{ width: table.getTotalSize(), minWidth: "100%" }}>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const sortKey = SORTABLE[h.column.id];
                  const dir = ordering === sortKey ? "asc" : ordering === `-${sortKey}` ? "desc" : null;
                  return (
                    <th key={h.id} style={{ width: h.getSize() }} className="relative select-none" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}>
                      {sortKey ? (
                        <button type="button" className="inline-flex items-center gap-1 hover:text-fg" onClick={() => onSort(dir === "asc" ? `-${sortKey}` : dir === "desc" ? null : sortKey)}>
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          <span className="text-[10px]">{dir === "asc" ? "▲" : dir === "desc" ? "▼" : ""}</span>
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                      {h.column.getCanResize() && (
                        <span
                          onMouseDown={h.getResizeHandler()}
                          onTouchStart={h.getResizeHandler()}
                          className={clsx("absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-accent/40", h.column.getIsResizing() && "bg-accent")}
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className={clsx("hover:bg-subtle/60", row.getIsSelected() && "bg-accent/5")}>
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} style={{ width: cell.column.getSize(), maxWidth: cell.column.getSize() }} className="overflow-hidden">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Person({ u }: { u: TaskListItem["primary_executor"] }) {
  if (!u) return <span className="text-muted">—</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Avatar user={u} size={18} />
      <span className="truncate">{u.full_name}</span>
    </span>
  );
}

// ------------------------------------------------------------------ board view
function BoardView({ tasks }: { tasks: TaskListItem[] }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  // Mouse drags after a small move; touch needs a long-press so a swipe still scrolls the board/page.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const [dialog, setDialog] = useState<{ task: TaskDetail; action: TaskAction } | null>(null);
  const cols = BOARD.map((c) => ({ ...c, items: tasks.filter((x) => c.statuses.includes(x.status)) }));

  const onDragEnd = async (e: DragEndEvent) => {
    const code = String(e.active.id);
    const column = e.over?.id ? String(e.over.id) : null;
    const task = tasks.find((x) => x.code === code);
    if (!column || !task) return;
    if (BOARD.find((c) => c.id === column)?.statuses.includes(task.status)) return;
    try {
      // Always re-read the task: allowed actions are decided by the server, never by the board.
      const detail = await qc.fetchQuery({ queryKey: ["task", code], queryFn: () => api.get<TaskDetail>(`tasks/${code}/`), staleTime: 0 });
      const act = actionForDrop(detail, column);
      if (!act) {
        toast(t("action.kanbanBlocked", { reason: t("action.notAllowed") }), "error");
        return;
      }
      if (act === "start" || act === "publish") {
        await api.post(`tasks/${code}/${act}/`, { expected_status: detail.status });
        qc.invalidateQueries({ queryKey: ["tasks"] });
        qc.invalidateQueries({ queryKey: ["task", code] });
        return;
      }
      setDialog({ task: detail, action: act });
    } catch (err) {
      toast(errorMessage(err, t("state.actionFailed")), "error");
    }
  };

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-3">
        {cols.map((c) => (
          <Column key={c.id} id={c.id} title={t(`status.${c.id}`)} items={c.items} />
        ))}
      </div>
      {dialog && <WorkflowDialog task={dialog.task} action={dialog.action} onClose={() => setDialog(null)} />}
    </DndContext>
  );
}

function Column({ id, title, items }: { id: string; title: string; items: TaskListItem[] }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={clsx("flex w-[272px] shrink-0 flex-col rounded-lg border bg-subtle/50", isOver ? "border-accent" : "border-line")}>
      <div className="flex items-center gap-2 px-3 py-2 text-sm font-medium">
        <StatusDot status={id as Status} />
        {title}
        <span className="text-xs font-normal text-muted">{items.length}</span>
      </div>
      <div className="flex max-h-[calc(100vh-260px)] min-h-[120px] flex-col gap-2 overflow-y-auto px-2 pb-2">
        {items.map((task) => (
          <Card key={task.id} task={task} />
        ))}
      </div>
    </div>
  );
}

function Card({ task }: { task: TaskListItem }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.code });
  const style = transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined;
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={clsx("cursor-grab select-none rounded-md border border-line bg-surface p-2.5 text-sm shadow-sm active:cursor-grabbing", isDragging && "z-50 opacity-80 shadow-pop")}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-mono text-2xs text-muted">{task.code}</span>
        <PriorityFlag priority={task.priority} />
      </div>
      <Link to={`/tasks/${task.code}`} className="line-clamp-2 leading-5 hover:text-accent" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
        {task.title}
      </Link>
      {task.status !== "new" && !["in_progress", "under_review", "changes_requested", "awaiting_approval", "completed"].includes(task.status) && (
        <span className="mt-1 inline-block">
          <StatusBadge status={task.status} />
        </span>
      )}
      <div className="mt-2 flex items-center gap-2">
        <Avatar user={task.primary_executor} size={20} />
        <DueLabel task={task} className="text-2xs" />
        <span className="ml-auto">
          <Counts docs={task.document_count} comments={task.comment_count} />
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ timeline view
function TimelineView({ tasks }: { tasks: TaskListItem[] }) {
  const { t } = useTranslation();
  const dated = tasks.filter((x) => x.due_at || x.start_date);
  const today = todayIso();
  const startOf = (x: TaskListItem) => x.start_date ?? isoDay(x.created_at);
  const endOf = (x: TaskListItem) => (x.due_at ? isoDay(x.due_at) : startOf(x));
  const min = dated.reduce((m, x) => (startOf(x) < m ? startOf(x) : m), addDays(today, -7));
  const rangeStart = addDays(min, -1) < addDays(today, -30) ? addDays(today, -30) : addDays(min, -1);
  const max = dated.reduce((m, x) => (endOf(x) > m ? endOf(x) : m), addDays(today, 14));
  const rangeEnd = addDays(max, 2) > addDays(today, 90) ? addDays(today, 90) : addDays(max, 2);
  const days = dayDiff(rangeStart, rangeEnd) + 1;
  const DAY = 22;

  const byEmployee = useMemo(() => {
    const m = new Map<string, { name: string; user: TaskListItem["primary_executor"]; items: TaskListItem[] }>();
    for (const x of dated) {
      const k = String(x.primary_executor?.id ?? 0);
      if (!m.has(k)) m.set(k, { name: x.primary_executor?.full_name ?? "—", user: x.primary_executor, items: [] });
      m.get(k)!.items.push(x);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [dated]);
  const codeIndex = new Set(dated.map((x) => x.code));

  return (
    <div className="card overflow-auto">
      <div style={{ width: 240 + days * DAY }} className="relative">
        {/* header */}
        <div className="sticky top-0 z-10 flex border-b border-line bg-subtle">
          <div className="sticky left-0 z-20 w-[240px] shrink-0 border-r border-line bg-subtle px-3 py-1.5 text-xs font-medium text-muted">{t("task.executor")}</div>
          {Array.from({ length: days }).map((_, i) => {
            const d = addDays(rangeStart, i);
            const dt = parseDay(d);
            const wk = dt.getUTCDay() === 0 || dt.getUTCDay() === 6;
            return (
              <div key={d} style={{ width: DAY }} className={clsx("shrink-0 border-r border-line/60 py-1 text-center text-[10px] leading-3", wk && "bg-line/30", d === today && "bg-accent/15 font-semibold text-accent")}>
                {dt.getUTCDate() === 1 || i === 0 ? <div className="font-medium">{fmtDate(d).split(" ").slice(1, 2).join("")}</div> : <div>&nbsp;</div>}
                {dt.getUTCDate()}
              </div>
            );
          })}
        </div>
        {byEmployee.map((g) => (
          <div key={g.name}>
            <div className="sticky left-0 flex w-[240px] items-center gap-2 border-b border-line bg-surface px-3 py-1.5 text-xs font-semibold">
              <Avatar user={g.user} size={18} />
              {g.name}
            </div>
            {g.items.map((x) => {
              const s = Math.max(0, dayDiff(rangeStart, startOf(x)));
              const e = Math.min(days - 1, dayDiff(rangeStart, endOf(x)));
              const width = Math.max(1, e - s + 1) * DAY;
              return (
                <div key={x.id} className="flex h-8 items-center border-b border-line/60 hover:bg-subtle/50">
                  <Link to={`/tasks/${x.code}`} className="sticky left-0 z-[5] flex h-full w-[240px] shrink-0 items-center gap-1.5 border-r border-line bg-surface px-3 text-xs hover:text-accent">
                    <StatusDot status={x.status} />
                    <span className="truncate">{x.title}</span>
                  </Link>
                  <div className="relative h-full flex-1">
                    <div
                      className="absolute top-1/2 h-0 border-l border-dashed border-accent/50"
                      style={{ left: dayDiff(rangeStart, today) * DAY + DAY / 2, height: "100%", top: 0 }}
                    />
                    <Link
                      to={`/tasks/${x.code}`}
                      title={`${x.code} · ${x.title}${x.parent_code && codeIndex.has(x.parent_code) ? ` ← ${x.parent_code}` : ""}`}
                      className={clsx(
                        "absolute top-1.5 flex h-5 items-center overflow-hidden rounded px-1.5 text-[10px] font-medium text-white",
                        x.status === "completed" ? "bg-success/80" : x.is_overdue ? "bg-danger/85" : x.status === "awaiting_approval" || x.status === "under_review" ? "bg-[#7C3AED]/80" : "bg-accent/80",
                      )}
                      style={{ left: s * DAY + 2, width: width - 4 }}
                    >
                      <span className="truncate">{x.code}</span>
                    </Link>
                    {x.due_at && <span className="absolute top-1 h-6 w-0.5 bg-fg/70" style={{ left: e * DAY + DAY - 3 }} title={t("timeline.milestone")} />}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="border-t border-line px-3 py-2 text-xs text-muted">{t("timeline.noDates")}</p>
    </div>
  );
}
