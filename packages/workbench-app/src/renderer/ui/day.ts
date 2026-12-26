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

/** A day with its year: "3 December 2026". A text that is no date is given as it is. */
export const dayOf = (iso: string): string => {
  const at = new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });
};
