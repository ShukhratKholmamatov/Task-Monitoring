import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApprovalBadge, FileTypeIcon } from "@/components/DocRow";
import { FileDrop } from "@/components/FileDrop";
import { UserSelect } from "@/components/task-bits";
import { Avatar, Button, EmptyState, ErrorState, Field, Loading, Modal, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { useUsers } from "@/lib/auth";
import { fmtDate, fmtSize } from "@/lib/format";
import type { DocCategory, DocumentDetail, DocumentListItem, Paginated } from "@/lib/types";

export const CATEGORIES: DocCategory[] = ["incoming", "outgoing", "internal", "task_supporting", "task_result", "report", "instruction", "template", "minutes", "other"];

export default function Documents() {
  const { t } = useTranslation();
  const [upload, setUpload] = useState(false);
  return (
    <div>
      <PageHeader
        title={t("doc.registry")}
        actions={
          <Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={() => setUpload(true)}>
            {t("doc.upload")}
          </Button>
        }
      />
      <DocumentsList />
      <UploadDialog open={upload} onClose={() => setUpload(false)} />
    </div>
  );
}

export function DocumentsList({ archived = false }: { archived?: boolean }) {
  const { t } = useTranslation();
  const [sp, setSp] = useSearchParams();
  const users = useUsers();
  const get = (k: string) => sp.get(k) ?? "";
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    n.delete("page");
    setSp(n, { replace: true });
  };
  const page = Number(sp.get("page") || 1);
  const q = useQuery({
    queryKey: ["documents", sp.toString(), archived],
    queryFn: () =>
      api.get<Paginated<DocumentListItem>>("documents/", {
        q: get("q"),
        category: get("category"),
        uploaded_by: get("uploaded_by"),
        approval_status: get("approval_status"),
        tag: get("tag"),
        ordering: get("ordering"),
        archived: archived ? 1 : undefined,
        page,
        page_size: 50,
      }),
    placeholderData: (p) => p,
  });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <input
          type="search"
          className="input w-64"
          placeholder={`${t("common.search")}: ${t("doc.title").toLowerCase()}, ${t("doc.regNumber").toLowerCase()}…`}
          defaultValue={get("q")}
          onKeyDown={(e) => e.key === "Enter" && set("q", (e.target as HTMLInputElement).value)}
          onBlur={(e) => e.target.value !== get("q") && set("q", e.target.value)}
        />
        <select className="input w-44" value={get("category")} onChange={(e) => set("category", e.target.value)} aria-label={t("doc.category")}>
          <option value="">{t("doc.category")}: {t("common.all")}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`cat.${c}`)}
            </option>
          ))}
        </select>
        <select className="input w-48" value={get("uploaded_by")} onChange={(e) => set("uploaded_by", e.target.value)} aria-label={t("doc.uploadedBy")}>
          <option value="">{t("doc.uploadedBy")}: {t("common.all")}</option>
          {(users.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
        <select className="input w-44" value={get("approval_status")} onChange={(e) => set("approval_status", e.target.value)} aria-label={t("doc.approval")}>
          <option value="">{t("doc.approval")}: {t("common.all")}</option>
          {(["pending", "approved", "rejected"] as const).map((s) => (
            <option key={s} value={s}>
              {t(`doc.approval.${s}`)}
            </option>
          ))}
        </select>
        <input className="input w-32" placeholder={t("doc.tags")} defaultValue={get("tag")} onBlur={(e) => set("tag", e.target.value.trim())} />
      </div>
      {q.isLoading && <Loading rows={8} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.count === 0 && (
        <div className="card">
          <EmptyState title={t("doc.empty")} hint={archived ? undefined : t("doc.emptyHint")} />
        </div>
      )}
      {q.data && q.data.count > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base min-w-[860px]">
            <thead>
              <tr>
                <th className="w-[120px]">ID</th>
                <th>{t("doc.title")}</th>
                <th className="w-[130px]">{t("doc.category")}</th>
                <th className="w-[120px]">{t("doc.regNumber")}</th>
                <th className="w-[170px]">{t("doc.uploadedBy")}</th>
                <th className="w-[100px]">{t("doc.uploadedAt")}</th>
                <th className="w-[80px]">{t("doc.version")}</th>
                <th className="w-[130px]">{t("doc.approval")}</th>
              </tr>
            </thead>
            <tbody>
              {q.data.results.map((d) => (
                <tr key={d.id} className="hover:bg-subtle/60">
                  <td className="font-mono text-2xs text-muted">{d.code}</td>
                  <td>
                    <Link to={`/documents/${d.code}`} className="flex min-w-0 items-center gap-2 hover:text-accent">
                      <FileTypeIcon name={d.current_version?.original_name} />
                      <span className="truncate">{d.title}</span>
                    </Link>
                    {d.tags.length > 0 && <div className="mt-0.5 truncate pl-6 text-2xs text-muted">#{d.tags.join(" #")}</div>}
                  </td>
                  <td className="text-xs">{t(`cat.${d.category}`)}</td>
                  <td className="text-xs">{d.registration_number || "—"}</td>
                  <td>
                    <span className="flex items-center gap-1.5 text-xs">
                      <Avatar user={d.uploaded_by} size={18} />
                      <span className="truncate">{d.uploaded_by.full_name}</span>
                    </span>
                  </td>
                  <td className="text-xs">{fmtDate(d.created_at)}</td>
                  <td className="text-xs">
                    v{d.current_version?.number ?? "—"} <span className="text-muted">{d.current_version ? fmtSize(d.current_version.size) : ""}</span>
                  </td>
                  <td>{d.current_version && <ApprovalBadge status={d.current_version.approval_status} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {q.data && q.data.count > 50 && (
        <div className="mt-3 flex items-center justify-between text-sm text-muted">
          <span>{t("common.page", { from: (page - 1) * 50 + 1, to: Math.min(page * 50, q.data.count), total: q.data.count })}</span>
          <div className="flex gap-1">
            <Button size="sm" disabled={!q.data.previous} onClick={() => set("page", String(page - 1))}>
              {t("common.prev")}
            </Button>
            <Button size="sm" disabled={!q.data.next} onClick={() => set("page", String(page + 1))}>
              {t("common.next")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function UploadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const nav = useNavigate();
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<{ max_upload_mb: number }>("settings/"), staleTime: 600_000 });
  const [meta, setMeta] = useState({ title: "", category: "internal", registration_number: "", document_date: "", visibility: "division", tags: "", responsible: "" });
  const [uploaded, setUploaded] = useState<DocumentDetail[]>([]);
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) if (v && k !== "tags") extra[k] = v;

  const close = () => {
    if (uploaded.length) qc.invalidateQueries({ queryKey: ["documents"] });
    setUploaded([]);
    setMeta({ title: "", category: "internal", registration_number: "", document_date: "", visibility: "division", tags: "", responsible: "" });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t("doc.upload")}
      width="max-w-xl"
      footer={
        uploaded.length === 1 ? (
          <Button variant="primary" onClick={() => { const c = uploaded[0].code; close(); nav(`/documents/${c}`); }}>
            {t("common.open")}
          </Button>
        ) : (
          <Button onClick={close}>{t("common.close")}</Button>
        )
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`${t("doc.title")} (${t("common.optional")})`} className="sm:col-span-2">
            <input className="input" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
          </Field>
          <Field label={t("doc.category")}>
            <select className="input" value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`cat.${c}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("doc.regNumber")}>
            <input className="input" value={meta.registration_number} onChange={(e) => setMeta({ ...meta, registration_number: e.target.value })} />
          </Field>
          <Field label={t("doc.documentDate")}>
            <input type="date" className="input" value={meta.document_date} onChange={(e) => setMeta({ ...meta, document_date: e.target.value })} />
          </Field>
          <Field label={t("doc.responsible")}>
            <UserSelect value={meta.responsible ? Number(meta.responsible) : null} onChange={(v) => setMeta({ ...meta, responsible: v ? String(v) : "" })} />
          </Field>
          <Field label={t("task.visibility")}>
            <select className="input" value={meta.visibility} onChange={(e) => setMeta({ ...meta, visibility: e.target.value })}>
              {(["division", "restricted"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`visibility.${v}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("doc.tags")} hint={t("doc.tagsHint")}>
            <input className="input" value={meta.tags} onChange={(e) => setMeta({ ...meta, tags: e.target.value })} />
          </Field>
        </div>
        <FileDrop
          path="documents/"
          extra={extra}
          maxMb={settings.data?.max_upload_mb ?? 25}
          onUploaded={async (doc) => {
            const d = doc as DocumentDetail;
            const tags = meta.tags.split(",").map((s) => s.trim()).filter(Boolean);
            if (tags.length) await api.patch(`documents/${d.code}/`, { tags }).catch(() => undefined);
            setUploaded((u) => [...u, d]);
          }}
        />
      </div>
    </Modal>
  );
}
