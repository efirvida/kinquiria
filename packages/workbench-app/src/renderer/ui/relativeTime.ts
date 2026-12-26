import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";

/** The age of a thing in the words of a list: "now", "5 min", "3 h", "1 day", "2 days". */
export function age(ts: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 60000));
  if (minutes < 1) return t`now`;
  if (minutes < 60) return t`${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t`${hours} h`;
  return plural(Math.floor(hours / 24), { one: "# day", other: "# days" });
}

/** How long ago a time was, as the app says it: "just now", "5 min ago", "3 h ago", "2 days ago". */
export function relativeTime(ts: string): string {
  if (Date.now() - Date.parse(ts) < 60000) return t`just now`;
  const time = age(ts);
  return t`${time} ago`;
}

/** The day of a thing in a few letters: "Dec 21"; with the year when it is another one. */
export function shortDay(at: Date, now = new Date()): string {
  return at.toLocaleDateString(i18n.locale === "es" ? "es" : "en-US", {
    day: "numeric",
    month: "short",
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}
