import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, Button, ErrorState, Loading, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { useUsers } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import type { Paginated, UserMini } from "@/lib/types";

interface AuditRow {
  id: number;
  actor: UserMini | null;
  action: string;
  resource_type: string;
  resource_id: string;
  resource_label: string;
  changes: Record<string, unknown>;
  ip: string | null;
  created_at: string;
}

export default function Audit() {
  const { t } = useTranslation();
  const users = useUsers(true);
  const [page, setPage] = useState(1);
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const res = useQuery({
    queryKey: ["audit", page, actor, action, q],
    queryFn: () => api.get<Paginated<AuditRow>>("audit/", { page, actor: actor || undefined, action: action || undefined, q: q || undefined }),
    placeholderData: (p) => p,
  });

  return (
    <div>
      <PageHeader title={t("nav.audit")} subtitle={t("audit.protected")} />
      <div className="mb-3 flex flex-wrap gap-2">
        <select className="input w-52" value={actor} onChange={(e) => { setActor(e.target.value); setPage(1); }} aria-label={t("audit.actor")}>
          <option value="">{t("audit.actor")}: {t("common.all")}</option>
          {(users.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
        <input className="input w-48" placeholder={`${t("audit.action")} (task., document., auth.)`} defaultValue={action} onBlur={(e) => { setAction(e.target.value.trim()); setPage(1); }} />
        <input className="input w-56" placeholder={t("audit.resource")} defaultValue={q} onBlur={(e) => { setQ(e.target.value.trim()); setPage(1); }} />
      </div>
      {res.isLoading && <Loading rows={10} />}
      {res.isError && <ErrorState error={res.error} onRetry={() => res.refetch()} />}
      {res.data && (
        <>
          <div className="card overflow-x-auto">
            <table className="table-base min-w-[900px]">
              <thead>
                <tr>
                  <th className="w-[150px]">{t("audit.time")}</th>
                  <th className="w-[190px]">{t("audit.actor")}</th>
                  <th className="w-[170px]">{t("audit.action")}</th>
                  <th>{t("audit.resource")}</th>
                  <th>{t("audit.changes")}</th>
                  <th className="w-[110px]">{t("audit.ip")}</th>
                </tr>
              </thead>
              <tbody>
                {res.data.results.map((r) => (
                  <tr key={r.id}>
                    <td className="text-xs tabular-nums">{fmtDateTime(r.created_at)}</td>
                    <td>
                      {r.actor ? (
                        <span className="flex items-center gap-1.5 text-xs">
                          <Avatar user={r.actor} size={18} />
                          {r.actor.full_name}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                    <td className="font-mono text-xs">{r.action}</td>
                    <td className="text-xs">
                      <span className="text-muted">{r.resource_type}</span> {r.resource_label}
                    </td>
                    <td className="max-w-[320px] truncate font-mono text-2xs text-muted" title={JSON.stringify(r.changes)}>
                      {Object.keys(r.changes ?? {}).length ? JSON.stringify(r.changes) : ""}
                    </td>
                    <td className="text-xs text-muted">{r.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-sm text-muted">
            <span>{res.data.count}</span>
            <div className="flex gap-1">
              <Button size="sm" disabled={!res.data.previous} onClick={() => setPage((p) => p - 1)}>
                {t("common.prev")}
              </Button>
              <Button size="sm" disabled={!res.data.next} onClick={() => setPage((p) => p + 1)}>
                {t("common.next")}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
