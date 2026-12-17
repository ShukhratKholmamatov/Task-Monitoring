import i18n from "@/i18n";
import type { Notification } from "@/lib/types";

/** In-app notifications are stored as (kind, params) and rendered in the viewer's language. */
export function notificationText(n: Notification): string {
  const key = `notif.${n.kind}`;
  const params = { title: n.params.title ?? n.params.code ?? "", name: n.params.name ?? "", doc: n.params.doc ?? "", ...n.params };
  if (!params.title && n.kind !== "plan_approved" && n.kind !== "plan_changes" && n.kind !== "plan_submitted" && n.kind !== "delegated") {
    return i18n.t("notif.restricted");
  }
  return i18n.exists(key) ? i18n.t(key, params) : i18n.t("notif.generic");
}
