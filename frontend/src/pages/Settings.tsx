import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Pause, Play, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { UserSelect } from "@/components/task-bits";
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, Field, InlineError, Loading, PageHeader, Section, Tabs, Toggle, useToast } from "@/components/ui";
import { LANG_LABELS, LANGS, setLanguage } from "@/i18n";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate, fmtDateTime, relTime } from "@/lib/format";
import type { DivisionSettings, Lang, UserMini } from "@/lib/types";

type Tab = "profile" | "security" | "notifications" | "division" | "recurring" | "delegations";

export default function SettingsPage() {
  const { t } = useTranslation();
  const { isDirector } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get("tab") as Tab) || "profile";
  const tabs: { value: Tab; label: string }[] = [
    { value: "profile", label: t("set.profile") },
    { value: "security", label: t("set.security") },
    { value: "notifications", label: t("set.notifications") },
    ...(isDirector
      ? ([
          { value: "division", label: t("set.division") },
          { value: "recurring", label: t("set.recurring") },
          { value: "delegations", label: t("set.delegations") },
        ] as { value: Tab; label: string }[])
      : []),
  ];
  return (
    <div className="max-w-4xl">
      <PageHeader title={t("nav.settings")} />
      <div className="mb-4">
        <Tabs<Tab> value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })} tabs={tabs} />
      </div>
      {tab === "profile" && <Profile />}
      {tab === "security" && <Security />}
      {tab === "notifications" && <NotificationSettings />}
      {tab === "division" && isDirector && <Division />}
      {tab === "recurring" && isDirector && <Recurring />}
      {tab === "delegations" && isDirector && <Delegations />}
    </div>
  );
}

