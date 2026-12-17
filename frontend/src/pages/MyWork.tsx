import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TaskRow } from "@/components/task-bits";
import { Button, EmptyState, ErrorState, Loading, PageHeader, Tabs } from "@/components/ui";
import { useShell } from "@/layout/AppShell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Paginated, TaskListItem } from "@/lib/types";

type Tab = "active" | "review" | "supervising" | "created" | "done";

export default function MyWork() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const { createTask } = useShell();
  const [tab, setTab] = useState<Tab>("active");

  const params: Record<Tab, Record<string, string | number>> = {
    active: { mine: 1, status: "new,in_progress,changes_requested,on_hold", ordering: "due_at" },
    review: { mine: 1, status: "under_review,awaiting_approval", ordering: "due_at" },
    supervising: { supervisor: me.id, status: "new,in_progress,under_review,changes_requested,awaiting_approval", ordering: "due_at" },
    created: { created_by: me.id, active: 1, ordering: "-created_at" },
    done: { mine: 1, status: "completed", ordering: "-updated_at" },
  };
  const counts = useQuery({
    queryKey: ["tasks", "mywork-counts", me.id],
    queryFn: async () => {
      const entries = await Promise.all(
        (Object.keys(params) as Tab[]).map(async (k) => [k, (await api.get<Paginated<TaskListItem>>("tasks/", { ...params[k], page_size: 1 })).count] as const),
      );
      return Object.fromEntries(entries) as Record<Tab, number>;
    },
  });
  const q = useQuery({
    queryKey: ["tasks", "mywork", tab],
    queryFn: () => api.get<Paginated<TaskListItem>>("tasks/", { ...params[tab], page_size: 100 }),
  });

  return (
    <div>
      <PageHeader
        title={t("nav.myWork")}
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => createTask({ primary_executor: me.id })}>
            {t("header.newTask")}
          </Button>
        }
      />
      <div className="mb-3">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "active", label: t("dash.active"), count: counts.data?.active },
            { value: "review", label: t("dash.waiting"), count: counts.data?.review },
            { value: "supervising", label: t("team.supervising"), count: counts.data?.supervising },
            { value: "created", label: t("task.createdBy"), count: counts.data?.created },
            { value: "done", label: t("status.completed"), count: counts.data?.done },
          ]}
        />
      </div>
      {q.isLoading && <Loading rows={6} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <div className="card overflow-hidden">
          {q.data.results.length ? q.data.results.map((x) => <TaskRow key={x.id} task={x} showExecutor={tab !== "active" && tab !== "done"} />) : <EmptyState title={t("task.empty")} />}
        </div>
      )}
    </div>
  );
}
