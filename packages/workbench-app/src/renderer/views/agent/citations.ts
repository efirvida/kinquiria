import { plural, t } from "@lingui/core/macro";
import type { GroundedSummary } from "./types";

/**
 * The citation as plain text inside a note's words (ADR-0029 amendment 2): "Okonkwo et al. 2019 · p. 7 · §4.1" is
 * written "Okonkwo et al. 2019, p. 7". The section stays in the card; a page is what a person writes after an author.
 */
export function plainCitation(label: string): string {
  const parts = label.split(" · ");
  const first = parts[0] ?? label;
  if (/^(?:Your|Agent-written) note$/.test(first)) return parts.join(": ");
  const page = parts.find((part, at) => at > 0 && /^p\. /.test(part));
  return page === undefined ? first : `${first}, ${page}`;
}

/** The label split as the cited list draws it: the source, then where in it ("page 7 · §4.1"). */
export function splitLabel(label: string): { title: string; where: string } {
  const [title = label, ...rest] = label.split(" · ");
  return {
    title,
    where: rest
      .map((part) => {
        const page = /^p\. (.+)$/.exec(part)?.[1];
        return page === undefined ? part : t`page ${page}`;
      })
      .join(" · "),
  };
}

/** "Okonkwo et al. 2019 · page 7 · §4.1": the whole label in the words of the page. */
export function readLabel(label: string): string {
  const { title, where } = splitLabel(label);
  return where === "" ? title : `${title} · ${where}`;
}

/** What a grounded session answers from: "2 libraries and your notes". */
export function scopeWords(grounded: GroundedSummary): string {
  const count = grounded.items.filter((item) => item.kind === "library" && item.selected).length;
  const libraries = plural(count, { one: "# library", other: "# libraries" });
  if (!grounded.items.some((item) => item.kind === "notes" && item.selected)) return libraries;
  return count === 0 ? t`your notes` : t`${libraries} and your notes`;
}
