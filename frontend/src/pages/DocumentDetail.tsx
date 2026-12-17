import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ChevronRight, Download, Shield, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { ActivityList } from "@/components/activity";
import { ApprovalBadge, FileTypeIcon } from "@/components/DocRow";
import { FileDrop } from "@/components/FileDrop";
import { StatusBadge, UserSelect } from "@/components/task-bits";
import { Badge, Button, ErrorState, Field, Loading, Modal, Section, UserChip, useToast } from "@/components/ui";
import { api, ApiError, downloadFile, errorMessage } from "@/lib/api";
import { useAuth, useUsers } from "@/lib/auth";
import { fmtDate, fmtDateTime, fmtSize, relTime } from "@/lib/format";
import type { DocumentDetail as Doc, DocVersion, Level } from "@/lib/types";
import { CATEGORIES } from "./Documents";

export default function DocumentDetail() {
  const { code = "" } = useParams();
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ["document", code], queryFn: () => api.get<Doc>(`documents/${code}/`) });
  if (q.isLoading) return <Loading rows={8} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} notFoundText={t("doc.notFound")} />;
  return <DocView doc={q.data} />;
}

function DocView({ doc }: { doc: Doc }) {
  const { t } = useTranslation();
  const { isDirector } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [selected, setSelected] = useState<DocVersion | null>(doc.current_version);
  const [perm, setPerm] = useState(false);
  const [note, setNote] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  useEffect(() => setSelected(doc.current_version), [doc.current_version]);

  const set = (d: Doc) => {
    qc.setQueryData(["document", doc.code], d);
    qc.invalidateQueries({ queryKey: ["documents"] });
  };
  const refresh = () => qc.invalidateQueries({ queryKey: ["document", doc.code] });
  const onErr = (e: unknown) => toast(errorMessage(e, t("state.actionFailed")), "error");
  const action = useMutation({ mutationFn: ({ op, body }: { op: string; body?: unknown }) => api.post<Doc>(`documents/${doc.code}/${op}/`, body ?? {}), onSuccess: set, onError: onErr });
  const patch = useMutation({ mutationFn: (body: Record<string, unknown>) => api.patch<Doc>(`documents/${doc.code}/`, body), onSuccess: set, onError: onErr });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: "approve" | "reject" }) => api.post(`document-versions/${id}/decide/`, { decision, note: decisionNote }),
    onSuccess: () => {
      setDecisionNote("");
      refresh();
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) toast(t("appr.alreadyDecided"), "error");
      else onErr(e);
      refresh();
    },
  });

  const v = doc.current_version;
  const canManage = doc.can_manage;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <nav className="flex items-center gap-1 text-sm text-muted">
          <Link to="/documents" className="hover:text-fg">
            {t("nav.documents")}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-mono text-fg">{doc.code}</span>
        </nav>
        {doc.is_archived && <Badge>{t("task.archived")}</Badge>}
        <div className="ml-auto flex flex-wrap gap-2">
          {v && (
            <Button icon={<Download className="h-3.5 w-3.5" />} onClick={() => downloadFile(`document-versions/${v.id}/download/`, v.original_name).catch(onErr)}>
              {t("common.download")}
            </Button>
          )}
          {doc.can_edit && v && v.approval_status !== "pending" && v.approval_status !== "approved" && (
            <Button onClick={() => action.mutate({ op: "request-approval" })}>{t("doc.requestApproval")}</Button>
          )}
          {canManage && (
            <Button icon={<Shield className="h-3.5 w-3.5" />} onClick={() => setPerm(true)}>
              {t("doc.access")}
            </Button>
          )}
          {canManage && (
            <Button icon={<Archive className="h-3.5 w-3.5" />} onClick={() => action.mutate({ op: "archive", body: { archive: !doc.is_archived } })}>
              {doc.is_archived ? t("task.unarchive") : t("task.archive")}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <section className="card p-4">
            <div className="flex items-start gap-3">
              <FileTypeIcon name={v?.original_name} className="mt-1 h-5 w-5" />
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-semibold">{doc.title}</h1>
                <p className="text-sm text-muted">
                  {t(`cat.${doc.category}`)}
                  {doc.registration_number ? ` · № ${doc.registration_number}` : ""} · {v?.original_name}
                </p>
                {doc.description && <p className="mt-2 whitespace-pre-wrap text-sm">{doc.description}</p>}
              </div>
            </div>
            {v?.approval_status === "pending" && isDirector && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded border border-warning/30 bg-warning/5 p-2">
                <span className="text-sm font-medium text-warning">{t("doc.approval.pending")} · v{v.number}</span>
                <input className="input h-7 min-w-[180px] flex-1" placeholder={t("common.comment")} value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} />
                <Button size="sm" variant="success" loading={decide.isPending} onClick={() => decide.mutate({ id: v.id, decision: "approve" })}>
                  {t("doc.approveVersion")}
                </Button>
                <Button size="sm" variant="ghost" disabled={!decisionNote.trim()} onClick={() => decide.mutate({ id: v.id, decision: "reject" })}>
                  {t("doc.rejectVersion")}
                </Button>
              </div>
            )}
          </section>

          {selected && <Preview version={selected} />}

          <Section title={t("doc.versions")} bodyClass="divide-y divide-line">
            {doc.versions.map((ver) => (
              <div key={ver.id} className={`flex flex-wrap items-center gap-2 px-3 py-2 text-sm ${selected?.id === ver.id ? "bg-accent/5" : ""}`}>
                <span className="w-8 font-semibold">v{ver.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{ver.change_note || ver.original_name}</span>
                  <span className="block truncate text-2xs text-muted">
                    {ver.uploaded_by.full_name} · {fmtDateTime(ver.created_at)} · {fmtSize(ver.size)} · SHA-256 {ver.sha256.slice(0, 12)}…
                  </span>
                  {ver.approved_by && (
                    <span className="block text-2xs text-muted">
                      {ver.approved_by.full_name} · {fmtDateTime(ver.approved_at)}
                      {ver.approval_note ? ` · ${ver.approval_note}` : ""}
                    </span>
                  )}
                </span>
                <ApprovalBadge status={ver.approval_status} />
                {ver.id === v?.id && <Badge tone="brand">{t("doc.currentVersion")}</Badge>}
                {ver.previewable && (
                  <button type="button" className="text-xs text-accent hover:underline" onClick={() => setSelected(ver)}>
                    {t("common.preview")}
                  </button>
                )}
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => downloadFile(`document-versions/${ver.id}/download/`, ver.original_name).catch(onErr)}>
                  {t("common.download")}
                </button>
              </div>
            ))}
            {doc.can_edit && !doc.is_archived && (
              <div className="p-3">
                <FileDrop compact multiple={false} path={`documents/${doc.code}/versions/`} label={t("doc.newVersion")} onUploaded={refresh} />
              </div>
            )}
          </Section>

          <Section title={t("doc.notes")} bodyClass="p-3 space-y-2">
            {doc.notes.length === 0 && <p className="text-sm text-muted">{t("state.empty")}</p>}
            {doc.notes.map((n) => (
              <div key={n.id} className="text-sm">
                <div className="text-xs text-muted">
                  <span className="font-medium text-fg">{n.author.full_name}</span> · {relTime(n.created_at)}
                </div>
                <p className="whitespace-pre-wrap">{n.body}</p>
              </div>
            ))}
            {doc.can_comment && (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (note.trim()) action.mutate({ op: "notes", body: { body: note } }, { onSuccess: () => setNote("") });
                }}
              >
                <input className="input" placeholder={t("doc.addNote")} value={note} onChange={(e) => setNote(e.target.value)} />
                <Button type="submit" disabled={!note.trim()}>
                  {t("common.add")}
                </Button>
              </form>
            )}
          </Section>

          <Section title={t("task.activity")}>
            <ActivityList events={doc.activity} />
          </Section>
        </div>

        <aside className="card h-fit space-y-0 divide-y divide-line p-4">
          <MetaRow label={t("doc.category")}>
            {doc.can_edit ? (
              <select className="input h-7" value={doc.category} onChange={(e) => patch.mutate({ category: e.target.value })}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`cat.${c}`)}
                  </option>
                ))}
              </select>
            ) : (
              t(`cat.${doc.category}`)
            )}
          </MetaRow>
          <MetaRow label={t("doc.regNumber")}>
            {doc.can_edit ? <input className="input h-7" defaultValue={doc.registration_number} onBlur={(e) => e.target.value !== doc.registration_number && patch.mutate({ registration_number: e.target.value })} /> : doc.registration_number || "—"}
          </MetaRow>
          <MetaRow label={t("doc.responsible")}>
            {doc.can_edit ? <UserSelect className="h-7" value={doc.responsible?.id} onChange={(id) => patch.mutate({ responsible: id })} /> : <UserChip user={doc.responsible} />}
          </MetaRow>
          <MetaRow label={t("doc.uploadedBy")}>
            <UserChip user={doc.uploaded_by} />
          </MetaRow>
          <MetaRow label={t("doc.uploadedAt")}>{fmtDateTime(doc.created_at)}</MetaRow>
          <MetaRow label={t("doc.documentDate")}>
            {doc.can_edit ? <input type="date" className="input h-7" defaultValue={doc.document_date ?? ""} onBlur={(e) => patch.mutate({ document_date: e.target.value || null })} /> : fmtDate(doc.document_date)}
          </MetaRow>
          <MetaRow label={t("task.visibility")}>
            {canManage ? (
              <select className="input h-7" value={doc.visibility} onChange={(e) => patch.mutate({ visibility: e.target.value })}>
                {(["division", "tasks", "restricted"] as const).map((x) => (
                  <option key={x} value={x}>
                    {t(`visibility.${x}`)}
                  </option>
                ))}
              </select>
            ) : (
              t(`visibility.${doc.visibility}`)
            )}
          </MetaRow>
          <MetaRow label={t("doc.tags")}>
            {doc.can_edit ? (
              <input className="input h-7" defaultValue={doc.tags.join(", ")} onBlur={(e) => patch.mutate({ tags: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
            ) : doc.tags.length ? (
              doc.tags.map((x) => <Badge key={x}>{x}</Badge>)
            ) : (
              "—"
            )}
          </MetaRow>
          {v && <MetaRow label={t("doc.checksum")}><span className="break-all font-mono text-2xs">{v.sha256}</span></MetaRow>}
          <div className="pt-2">
            <div className="section-title mb-1">{t("doc.relatedTasks")}</div>
            {doc.tasks.length === 0 && <p className="text-sm text-muted">—</p>}
            {doc.tasks.map((l) => (
              <Link key={l.task.code + l.kind} to={`/tasks/${l.task.code}`} className="flex items-center gap-2 py-1 text-sm hover:text-accent">
                <span className="font-mono text-2xs text-muted">{l.task.code}</span>
                <span className="min-w-0 flex-1 truncate">{l.task.title}</span>
                <StatusBadge status={l.task.status} />
                <Badge>{t(`doc.kind.${l.kind}`)}</Badge>
              </Link>
            ))}
          </div>
        </aside>
      </div>
      {canManage && <DocPermissions doc={doc} open={perm} onClose={() => setPerm(false)} onSaved={set} />}
    </div>
  );
}

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2 py-1.5 text-sm">
      <span className="text-xs text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Previews are fetched with the session cookie and shown from a blob: URL — files never get a public URL. */
function Preview({ version }: { version: DocVersion }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const ext = version.original_name.split(".").pop()?.toLowerCase() ?? "";
  const isImage = ["png", "jpg", "jpeg", "gif", "webp"].includes(ext);
  const isText = ["txt", "csv", "md"].includes(ext);

  useEffect(() => {
    let revoke: string | null = null;
    setUrl(null);
    setText(null);
    setFailed(false);
    if (!version.previewable) return;
    fetch(`/api/v1/document-versions/${version.id}/download/?inline=1`, { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        if (isText) {
          setText((await r.text()).slice(0, 200_000));
          return;
        }
        const blob = await r.blob();
        const typed = new Blob([blob], { type: ext === "pdf" ? "application/pdf" : blob.type });
        revoke = URL.createObjectURL(typed);
        setUrl(revoke);
      })
      .catch(() => setFailed(true));
    return () => {
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [version.id, version.previewable, isText, ext]);

  return (
    <Section title={`${t("common.preview")} · v${version.number}`}>
      {!version.previewable || failed ? (
        <p className="px-4 py-8 text-center text-sm text-muted">{t("doc.noPreview")}</p>
      ) : !url && text === null ? (
        <Loading rows={3} />
      ) : isImage && url ? (
        <img src={url} alt={version.original_name} className="mx-auto max-h-[70vh] object-contain p-3" />
      ) : text !== null ? (
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap p-3 text-xs">{text}</pre>
      ) : (
        <iframe title={version.original_name} src={url ?? undefined} className="h-[70vh] w-full rounded-b-lg" />
      )}
    </Section>
  );
}

function DocPermissions({ doc, open, onClose, onSaved }: { doc: Doc; open: boolean; onClose: () => void; onSaved: (d: Doc) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const users = useUsers();
  const [rows, setRows] = useState<{ user: number; level: Level }[]>([]);
  const [add, setAdd] = useState<number | null>(null);
  useEffect(() => {
    if (open) setRows(doc.permissions.map((p) => ({ user: p.user.id, level: p.level })));
  }, [open, doc.permissions]);
  const save = useMutation({
    mutationFn: () => api.post<Doc>(`documents/${doc.code}/permissions/`, { permissions: rows }),
    onSuccess: (d) => {
      onSaved(d);
      toast(t("common.saved"));
      onClose();
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("doc.access")}
      description={t(`visibility.${doc.visibility}`)}
      footer={
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
          {t("common.save")}
        </Button>
      }
    >
      <ul className="mb-3 divide-y divide-line">
        {rows.map((r, i) => (
          <li key={r.user} className="flex items-center gap-2 py-1.5">
            <UserChip user={users.data?.find((u) => u.id === r.user)} />
            <select className="input ml-auto h-7 w-40" value={r.level} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, level: e.target.value as Level } : x)))}>
              {(["editor", "commenter", "viewer", "none"] as const).map((l) => (
                <option key={l} value={l}>
                  {t(`level.${l}`)}
                </option>
              ))}
            </select>
            <button type="button" className="text-muted hover:text-danger" aria-label={t("common.delete")} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <Field label={t("task.addPermission")}>
        <div className="flex gap-2">
          <UserSelect value={add} onChange={setAdd} exclude={rows.map((r) => r.user)} />
          <Button disabled={!add} onClick={() => { if (add) setRows([...rows, { user: add, level: "viewer" }]); setAdd(null); }}>
            {t("common.add")}
          </Button>
        </div>
      </Field>
    </Modal>
  );
}
