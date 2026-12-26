/**
 * The text of a scan, read from the pictures of its pages (ADR-0004, ADR-0032 decision 6). The program is the Tesseract that
 * liteparse brings, with the data of one language that is already on this computer: it is always told where they are, because
 * without them liteparse would download them by itself.
 *
 * What is read is kept as `pdf-ocr@1`, a file derived from the PDF: every line with its place and how sure the program was,
 * the blocks they make, and the program, its data and the language. It never takes the place of text that the PDF has.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ASSET_MEDIA_TYPE, registerTextExtractor, type TextExtractor } from "@kinquiria/library";
import { type LayoutBlock, type LayoutPage, textOfPages } from "./lowfi-layout.js";
import { PDF_LIMITS } from "./pdf.js";
import { loadPdfjs } from "./pdfjs.js";
import { linesOf, type Run, type TextPage, textBlocks } from "./pdfjs-text.js";

export const PDF_OCR_FORMAT = "pdf-ocr@1";
export const PDF_OCR_EXTRACTOR_ID = "pdf-ocr-json@1";
/** Below this, a line was read with doubt. */
export const OCR_DOUBT = 0.8;
/** Pages read in one call: the program reads several at a time, and between calls it can be stopped. */
const STEP = 4;
const DPI = 300;

/** A line in points from the top left of its page. */
export interface OcrLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** From 0 to 1. */
  readonly confidence: number;
}
export interface OcrPage extends LayoutPage {
  readonly width: number;
  readonly height: number;
  readonly lines: readonly OcrLine[];
}
export interface PdfOcr {
  readonly format: typeof PDF_OCR_FORMAT;
  /** The program with its version, and what it read with. */
  readonly engine: string;
  readonly data: string;
  readonly language: string;
  readonly pages: readonly OcrPage[];
}

