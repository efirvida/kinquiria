import { i18n } from "../i18n/language.ts";

const locale = () => (i18n.locale === "es" ? "es" : "en-GB");

/** A day inside a sentence, without the year when it is the one we are in: "3 December". */
export function dateText(at: Date, now = new Date()): string {
  return at.toLocaleDateString(locale(), {
    day: "numeric",
    month: "long",
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

const two = (value: number) => String(value).padStart(2, "0");

/** A day as a table has it, that of this computer's clock: `2026-12-29`. A day, or a text that is no date, is given as it is. */
export function isoDay(ts: string): string {
  const at = new Date(ts);
  if (/^\d{4}(-\d\d){0,2}$/.test(ts) || Number.isNaN(at.getTime())) return ts;
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}
/** The same with its hour: `2026-12-29 23:12`. */
export function isoMinute(ts: string): string {
  const day = isoDay(ts);
  if (day === ts) return ts;
  const at = new Date(ts);
  return `${day} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** A day with its year: "3 December 2026". A text that is no date is given as it is. */
export const dayOf = (iso: string): string => {
  const at = new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });
};
