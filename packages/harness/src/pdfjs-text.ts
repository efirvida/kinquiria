/**
 * The PDF text extractor that needs no binary: `pdfjs-dist` in Node (ADR-0032 decision 6). pdf.js reports text items, not structure, so everything here is a heuristic
 * on top of them: lines by baseline, columns where the page is empty (`pdf-columns.ts`), paragraphs by
 * line spacing, headings by font size against the document's body size and by short numbered lines.
 *
 * Every block carries the page it lies on and its `BlockRegion` (PDF points, origin at the top-left of
 * the page's CropBox as displayed, ADR-0032). Tables, figures and formulas
 * are not detected: their text comes out as paragraphs. A table set sideways is read after the rest of its page; other
 * rotated text (a margin stamp) is left out. Limits are those of `pdf.ts`; a PDF over them, a corrupt one or a scan gives a `reason`.
 */

import { joinLines, wordsPrinted } from "@kinquiria/formats";
import { type BlockRegion, raised, type TextBlock, type TextExtractor } from "@kinquiria/library";
import { PDF_LIMITS } from "./pdf.js";
import { columnsOf } from "./pdf-columns.js";
import { itemReader, loadPdfjs, multiply, type PdfjsItem, turnedViews } from "./pdfjs.js";

/**
 * Version 5 reads the signs that the PDF gives no name (a minus among them), which the versions before left out as control
 * characters, and the tables set sideways, which they left out whole.
 * Version 4 writes what is raised after its number or letter as an exponent ("10^−12", "m^0.648"), where the versions
 * before ran them together ("10−12", "m0.648"). Version 3 finds the columns of a page that has something across them, where the versions before mixed the lines of two
 * columns, and joins a paragraph that a column, a page or a figure cuts. Version 2 gives the signs that the page shows (version 1, those that the PDF names) and does not join a word that a line
 * breaks unless the document has it whole (version 1 always did, and wrote "wellknown").
 */
export const PDFJS_EXTRACTOR_ID = "pdfjs-text@5";
const FOURTH_ID = "pdfjs-text@4";
const THIRD_ID = "pdfjs-text@3";
const SECOND_ID = "pdfjs-text@2";
const FIRST_ID = "pdfjs-text@1";

const SEPARATOR = "\n\n";
const CAPTION = /^(fig(ure)?\.?|table)\s*[A-Z]?\.?\d+/i;
const NUMBERED = /^\d{1,2}(\.\d{1,2})*\.?\s+\p{Lu}/u;
/** An appendix and its parts: "A Details", "B.2 Prompts". */
const LETTERED = /^[A-Z](\.\d{1,2})*\.?\s+\p{Lu}/u;
/** The parts that a paper names in the same words as any other, often in the size and font of its text. */
const PARTS = new Set(
  "abstract introduction relatedwork methods methodology materialsandmethods results experiments discussion resultsanddiscussion limitations conclusion conclusions conclusionandfuturework futurework acknowledgements acknowledgments acknowledgement acknowledgment funding dataavailability authorcontributions references bibliography bibliographicalreferences literaturecited appendix appendices supplementarymaterial".split(
    " ",
  ),
);
/** Without its number and its spaces: small capitals leave one after the first letter. */
const isPart = (text: string): boolean =>
  text.length < 60 &&
  /^(\d[\d.]*|[IVX]+\.)?\s*\p{Lu}/u.test(text) &&
  !text.endsWith(".") &&
  PARTS.has(
    text
      .replace(/^(\d[\d.]*|[IVX]+\.)\s/, "")
      .replace(/[\s:]+/g, "")
      .toLowerCase(),
  );
/** A heading says something: "1 CE B" is a piece of an equation. */
const hasWord = (text: string): boolean => /\p{L}{3,}/u.test(text);
/** The font size that makes a line a heading when it is this many times the body size. */
const HEADING_RATIO = 1.15;

/** An upright run of text with its box in the displayed page: x from the left, `baseline` from the bottom. */
export interface Run {
  readonly font: string;
  readonly str: string;
  readonly x: number;
  readonly baseline: number;
  readonly width: number;
  readonly size: number;
  /** How sure the program that recognised it was, from 0 to 1; text that the PDF has does not say. */
  readonly confidence?: number;
  group?: string;
}

