import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Button, EmptyState, Field, InlineError, PageHeader, Section, useToast } from "@/components/ui";
import { LANG_LABELS, LANGS } from "@/i18n";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useAuth, useUsers } from "@/lib/auth";
import { addDays, fmtDateTime, fmtSize, todayIso, weekStart } from "@/lib/format";
import type { UserMini } from "@/lib/types";

const TYPES = ["division", "weekly", "employee", "completed", "overdue", "upcoming", "documents", "approvals"] as const;
const EMPLOYEE_TYPES = ["employee", "completed", "overdue", "upcoming", "weekly"];
const FORMATS = [
  { v: "pdf", label: "PDF", icon: FileText },
  { v: "xlsx", label: "Excel", icon: FileSpreadsheet },
  { v: "docx", label: "Word", icon: FileText },
  { v: "csv", label: "CSV", icon: FileSpreadsheet },
];

function presetRange(p: string): [string, string] {
  const today = todayIso();
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (p) {
    case "week":
      return [weekStart(today), addDays(weekStart(today), 6)];
    case "lastWeek":
      return [addDays(weekStart(today), -7), addDays(weekStart(today), -1)];
    case "lastMonth": {
      const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      return [first, addDays(`${y}-${pad(m)}-01`, -1)];
    }
    case "quarter": {
      const qm = Math.floor((m - 1) / 3) * 3 + 1;
      return [`${y}-${pad(qm)}-01`, today];
    }
    case "year":
      return [`${y}-01-01`, today];
    default:
      return [`${y}-${pad(m)}-01`, today];
  }
}

export default function Reports() {
  const { t, i18n } = useTranslation();
  const { isDirector, me } = useAuth();
  const users = useUsers();
  const qc = useQueryClient();
  const toast = useToast();
  const [sp] = useSearchParams();
  const initialType = (sp.get("type") as (typeof TYPES)[number]) || (isDirector ? "division" : "employee");
  const [type, setType] = useState<string>(initialType);
  const [preset, setPreset] = useState(sp.get("start") ? "custom" : initialType === "weekly" ? "week" : "month");
  const [range, setRange] = useState<[string, string]>(sp.get("start") ? [sp.get("start")!, sp.get("end") ?? todayIso()] : presetRange(initialType === "weekly" ? "week" : "month"));
  const [format, setFormat] = useState("pdf");
  const [employee, setEmployee] = useState<string>(isDirector ? "" : String(me.id));
  const [language, setLanguage] = useState(i18n.language);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  const history = useQuery({
    queryKey: ["reports"],
    queryFn: () => api.get<{ id: number; report_type: string; format: string; file_name: string; size: number; created_at: string; created_by: UserMini; params: { start: string; end: string } }[]>("reports/"),
  });
  const gen = useMutation({
    mutationFn: () => api.post<{ id: number; file_name: string }>("reports/", { report_type: type, format, start: range[0], end: range[1], user: employee || undefined, language, notes }),
    onSuccess: async (r) => {
      setError("");
      qc.invalidateQueries({ queryKey: ["reports"] });
      toast(t("rep.ready"));
      await downloadFile(`reports/${r.id}/download/`, r.file_name).catch(() => undefined);
    },
    onError: (e) => setError(errorMessage(e, t("state.actionFailed"))),
  });
  const types = isDirector ? TYPES : TYPES.filter((x) => EMPLOYEE_TYPES.includes(x));

  return (
    <div>
      <PageHeader title={t("rep.title")} subtitle={!isDirector ? t("rep.employeeOnly") : undefined} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Section title={t("rep.generate")} bodyClass="p-4 space-y-4">
          <div>
            <span className="label">{t("rep.type")}</span>
            <div className="grid gap-2 sm:grid-cols-2">
              {types.map((x) => (
                <label key={x} className={`flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm ${type === x ? "border-accent bg-accent/5" : "border-line hover:bg-subtle"}`}>
                  <input type="radio" name="rtype" checked={type === x} onChange={() => setType(x)} />
                  {t(`rep.t.${x}`)}
                </label>
              ))}
            </div>
          </div>
          <div>
            <span className="label">{t("rep.period")}</span>
            <div className="mb-2 flex flex-wrap gap-1">
              {["week", "lastWeek", "month", "lastMonth", "quarter", "year", "custom"].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setPreset(p);
                    if (p !== "custom") setRange(presetRange(p));
                  }}
                  className={`h-7 rounded-full border px-2.5 text-xs ${preset === p ? "border-accent bg-accent/10 font-medium text-accent" : "border-line text-muted hover:text-fg"}`}
                >
                  {t(`rep.p.${p}`)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input type="date" className="input w-40" value={range[0]} onChange={(e) => { setPreset("custom"); setRange([e.target.value, range[1]]); }} aria-label={t("common.from")} />
              <input type="date" className="input w-40" value={range[1]} onChange={(e) => { setPreset("custom"); setRange([range[0], e.target.value]); }} aria-label={t("common.to")} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {isDirector && (
              <Field label={t("rep.employee")} hint={type === "employee" ? undefined : t("common.optional")}>
                <select className="input" value={employee} onChange={(e) => setEmployee(e.target.value)}>
                  <option value="">{t("cal.allEmployees")}</option>
                  {(users.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={t("rep.language")}>
              <select className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGS.map((l) => (
                  <option key={l} value={l}>
                    {LANG_LABELS[l]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div>
            <span className="label">{t("rep.format")}</span>
            <div className="flex flex-wrap gap-2">
              {FORMATS.map((f) => (
                <label key={f.v} className={`flex cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 text-sm ${format === f.v ? "border-accent bg-accent/5" : "border-line hover:bg-subtle"}`}>
                  <input type="radio" name="fmt" className="sr-only" checked={format === f.v} onChange={() => setFormat(f.v)} />
                  <f.icon className="h-4 w-4 text-muted" />
                  {f.label}
                </label>
              ))}
            </div>
          </div>
          {isDirector && (type === "division" || type === "weekly") && (
            <Field label={t("rep.notes")}>
              <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          )}
          <InlineError>{error}</InlineError>
          <Button variant="primary" loading={gen.isPending} icon={<Download className="h-4 w-4" />} onClick={() => gen.mutate()}>
            {t("rep.generate")}
          </Button>
        </Section>

        <Section title={t("rep.history")}>
          {history.data?.length === 0 && <EmptyState title={t("rep.empty")} />}
          {(history.data ?? []).map((r) => (
            <div key={r.id} className="flex items-center gap-2 border-b border-line px-3 py-2 text-sm last:border-b-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{t(`rep.t.${r.report_type}`)}</span>
                <span className="block truncate text-2xs text-muted">
                  {r.params.start} — {r.params.end} · {r.format.toUpperCase()} · {fmtSize(r.size)} · {r.created_by.full_name} · {fmtDateTime(r.created_at)}
                </span>
              </span>
              <button type="button" className="rounded p-1 text-muted hover:bg-subtle hover:text-fg" aria-label={t("common.download")} onClick={() => downloadFile(`reports/${r.id}/download/`, r.file_name)}>
                <Download className="h-4 w-4" />
              </button>
            </div>
          ))}
        </Section>
      </div>
    </div>
  );
}
