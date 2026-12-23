import { msg, plural } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";
import type { Recent } from "./controller";

/** What a recent project held when it was last open: "214 references · 3 manuscripts"; its notebooks when it has no manuscript. */
export function holdsText(holds: Recent["holds"]): string | undefined {
  if (holds === undefined) return undefined;
  const { references, manuscripts, notebooks } = holds;
  const said = [
    i18n._(msg`${plural(references, { one: "# reference", other: "# references" })}`),
    ...(manuscripts > 0
      ? [i18n._(msg`${plural(manuscripts, { one: "# manuscript", other: "# manuscripts" })}`)]
      : notebooks > 0
        ? [i18n._(msg`${plural(notebooks, { one: "# notebook", other: "# notebooks" })}`)]
        : []),
  ];
  return said.join(" · ");
}

/** When it was last open: "Today, 09:12", "Yesterday", "Dec 21"; with the year when it is another one. */
export function openedText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const before = new Date(now);
  before.setDate(now.getDate() - 1);
  if (at.toDateString() === now.toDateString()) {
    const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
    return i18n._(msg`Today, ${time}`);
  }
  if (at.toDateString() === before.toDateString()) return i18n._(msg`Yesterday`);
  return at.toLocaleDateString(i18n.locale === "es" ? "es" : "en-US", {
    day: "numeric",
    month: "short",
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}
