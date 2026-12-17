import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Copy, UserPlus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Avatar, Badge, Button, ErrorState, Field, InlineError, Loading, Modal, PageHeader, ProgressBar, Section, useToast } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { User, Workload } from "@/lib/types";

type Member = User & { workload: Workload | null };

export default function Team() {
  const { t } = useTranslation();
  const { isDirector } = useAuth();
  const [invite, setInvite] = useState(false);
  const q = useQuery({ queryKey: ["team"], queryFn: () => api.get<{ members: Member[]; inactive: User[] }>("team/") });

  return (
    <div>
      <PageHeader
        title={t("team.directory")}
        actions={
          isDirector && (
            <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setInvite(true)}>
              {t("team.invite")}
            </Button>
          )
        }
      />
      {q.isLoading && <Loading rows={6} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {q.data.members.map((m) => (
              <MemberCard key={m.id} m={m} />
            ))}
          </div>
          {isDirector && <WorkloadTable members={q.data.members.filter((m) => m.workload)} />}
          {isDirector && q.data.inactive.length > 0 && (
            <Section title={t("team.inactive")}>
              {q.data.inactive.map((u) => (
                <Link key={u.id} to={`/team/${u.id}`} className="flex items-center gap-2 border-b border-line px-3 py-2 text-sm text-muted last:border-b-0 hover:bg-subtle">
                  <Avatar user={u} size={22} className="opacity-60" />
                  {u.full_name} · {u.position}
                </Link>
              ))}
            </Section>
          )}
          {isDirector && <Invitations />}
        </div>
      )}
      {isDirector && <InviteDialog open={invite} onClose={() => setInvite(false)} />}
    </div>
  );
}

