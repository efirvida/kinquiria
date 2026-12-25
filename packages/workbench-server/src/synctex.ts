/**
 * SyncTeX: where a line of the source is on the pages of the PDF, and which line a place of a page comes from
 * (ADR-0013 decision 5). The compiler writes the file (`-synctex=1`); this reads it, with no program of TeX.
 *
 * The file lists, page by page, the boxes TeX built (`[` a vertical one, `(` a horizontal one: a line of text) and
 * inside each line the places where the source changed (`x`, `k` a kern, `g` glue, `$` math), each with the file
 * and the line of the source it comes from. A horizontal box carries the line where its paragraph ended, so the
 * line of a word is read from the places inside it, never from the box.
 *
 * Every length is returned in PDF points from the top left corner of the page, `y` growing downwards.
 */

/** One line of text of a page (a horizontal box), with the places inside it. */
interface Row {
  readonly page: number;
  readonly left: number;
  /** The baseline. */
  readonly base: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** The file and the line the box itself names: used when it has no places inside. */
  readonly tag: number;
  readonly line: number;
  readonly marks: Mark[];
}
interface Mark {
  readonly tag: number;
  readonly line: number;
  readonly x: number;
  /** A kern has a width; the other places have none. */
  readonly width: number;
}
export interface SyncTex {
  /** The files of the source, as the compiler named them, by their number. */
  readonly inputs: ReadonlyMap<number, string>;
  readonly rows: readonly Row[];
  readonly pages: number;
}
/** A rectangle of a page, in PDF points from its top left corner. */
export interface SyncRect {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Scaled points for each PDF point: 65536 × 72.27 / 72. */
const SP_PER_BP = 65781.76;
const HEAD = /^(-?\d+),(-?\d+)(?:,-?\d+)?:(-?\d+),(-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/;

/** Reads the text of a `.synctex` file (already unpacked). A line it does not know is passed over. */
export function parseSyncTex(text: string): SyncTex {
  const inputs = new Map<number, string>();
  const rows: Row[] = [];
  let unit = 1;
  let magnification = 1000;
  let xOffset = 0;
  let yOffset = 0;
  let page = 0;
  let pages = 0;
  let content = false;
  /** The open horizontal boxes: the places found belong to the innermost one. */
  const open: Row[] = [];
  const scale = () => (unit * magnification) / 1000 / SP_PER_BP;
  for (const line of text.split("\n")) {
    if (!content) {
      const [name = "", ...rest] = line.split(":");
      const value = rest.join(":");
      if (name === "Input") {
        const at = value.indexOf(":");
        if (at > 0) inputs.set(Number(value.slice(0, at)), value.slice(at + 1));
      } else if (name === "Unit") unit = Number(value) || 1;
      else if (name === "Magnification") magnification = Number(value) || 1000;
      else if (name === "X Offset") xOffset = Number(value) || 0;
      else if (name === "Y Offset") yOffset = Number(value) || 0;
      else if (name === "Content") content = true;
      continue;
    }
    const kind = line[0];
    if (kind === undefined) continue;
    if (kind === "{") {
      page = Number(line.slice(1)) || page + 1;
      pages = Math.max(pages, page);
      open.length = 0;
      continue;
    }
    if (kind === "}") {
      page = 0;
      continue;
    }
    if (kind === "I" && line.startsWith("Input:")) {
      // A file that is first read in the middle of a page is named there.
      const value = line.slice(6);
      const at = value.indexOf(":");
      if (at > 0) inputs.set(Number(value.slice(0, at)), value.slice(at + 1));
      continue;
    }
    if (kind === "P" && line.startsWith("Postamble:")) break;
    if (page === 0) continue;
    if (kind === ")") {
      open.pop();
      continue;
    }
    if (!"([hvxkg$".includes(kind) || kind === "[") continue;
    const found = HEAD.exec(line.slice(1));
    if (found === null) continue;
    const k = scale();
    const tag = Number(found[1]);
    const source = Number(found[2]);
    const x = (Number(found[3]) * unit * magnification) / 1000 / SP_PER_BP + xOffset / SP_PER_BP;
    const y = (Number(found[4]) * unit * magnification) / 1000 / SP_PER_BP + yOffset / SP_PER_BP;
    if (kind === "(" || kind === "h") {
      const row: Row = {
        page,
        left: x,
        base: y,
        width: Number(found[5] ?? 0) * k,
        height: Number(found[6] ?? 0) * k,
        depth: Number(found[7] ?? 0) * k,
        tag,
        line: source,
        marks: [],
      };
      rows.push(row);
      if (kind === "(") open.push(row);
      continue;
    }
    if (kind === "v") continue;
    open
      .at(-1)
      ?.marks.push({ tag, line: source, x, width: kind === "k" ? Number(found[5] ?? 0) * k : 0 });
  }
  return { inputs, rows, pages };
}

const clean = (path: string): string =>
  path
    .replaceAll("\\", "/")
    .split("/")
    .filter((part, index) => part !== "." && !(part === "" && index > 0))
    .join("/");

/** The number the compiler gave a file of the source: `file` is its path as the compiler saw it, or the end of it. */
export function inputOf(sync: SyncTex, file: string): number | undefined {
  const wanted = clean(file);
  let best: number | undefined;
  for (const [tag, path] of sync.inputs) {
    const named = clean(path);
    if (named === wanted) return tag;
    if (named.endsWith(`/${wanted}`)) best ??= tag;
  }
  return best;
}

/**
 * The stretches of a row, each with the line of the source it comes from. A place is written when TeX has passed
 * what a line of the source gave, so what is before a place belongs to that place: the first stretch runs from the
 * left of the row, and what is after the last place belongs to it too.
 */
function stretches(row: Row): { tag: number; line: number; from: number; to: number }[] {
  if (row.marks.length === 0)
    return [{ tag: row.tag, line: row.line, from: row.left, to: row.left + row.width }];
  const end = Math.max(row.left + row.width, row.marks.at(-1)?.x ?? 0);
  let from = row.left;
  const found: { tag: number; line: number; from: number; to: number }[] = [];
  for (const [index, place] of row.marks.entries()) {
    // The first place of a row is often written when the paragraph is broken into lines, and so carries the line
    // where the paragraph ended, which is the row's own: what is before it belongs to the place that follows.
    const next = row.marks[index + 1];
    const mark =
      index === 0 && next !== undefined && place.tag === row.tag && place.line === row.line
        ? { ...place, tag: next.tag, line: next.line }
        : place;
    const to = index === row.marks.length - 1 ? end : Math.max(mark.x + mark.width, from);
    const last = found.at(-1);
    if (last !== undefined && last.tag === mark.tag && last.line === mark.line) last.to = to;
    else found.push({ tag: mark.tag, line: mark.line, from, to });
    from = to;
  }
  return found;
}

/** The lines of a file that have something on a page, each with the rows it is in and where in each. */
function placesOf(
  sync: SyncTex,
  tag: number,
): Map<number, { row: Row; from: number; to: number }[]> {
  const byLine = new Map<number, { row: Row; from: number; to: number }[]>();
  for (const row of sync.rows) {
    // A box with no height is not seen: the indent of a paragraph, a strut.
    if (row.height + row.depth <= 0) continue;
    for (const one of stretches(row)) {
      if (one.tag !== tag || one.to <= one.from) continue;
      const list = byLine.get(one.line) ?? [];
      const last = list.at(-1);
      if (last?.row === row) list[list.length - 1] = { row, from: last.from, to: one.to };
      else list.push({ row, from: one.from, to: one.to });
      byLine.set(one.line, list);
    }
  }
  return byLine;
}

/**
 * Where a line of the source is in the PDF: one rectangle for each line of the page that holds part of it, in the
 * order of the pages. A line with nothing of its own on a page (a blank line, a command) answers with the nearest
 * line after it that has, within `reach` lines, and then with the nearest before.
 */
export function forward(
  sync: SyncTex,
  file: string,
  line: number,
  reach = 20,
): { readonly line: number; readonly rects: readonly SyncRect[] } | undefined {
  const tag = inputOf(sync, file);
  if (tag === undefined) return undefined;
  const places = placesOf(sync, tag);
  const order = [
    0,
    ...Array.from(
      { length: reach * 2 },
      (_, index) => (index % 2 === 0 ? 1 : -1) * (Math.floor(index / 2) + 1),
    ),
  ];
  for (const step of order) {
    const found = places.get(line + step);
    if (found === undefined) continue;
    const rects = found.map(({ row, from, to }) => ({
      page: row.page,
      x: from,
      y: row.base - row.height,
      width: Math.max(to - from, 1),
      height: row.height + row.depth,
    }));
    // A box inside a box says the same place twice: the one that holds the other stays.
    const holds = (a: SyncRect, b: SyncRect) =>
      a !== b &&
      a.page === b.page &&
      a.x <= b.x + 0.5 &&
      a.y <= b.y + 0.5 &&
      a.x + a.width >= b.x + b.width - 0.5 &&
      a.y + a.height >= b.y + b.height - 0.5;
    return {
      line: line + step,
      rects: rects
        .filter(
          (one, index) =>
            !rects.some((other, at) => holds(other, one) && (!holds(one, other) || at < index)),
        )
        .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x),
    };
  }
  return undefined;
}

/** The file and the line a place of a page comes from: the line of text at that height, and in it the place before `x`. */
export function inverse(
  sync: SyncTex,
  page: number,
  x: number,
  y: number,
): { readonly file: string; readonly line: number } | undefined {
  let best: { row: Row; away: number } | undefined;
  for (const row of sync.rows) {
    if (row.page !== page || row.width <= 0 || row.height + row.depth <= 0) continue;
    const top = row.base - row.height;
    const bottom = row.base + row.depth;
    const down = y < top ? top - y : y > bottom ? y - bottom : 0;
    const across =
      x < row.left ? row.left - x : x > row.left + row.width ? x - row.left - row.width : 0;
    // Height decides; among rows at the same height (a row inside a row), the one that holds `x`, then the narrower.
    const away = down * 1000 + across + row.width / 1e6;
    if (best === undefined || away < best.away) best = { row, away };
  }
  if (best === undefined) return undefined;
  const all = stretches(best.row);
  const at = all.find((one) => x <= one.to) ?? all.at(-1);
  if (at === undefined) return undefined;
  const { tag, line } = at;
  const file = sync.inputs.get(tag);
  return file === undefined ? undefined : { file: clean(file), line };
}
