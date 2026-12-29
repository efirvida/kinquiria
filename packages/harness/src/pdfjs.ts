import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { type DrawnPage, PdfSigns } from "@kinquiria/formats";
import type { PageViewport, PDFPageProxy } from "pdfjs-dist";

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<PdfjsModule> | undefined;

/** pdf.js, loaded on first use and once for all: the library is large and most sessions never read a PDF. */
export function loadPdfjs(): Promise<PdfjsModule> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((lib) => {
    // pdf.js does not take Electron's utility process (where the desktop app's server runs) for Node, and then asks for
    // a worker file it cannot guess. Its own worker, loaded into this thread, is what it does in Node.
    lib.GlobalWorkerOptions.workerSrc ||= pathToFileURL(
      createRequire(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
    ).href;
    return lib;
  });
  return pdfjs;
}

export interface PdfjsItem {
  readonly str?: string;
  readonly transform?: readonly number[];
  readonly width?: number;
  readonly fontName?: string;
}
/** What reads the text of the pages of one open document, which must have been opened with `disableFontFace`. */
export type ItemReader = (page: PDFPageProxy) => Promise<{
  /** With the signs that the page shows. */
  readonly items: readonly PdfjsItem[];
  /** As the readings before this one gave them, each that is another. */
  readonly before: readonly (readonly PdfjsItem[])[];
}>;

/** Every text of a PDF that this package gives is read with this, so that a sign is the same in all of them. */
export async function itemReader(
  corrected = true,
  read: { readonly unnamed?: boolean; readonly marks?: boolean } = {},
): Promise<ItemReader> {
  const signs = new PdfSigns((await loadPdfjs()).OPS, read);
  return async (page) => {
    const named = (await page.getTextContent()).items as PdfjsItem[];
    if (!corrected) return { items: named, before: [] };
    const draw = async (): Promise<DrawnPage> => ({
      items: named,
      list: await page.getOperatorList(),
      objects: page.commonObjs,
    });
    return signs.readings(named, draw);
  };
}

/** How many characters set sideways are a table and not the stamp of a margin or the label of an axis. */
const TURNED_TEXT = 200;

/**
 * The views of a page in which what is set sideways on it stands upright: a wide table is often printed so. None for most
 * pages. `turned` is how far the view is turned from the page as it is shown, clockwise.
 */
export function turnedViews(
  page: PDFPageProxy,
  items: readonly PdfjsItem[],
): readonly { readonly turned: 90 | 270; readonly viewport: PageViewport }[] {
  return ([90, 270] as const).flatMap((turned) => {
    const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + turned) % 360 });
    let letters = 0;
    for (const { str = "", transform } of items) {
      if (transform === undefined) continue;
      const [a = 0, b = 0] = multiply(viewport.transform, transform);
      if (a > 0 && Math.abs(b) <= 0.02 * a) letters += str.trim().length;
    }
    return letters < TURNED_TEXT ? [] : [{ turned, viewport }];
  });
}

/** Matrix product `a · b` of two PDF 2×3 affine matrices. */
export function multiply(a: readonly number[], b: readonly number[]): number[] {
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
