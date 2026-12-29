import { t } from "@lingui/core/macro";
import { useEffect, useState } from "react";
import { i18n } from "../i18n/language";

const dayOf = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** An hour of the clock, in the language chosen: `11:31`; "" for what is not a time. */
export function clock(ts: string | Date): string {
  const at = new Date(ts);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat(i18n.locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

/** A day, in the language chosen: `Oct 21, 2026`. */
export const day = (at: Date): string =>
  new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(at);

/** When something happened, as the mockup says it: `today 11:31`, `yesterday 17:20`, `12 Dec 2026, 09:40`. */
export function when(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const time = clock(at);
  const days = Math.round((dayOf(now) - dayOf(at)) / 86_400_000);
  if (days === 0) return t`today ${time}`;
  if (days === -1) return t`tomorrow ${time}`;
  if (days === 1) return t`yesterday ${time}`;
  return `${day(at)}, ${time}`;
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

/** Milliseconds since `ts`, counted again every second while `live`. */
export function useElapsed(ts: string | number | undefined, live: boolean): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  if (ts === undefined || !live) return undefined;
  const from = new Date(ts).getTime();
  return Number.isNaN(from) ? undefined : now - from;
}

/** "0:41" since then, while it runs; "" when that is not known. */
export function useElapsedWords(since: number | undefined, live: boolean): string {
  const elapsed = useElapsed(since, live);
  return elapsed === undefined ? "" : duration(elapsed);
}
