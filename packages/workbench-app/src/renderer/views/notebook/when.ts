import { t } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";

const dayOf = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** An hour of the clock, in the language chosen: `11:31`. */
export const clock = (at: Date): string =>
  new Intl.DateTimeFormat(i18n.locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);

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
  if (days === 1) return t`yesterday ${time}`;
  return `${day(at)}, ${time}`;
}
