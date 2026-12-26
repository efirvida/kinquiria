/**
 * The notes that somebody wrote on a PDF with their own reader (ADR-0086 decision 11): what they marked, what they said, and the
 * words of the page it is on, with those around them. The file comes from somebody else: it is read under limits, never run, and
 * what it says is text. What a reader draws without words (a line, a stamp) is no note.
 */
import { itemReader, loadPdfjs, type PdfjsItem } from "./pdfjs.js";
import { type PrintedWord, wordsOfLine, writtenLines } from "./pdfjs-page-text.js";

export interface PdfNote {
  readonly page: number;
  /** Who the file says wrote it; empty when it does not. */
  readonly author: string;
  /** ISO 8601, when the file says it. */
  readonly at?: string;
  /** Empty for a mark without words. */
  readonly text: string;
  readonly mark: "highlight" | "strike" | "note";
  /** The words it is on; not there for a note beside no text. */
  readonly passage?: {
    readonly words: readonly string[];
    readonly before: readonly string[];
    readonly after: readonly string[];
  };
  /** The figure or the table it is on, by its number as printed. */
  readonly on?: string;
  readonly answers: readonly {
    readonly author: string;
    readonly at?: string;
    readonly text: string;
  }[];
}

const MOST = { bytes: 64 * 1024 * 1024, pages: 1000, notes: 2000, ms: 60_000 };
const AROUND = 12;
/** Words a mark can leave out in its middle, such as an index or a sign. */
const APART = 4;
const CAPTION = /^(?:Fig(?:ure|ura)?|Tab(?:le|la)?)\.?\s*[A-Z]?\.?\d+/i;

interface Annotation {
  readonly id: string;
  readonly subtype?: string;
  readonly rect: readonly number[];
  readonly quadPoints?: ArrayLike<number> | null;
  readonly titleObj?: { readonly str?: string };
  readonly contentsObj?: { readonly str?: string };
  readonly creationDate?: string | null;
  readonly modificationDate?: string | null;
  readonly inReplyTo?: string | null;
  readonly replyType?: string;
}
interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

const MARKS: Readonly<Record<string, PdfNote["mark"]>> = {
  Highlight: "highlight",
  Underline: "highlight",
  Squiggly: "highlight",
  StrikeOut: "strike",
  Text: "note",
  FreeText: "note",
  Caret: "note",
  Square: "note",
  Circle: "note",
  Polygon: "note",
  PolyLine: "note",
  Line: "note",
  Ink: "note",
};

