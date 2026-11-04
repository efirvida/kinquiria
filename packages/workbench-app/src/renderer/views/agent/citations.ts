import type { Citation, GroundedSummary } from "./types";

/** "1 source", "2 sources". */
export const counted = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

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

/** The label split as the cited list draws it: the source, then where in it ("p. 7 · §4.1"). */
export function splitLabel(label: string): { title: string; where: string } {
  const [title = label, ...rest] = label.split(" · ");
  return { title, where: rest.join(" · ") };
}

/** The chip's words: "2 libraries, notes". */
export function scopeWords(grounded: GroundedSummary): string {
  const libraries = grounded.items.filter((item) => item.kind === "library" && item.selected);
  const notes = grounded.items.some((item) => item.kind === "notes" && item.selected);
  const parts = [
    ...(libraries.length === 0 ? [] : [counted(libraries.length, "library", "libraries")]),
    ...(notes ? ["notes"] : []),
  ];
  return parts.join(", ");
}

/** The distinct sources of a list of citations ("3 sources"). */
export function distinctSources(citations: readonly Citation[]): number {
  return new Set(citations.map((c) => c.qualifiedRef ?? c.notePath ?? c.label)).size;
}

/** The weekday and time of "Started Wed 09:14". */
export function startedAt(createdAt: string): string {
  const then = new Date(createdAt);
  if (Number.isNaN(then.getTime())) return "";
  const day = then.toLocaleDateString("en-US", { weekday: "short" });
  const time = then.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${day} ${time}`;
}
