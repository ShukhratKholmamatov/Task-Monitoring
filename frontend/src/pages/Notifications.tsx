import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Avatar, Button, EmptyState, ErrorState, Loading, PageHeader, Toggle } from "@/components/ui";
import { notificationText } from "@/layout/notifications";
import { api } from "@/lib/api";
import { fmtDateTime, relTime } from "@/lib/format";
import type { Notification, Paginated } from "@/lib/types";

export default function Notifications() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [unread, setUnread] = useState(false);
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ["notifications", "page", unread, page],
    queryFn: () => api.get<Paginated<Notification> & { unread: number }>("notifications/", { unread: unread ? 1 : undefined, page, page_size: 30 }),
    placeholderData: (p) => p,
  });
  const mark = useMutation({
    mutationFn: (body: { ids?: number[]; all?: boolean }) => api.post("notifications/", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={t("nav.notifications")}
        actions={
          <>
            <Toggle checked={unread} onChange={(v) => { setUnread(v); setPage(1); }} label={t("notif.onlyUnread")} />
            <Button disabled={!q.data?.unread} onClick={() => mark.mutate({ all: true })}>
              {t("common.markAllRead")}
            </Button>
          </>
        }
      />
      {q.isLoading && <Loading rows={8} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <div className="card overflow-hidden">
          {q.data.results.length === 0 && <EmptyState title={t("notif.empty")} />}
          {q.data.results.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.is_read) mark.mutate({ ids: [n.id] });
                if (n.url) nav(n.url);
              }}
              className={clsx("flex w-full items-start gap-3 border-b border-line px-4 py-2.5 text-left last:border-b-0 hover:bg-subtle", !n.is_read && "bg-accent/[0.04]")}
            >
              <Avatar user={n.actor} size={26} />
              <span className="min-w-0 flex-1">
                <span className={clsx("block text-sm", !n.is_read && "font-medium")}>{notificationText(n)}</span>
                <span className="text-xs text-muted" title={fmtDateTime(n.created_at)}>
                  {n.actor?.full_name ? `${n.actor.full_name} · ` : ""}
                  {relTime(n.created_at)}
                </span>
              </span>
              {!n.is_read && <span className="mt-2 h-2 w-2 rounded-full bg-accent" />}
            </button>
          ))}
        </div>
      )}
      {q.data && (q.data.next || q.data.previous) && (
        <div className="mt-3 flex justify-end gap-2">
          <Button size="sm" disabled={!q.data.previous} onClick={() => setPage((p) => p - 1)}>
            {t("common.prev")}
          </Button>
          <Button size="sm" disabled={!q.data.next} onClick={() => setPage((p) => p + 1)}>
            {t("common.next")}
          </Button>
        </div>
      )}
    </div>
  );
}
