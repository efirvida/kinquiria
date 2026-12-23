// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { changedAt } from "../files/when.ts";

/** When a note was written, as its card and its details say it: "today, 10:58", "14 Oct · 11:08", "14 Oct 2025". */
export function noteWhen(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if ([now, yesterday].some((day) => day.toDateString() === at.toDateString()))
    return changedAt(iso, now);
  const locale = i18n.locale === "es" ? "es" : "en-GB";
  const thisYear = at.getFullYear() === now.getFullYear();
  const day = at.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    ...(thisYear ? {} : { year: "numeric" }),
  });
  if (!thisYear) return day;
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  return `${day} · ${time}`;
}
