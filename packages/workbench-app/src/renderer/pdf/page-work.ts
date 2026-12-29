/**
 * What the pages of one PDF ask of pdf.js, one job at a time and the most urgent first: a person who jumps to page 40 does
 * not wait for the pages on the way, and reading the text of the whole file never stands before a page in view.
 */
import { type DrawnPage, type PageReadings, PdfSigns } from "@kinquiria/formats";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { TextContent } from "pdfjs-dist/types/src/display/api";
import { buildPageText, type PageText } from "./anchor";
import { loadPdfjs, outlinesOf } from "./pdf";

/** Lower goes first. */
export const URGENCY = { inView: 0, near: 1, background: 2 } as const;

export interface Job {
  /** Read when the next job is chosen: a page can come into view while it waits. */
  urgency(): number;
  run(): Promise<unknown>;
}

export class PageWork {
  readonly #waiting = new Set<Job>();
  #busy = false;

  /** Adds a job; the answer takes it out again, if it has not started. */
  add(job: Job): () => void {
    this.#waiting.add(job);
    if (!this.#busy) {
      this.#busy = true;
      // Every page of one change asks before the first is chosen.
      setTimeout(() => void this.#work(), 0);
    }
    return () => void this.#waiting.delete(job);
  }

  async #work(): Promise<void> {
    for (;;) {
      let next: Job | undefined;
      let least = Number.POSITIVE_INFINITY;
      for (const job of this.#waiting) {
        const urgency = job.urgency();
        if (urgency < least) {
          least = urgency;
          next = job;
        }
      }
      if (next === undefined) break;
      this.#waiting.delete(next);
      // Each job says its own failure; one that fails does not stop the others.
      await next.run().catch(() => undefined);
    }
    this.#busy = false;
  }
}

const works = new WeakMap<PDFDocumentProxy, PageWork>();
export function workOf(doc: PDFDocumentProxy): PageWork {
  let work = works.get(doc);
  if (work === undefined) {
    work = new PageWork();
    works.set(doc, work);
  }
  return work;
}

const signs = new WeakMap<PDFDocumentProxy, PdfSigns>();
/** What a page says, with the signs that it shows (see `PdfSigns`); as the PDF names them, when it cannot be looked at. */
async function readingsOf(
  doc: PDFDocumentProxy,
  number: number,
  items: TextContent["items"],
): Promise<PageReadings<TextContent["items"][number]>> {
  const own = signs.get(doc) ?? new PdfSigns((await loadPdfjs()).OPS);
  signs.set(doc, own);
  const draw = async (): Promise<DrawnPage> => {
    const page = await (await outlinesOf(doc)).getPage(number);
    const [content, list] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
    page.cleanup();
    return { items: content.items, list, objects: page.commonObjs };
  };
  return own.readings(items, draw).catch(() => ({ items, before: [] }));
}

export interface ReadPage {
  readonly content: TextContent;
  readonly text: PageText;
}
const read = new WeakMap<PDFDocumentProxy, Map<number, Promise<ReadPage>>>();

const scans = new WeakMap<PDFDocumentProxy, (page: number) => Promise<TextContent>>();
/** The pages of a scan take their text from what was read in their pictures, from now on. */
export function readFromScan(
  doc: PDFDocumentProxy,
  source: (page: number) => Promise<TextContent>,
): void {
  scans.set(doc, source);
  read.delete(doc);
}

/** The text of a page, read once: the page on screen, the search and the notes of another file all use it. */
export function readPage(doc: PDFDocumentProxy, number: number): Promise<ReadPage> {
  let pages = read.get(doc);
  if (pages === undefined) {
    pages = new Map();
    read.set(doc, pages);
  }
  let found = pages.get(number);
  if (found === undefined) {
    const scan = scans.get(doc);
    const text = async () => (await doc.getPage(number)).getTextContent();
    found = (scan === undefined ? text() : scan(number)).then(async (content) => {
      const { items, before } =
        scan === undefined
          ? await readingsOf(doc, number, content.items)
          : { items: content.items, before: [] };
      const words = (all: readonly TextContent["items"][number][]) =>
        all.filter((item): item is typeof item & { str: string } => "str" in item);
      return {
        content: { ...content, items: [...items] },
        text: buildPageText(words(items), ...before.map(words)),
      };
    });
    // A page that could not be read is asked for again.
    const held = pages;
    found.catch(() => held.delete(number));
    pages.set(number, found);
  }
  return found;
}