function useMePatch() {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch("auth/me/", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      toast(t("common.saved"));
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
}

function Profile() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const patch = useMePatch();
  const [form, setForm] = useState({ full_name: me.full_name, position: me.position ?? "", phone: me.phone });
  return (
    <Section title={t("set.profile")} bodyClass="p-4 space-y-3">
      <div className="flex items-center gap-3">
        <Avatar user={me} size={44} />
        <div>
          <div className="font-medium">{me.email}</div>
          <div className="text-xs text-muted">{t(me.role === "director" ? "team.director" : "team.employee")}</div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("auth.fullName")}>
          <input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        </Field>
        <Field label={t("team.position")}>
          <input className="input" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
        </Field>
        <Field label={t("team.phone")}>
          <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
        <Field label={t("set.language")}>
          <select
            className="input"
            value={me.language}
            onChange={(e) => {
              setLanguage(e.target.value as Lang);
              patch.mutate({ language: e.target.value });
            }}
          >
            {LANGS.map((l) => (
              <option key={l} value={l}>
                {LANG_LABELS[l]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Button variant="primary" loading={patch.isPending} onClick={() => patch.mutate(form)}>
        {t("common.saveChanges")}
      </Button>
    </Section>
  );
}

function Security() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [pw, setPw] = useState({ current_password: "", new_password: "", repeat: "" });
  const [pwError, setPwError] = useState("");
  const change = useMutation({
    mutationFn: () => api.post("auth/password/", { current_password: pw.current_password, new_password: pw.new_password }),
    onSuccess: () => {
      setPw({ current_password: "", new_password: "", repeat: "" });
      setPwError("");
      toast(t("set.passwordChanged"));
      qc.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (e) => setPwError(errorMessage(e, t("state.saveFailed"))),
  });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.get<{ id: number; ip: string; user_agent: string; created_at: string; last_seen_at: string; current: boolean }[]>("auth/sessions/") });
  const revoke = useMutation({ mutationFn: (id?: number) => api.del(`auth/sessions/${id ? `?id=${id}` : ""}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }) });

  return (
    <div className="space-y-4">
      <Section title={t("set.changePassword")} bodyClass="p-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("set.currentPassword")}>
            <input type="password" autoComplete="current-password" className="input" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />
          </Field>
          <Field label={t("auth.newPassword")} hint={t("auth.passwordRules")}>
            <input type="password" autoComplete="new-password" className="input" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
          </Field>
          <Field label={t("auth.repeatPassword")} error={pw.repeat && pw.repeat !== pw.new_password ? t("auth.passwordsDiffer") : undefined}>
            <input type="password" autoComplete="new-password" className="input" value={pw.repeat} onChange={(e) => setPw({ ...pw, repeat: e.target.value })} />
          </Field>
        </div>
        <InlineError>{pwError}</InlineError>
        <Button variant="primary" loading={change.isPending} disabled={!pw.current_password || !pw.new_password || pw.new_password !== pw.repeat} onClick={() => change.mutate()}>
          {t("set.changePassword")}
        </Button>
      </Section>

      <TwoFactor enabled={me.totp_enabled} />

      <Section title={t("set.sessions")} action={<Button size="sm" onClick={() => revoke.mutate(undefined)}>{t("set.revokeOthers")}</Button>}>
        {sessions.isLoading && <Loading rows={2} />}
        {(sessions.data ?? []).map((s) => (
          <div key={s.id} className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm last:border-b-0">
            <Monitor className="h-4 w-4 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{s.user_agent || "—"}</span>
              <span className="text-2xs text-muted">
                {s.ip} · {fmtDateTime(s.created_at)} · {relTime(s.last_seen_at)}
              </span>
            </span>
            {s.current ? (
              <Badge tone="success">{t("set.thisSession")}</Badge>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>
                {t("set.revoke")}
              </Button>
            )}
          </div>
        ))}
      </Section>
    </div>
  );
}

function TwoFactor({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [setup, setSetup] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const init = useQuery({ queryKey: ["totp-setup"], queryFn: () => api.get<{ secret: string; qr_svg: string }>("auth/2fa/"), enabled: setup && !enabled, staleTime: Infinity });
  const confirm = useMutation({
    mutationFn: () => api.post("auth/2fa/", { code }),
    onSuccess: () => {
      setSetup(false);
      setCode("");
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => setError(errorMessage(e, t("state.actionFailed"))),
  });
  const disable = useMutation({
    mutationFn: () => api.del("auth/2fa/", { password }),
    onSuccess: () => {
      setPassword("");
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.removeQueries({ queryKey: ["totp-setup"] });
    },
    onError: (e) => setError(errorMessage(e, t("state.actionFailed"))),
  });
  return (
    <Section title={t("set.twofa")} action={<Badge tone={enabled ? "success" : "neutral"}>{enabled ? t("set.twofaOn") : t("set.twofaOff")}</Badge>} bodyClass="p-4 space-y-3">
      {enabled ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t("auth.password")}>
            <input type="password" className="input w-56" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button variant="danger" disabled={!password} loading={disable.isPending} onClick={() => disable.mutate()}>
            {t("set.twofaDisable")}
          </Button>
        </div>
      ) : !setup ? (
        <Button onClick={() => setSetup(true)}>{t("set.twofaEnable")}</Button>
      ) : init.isLoading ? (
        <Loading rows={2} />
      ) : init.data ? (
        <div className="flex flex-wrap gap-4">
          <img alt="QR" className="h-40 w-40 rounded border border-line bg-white p-2" src={`data:image/svg+xml;utf8,${encodeURIComponent(init.data.qr_svg)}`} />
          <div className="space-y-2">
            <p className="max-w-sm text-sm">{t("set.twofaScan")}</p>
            <p className="text-xs text-muted">
              {t("set.twofaSecret")}: <code className="font-mono">{init.data.secret}</code>
            </p>
            <div className="flex gap-2">
              <input className="input w-36 tracking-[0.3em]" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
              <Button variant="primary" disabled={code.length < 6} loading={confirm.isPending} onClick={() => confirm.mutate()}>
                {t("common.confirm")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      <InlineError>{error}</InlineError>
    </Section>
  );
}

function NotificationSettings() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const qc = useQueryClient();
  const patch = useMePatch();
  const tg = useQuery({ queryKey: ["telegram"], queryFn: () => api.get<{ available: boolean; linked: boolean; username: string; bot: string }>("telegram/link/") });
  const [code, setCode] = useState<{ code: string; bot: string } | null>(null);
  const link = useMutation({ mutationFn: () => api.post<{ code: string; bot: string }>("telegram/link/"), onSuccess: setCode });
  const unlink = useMutation({ mutationFn: () => api.del("telegram/link/"), onSuccess: () => qc.invalidateQueries({ queryKey: ["telegram"] }) });
  return (
    <div className="space-y-4">
      <Section title={t("set.notifications")} bodyClass="p-4 space-y-3">
        <Toggle checked={me.daily_summary_enabled} onChange={(v) => patch.mutate({ daily_summary_enabled: v })} label={t("set.dailySummary")} />
        <Toggle checked={me.notify_telegram} onChange={(v) => patch.mutate({ notify_telegram: v })} label={t("set.notifyTelegram")} disabled={!tg.data?.linked} />
      </Section>
      <Section title={t("set.telegram")} bodyClass="p-4 space-y-3 text-sm">
        {tg.data && !tg.data.available && <p className="text-muted">{t("set.telegramDisabled")}</p>}
        {tg.data?.available && tg.data.linked && (
          <div className="flex items-center gap-3">
            <Badge tone="success">{t("set.telegramLinked")}</Badge>
            {tg.data.username && <span>@{tg.data.username}</span>}
            <Button size="sm" variant="ghost" onClick={() => unlink.mutate()}>
              {t("set.telegramUnlink")}
            </Button>
          </div>
        )}
        {tg.data?.available && !tg.data.linked && (
          <>
            {code ? (
              <div className="space-y-1">
                <p>{t("set.telegramCode")}</p>
                <code className="block rounded bg-subtle px-3 py-2 font-mono">/start {code.code}</code>
                {code.bot && <p className="text-muted">@{code.bot}</p>}
              </div>
            ) : (
              <Button onClick={() => link.mutate()} loading={link.isPending}>
                {t("set.telegramLink")}
              </Button>
            )}
          </>
        )}
      </Section>
    </div>
  );
}

function Division() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api.get<DivisionSettings>("settings/") });
  const [form, setForm] = useState<DivisionSettings | null>(null);
  useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (body: Partial<DivisionSettings>) => api.patch<DivisionSettings>("settings/", body),
    onSuccess: (d) => {
      qc.setQueryData(["settings"], d);
      toast(t("common.saved"));
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  if (!form) return <Loading rows={6} />;
  const f = <K extends keyof DivisionSettings>(k: K, v: DivisionSettings[K]) => setForm({ ...form, [k]: v });
  const { telegram_available: _a, telegram_bot_username: _b, email_configured: _c, updated_at: _d, ...body } = form;

  return (
    <div className="space-y-4">
      <Section title={t("set.division")} bodyClass="p-4 grid gap-3 sm:grid-cols-2">
        <Field label={t("set.orgName")}>
          <input className="input" value={form.organization_name} onChange={(e) => f("organization_name", e.target.value)} />
        </Field>
        <Field label={t("set.divisionName")}>
          <input className="input" value={form.division_name} onChange={(e) => f("division_name", e.target.value)} />
        </Field>
        <Field label={t("set.appName")}>
          <input className="input" value={form.app_name} onChange={(e) => f("app_name", e.target.value)} />
        </Field>
        <Field label={t("set.primaryColor")}>
          <input type="color" className="input h-8 p-0.5" value={form.primary_color} onChange={(e) => f("primary_color", e.target.value)} />
        </Field>
        <Field label={t("set.reportHeader")}>
          <input className="input" value={form.report_header} onChange={(e) => f("report_header", e.target.value)} />
        </Field>
        <Field label={t("set.reportFooter")}>
          <input className="input" value={form.report_footer} onChange={(e) => f("report_footer", e.target.value)} />
        </Field>
        <Field label={t("set.signatures")} className="sm:col-span-2">
          <textarea className="input" rows={2} value={form.report_signature_lines.join("\n")} onChange={(e) => f("report_signature_lines", e.target.value.split("\n"))} />
        </Field>
        <Field label={t("set.maxUpload")}>
          <input type="number" min={1} max={100} className="input" value={form.max_upload_mb} onChange={(e) => f("max_upload_mb", Number(e.target.value))} />
        </Field>
        <Field label={t("set.allowedExt")}>
          <input className="input" value={form.allowed_extensions.join(", ")} onChange={(e) => f("allowed_extensions", e.target.value.split(",").map((s) => s.trim().replace(/^\./, "").toLowerCase()).filter(Boolean))} />
        </Field>
        <Field label={t("set.reminderDefaults")}>
          <input className="input" value={form.reminder_offsets.join(", ")} onChange={(e) => f("reminder_offsets", e.target.value.split(",").map((s) => Number(s.trim())).filter((n) => n > 0))} />
        </Field>
        <Field label={t("set.dailySummaryTime")}>
          <input type="time" className="input" value={form.daily_summary_time.slice(0, 5)} onChange={(e) => f("daily_summary_time", e.target.value)} />
        </Field>
        <Field label={t("set.defaultAccess")}>
          <select className="input" value={form.division_task_default_access} onChange={(e) => f("division_task_default_access", e.target.value as DivisionSettings["division_task_default_access"])}>
            {(["editor", "commenter", "viewer"] as const).map((l) => (
              <option key={l} value={l}>
                {t(`level.${l}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("header.language")}>
          <select className="input" value={form.default_language} onChange={(e) => f("default_language", e.target.value as Lang)}>
            {LANGS.map((l) => (
              <option key={l} value={l}>
                {LANG_LABELS[l]}
              </option>
            ))}
          </select>
        </Field>
        <div className="space-y-2 sm:col-span-2">
          <Toggle checked={form.overdue_reminder_enabled} onChange={(v) => f("overdue_reminder_enabled", v)} label={t("set.overdueReminder")} />
          <Toggle checked={form.daily_summary_enabled} onChange={(v) => f("daily_summary_enabled", v)} label={t("set.dailySummary")} />
          <Toggle checked={form.weekly_summary_enabled} onChange={(v) => f("weekly_summary_enabled", v)} label={t("set.weeklySummary")} />
          <Toggle checked={form.employees_can_create_shared_tasks} onChange={(v) => f("employees_can_create_shared_tasks", v)} label={t("set.employeesShared")} />
          <Toggle checked={form.telegram_send_titles} onChange={(v) => f("telegram_send_titles", v)} label={<span>{t("set.telegramTitles")} <span className="text-xs text-muted">— {t("set.telegramTitlesHint")}</span></span>} />
        </div>
        <div className="sm:col-span-2">
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(body)}>
            {t("common.saveChanges")}
          </Button>
        </div>
      </Section>
    </div>
  );
}

interface Template {
  id: number;
  title: string;
  primary_executor_detail: UserMini;
  frequency: string;
  interval: number;
  start_date: string;
  end_date: string | null;
  next_run_date: string;
  is_paused: boolean;
  instance_count: number;
}

function Recurring() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["recurring"], queryFn: () => api.get<{ results: Template[] }>("recurring-templates/", { page_size: 200 }) });
  const pause = useMutation({
    mutationFn: ({ id, paused }: { id: number; paused: boolean }) => api.post(`recurring-templates/${id}/pause/`, { paused }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["recurring"] }),
    onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error"),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api.patch(`recurring-templates/${id}/`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recurring"] });
      toast(t("common.saved"));
    },
    onError: (e) => toast(errorMessage(e, t("state.saveFailed")), "error"),
  });
  const [toDelete, setToDelete] = useState<{ id: number; title: string } | null>(null);
  const del = useMutation({
    mutationFn: (id: number) => api.del(`recurring-templates/${id}/`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recurring"] });
      setToDelete(null);
    },
    onError: (e) => toast(errorMessage(e, t("state.actionFailed")), "error"),
  });
  if (q.isLoading) return <Loading rows={4} />;
  const list = q.data?.results ?? [];
  return (
    <Section title={t("set.recurring")}>
      {list.length === 0 && <EmptyState title={t("set.templates.empty")} />}
      {list.map((tp) => (
        <div key={tp.id} className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2.5 text-sm last:border-b-0">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{tp.title}</span>
            <span className="text-xs text-muted">
              {tp.primary_executor_detail.full_name} · {t(`freq.${tp.frequency}`)}
              {tp.interval > 1 ? ` ×${tp.interval}` : ""} · {t("set.templates.next")}: {fmtDate(tp.next_run_date)} · {t("set.templates.instances")}: {tp.instance_count}
            </span>
          </span>
          {tp.is_paused && <Badge tone="warning">{t("task.paused")}</Badge>}
          <select className="input h-7 w-36 text-xs" value={tp.frequency} onChange={(e) => update.mutate({ id: tp.id, body: { frequency: e.target.value } })} aria-label={t("task.frequency")}>
            {(["daily", "weekly", "monthly", "quarterly", "annually", "custom_days"] as const).map((f) => (
              <option key={f} value={f}>
                {t(`freq.${f}`)}
              </option>
            ))}
          </select>
          <Button size="sm" icon={tp.is_paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />} onClick={() => pause.mutate({ id: tp.id, paused: !tp.is_paused })}>
            {tp.is_paused ? t("set.resume") : t("set.pause")}
          </Button>
          <button type="button" className="text-muted hover:text-danger" aria-label={t("common.delete")} onClick={() => setToDelete({ id: tp.id, title: tp.title })}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && del.mutate(toDelete.id)}
        loading={del.isPending}
        title={`${t("common.delete")}: ${toDelete?.title ?? ""}?`}
        confirmLabel={t("common.delete")}
      />
    </Section>
  );
}

interface Delegation {
  id: number;
  from_user: UserMini;
  to_user: UserMini;
  reason: string;
  note: string;
  start_date: string;
  end_date: string;
  ended_at: string | null;
  task_count: number;
}

function Delegations() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [form, setForm] = useState({ from_user: null as number | null, to_user: null as number | null, reason: "leave", start_date: "", end_date: "", note: "" });
  const [error, setError] = useState("");
  const q = useQuery({ queryKey: ["delegations"], queryFn: () => api.get<Delegation[]>("delegations/") });
  const create = useMutation({
    mutationFn: () => api.post("delegations/", form),
    onSuccess: () => {
      setError("");
      setForm({ from_user: null, to_user: null, reason: "leave", start_date: "", end_date: "", note: "" });
      qc.invalidateQueries({ queryKey: ["delegations"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e) => setError(errorMessage(e, t("state.saveFailed"))),
  });
  const end = useMutation({ mutationFn: (id: number) => api.post(`delegations/${id}/end/`), onSuccess: () => qc.invalidateQueries({ queryKey: ["delegations"] }) });
  return (
    <div className="space-y-4">
      <Section title={t("set.deleg.create")} bodyClass="p-4 space-y-3">
        <p className="text-sm text-muted">{t("set.deleg.hint")}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("set.deleg.from")}>
            <UserSelect value={form.from_user} onChange={(v) => setForm({ ...form, from_user: v })} />
          </Field>
          <Field label={t("set.deleg.to")}>
            <UserSelect value={form.to_user} onChange={(v) => setForm({ ...form, to_user: v })} exclude={form.from_user ? [form.from_user] : []} />
          </Field>
          <Field label={t("set.deleg.reason")}>
            <select className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>
              {(["leave", "business_trip", "absence"] as const).map((r) => (
                <option key={r} value={r}>
                  {t(`set.deleg.${r}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("common.from")}>
            <input type="date" className="input" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
          </Field>
          <Field label={t("common.to")}>
            <input type="date" className="input" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
          </Field>
          <Field label={t("common.note")}>
            <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
        </div>
        <InlineError>{error}</InlineError>
        <Button variant="primary" loading={create.isPending} disabled={!form.from_user || !form.to_user || !form.start_date || !form.end_date} onClick={() => create.mutate()}>
          {t("set.deleg.create")}
        </Button>
      </Section>
      <Section title={t("set.delegations")}>
        {q.data?.length === 0 && <EmptyState title={t("set.deleg.empty")} />}
        {(q.data ?? []).map((d) => (
          <div key={d.id} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm last:border-b-0">
            <Avatar user={d.from_user} size={20} /> {d.from_user.full_name} → <Avatar user={d.to_user} size={20} /> {d.to_user.full_name}
            <Badge>{t(`set.deleg.${d.reason}`, { defaultValue: d.reason })}</Badge>
            <span className="text-xs text-muted">
              {fmtDate(d.start_date)} – {fmtDate(d.end_date)} · {t("set.deleg.tasksN", { n: d.task_count })}
            </span>
            {d.ended_at ? (
              <Badge tone="neutral">{fmtDate(d.ended_at)}</Badge>
            ) : (
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => end.mutate(d.id)}>
                {t("set.deleg.end")}
              </Button>
            )}
          </div>
        ))}
      </Section>
    </div>
  );
}