interface Line {
  readonly firstFont: string;
  readonly lastFont: string;
  readonly group: string;
  readonly text: string;
  readonly x: number;
  readonly x1: number;
  readonly baseline: number;
  readonly size: number;
  readonly chars: number;
  readonly runs: readonly Run[];
  headingLine?: boolean;
}

export interface TextPage {
  readonly page: number;
  readonly width: number;
  readonly height: number;
  readonly lines: Line[];
  /** The lines are those of a view of the page turned so much clockwise, and so are the sizes. */
  readonly turned?: 90 | 270;
}

/** Where a region of a turned view is on the page as it is shown. */
function unturned(region: BlockRegion, page: TextPage): BlockRegion {
  if (page.turned === undefined) return region;
  const { x, y, width, height } = region;
  return {
    ...region,
    x: page.turned === 90 ? y : page.height - y - height,
    y: page.turned === 90 ? page.width - x - width : x,
    width: height,
    height: width,
  };
}

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** Items of one page as upright runs in the displayed page (CropBox origin, rotation applied). */
function runsOf(
  items: readonly PdfjsItem[],
  viewport: { readonly transform: readonly number[]; readonly height: number },
): Run[] {
  const runs: Run[] = [];
  for (const item of items) {
    if (!item.str?.trim() || !item.transform) continue;
    const [a = 0, b = 0, , d = 0, e = 0, f = 0] = multiply(viewport.transform, item.transform);
    // Rotated or mirrored text (a stamp in the margin) does not belong to the reading order.
    if (a <= 0 || Math.abs(b) > 0.02 * Math.abs(a)) continue;
    runs.push({
      font: item.fontName ?? "",
      str: item.str,
      x: e,
      baseline: viewport.height - f,
      width: Math.abs(item.width ?? 0),
      size: Math.abs(d),
    });
  }
  return runs;
}

/** Before version 3: a gutter between two columns, if the narrow runs leave a clear vertical gap near the middle of the page. */
function gutter(runs: readonly Run[], pageWidth: number): number | null {
  const narrow = runs.filter((run) => run.width < 0.5 * pageWidth);
  const cover = new Uint16Array(Math.ceil(pageWidth) + 1);
  // A few centred runs (page number, label) may cross the gutter.
  const tolerance = Math.max(1, Math.floor(0.01 * narrow.length));
  for (const run of narrow) {
    const from = Math.max(0, Math.floor(run.x));
    const to = Math.min(cover.length - 1, Math.ceil(run.x + run.width));
    for (let x = from; x <= to; x++) cover[x] = (cover[x] ?? 0) + 1;
  }
  let best: { len: number; at: number } | undefined;
  let start: number | undefined;
  const last = Math.ceil(0.7 * pageWidth);
  for (let x = Math.floor(0.3 * pageWidth); x <= last; x++) {
    const covered = (cover[x] ?? 0) > tolerance;
    if (!covered && start === undefined) start = x;
    if ((covered || x === last) && start !== undefined) {
      if (x - start >= 10 && (best === undefined || x - start > best.len))
        best = { len: x - start, at: (start + x) / 2 };
      start = undefined;
    }
  }
  if (best === undefined) return null;
  const chars = (side: readonly Run[]) => side.reduce((n, run) => n + run.str.length, 0);
  const left = narrow.filter((run) => run.x + run.width / 2 < best.at);
  const right = narrow.filter((run) => run.x + run.width / 2 >= best.at);
  const [leftChars, rightChars] = [chars(left), chars(right)];
  return Math.min(left.length, right.length) >= 3 &&
    Math.min(leftChars, rightChars) >= 0.05 * (leftChars + rightChars)
    ? best.at
    : null;
}

/**
 * Reading order: a group per run, `"band:column"`. Runs that cross the gutter are spanning lines; the
 * runs between two spanning lines form a band, read left column then right. Bands go down the page.
 */
