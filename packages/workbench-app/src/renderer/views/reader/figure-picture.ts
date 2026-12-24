import type { Rect } from "@kinquiria/library/annotations";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageColours } from "./page-colours";
import { drawPage } from "./page-colours";
import { type URGENCY, workOf } from "./page-work";
import { loadPdfjs } from "./pdf";

/** The most pixels of one picture of a figure. */
const MOST_PIXELS = 2 ** 23;

/** Draws one box of a page, apart from the page on screen, after what the queue has for the person first. */
export function drawFigure(
  doc: PDFDocumentProxy,
  page: number,
  [x, y, width, height]: Rect,
  {
    scale,
    colours,
    urgency,
  }: {
    scale: number;
    /** The colours pages are drawn in; none for the figure as its authors printed it. */
    colours: PageColours | undefined;
    urgency: (typeof URGENCY)[keyof typeof URGENCY];
  },
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    workOf(doc).add({
      urgency: () => urgency,
      run: async () => {
        try {
          const [pdfjs, source] = await Promise.all([loadPdfjs(), doc.getPage(page)]);
          const fits = Math.min(scale, Math.sqrt(MOST_PIXELS / Math.max(1, width * height)));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(width * fits));
          canvas.height = Math.max(1, Math.round(height * fits));
          const viewport = source.getViewport({
            scale: fits,
            offsetX: -x * fits,
            offsetY: -y * fits,
          });
          await drawPage(source, pdfjs.OPS, { canvas, viewport, ratio: 1, colours }).promise;
          resolve(canvas);
        } catch (error) {
          reject(error);
        }
      },
    });
  });
}

/** The small pictures already drawn, for the list and the card of the same note. */
const drawn = new WeakMap<PDFDocumentProxy, Map<string, Promise<HTMLCanvasElement>>>();

export function smallPicture(
  doc: PDFDocumentProxy,
  page: number,
  rect: Rect,
  options: Parameters<typeof drawFigure>[3],
): Promise<HTMLCanvasElement> {
  let pictures = drawn.get(doc);
  if (pictures === undefined) {
    pictures = new Map();
    drawn.set(doc, pictures);
  }
  const key = JSON.stringify([page, rect, options.scale, options.colours]);
  let picture = pictures.get(key);
  if (picture === undefined) {
    const held = pictures;
    picture = drawFigure(doc, page, rect, options);
    picture.catch(() => held.delete(key));
    held.set(key, picture);
  }
  return picture;
}
