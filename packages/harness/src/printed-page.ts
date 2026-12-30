/** Reads from a PDF the numbers that its pages print of themselves (`printedPage` of `@kinquiria/formats`). */
import { NEAR, type PageEdges, printedPage } from "@kinquiria/formats";
import { PDF_LIMITS } from "./pdf.js";
import { loadPdfjs } from "./pdfjs.js";

/** The first page of a work, from what its reference says ("1234–1245"); nothing for the number of an article. */
export function firstPageOf(pages: string | undefined): number | undefined {
  const first = /^\s*(\d{1,6})\s*[-–—]/.exec(pages ?? "")?.[1];
  return first === undefined ? undefined : Number(first);
}

/** The part of a page, at its top and at its foot, where its number is. */
const EDGE = 0.13;

interface Item {
  readonly str?: string;
  readonly width?: number;
  readonly transform?: readonly number[];
}

/** The lines of the top and the foot, with what is far apart on one line as two. */
function linesAtTheEdges(items: readonly Item[], view: readonly number[]): string[] {
  const [, bottom = 0, , top = 0] = view;
  const high = top - bottom;
  const placed = items.flatMap(({ str = "", width = 0, transform = [] }) => {
    const [a = 0, b = 0, , , x = 0, y = 0] = transform;
    const at = (y - bottom) / high;
    const flat = Math.abs(b) < Math.abs(a) * 0.05;
    return str.trim() === "" || !flat || (at > EDGE && at < 1 - EDGE)
      ? []
      : [{ str, x, y, end: x + width, size: Math.abs(a) }];
  });
  placed.sort((one, other) => other.y - one.y || one.x - other.x);
  const rows: (typeof placed)[] = [];
  for (const one of placed) {
    const row = rows.at(-1);
    if (row?.[0] !== undefined && Math.abs(row[0].y - one.y) <= one.size * 0.3) row.push(one);
    else rows.push([one]);
  }
  return [...rows.slice(0, 4), ...rows.slice(4).slice(-4)].flatMap((row) => {
    row.sort((one, other) => one.x - other.x);
    const lines: string[] = [];
    let end = Number.NEGATIVE_INFINITY;
    for (const { str, x, end: its, size } of row) {
      const gap = x - end;
      if (gap > size * 1.5) lines.push(str);
      else lines.push(`${lines.pop() ?? ""}${gap > size * 0.15 ? " " : ""}${str}`);
      end = its;
    }
    return lines;
  });
}

/** What a PDF says of the numbers of its pages: the top and the foot of those that were read, by their place. */
export interface PdfEdges {
  readonly count: number;
  /** The names that the PDF gives to its pages. */
  readonly labels?: readonly string[];
  readonly lines: Readonly<Record<number, readonly string[]>>;
}

/** The pages that say the number of this one: those near it that the PDF has. */
const pagesNear = (page: number, count: number): number[] =>
  Array.from({ length: 2 * NEAR + 1 }, (_, i) => page - NEAR + i).filter(
    (at) => at >= 1 && at <= count,
  );
/** Whether what was read is enough to say the number of a page. */
export const saysPage = ({ count, lines }: PdfEdges, page: number): boolean =>
  pagesNear(page, count).every((at) => lines[at] !== undefined);

/** The tops and the feet of the pages that say the numbers of these ones, with those that were read `before`. */
export async function pdfEdges(
  pdf: Uint8Array,
  wanted: readonly number[],
  before?: PdfEdges,
): Promise<PdfEdges> {
  const lib = await loadPdfjs();
  const task = lib.getDocument({
    data: new Uint8Array(pdf),
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
  });
  const timer = setTimeout(() => void task.destroy().catch(() => {}), PDF_LIMITS.timeoutMs);
  try {
    const doc = await task.promise;
    const labels = before?.labels ?? (await doc.getPageLabels()) ?? undefined;
    const lines: Record<number, readonly string[]> = { ...before?.lines };
    for (const page of new Set(wanted.flatMap((one) => pagesNear(one, doc.numPages)))) {
      if (lines[page] !== undefined) continue;
      const one = await doc.getPage(page);
      const { items } = await one.getTextContent();
      lines[page] = linesAtTheEdges(items as Item[], one.view);
      one.cleanup();
    }
    return { count: doc.numPages, ...(labels && { labels }), lines };
  } finally {
    clearTimeout(timer);
    await task.destroy().catch(() => {});
  }
}

/**
 * What a page prints as its number: `null` for one that is not of the numbered ones, and nothing where it is not told. `first` is the
 * first page of the work, as its reference says.
 */
export function printedOfPdf(
  { count, labels, lines }: PdfEdges,
  page: number,
  first?: number,
): string | null | undefined {
  if (page < 1 || page > count) return undefined;
  const near = pagesNear(page, count).map(
    (at): PageEdges => ({ page: at, lines: lines[at] ?? [] }),
  );
  return printedPage(near, page, { labels, first });
}

/** The same of several pages, by their place in the PDF; one that is not told is not there. */
export async function printedPages(
  pdf: Uint8Array,
  wanted: readonly number[],
  first?: number,
): Promise<ReadonlyMap<number, string | null>> {
  const edges = await pdfEdges(pdf, wanted);
  return new Map(
    wanted.flatMap((page) => {
      const said = printedOfPdf(edges, page, first);
      return said === undefined ? [] : [[page, said] as const];
    }),
  );
}