function MemberCard({ m }: { m: Member }) {
  const { t } = useTranslation();
  const w = m.workload;
  return (
    <Link to={`/team/${m.id}`} className="card block p-4 hover:border-accent/50">
      <div className="flex items-center gap-3">
        <Avatar user={m} size={40} />
        <div className="min-w-0">
          <div className="truncate font-medium">{m.full_name}</div>
          <div className="truncate text-xs text-muted">{m.position || t(m.role === "director" ? "team.director" : "team.employee")}</div>
        </div>
        {m.role === "director" && <Badge tone="brand" className="ml-auto">{t("team.director")}</Badge>}
      </div>
      {w && (
        <>
          <div className="mt-3 grid grid-cols-4 gap-1 text-center">
            {[
              [w.active, "team.activeTasks"],
              [w.due_today, "team.dueToday"],
              [w.overdue, "team.overdue"],
              [w.in_review, "team.inReview"],
            ].map(([n, k]) => (
              <div key={k as string}>
                <div className={clsx("text-base font-semibold tabular-nums", k === "team.overdue" && (n as number) > 0 && "text-danger")}>{n as number}</div>
                <div className="truncate text-2xs text-muted">{t(k as string)}</div>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <div className="mb-0.5 flex justify-between text-2xs text-muted">
              <span>{t("team.weekPlan")}</span>
              <span>{w.plan.total ? `${w.plan.done}/${w.plan.total}` : t(`plan.state.${w.plan.state}`)}</span>
            </div>
            <ProgressBar value={w.plan.total ? (w.plan.done / w.plan.total) * 100 : 0} tone="success" />
          </div>
        </>
      )}
    </Link>
  );
}

function WorkloadTable({ members }: { members: Member[] }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...members.map((m) => m.workload!.active));
  return (
    <Section title={t("team.workloadOverview")}>
      <div className="overflow-x-auto">
        <table className="table-base min-w-[760px]">
          <thead>
            <tr>
              <th>{t("filter.employee")}</th>
              <th className="w-[200px]">{t("team.activeTasks")}</th>
              <th className="w-[90px] text-right">{t("team.highPriority")}</th>
              <th className="w-[90px] text-right">{t("team.dueWeek")}</th>
              <th className="w-[90px] text-right">{t("team.overdue")}</th>
              <th className="w-[90px] text-right">{t("team.inReview")}</th>
              <th className="w-[90px] text-right">{t("team.estimate")}</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const w = m.workload!;
              const heavy = w.active >= max * 0.85 && w.active >= 6;
              return (
                <tr key={m.id}>
                  <td>
                    <Link to={`/team/${m.id}`} className="flex items-center gap-2 hover:text-accent">
                      <Avatar user={m} size={22} /> {m.full_name}
                    </Link>
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-subtle">
                        <div className={clsx("h-full rounded-full", heavy ? "bg-warning" : "bg-accent/70")} style={{ width: `${(w.active / max) * 100}%` }} />
                      </div>
                      <span className="w-6 text-right tabular-nums">{w.active}</span>
                    </div>
                  </td>
                  <td className="text-right tabular-nums">{w.high_priority}</td>
                  <td className="text-right tabular-nums">{w.due_week}</td>
                  <td className={clsx("text-right tabular-nums", w.overdue > 0 && "font-medium text-danger")}>{w.overdue}</td>
                  <td className="text-right tabular-nums">{w.in_review}</td>
                  <td className="text-right tabular-nums text-muted">{w.estimate_hours ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-3 py-2 text-xs text-muted">{t("team.workloadNote")}</p>
    </Section>
  );
}

function Invitations() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["invitations"], queryFn: () => api.get<{ id: number; email: string; full_name: string; state: string; expires_at: string }[]>("invitations/") });
  const revoke = useMutation({ mutationFn: (id: number) => api.post(`invitations/${id}/revoke/`), onSuccess: () => qc.invalidateQueries({ queryKey: ["invitations"] }) });
  if (!q.data?.length) return null;
  return (
    <Section title={t("team.invitations")}>
      {q.data.map((i) => (
        <div key={i.id} className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm last:border-b-0">
          <span className="min-w-0 flex-1 truncate">
            {i.full_name} <span className="text-muted">· {i.email}</span>
          </span>
          <Badge tone={i.state === "accepted" ? "success" : i.state === "pending" ? "info" : "neutral"}>{t(`team.${i.state}`)}</Badge>
          {i.state === "pending" && (
            <Button size="sm" variant="ghost" onClick={() => revoke.mutate(i.id)}>
              {t("team.revoke")}
            </Button>
          )}
        </div>
      ))}
    </Section>
  );
}

function InviteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ email: "", full_name: "", position: "", role: "employee" });
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: () => api.post<{ link: string }>("invitations/", form),
    onSuccess: (r) => {
      setLink(r.link);
      qc.invalidateQueries({ queryKey: ["invitations"] });
    },
    onError: (e) => setError(errorMessage(e, t("state.saveFailed"))),
  });
  const close = () => {
    setForm({ email: "", full_name: "", position: "", role: "employee" });
    setLink("");
    setError("");
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title={t("team.invite")}
      footer={
        link ? (
          <Button onClick={close}>{t("common.close")}</Button>
        ) : (
          <Button variant="primary" loading={send.isPending} disabled={!form.email || !form.full_name} onClick={() => send.mutate()}>
            {t("common.create")}
          </Button>
        )
      }
    >
      {link ? (
        <div className="space-y-2">
          <p className="text-sm">{t("team.inviteLinkHint", { hours: 72 })}</p>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
            <Button
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => {
                navigator.clipboard?.writeText(link).then(() => toast(t("common.copied")));
              }}
            >
              {t("common.copy")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label={t("auth.fullName")}>
            <input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} autoFocus />
          </Field>
          <Field label={t("auth.email")}>
            <input type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label={t("team.position")}>
            <input className="input" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
          </Field>
          <Field label={t("team.role")}>
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="employee">{t("team.employee")}</option>
              <option value="director">{t("team.director")}</option>
            </select>
          </Field>
          <InlineError>{error}</InlineError>
        </div>
      )}
    </Modal>
  );
}
