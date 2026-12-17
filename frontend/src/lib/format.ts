/** Date helpers. The API stores UTC; everything is displayed in the division time zone (Asia/Tashkent). */
import i18n from "@/i18n";

export const TZ = "Asia/Tashkent";

const LOCALES: Record<string, string> = { uz: "uz-Latn-UZ", ru: "ru-RU", en: "en-GB" };
const locale = () => LOCALES[i18n.language] ?? "en-GB";

const MONTHS_UZ = ["yan", "fev", "mar", "apr", "may", "iyun", "iyul", "avg", "sen", "okt", "noy", "dek"];
const MONTHS_UZ_FULL = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
const DAYS_UZ = ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"];
const DAYS_UZ_FULL = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];

/** Calendar parts of an instant in the division time zone. */
export function tzParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  return {
    y: +p.year,
    m: +p.month,
    d: +p.day,
    hh: p.hour,
    mm: p.minute,
    wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

/** YYYY-MM-DD for an instant, in the division time zone. */
export function isoDay(d: Date | string): string {
  const x = tzParts(typeof d === "string" ? new Date(d) : d);
  return `${x.y}-${String(x.m).padStart(2, "0")}-${String(x.d).padStart(2, "0")}`;
}

export function todayIso() {
  return isoDay(new Date());
}

/** Parse YYYY-MM-DD as a plain calendar date (UTC midnight, used only for day arithmetic). */
export function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(s: string, n: number): string {
  const d = parseDay(s);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dayDiff(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
}

export function weekStart(s: string): string {
  const wd = parseDay(s).getUTCDay(); // 0 = Sunday
  return addDays(s, -((wd + 6) % 7));
}

export function fmtDate(value: string | null | undefined, opts: { year?: boolean; weekday?: boolean } = {}): string {
  if (!value) return "—";
  const day = value.length === 10 ? value : isoDay(value);
  const [y, m, d] = day.split("-").map(Number);
  const showYear = opts.year ?? y !== new Date().getFullYear();
  if (i18n.language === "uz") {
    const wd = opts.weekday ? DAYS_UZ[parseDay(day).getUTCDay()] + ", " : "";
    return `${wd}${d} ${MONTHS_UZ[m - 1]}${showYear ? " " + y : ""}`;
  }
  return new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "short",
    year: showYear ? "numeric" : undefined,
    weekday: opts.weekday ? "short" : undefined,
    timeZone: "UTC",
  }).format(parseDay(day));
}

export function fmtTime(value: string | null | undefined): string {
  if (!value) return "";
  const p = tzParts(new Date(value));
  return `${p.hh}:${p.mm}`;
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return `${fmtDate(value)}, ${fmtTime(value)}`;
}

export function monthTitle(y: number, m: number): string {
  if (i18n.language === "uz") return `${MONTHS_UZ_FULL[m - 1]} ${y}`;
  const s = new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function weekdayShort(idx: number /* 0=Mon */): string {
  const jsIdx = (idx + 1) % 7;
  if (i18n.language === "uz") return DAYS_UZ[jsIdx];
  return new Intl.DateTimeFormat(locale(), { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + idx)));
}

export function weekdayLong(day: string): string {
  const js = parseDay(day).getUTCDay();
  if (i18n.language === "uz") return DAYS_UZ_FULL[js];
  return new Intl.DateTimeFormat(locale(), { weekday: "long", timeZone: "UTC" }).format(parseDay(day));
}

export function relTime(value: string): string {
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  if (i18n.language === "uz") {
    // Browsers often lack Uzbek relative-time data, so phrase it ourselves.
    if (diff < 60) return "hozirgina";
    if (diff < 3600) return `${Math.round(diff / 60)} daqiqa oldin`;
    if (diff < 86400) return `${Math.round(diff / 3600)} soat oldin`;
    const days = dayDiff(isoDay(value), todayIso());
    if (days === 1) return "kecha";
    if (days < 7) return `${days} kun oldin`;
    return fmtDate(value);
  }
  const rtf = new Intl.RelativeTimeFormat(i18n.language === "uz" ? "uz" : locale(), { numeric: "auto" });
  if (Math.abs(diff) < 60) return rtf.format(-Math.round(diff), "second");
  if (Math.abs(diff) < 3600) return rtf.format(-Math.round(diff / 60), "minute");
  if (Math.abs(diff) < 86400) return rtf.format(-Math.round(diff / 3600), "hour");
  if (Math.abs(diff) < 86400 * 7) return rtf.format(-Math.round(diff / 86400), "day");
  return fmtDate(value);
}

export type DueTone = "danger" | "warning" | "muted" | "success" | "normal";

/** Human deadline label and its tone. Overdue is computed by the server (`is_overdue`); we only phrase it. */
export function dueInfo(t: {
  due_at: string | null;
  status: string;
  completed_at?: string | null;
  is_overdue?: boolean;
  task_type?: string;
}): { text: string; tone: DueTone } {
  const tr = i18n.t.bind(i18n);
  if (t.task_type === "permanent" && !t.due_at) return { text: tr("due.ongoing"), tone: "muted" };
  if (!t.due_at) return { text: tr("due.none"), tone: "muted" };
  if (t.status === "completed" && t.completed_at) {
    const late = new Date(t.completed_at) > new Date(t.due_at);
    return { text: tr(late ? "due.late" : "due.onTime"), tone: late ? "warning" : "success" };
  }
  if (t.status === "cancelled") return { text: fmtDate(t.due_at), tone: "muted" };
  const days = dayDiff(todayIso(), isoDay(t.due_at));
  if (t.is_overdue) {
    if (days === 0) {
      const h = Math.max(1, Math.round((Date.now() - new Date(t.due_at).getTime()) / 3600000));
      return { text: tr("due.overdueHours", { n: h }), tone: "danger" };
    }
    return { text: tr("due.overdueDays", { n: Math.abs(days) }), tone: "danger" };
  }
  if (days === 0) return { text: `${tr("due.today")}, ${fmtTime(t.due_at)}`, tone: "warning" };
  if (days === 1) return { text: tr("due.tomorrow"), tone: "warning" };
  if (days <= 7) return { text: tr("due.inDays", { n: days }), tone: "normal" };
  return { text: fmtDate(t.due_at), tone: "normal" };
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Convert an ISO instant to the value of <input type="datetime-local"> in the division time zone. */
export function toLocalInput(value: string | null | undefined): string {
  if (!value) return "";
  const p = tzParts(new Date(value));
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}T${p.hh}:${p.mm}`;
}

/** Interpret a datetime-local value as Asia/Tashkent (UTC+5, no DST) and return ISO with offset. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  return `${value}:00+05:00`;
}

export function greetingKey(): string {
  const h = +tzParts(new Date()).hh;
  return h < 12 ? "dash.morning" : h < 18 ? "dash.afternoon" : "dash.evening";
}
