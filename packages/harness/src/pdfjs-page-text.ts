/**
 * Page text and page count of a PDF with `pdfjs-dist`, no binary: the second reader of the locator check
 * (procedure `pdfjs-page-text-nfkc-whitespace`, ADR-0006 and ADR-0001). It returns the shape
 * `readPdf` and `pdfPagesText` return, so `checkPdfLocator` judges either unchanged.
 *
 * A page's text is its lines in reading order, one per `\n`. Lines, columns and spanning lines are the
 * ones of `pdfjs-text.ts` (copied, not imported: that file is not changed by this slice, so slice 2
 * should export them from there and delete the copy). What differs from `pdfjs-text.ts` is on purpose:
 * a line that ends in a hyphen or a slash goes on in the same line (`inter-` + `national` is `inter-national`: the
 * hyphen is kept, see `joinLines` of `@kinquiria/formats`, and the comparison of a quote does not mind it), and
 * ligatures come as the PDF gives them (NFKC folds `ﬁ` to `fi` at comparison time). Where the PDF names a sign
 * wrongly, `named` has the text as it says it, for the quotes taken before that was corrected.
 * Text rotated on the page is left out, as in `pdfjs-text.ts`; Poppler reads it. The limits are those
 * of `pdf.ts` and break with the same error messages; no limit truncates, each one throws.
 */

import { lineBreak } from "@kinquiria/formats";
import {
  type PdfLimits,
  type PdfPage,
  type PdfRequest,
  type PdfText,
  pdfBytes,
  pdfHash,
  pdfLimits,
} from "./pdf.js";
import { itemReader, loadPdfjs, multiply, type PdfjsItem } from "./pdfjs.js";

/** A stretch of upright text as the PDF gives it: `x` from the left, `baseline` from the bottom of the page. */
export interface Run {
  readonly str: string;
  readonly x: number;
  readonly baseline: number;
  readonly width: number;
  readonly size: number;
  group?: string;
}

function runsOf(
  items: readonly PdfjsItem[],
  viewport: { readonly transform: readonly number[]; readonly height: number },
): Run[] {
  const runs: Run[] = [];
  for (const item of items) {
    if (!item.str?.trim() || !item.transform) continue;
    const [a = 0, b = 0, , d = 0, e = 0, f = 0] = multiply(viewport.transform, item.transform);
    if (a <= 0 || Math.abs(b) > 0.02 * Math.abs(a)) continue;
    runs.push({
      str: item.str,
      x: e,
      baseline: viewport.height - f,
      width: Math.abs(item.width ?? 0),
      size: Math.abs(d),
    });
  }
  return runs;
}