interface Word {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** A page as liteparse gives it. */
export interface RecognisedPage {
  readonly pageNum: number;
  readonly width: number;
  readonly height: number;
  readonly textItems?: readonly (Word & {
    readonly confidence?: number;
    readonly rotation?: number;
    readonly words?: readonly Word[];
  })[];
}
export interface OcrEngine {
  readonly version: string;
  recognise(request: {
    readonly file: string;
    readonly pages: readonly number[];
    readonly language: string;
    readonly data: string;
  }): Promise<readonly RecognisedPage[]>;
}

/** The program, or `undefined` where its native part cannot load. */
export async function loadOcrEngine(): Promise<OcrEngine | undefined> {
  try {
    const { LiteParse } = await import("@llamaindex/liteparse");
    const { version } = createRequire(import.meta.url)("@llamaindex/liteparse/package.json") as {
      version: string;
    };
    return {
      version: `Tesseract, in liteparse ${version}`,
      async recognise({ file, pages, language, data }) {
        const parser = new LiteParse({
          ocrEnabled: true,
          ocrLanguage: language,
          tessdataPath: data,
          targetPages: pages.join(","),
          dpi: DPI,
          numWorkers: 2,
          emitWordBoxes: true,
          outputFormat: "json",
          quiet: true,
        });
        return (await parser.parse(file)).pages as unknown as RecognisedPage[];
      },
    };
  } catch {
    return undefined;
  }
}

/** What part of the size of its letters a word is tall, by whether some go up and some go down. */
function shape(text: string) {
  const down = /[gjpqyç,;()[\]{}|]/u.test(text);
  const up = /[\p{Lu}\p{N}bdfhijklt()[\]{}|]/u.test(text);
  return { tall: up ? (down ? 0.95 : 0.74) : down ? 0.72 : 0.5, below: down ? 0.21 : 0 };
}
const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** The words of a page as runs: those on one line with no wide space between them are one. */
function runsOf(page: RecognisedPage): Run[] {
  const words = (page.textItems ?? [])
    .filter(({ rotation = 0 }) => Math.abs(rotation) < 5)
    .flatMap(({ words: own, confidence = 0, ...item }) =>
      (own?.length ? own : [item]).map((word) => {
        const { tall, below } = shape(word.text);
        const size = word.height / tall;
        return { ...word, confidence, size, base: word.y + word.height - below * size };
      }),
    )
    .filter(({ text, width, height }) => text.trim() !== "" && width > 0 && height > 0);
  // The boxes of the letters vary; a size near that of the page is that of the page.
  const usual = median(words.filter(({ text }) => text.length > 3).map(({ size }) => size));
  const rows: (typeof words)[] = [];
  for (const word of [...words].sort((a, b) => a.base - b.base)) {
    const row = rows.findLast(
      (known) => Math.abs(median(known.map(({ base }) => base)) - word.base) < 0.4 * usual,
    );
    if (row === undefined) rows.push([word]);
    else row.push(word);
  }
  const runs: Run[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    const base = page.height - median(row.map((word) => word.base));
    let run: typeof words = [];
    const flush = () => {
      const [first, last] = [run[0], run.at(-1)];
      if (first === undefined || last === undefined) return;
      const size = median(run.map((word) => word.size));
      const letters = run.reduce((sum, { text }) => sum + text.length, 0);
      runs.push({
        font: "",
        str: run.map(({ text }) => text).join(" "),
        x: first.x,
        baseline: base,
        width: last.x + last.width - first.x,
        size: Math.abs(size - usual) < 0.12 * usual ? usual : size,
        confidence:
          run.reduce((sum, { text, confidence }) => sum + confidence * text.length, 0) / letters,
      });
      run = [];
    };
    for (const word of row) {
      const before = run.at(-1);
      if (before !== undefined && word.x - before.x - before.width > 1.2 * usual) flush();
      run.push(word);
    }
    flush();
  }
  return runs;
}

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

/** The pages that were recognised, in reading order and with their blocks. */
export function ocrPages(recognised: readonly RecognisedPage[]): OcrPage[] {
  const pages: TextPage[] = [...recognised]
    .sort((a, b) => a.pageNum - b.pageNum)
    .map((page) => ({
      page: page.pageNum,
      width: page.width,
      height: page.height,
      lines: linesOf(runsOf(page), page.width),
    }));
  const blocks = textBlocks(pages);
  return pages.map(({ page, width, height, lines }) => ({
    page,
    width: round(width),
    height: round(height),
    lines: lines.map(({ text, x, x1, baseline, size, runs }) => ({
      text,
      x: round(x),
      y: round(height - baseline - 0.8 * size),
      width: round(x1 - x),
      height: round(size),
      confidence: round(
        runs.reduce((sum, run) => sum + (run.confidence ?? 0) * run.str.length, 0) /
          runs.reduce((sum, run) => sum + run.str.length, 0),
        3,
      ),
    })),
    blocks: blocks
      .filter((block) => block.page === page)
      .map(
        ({ kind, section, text, region }): LayoutBlock => ({
          kind,
          section,
          text,
          source: "ocr",
          confidence: "low",
          regions: [region],
        }),
      ),
  }));
}

async function pagesOf(file: string): Promise<number> {
  const { getDocument } = await loadPdfjs();
  const task = getDocument({ data: new Uint8Array(await readFile(file)), verbosity: 0 });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

export interface OcrRequest {
  readonly file: string;
  /** The language as Tesseract names it (`eng`), and the folder with its data. */
  readonly language: string;
  readonly data: string;
  /** What the data are, to keep it with the text: `tessdata_fast 4.1.0`. */
  readonly dataName: string;
  readonly signal: AbortSignal;
  progress(done: number, total: number): void;
}

/** Reads every page of a scan. Nothing is downloaded: without the data of the language it is refused. */
export async function readScan(engine: OcrEngine, request: OcrRequest): Promise<PdfOcr> {
  const { file, language, data, signal } = request;
  if (!existsSync(join(data, `${language}.traineddata`)))
    throw new Error(`the data of the language ${language} are not on this computer`);
  const pages = await pagesOf(file);
  if (pages > PDF_LIMITS.maxPages) throw new Error("the PDF has too many pages");
  request.progress(0, pages);
  const recognised: RecognisedPage[] = [];
  // Who stops it does not wait for the pages that the program has in its hands.
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  stopped.catch(() => undefined);
  for (let from = 1; from <= pages; from += STEP) {
    signal.throwIfAborted();
    const some = Array.from({ length: Math.min(STEP, pages - from + 1) }, (_, i) => from + i);
    const reading = engine.recognise({ file, pages: some, language, data });
    recognised.push(...(await Promise.race([reading, stopped])));
    request.progress(from + some.length - 1, pages);
  }
  signal.throwIfAborted();
  return {
    format: PDF_OCR_FORMAT,
    engine: engine.version,
    data: request.dataName,
    language,
    pages: ocrPages(recognised),
  };
}

/** What was read, as it is kept: with no clock, so the same reading gives the same bytes. */
export const serializePdfOcr = (ocr: PdfOcr): Buffer =>
  Buffer.from(`${JSON.stringify(ocr)}\n`, "utf8");

export function parsePdfOcr(data: Uint8Array): PdfOcr | undefined {
  try {
    const found = JSON.parse(Buffer.from(data).toString("utf8")) as PdfOcr;
    return found.format === PDF_OCR_FORMAT && Array.isArray(found.pages) ? found : undefined;
  } catch {
    return undefined;
  }
}

/** `pdf-ocr-json@1`: the kept blocks as one text. It runs no program, so the text is the same on any computer. */
export const pdfOcrExtractor: TextExtractor = {
  id: PDF_OCR_EXTRACTOR_ID,
  extract(data) {
    const ocr = parsePdfOcr(data);
    return ocr === undefined
      ? { reason: "not a reading of a scan" }
      : textOfPages(ocr.pages, "no text was found in the pictures of the pages");
  },
};
export const registerPdfOcrExtractor = (): (() => void) =>
  registerTextExtractor(ASSET_MEDIA_TYPE.pdfOcr, pdfOcrExtractor);