/** `D:20261025101500+02'00'` as ISO 8601. */
export function pdfMoment(date: string | null | undefined): string | undefined {
  const found =
    /^(?:D:)?(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:Z|([+-])(\d\d)'?(\d\d)?)?/.exec(
      date ?? "",
    );
  if (found === null) return undefined;
  const [, year, month = "01", day = "01", hour = "00", minute = "00", second = "00", sign] = found;
  const zone = sign === undefined ? "Z" : `${sign}${found[8]}:${found[9] ?? "00"}`;
  const at = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${zone}`);
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
}

const said = (value: { readonly str?: string } | undefined): string =>
  (value?.str ?? "").replace(/\r\n?/g, "\n").trim();

type Matrix = readonly number[];
/** The box around these corners, from the space of the PDF to the page as it is seen, its origin at the bottom left. */
function boxOf(corners: ArrayLike<number>, viewport: { transform: Matrix; height: number }): Box {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = viewport.transform;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 1 < corners.length; i += 2) {
    const [x, y] = [corners[i] as number, corners[i + 1] as number];
    xs.push(a * x + c * y + e);
    ys.push(viewport.height - (b * x + d * y + f));
  }
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

interface Line {
  readonly baseline: number;
  readonly size: number;
  readonly words: readonly (PrintedWord & { readonly n: number })[];
}

/** Reads the notes of a PDF, in the order of its pages. */
export async function readPdfNotes(
  bytes: Uint8Array,
  signal: AbortSignal = AbortSignal.timeout(MOST.ms),
): Promise<PdfNote[]> {
  if (bytes.byteLength > MOST.bytes) throw new Error("the PDF is too large");
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-")
    throw new Error("not a PDF");
  const lib = await loadPdfjs();
  const task = lib.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
  });
  const abort = () => void task.destroy().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > MOST.pages) throw new Error("the PDF has too many pages");
    const notes: PdfNote[] = [];
    const read = await itemReader();
    for (let number = 1; number <= doc.numPages; number++) {
      signal.throwIfAborted();
      const page = await doc.getPage(number);
      const all = ((await page.getAnnotations()) as Annotation[]).filter(
        ({ subtype }) => MARKS[subtype ?? ""] !== undefined,
      );
      if (all.length > 0) {
        const viewport = page.getViewport({ scale: 1 });
        const { items } = await read(page);
        notes.push(...notesOf(number, all, readLines(items, viewport), viewport));
      }
      page.cleanup();
      if (notes.length > MOST.notes) throw new Error("the PDF has too many notes");
    }
    return notes;
  } catch (error) {
    if (signal.aborted) throw new Error("the PDF takes too long to read");
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
    await task.destroy().catch(() => {});
  }
}

interface PageText {
  readonly lines: readonly Line[];
  /** The words of the page; one that is cut at the end of a line is one word. */
  readonly words: readonly string[];
}

function readLines(
  items: readonly PdfjsItem[],
  viewport: { transform: Matrix; height: number },
): PageText {
  const words: string[] = [];
  const lines = writtenLines(items, viewport).map((runs) => ({
    baseline: runs[0]?.baseline ?? 0,
    size: Math.max(...runs.map(({ size }) => size)),
    words: wordsOfLine(runs).map((word, i) => {
      const before = words.at(-1);
      if (i === 0 && before && /\p{L}-$/u.test(before) && /^\p{Ll}/u.test(word.text))
        words[words.length - 1] = before.slice(0, -1) + word.text;
      else words.push(word.text);
      return { ...word, n: words.length - 1 };
    }),
  }));
  return { lines, words };
}

function notesOf(
  page: number,
  all: readonly Annotation[],
  { lines, words }: PageText,
  viewport: { transform: Matrix; height: number },
): PdfNote[] {
  const passage = (chosen: readonly number[]): Pick<PdfNote, "passage"> => {
    const [first, last] = together(chosen);
    if (first === undefined || last === undefined) return {};
    const texts = (from: number, to: number) => words.slice(Math.max(0, from), to);
    return {
      passage: {
        words: texts(first, last + 1),
        before: texts(first - AROUND, first),
        after: texts(last + 1, last + 1 + AROUND),
      },
    };
  };
  /** The words under the marks. */
  const under = (quads: ArrayLike<number>): number[] => {
    const chosen: number[] = [];
    for (let i = 0; i + 7 < quads.length; i += 8) {
      const box = boxOf(Array.prototype.slice.call(quads, i, i + 8) as number[], viewport);
      for (const { baseline, size, words: here } of lines) {
        const middle = baseline + 0.3 * size;
        if (middle < box.y0 || middle > box.y1) continue;
        for (const { x0, x1, n } of here) {
          const shared = Math.min(x1, box.x1) - Math.max(x0, box.x0);
          if (shared > 0.4 * Math.min(x1 - x0, box.x1 - box.x0)) chosen.push(n);
        }
      }
    }
    return chosen;
  };
  /** A note put on a point: the line it is on, or the figure whose caption is next to it. */
  const beside = (rect: readonly number[]): Pick<PdfNote, "passage" | "on"> => {
    const box = boxOf(rect, viewport);
    const [x, y] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    const away = ({ baseline, size }: Line) => Math.abs(baseline + 0.3 * size - y);
    const across = ({ words: here }: Line) =>
      Math.max(0, (here[0]?.x0 ?? 0) - x, x - (here.at(-1)?.x1 ?? 0));
    const near = lines
      .filter((line) => line.words.length > 0 && away(line) <= 0.9 * line.size)
      .sort((p, q) => across(p) - across(q))[0];
    if (near !== undefined) return passage(near.words.map(({ n }) => n));
    const caption = lines
      .map((line) => ({ line, text: line.words.map(({ text }) => text).join(" ") }))
      .filter(({ text }) => CAPTION.test(text))
      .sort((p, q) => away(p.line) - away(q.line))[0];
    const on = caption && CAPTION.exec(caption.text)?.[0];
    return on === undefined ? {} : { on };
  };

  const byId = new Map(all.map((one) => [one.id, one]));
  /** The note an answer, or a part of a mark, belongs to. */
  const rootOf = (one: Annotation): Annotation => {
    let root = one;
    for (let step = 0; step < 50; step++) {
      const next = root.inReplyTo ? byId.get(root.inReplyTo) : undefined;
      if (next === undefined || next === one) break;
      root = next;
    }
    return root;
  };
  const about = (one: Annotation) => {
    const at = pdfMoment(one.creationDate) ?? pdfMoment(one.modificationDate);
    return { author: said(one.titleObj), ...(at === undefined ? {} : { at }) };
  };
  return all.flatMap((one): PdfNote[] => {
    if (rootOf(one) !== one) return [];
    const others = all.filter((other) => other !== one && rootOf(other) === one);
    const parts = others.filter(({ replyType }) => replyType === "Group");
    // "Replace this" is a caret with the words to put and, as a part of it, the words struck out.
    const marked = [one, ...parts].find(({ quadPoints }) => (quadPoints?.length ?? 0) >= 8);
    const mark = MARKS[(marked ?? one).subtype ?? ""] ?? "note";
    const text = said(one.contentsObj);
    if (text === "" && marked === undefined) return [];
    const place = marked?.quadPoints ? passage(under(marked.quadPoints)) : beside(one.rect);
    return [
      {
        page,
        ...about(one),
        text,
        mark,
        ...place,
        answers: others.flatMap((other) => {
          const words = said(other.contentsObj);
          return other.replyType === "Group" || words === ""
            ? []
            : [{ ...about(other), text: words }];
        }),
      },
    ];
  });
}

/** The first and the last of the words that go together; a mark over two places of the page is of the one with more. */
function together(chosen: readonly number[]): [number | undefined, number | undefined] {
  const runs: number[][] = [];
  for (const n of [...new Set(chosen)].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run !== undefined && n - (run.at(-1) as number) <= APART) run.push(n);
    else runs.push([n]);
  }
  const most = runs.sort((a, b) => b.length - a.length)[0];
  return [most?.[0], most?.at(-1)];
}