function order(runs: readonly Run[], gutterAt: number | null): void {
  if (gutterAt === null) {
    for (const run of runs) run.group = "0:0";
    return;
  }
  const crosses = (run: Run) => run.x < gutterAt - 2 && run.x + run.width > gutterAt + 2;
  const spanning = runs.filter(crosses).map((run) => run.baseline);
  for (const run of runs) {
    const above = spanning.filter((y) => y > run.baseline + 1).length;
    run.group = crosses(run)
      ? `${above * 2 + 1}:0`
      : `${above * 2}:${run.x + run.width / 2 < gutterAt ? 0 : 1}`;
  }
}

/** Of the size that most of the line has. */
const mainSize = (runs: readonly Run[]): number => {
  const chars = new Map<number, number>();
  for (const { size, str } of runs) chars.set(size, (chars.get(size) ?? 0) + str.trim().length);
  return [...chars].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
};
/** Smaller than this beside its line, a run is above or below it, not in it. */
const SMALL = 0.85;

/** The small runs that stand over or under a line go into it: their own baseline made a line of them. */
function withScripts(lines: Run[][]): Run[][] {
  const taken = new Set<Run>();
  const found = lines.map((line) => [...line]);
  const baseline = (line: readonly Run[], size: number) =>
    line.find((run) => run.size === size)?.baseline ?? 0;
  lines.forEach((small, at) => {
    const size = mainSize(small);
    for (const near of [at + 1, at - 1]) {
      const line = lines[near];
      if (line === undefined) continue;
      const main = mainSize(line);
      if (size >= SMALL * main) continue;
      const over = baseline(small, size) - baseline(line, main);
      if (over > 0.75 * main || over < -0.5 * main) continue;
      for (const run of small) {
        if (taken.has(run)) continue;
        const free = line.every(
          (one) =>
            one.size < SMALL * main ||
            Math.min(one.x + one.width, run.x + run.width) - Math.max(one.x, run.x) <
              0.3 * run.width,
        );
        const beside = line.some((one) => {
          const gap = run.x - (one.x + one.width);
          return one.size >= SMALL * main && gap > -0.3 * main && gap < 0.6 * main;
        });
        if (!free || !beside) continue;
        found[near]?.push(run);
        found[at] = (found[at] ?? []).filter((one) => one !== run);
        taken.add(run);
      }
    }
  });
  return found.filter((line) => line.length > 0);
}

/** `scripts`: what is raised is told apart from what it is raised over (since version 4). */
function toLines(runs: readonly Run[], scripts = false): Line[] {
  const groups = new Map<string, Run[]>();
  for (const run of runs) {
    const key = run.group ?? "0:0";
    const members = groups.get(key);
    if (members === undefined) groups.set(key, [run]);
    else members.push(run);
  }
  const rank = (key: string) => key.split(":").map(Number) as [number, number];
  const keys = [...groups.keys()].sort((p, q) => {
    const [bandP, columnP] = rank(p);
    const [bandQ, columnQ] = rank(q);
    return bandP - bandQ || columnP - columnQ;
  });
  const lines: Line[] = [];
  for (const key of keys) {
    const members = (groups.get(key) ?? []).sort((p, q) => q.baseline - p.baseline || p.x - q.x);
    const write = (current: Run[]) => {
      const first = current[0];
      if (first === undefined) return;
      const main = mainSize(current);
      const level = current.find((run) => run.size === main)?.baseline ?? first.baseline;
      const isRaised = (run: Run | undefined) =>
        scripts &&
        run !== undefined &&
        run.size < SMALL * main &&
        run.baseline - level > 0.15 * main;
      current.sort((p, q) => p.x - q.x);
      let text = "";
      let end: number | undefined;
      current.forEach((run, at) => {
        const gap = end === undefined ? 0 : run.x - end;
        end = run.x + run.width;
        if (isRaised(run)) {
          // One exponent may come in several runs, "−" and "12": it is written with the first of them.
          if (isRaised(current[at - 1])) return;
          let whole = run.str;
          for (let next = at + 1; isRaised(current[next]); next++) whole += current[next]?.str;
          text +=
            text === "" || /\s$/.test(text) || gap > 0.4 * main ? whole : raised(whole) || whole;
          return;
        }
        const after = isRaised(current[at - 1]) && /^[\p{L}\p{N}]/u.test(run.str);
        if (
          (gap > 0.15 * run.size || after) &&
          at > 0 &&
          !text.endsWith(" ") &&
          !run.str.startsWith(" ")
        )
          text += " ";
        text += run.str;
      });
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean !== "")
        lines.push({
          firstFont: current[0]?.font ?? "",
          lastFont: current.at(-1)?.font ?? "",
          group: key,
          text: clean,
          x: Math.min(...current.map((run) => run.x)),
          x1: Math.max(...current.map((run) => run.x + run.width)),
          baseline: scripts ? level : first.baseline,
          size: scripts ? main : median(current.map((run) => run.size)),
          chars: text.length,
          runs: current,
        });
    };
    const found: Run[][] = [];
    let current: Run[] = [];
    for (const run of members) {
      const head = current[0];
      if (
        head !== undefined &&
        Math.abs(head.baseline - run.baseline) > 0.5 * Math.min(head.size, run.size)
      ) {
        found.push(current);
        current = [];
      }
      current.push(run);
    }
    found.push(current);
    (scripts ? withScripts(found) : found).forEach(write);
  }
  return lines;
}

