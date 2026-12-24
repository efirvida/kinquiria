import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";

/** "hh:mm" of a time. */
export function clock(ts: string | Date): string {
  const then = new Date(ts);
  if (Number.isNaN(then.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(then.getHours())}:${pad(then.getMinutes())}`;
}

/** The time of a row of the side panel: "now", "5 min", "10:31" today, "Wed" this week, then the day. */
export function sessionWhen(createdAt: string, now: Date = new Date()): string {
  const then = new Date(createdAt);
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return t`now`;
  if (minutes < 60) return t`${minutes} min`;
  if (then.toDateString() === now.toDateString()) return clock(then);
  return then.toLocaleDateString(
    i18n.locale,
    minutes < 6 * 24 * 60 ? { weekday: "short" } : { day: "numeric", month: "short" },
  );
}

/** "1:52": a duration as a row of work draws it. */
export function duration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
