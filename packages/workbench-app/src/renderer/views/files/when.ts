import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";

/** When a file changed, as the Details say it: "today, 09:38", "yesterday, 17:20", else the date and the time. */
export function changedAt(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  const before = new Date(now);
  before.setDate(now.getDate() - 1);
  if (at.toDateString() === now.toDateString()) return i18n._(msg`today, ${{ time }}`);
  if (at.toDateString() === before.toDateString()) return i18n._(msg`yesterday, ${{ time }}`);
  const locale = i18n.locale === "es" ? "es" : "en-GB";
  const date = at.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
  return `${date}, ${time}`;
}