export interface PageBlock {
  kind: string;
  section: string;
  text: string;
  page: number;
  region: BlockRegion;
}

/** The enclosing headings: a numbered one sits at the depth of its number, any other restarts the path. */
function sectionPath(path: readonly string[], heading: string): string[] {
  const number = /^\d{1,2}(?:\.\d{1,2})*/.exec(heading)?.[0];
  if (number === undefined || !NUMBERED.test(heading)) return [heading];
  const depth = number.split(".").length;
  return [...path.slice(0, depth - 1), heading];
}

/** Puts a line after what goes before it in its paragraph. */
type Join = (before: string, after: string) => string;
const firstJoin: Join = (before, after) =>
  /\p{L}-$/u.test(before) && /^\p{Ll}/u.test(after)
    ? before.slice(0, -1) + after
    : `${before} ${after}`;

/** `named`: a part of a paper is also known by its name, and an appendix by its letter (since version 3). */
function blocksOf(pages: readonly TextPage[], join: Join, named: boolean): PageBlock[] {
  // The body size: the font size carrying the most characters in the document.
  const bySize = new Map<number, number>();
  for (const page of pages)
    for (const line of page.lines) {
      const key = Math.round(line.size * 10) / 10;
      bySize.set(key, (bySize.get(key) ?? 0) + line.chars);
    }
  const body = [...bySize].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  const pending: PageBlock[] = [];
  let path: string[] = [];
  for (const page of pages) {
    const box = (lines: readonly Line[]): BlockRegion => {
      const left = Math.min(...lines.map((line) => line.x));
      const right = Math.max(...lines.map((line) => line.x1));
      const top = Math.max(...lines.map((line) => line.baseline + line.size * 0.8));
      const bottom = Math.min(...lines.map((line) => line.baseline - line.size * 0.2));
      // `bottom` and `top` count from the bottom of the page; the region counts from the top.
      return {
        page: page.page,
        x: left,
        y: page.height - top,
        width: right - left,
        height: top - bottom,
      };
    };
    let paragraph: Line[] = [];
    const flush = () => {
      if (paragraph.length === 0) return;
      const text = paragraph.reduce(
        (acc, line) => (acc === "" ? line.text : join(acc, line.text)),
        "",
      );
      const size = median(paragraph.map((line) => line.size));
      const standalone = paragraph.length === 1 && text.length < 100;
      const sized = size >= HEADING_RATIO * body && text.length < 200;
      const heading =
        (sized && (!named || hasWord(text))) ||
        (named && paragraph.length === 1 && (isPart(text) || paragraph[0]?.headingLine === true)) ||
        (standalone &&
          NUMBERED.test(text) &&
          (!named || hasWord(text)) &&
          size >= body - 0.3 &&
          !/[.,;:]$/.test(text.replace(/^\d[\d.]*\s/, "")));
      let section = path.join(" > ");
      let kind = "paragraph";
      if (heading) {
        kind = "heading";
        path = sectionPath(path, text);
        section = path.join(" > ");
      } else if (CAPTION.test(text)) kind = "caption";
      pending.push({
        kind,
        section,
        text,
        page: page.page,
        region: unturned(box(paragraph), page),
      });
      paragraph = [];
    };
    // A short numbered line whose font differs from the next line's is a body-size heading.
    page.lines.forEach((line, i) => {
      const next = page.lines[i + 1];
      line.headingLine =
        next !== undefined &&
        next.group === line.group &&
        NUMBERED.test(line.text) &&
        (!named || hasWord(line.text)) &&
        line.text.length < 90 &&
        line.lastFont !== next.firstFont &&
        !/[.,;:]$/.test(line.text.replace(/^\d[\d.]*\s/, ""));
      if (!named || line.headingLine) return;
      line.headingLine =
        isPart(line.text) ||
        (next !== undefined &&
          LETTERED.test(line.text) &&
          line.text.length < 90 &&
          line.firstFont === line.lastFont &&
          line.firstFont !== next.firstFont &&
          !/[.,;:]$/.test(line.text));
    });
    let previous: Line | undefined;
    for (const line of page.lines) {
      if (previous !== undefined) {
        const gap = previous.baseline - line.baseline;
        const split =
          line.headingLine === true ||
          previous.headingLine === true ||
          line.group !== previous.group ||
          gap > 1.6 * Math.max(previous.size, line.size) ||
          gap < -2 ||
          Math.abs(line.size - previous.size) > 0.8 ||
          previous.size >= HEADING_RATIO * body !== line.size >= HEADING_RATIO * body;
        if (split) flush();
      }
      paragraph.push(line);
      previous = line;
    }
    flush();
  }
  return pending;
}

