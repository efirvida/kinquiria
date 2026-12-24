/**
 * The pure part of what is not text on a page: which figure, table or equation a box is on, what its caption calls it, and
 * the contents made of the headings that were read when a PDF brings no bookmarks (ADR-0056, amendment of 2026-12-24).
 */
import type { Rect } from "@kinquiria/library/annotations";
import type { DetectedObject, Heading, Pending } from "./types";

const CALLED =
  /^\s*(?:(?:supplementary|supplemental|extended data)\s+)?(?:fig(?:ure|ura|\.)?|scheme|chart|table|tabla|tableau|tabelle|tab\.?|equation|eq\.?)\s*/i;
const NUMBER = /^([A-Z]?\.?\d+(?:[.-]\d+)*[a-z]?|[IVXLC]+)(?![\p{L}\d])/u;

/** "5" of "Fig. 5. Secant stiffness", "II" of "TABLE II"; nothing when the caption has no number. */
export function numberOf(caption: string | undefined): string | undefined {
  const called = CALLED.exec(caption ?? "")?.[0];
  return called === undefined ? undefined : NUMBER.exec((caption ?? "").slice(called.length))?.[1];
}

/** "2.3" of the number of an equation, "(2.3)". */
export const equationNumber = (caption: string | undefined): string | undefined =>
  /^\(([^)]+)\)$/.exec(caption ?? "")?.[1];

/** A caption once: some files draw its words two or three times, one over the other, to make them bold. */
export function captionOnce(caption: string): string {
  const called = /^\s*\p{L}+\.?\s*[\w.-]*\d[\w-]*/u.exec(caption)?.[0].trim();
  if (called === undefined) return caption;
  const again = caption.indexOf(called, called.length);
  return again < 0 ? caption : caption.slice(0, again).trim() || caption;
}

const area = ({ width, height }: { width: number; height: number }) => width * height;

export const boxOf = ({ x, y, width, height }: DetectedObject): Rect => [x, y, width, height];

/** What was found under a box: a person moves its corners, so the two do not have to be the same. */
export function objectUnder(
  rect: readonly number[] | undefined,
  objects: readonly DetectedObject[],
): DetectedObject | undefined {
  const [x = 0, y = 0, width = 0, height = 0] = rect ?? [];
  let best: DetectedObject | undefined;
  let most = 0.5;
  for (const item of objects) {
    const wide = Math.min(x + width, item.x + item.width) - Math.max(x, item.x);
    const high = Math.min(y + height, item.y + item.height) - Math.max(y, item.y);
    if (wide <= 0 || high <= 0) continue;
    const shared = wide * high;
    const alike = shared / (area(item) + width * height - shared);
    if (alike > most) {
      most = alike;
      best = item;
    }
  }
  return best;
}

/** The smallest object that holds a point of the page. */
export const objectAt = (
  objects: readonly DetectedObject[],
  at: { readonly x: number; readonly y: number },
): DetectedObject | undefined =>
  objects
    .filter(
      (item) =>
        at.x >= item.x &&
        at.x <= item.x + item.width &&
        at.y >= item.y &&
        at.y <= item.y + item.height,
    )
    .sort((a, b) => area(a) - area(b))[0];

/** All of an object, as what a person marks. */
export const regionOf = (item: DetectedObject): Pending => ({
  page: item.page,
  rects: [boxOf(item)],
  // An equation has a number and no words of its own.
  words: item.kind === "formula" ? "" : (item.caption ?? ""),
});

export type Corner = "nw" | "ne" | "sw" | "se";
/** The least side of a box, in points: less is a slip of the hand. */
export const LEAST_SIDE = 6;

/** A box after one of its corners was taken to a point; the opposite corner stays, and it keeps inside the page. */
export function withCorner(
  rect: Rect,
  corner: Corner,
  to: { readonly x: number; readonly y: number },
  page: { readonly width: number; readonly height: number },
): Rect {
  const [x, y, width, height] = rect;
  const right = x + width;
  const foot = y + height;
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  const left = west ? Math.max(0, Math.min(to.x, right - LEAST_SIDE)) : x;
  const top = north ? Math.max(0, Math.min(to.y, foot - LEAST_SIDE)) : y;
  const newRight = west ? right : Math.min(page.width, Math.max(to.x, x + LEAST_SIDE));
  const newFoot = north ? foot : Math.min(page.height, Math.max(to.y, y + LEAST_SIDE));
  return [left, top, newRight - left, newFoot - top];
}

/** A heading in the contents: how deep it is, by its number ("4.1.3" is the third level). */
export interface HeadingRow extends Heading {
  readonly level: number;
  readonly parent: boolean;
}

export function headingRows(headings: readonly Heading[]): readonly HeadingRow[] {
  let before = -1;
  const levels = headings.map(({ text }) => {
    const number = /^(\d+(?:\.\d+)*)\.?\s/.exec(text)?.[1];
    // A level is never skipped: a tree has no row without the one over it.
    before = Math.min(before + 1, number === undefined ? 0 : number.split(".").length - 1);
    return before;
  });
  return headings.map((heading, at) => ({
    ...heading,
    level: levels[at] ?? 0,
    parent: (levels[at + 1] ?? 0) > (levels[at] ?? 0),
  }));
}
