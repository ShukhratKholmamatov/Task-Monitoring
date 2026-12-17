import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { fmtDateTime, relTime } from "@/lib/format";
import type { ActivityEvent } from "@/lib/types";
import { Avatar } from "./ui";

export function verbText(t: (k: string, o?: Record<string, unknown>) => string, e: ActivityEvent) {
  const d = e.data ?? {};
  const params = { ...d, user: d.user ?? d.name ?? "", title: d.title ?? d.code ?? "", text: d.text ?? "", version: d.version ?? "", progress: d.progress ?? "" };
  if (e.verb === "status_changed" && typeof d.to === "string") return `${t("task.status")}: ${t(`status.${d.to}`)}`;
  const key = `verb.${e.verb}`;
  const out = t(key, params);
  return out === key ? t("verb.unknown") : out;
}

/** Readable activity timeline. Events are append-only on the server. */
export function ActivityList({ events, showTarget }: { events: ActivityEvent[]; showTarget?: boolean }) {
  const { t } = useTranslation();
  if (!events.length) return <p className="px-3 py-4 text-sm text-muted">{t("state.empty")}</p>;
  return (
    <ol className="relative">
      {events.map((e) => (
        <li key={e.id} className="flex gap-2.5 px-3 py-2">
          <Avatar user={e.actor} size={20} className="mt-0.5" />
          <div className="min-w-0 flex-1 text-sm leading-5">
            <span className="font-medium">{e.actor?.full_name ?? "TRACKING"}</span> <span className="text-fg/80">{verbText(t, e)}</span>
            {showTarget && e.task && (
              <Link to={`/tasks/${e.task.code}`} className="block truncate text-xs text-accent hover:underline">
                {e.task.code} · {e.task.title}
              </Link>
            )}
            {showTarget && !e.task && e.document && (
              <Link to={`/documents/${e.document.code}`} className="block truncate text-xs text-accent hover:underline">
                {e.document.code} · {e.document.title}
              </Link>
            )}
            <time className="block text-2xs text-muted" title={fmtDateTime(e.created_at)} dateTime={e.created_at}>
              {relTime(e.created_at)}
            </time>
          </div>
        </li>
      ))}
    </ol>
  );
}