/** The most blocks (a figure's caption, the words inside it) that can stand between the two parts of a paragraph. */
const MOST_BETWEEN = 4;
const ENDS = /[.!?:;]["'’”)\]]*$/;
/** The words inside a figure: a few, that end no sentence and are not the middle of one. */
const isLabel = (kind: string, text: string): boolean =>
  text.length < 5 ||
  (kind === "paragraph" && text.length < 60 && !ENDS.test(text) && !GOES_ON.test(text));
/** How the middle of a sentence begins. */
const GOES_ON = /^[\p{Ll}([,;)]/u;

/** A block and the places of the page that the rest of it is in. */
interface Block extends PageBlock {
  readonly more: readonly PageBlock[];
}

/** Each paragraph that a column, a page or a figure cuts, with the rest of it: it stops with no full stop and goes on in lower case. */
function wholeParagraphs(pending: readonly PageBlock[], join: Join): Block[] {
  const left = [...pending];
  const blocks: Block[] = [];
  for (let block = left.shift(); block !== undefined; block = left.shift()) {
    const more: PageBlock[] = [];
    let text = block.text;
    while (block.kind === "paragraph" && text.length >= 60 && !ENDS.test(text)) {
      const between = left.findIndex(
        ({ kind, text }) => kind !== "caption" && !isLabel(kind, text),
      );
      const next = left[between];
      if (next === undefined || between > MOST_BETWEEN) break;
      if (next.kind !== "paragraph" || !GOES_ON.test(next.text)) break;
      text = join(text, next.text);
      more.push(next);
      left.splice(between, 1);
    }
    blocks.push({ ...block, text, more });
  }
  return blocks;
}

function assemble(pending: readonly (PageBlock | Block)[]): { text: string; blocks: TextBlock[] } {
  const blocks: TextBlock[] = [];
  let text = "";
  for (const block of pending) {
    if (text !== "") text += SEPARATOR;
    const start = text.length;
    const places = "more" in block ? [block, ...block.more] : [block];
    text += block.text;
    blocks.push({
      kind: block.kind,
      section: block.section,
      text: block.text,
      start,
      end: text.length,
      pages: [...new Set(places.map(({ page }) => page))],
      regions: places.map(({ region }) => region),
    });
  }
  return { text, blocks };
}

/** The runs of a page as lines in reading order, column by column. */
export function linesOf(runs: readonly Run[], scripts = true): Line[] {
  columnsOf(runs).forEach((column, at) => {
    for (const run of column) run.group = `${at}:0`;
  });
  return toLines(runs, scripts);
}
function linesByGutter(runs: readonly Run[], pageWidth: number): Line[] {
  order(runs, gutter(runs, pageWidth));
  return toLines(runs);
}

/** The headings, paragraphs and captions that the lines of a document make. */
export function textBlocks(pages: readonly TextPage[], named = true): PageBlock[] {
  return blocksOf(pages, joinOf(pages), named);
}
function joinOf(pages: readonly TextPage[]): Join {
  const printed = wordsPrinted(pages.flatMap(({ lines }) => lines.map(({ text }) => text)));
  return (before, after) => joinLines(before, after, printed);
}

async function extractPdfjsText(
  data: Buffer,
  id: string,
): Promise<{ text: string; blocks: readonly TextBlock[] } | { reason: string }> {
  if (data.byteLength > PDF_LIMITS.maxPdfBytes) return { reason: "PDF byte limit exceeded" };
  if (data.subarray(0, 5).toString("latin1") !== "%PDF-") return { reason: "not a PDF" };
  const isCurrent = id === PDFJS_EXTRACTOR_ID;
  const byColumns = isCurrent || id === FOURTH_ID || id === THIRD_ID;
  const deadline = Date.now() + PDF_LIMITS.timeoutMs * 6;
  const lib = await loadPdfjs();
  // A copy: pdf.js takes ownership of the array it is given. `isEvalSupported` no longer exists in
  // v6 (it never evaluates generated code), so there is nothing to switch off.
  const task = lib.getDocument({
    data: new Uint8Array(data),
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
  });
  const timer = setTimeout(() => void task.destroy().catch(() => {}), PDF_LIMITS.timeoutMs * 6);
  try {
    const doc = await task.promise;
    if (doc.numPages < 1 || doc.numPages > PDF_LIMITS.maxPages)
      return { reason: "PDF page count limit exceeded" };
    const pages: TextPage[] = [];
    const read = await itemReader(id !== FIRST_ID, isCurrent);
    let total = 0;
    for (let number = 1; number <= doc.numPages; number++) {
      if (Date.now() > deadline) return { reason: "PDF time limit exceeded" };
      const page = await doc.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const { items } = await read(page);
      const views = [{ viewport }, ...(isCurrent ? turnedViews(page, items) : [])];
      for (const { viewport, ...how } of views) {
        const runs = runsOf(items, viewport);
        const lines = byColumns
          ? linesOf(runs, isCurrent || id === FOURTH_ID)
          : linesByGutter(runs, viewport.width);
        total += lines.reduce((n, line) => n + Buffer.byteLength(line.text), 0);
        if (total > PDF_LIMITS.maxTextBytes) return { reason: "PDF text byte limit exceeded" };
        pages.push({ page: number, width: viewport.width, height: viewport.height, lines, ...how });
      }
      page.cleanup();
    }
    const pending =
      id === FIRST_ID ? blocksOf(pages, firstJoin, false) : textBlocks(pages, byColumns);
    if (pending.length === 0)
      return { reason: "the PDF has no extractable text (a scan would need OCR)" };
    return assemble(byColumns ? wholeParagraphs(pending, joinOf(pages)) : pending);
  } catch (error) {
    return { reason: `could not read the PDF: ${(error as Error).message}` };
  } finally {
    clearTimeout(timer);
    await task.destroy().catch(() => {});
  }
}

/** PDF text with pages, reading order, headings and regions, and no binary. */
export const pdfjsTextExtractor: TextExtractor = {
  id: PDFJS_EXTRACTOR_ID,
  extract: (data) => extractPdfjsText(data, PDFJS_EXTRACTOR_ID),
};
/** The versions before, to reproduce the texts they made: what points into them counts their characters. */
export const fourthPdfjsTextExtractor: TextExtractor = {
  id: FOURTH_ID,
  extract: (data) => extractPdfjsText(data, FOURTH_ID),
};
export const thirdPdfjsTextExtractor: TextExtractor = {
  id: THIRD_ID,
  extract: (data) => extractPdfjsText(data, THIRD_ID),
};
export const secondPdfjsTextExtractor: TextExtractor = {
  id: SECOND_ID,
  extract: (data) => extractPdfjsText(data, SECOND_ID),
};
export const firstPdfjsTextExtractor: TextExtractor = {
  id: FIRST_ID,
  extract: (data) => extractPdfjsText(data, FIRST_ID),
};
