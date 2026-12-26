/** The pure part of the list of notes on a source (reader.html, Notes): what is on one passage, and what needs a person. */
import type { Placement } from "@kinquiria/library/annotations";
import type { Annotation, DetectedObject } from "./types";

/** One passage: its note or highlight, and what the agent noted on the same words. */
export interface Passage {
  readonly item: Annotation;
  readonly also?: Annotation;
}

export const quoteIn = (item: Annotation): string | undefined =>
  item.anchor.selectors.find((s) => s.type === "TextQuoteSelector" && "exact" in s)?.exact;
/** A note with no place on a page is about the source as a whole. */
export const isWhole = (item: Annotation): boolean =>
  item.anchor.rects.length === 0 && quoteIn(item) === undefined;

/** It is on a box of the page, a figure or a table, and not on words. */
export const isRegion = (item: Annotation): boolean =>
  !isWhole(item) && quoteIn(item) === undefined;

const samePlace = (a: Annotation, b: Annotation): boolean => {
  if (isWhole(a) || isWhole(b) || a.anchor.page !== b.anchor.page) return false;
  const quote = quoteIn(a);
  if (quote !== undefined) return quote === quoteIn(b);
  return quoteIn(b) === undefined && String(a.anchor.rects[0]) === String(b.anchor.rects[0]);
};

const URGENCY = { unresolved: 0, "needs-review": 1, moved: 2, anchored: 3 } as const;

/**
 * The passages in the order the list draws them: first those whose place is lost or in doubt because the file was
 * replaced, then the whole source, then the pages in order. What the agent noted on a passage of the person's goes with it.
 */
export function passagesOf(
  items: readonly Annotation[],
  placements: ReadonlyMap<string, Placement>,
): readonly Passage[] {
  const joined = new Set<string>();
  const passages = items
    .filter((item) => item.author === "person")
    .map((item): Passage => {
      const also = items.find(
        (other) =>
          other.author === "agent" &&
          other.text.trim() !== "" &&
          !joined.has(other.id) &&
          samePlace(item, other),
      );
      if (also === undefined) return { item };
      joined.add(also.id);
      return { item, also };
    });
  const alone = items
    .filter((item) => item.author === "agent" && !joined.has(item.id))
    .map((item): Passage => ({ item }));
  const urgency = ({ item }: Passage) => URGENCY[placements.get(item.id)?.state ?? "anchored"];
  const top = ({ item }: Passage) => item.anchor.rects[0]?.[1] ?? 0;
  return [...passages, ...alone].sort(
    (a, b) =>
      urgency(a) - urgency(b) ||
      Number(isWhole(b.item)) - Number(isWhole(a.item)) ||
      a.item.anchor.page - b.item.anchor.page ||
      top(a) - top(b),
  );
}

/** What is on each page. */
export function byPage<T>(items: Iterable<T>, pageOf: (item: T) => number): Map<number, T[]> {
  const pages = new Map<number, T[]>();
  for (const item of items) {
    const held = pages.get(pageOf(item));
    if (held === undefined) pages.set(pageOf(item), [item]);
    else held.push(item);
  }
  return pages;
}

/** How many notes of a replaced file are lost, in doubt or somewhere else. */
export function placesCount(placements: ReadonlyMap<string, Placement>) {
  const states = [...placements.values()].map(({ state }) => state);
  const count = (wanted: Placement["state"]) => states.filter((state) => state === wanted).length;
  return {
    lost: count("unresolved"),
    review: count("needs-review"),
    moved: count("moved"),
  };
}

/** The figures and the tables of the PDF, by page: the groups at the end of its outline. */
export function objectGroups(objects: Iterable<readonly DetectedObject[]>) {
  const all = [...objects].flat().sort((a, b) => a.page - b.page || a.y - b.y);
  return {
    figures: all.filter(({ kind }) => kind === "figure" || kind === "image"),
    tables: all.filter(({ kind }) => kind === "table"),
  };
}
