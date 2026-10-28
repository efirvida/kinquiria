/**
 * Page text and page count of a PDF with `pdfjs-dist`, no binary: the second reader of the locator check
 * (procedure `pdfjs-page-text-nfkc-whitespace@1`, ADR-0006 and ADR-0001). It returns the shape
 * `readPdf` and `pdfPagesText` return, so `checkPdfLocator` judges either unchanged.
 *
 * A page's text is its lines in reading order, one per `\n`. Lines, columns and spanning lines are the
 * ones of `pdfjs-text.ts` (copied, not imported: that file is not changed by this slice, so slice 2
 * should export them from there and delete the copy). What differs from `pdfjs-text.ts` is on purpose:
 * a hyphen at the end of a line is kept (`inter-` + `national` stays two lines, as the PDF has it; the
 * locator check normalises only NFKC and whitespace, so a quote that spans the break must carry the
 * hyphen too), and ligatures come as the PDF gives them (NFKC folds `ﬁ` to `fi` at comparison time).
 * Text rotated on the page is left out, as in `pdfjs-text.ts`; Poppler reads it. The limits are those
 * of `pdf.ts` and break with the same error messages; no limit truncates, each one throws.
 */

import {
  type PdfLimits,
  type PdfPage,
  type PdfRequest,
  type PdfText,
  pdfBytes,
  pdfHash,
  pdfLimits,
} from "./pdf.js";

interface Run {
  readonly str: string;
  readonly x: number;
  readonly baseline: number;
  readonly width: number;
  readonly size: number;
  group?: string;
}

interface PdfjsItem {
  readonly str?: string;
  readonly transform?: readonly number[];
  readonly width?: number;
}

/** Matrix product `a · b` of two PDF 2×3 affine matrices. */
function multiply(a: readonly number[], b: readonly number[]): number[] {
  const [a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0] = a;
  const [b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0] = b;
  return [
    a0 * b0 + a2 * b1,
    a1 * b0 + a3 * b1,
    a0 * b2 + a2 * b3,
    a1 * b2 + a3 * b3,
    a0 * b4 + a2 * b5 + a4,
    a1 * b4 + a3 * b5 + a5,
  ];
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

/** The text of the page: lines by baseline within each group, groups in reading order, one line per `\n`. */
function pageText(runs: readonly Run[]): string {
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
  const lines: string[] = [];
  for (const key of keys) {
    const members = (groups.get(key) ?? []).sort((p, q) => q.baseline - p.baseline || p.x - q.x);
    let current: Run[] = [];
    const flush = () => {
      current.sort((p, q) => p.x - q.x);
      let text = "";
      let end: number | undefined;
      for (const run of current) {
        if (
          end !== undefined &&
          run.x - end > 0.15 * run.size &&
          !text.endsWith(" ") &&
          !run.str.startsWith(" ")
        )
          text += " ";
        text += run.str;
        end = run.x + run.width;
      }
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean !== "") lines.push(clean);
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
  return lines.join("\n");
}

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<PdfjsModule> | undefined;
/** Loaded on first use, as in `pdfjs-text.ts`. */
function loadPdfjs(): Promise<PdfjsModule> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs;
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
    let total = 0;
    for (let number = 1; number <= pageCount; number++) {
      signal.throwIfAborted();
      let text: string;
      try {
        const page = await doc.getPage(number);
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const runs = runsOf(content.items as PdfjsItem[], viewport);
        order(runs, gutter(runs, viewport.width));
        text = pageText(runs);
        page.cleanup();
      } catch (error) {
        signal.throwIfAborted();
        throw new Error(`could not read the PDF: ${(error as Error).message}`);
      }
      total += Buffer.byteLength(text);
      if (total > limits.maxTextBytes) throw new Error("PDF text byte limit exceeded");
      pages.push({ page: number, text });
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