/** A gutter between two columns, if the narrow runs leave a clear vertical gap near the middle of the page. */
function gutter(runs: readonly Run[], pageWidth: number): number | null {
  const narrow = runs.filter((run) => run.width < 0.5 * pageWidth);
  const cover = new Uint16Array(Math.ceil(pageWidth) + 1);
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

/** Reading order: a group per run, `"band:column"`; bands go down the page, left column before right. */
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

/** Whether `run` begins a word after what ends at `end`. */
const apart = (end: number, run: Run): boolean => run.x - end > 0.15 * run.size;

/** The lines of the page as the program that made it wrote them: what LaTeX makes is in reading order, however near its columns. */
export function writtenLines(
  items: readonly PdfjsItem[],
  viewport: { readonly transform: readonly number[]; readonly height: number },
): Run[][] {
  const lines: Run[][] = [];
  for (const run of runsOf(items, viewport)) {
    const line = lines.at(-1);
    const last = line?.at(-1);
    // An index or an accent is a little above or below its line, and goes on where it ends.
    if (
      line !== undefined &&
      last !== undefined &&
      Math.abs(last.baseline - run.baseline) <= 0.5 * Math.max(last.size, run.size) &&
      run.x >= last.x + last.width - 0.5 * last.size
    )
      line.push(run);
    else lines.push([run]);
  }
  return lines;
}

/** Lines by baseline within each group, groups in reading order. */
function inLines(runs: readonly Run[]): Run[][] {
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
  const lines: Run[][] = [];
  for (const key of keys) {
    const members = (groups.get(key) ?? []).sort((p, q) => q.baseline - p.baseline || p.x - q.x);
    let current: Run[] = [];
    const flush = () => {
      if (current.length > 0) lines.push(current.sort((p, q) => p.x - q.x));
      current = [];
    };
    for (const run of members) {
      const head = current[0];
      if (
        head !== undefined &&
        Math.abs(head.baseline - run.baseline) > 0.5 * Math.min(head.size, run.size)
      )
        flush();
      current.push(run);
    }
    flush();
  }
  return lines;
}

/** The text of the page, one line per `\n`; one that ends in a hyphen or a slash goes on with the next. */
function pageText(
  items: readonly PdfjsItem[],
  viewport: {
    readonly transform: readonly number[];
    readonly width: number;
    readonly height: number;
  },
): string {
  const runs = runsOf(items, viewport);
  order(runs, gutter(runs, viewport.width));
  return inLines(runs)
    .map((line) => {
      let text = "";
      let end: number | undefined;
      for (const run of line) {
        if (end !== undefined && apart(end, run) && !text.endsWith(" ") && !run.str.startsWith(" "))
          text += " ";
        text += run.str;
        end = run.x + run.width;
      }
      return text.replace(/\s+/g, " ").trim();
    })
    .filter((line) => line !== "")
    .reduce((text, line) => {
      if (text === "") return line;
      return text + (lineBreak(text, line) === "" ? "" : "\n") + line;
    }, "");
}

/** A word of a line, and where it is on the page. */
export interface PrintedWord {
  readonly text: string;
  readonly x0: number;
  readonly x1: number;
}
/** The words of a line. A run tells its whole width only: the letters are given a like part of it each. */
export function wordsOfLine(line: readonly Run[]): PrintedWord[] {
  const words: PrintedWord[] = [];
  let [text, x0, x1] = ["", 0, 0];
  const flush = () => {
    if (text !== "") words.push({ text, x0, x1 });
    text = "";
  };
  for (const run of line) {
    if (text !== "" && apart(x1, run)) flush();
    const letters = [...run.str];
    const width = run.width / Math.max(1, letters.length);
    letters.forEach((letter, i) => {
      if (/\s/.test(letter)) {
        flush();
        return;
      }
      if (text === "") x0 = run.x + i * width;
      text += letter;
      x1 = run.x + (i + 1) * width;
    });
  }
  flush();
  return words;
}

/** Page count and text of every page of `bytes`, under the limits and with the errors of `pdfPagesText`. */
export async function readPdfPages(
  bytes: Buffer,
  options: { readonly signal?: AbortSignal; readonly limits?: Partial<PdfLimits> } = {},
): Promise<{
  readonly assetId: string;
  readonly pageCount: number;
  readonly pages: readonly PdfPage[];
}> {
  const limits = pdfLimits(options.limits);
  if (bytes.byteLength > limits.maxPdfBytes) throw new Error("PDF byte limit exceeded");
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("not a PDF");
  const overall = AbortSignal.timeout(limits.timeoutMs * 6);
  const signal = options.signal ? AbortSignal.any([options.signal, overall]) : overall;
  signal.throwIfAborted();
  const lib = await loadPdfjs();
  // A copy: pdf.js takes ownership of the array it is given.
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
    let doc: Awaited<typeof task.promise>;
    try {
      doc = await task.promise;
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(`could not read the PDF: ${(error as Error).message}`);
    }
    const pageCount = doc.numPages;
    if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > limits.maxPages)
      throw new Error("PDF page count limit exceeded");
    const pages: PdfPage[] = [];
    const read = await itemReader();
    let total = 0;
    for (let number = 1; number <= pageCount; number++) {
      signal.throwIfAborted();
      let text: string;
      let named: string | undefined;
      try {
        const page = await doc.getPage(number);
        const viewport = page.getViewport({ scale: 1 });
        const said = await read(page);
        text = pageText(said.items, viewport);
        if (said.named !== said.items) named = pageText(said.named, viewport);
        page.cleanup();
      } catch (error) {
        signal.throwIfAborted();
        throw new Error(`could not read the PDF: ${(error as Error).message}`);
      }
      total += Buffer.byteLength(text);
      if (total > limits.maxTextBytes) throw new Error("PDF text byte limit exceeded");
      pages.push({ page: number, text, ...(named === undefined ? {} : { named }) });
    }
    signal.throwIfAborted();
    return { assetId: pdfHash(bytes), pageCount, pages };
  } finally {
    signal.removeEventListener("abort", abort);
    await task.destroy().catch(() => {});
  }
}

/** `readPdf` with the pdfjs reader: the same request, the same checks of the selection, the same result. */
export async function readPdfWithPdfjs(request: PdfRequest): Promise<PdfText> {
  const limits = pdfLimits(request.limits);
  const signal = request.signal
    ? AbortSignal.any([request.signal, AbortSignal.timeout(limits.timeoutMs * 6)])
    : AbortSignal.timeout(limits.timeoutMs * 6);
  signal.throwIfAborted();
  if (
    !Array.isArray(request.pages) ||
    !request.pages.length ||
    request.pages.length > limits.maxSelectedPages ||
    new Set(request.pages).size !== request.pages.length ||
    request.pages.some((n) => !Number.isSafeInteger(n) || n < 1)
  ) {
    throw new Error("invalid page selection");
  }
  const bytes = pdfBytes(request.workspace, request.pdfPath, limits.maxPdfBytes);
  const { assetId, pageCount, pages } = await readPdfPages(bytes, { signal, limits });
  if (request.pages.some((n) => n > pageCount))
    throw new Error("invalid page selection: page does not exist");
  const selected = request.pages.map((page) => {
    const selectedPage = pages[page - 1];
    if (!selectedPage) throw new Error("invalid page selection");
    return selectedPage;
  });
  if (selected.reduce((n, p) => n + Buffer.byteLength(p.text), 0) > limits.maxSelectedTextBytes)
    throw new Error("selected text byte limit exceeded");
  return { assetId, pageCount, pages, selected, reader: "pdfjs" };
}
