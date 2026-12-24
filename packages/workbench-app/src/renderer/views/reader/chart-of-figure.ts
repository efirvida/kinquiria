import {
  type ChartFile,
  type ChartSource,
  type PrintedWord,
  proposeAxes,
} from "@kinquiria/formats";
import type { Rect } from "@kinquiria/library/annotations";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { drawFigure } from "./figure-picture";
import { readPage, URGENCY } from "./page-work";
import { loadPdfjs } from "./pdf";

/** The most the longer side of the picture has: enough to choose a place of a mark, and small enough to keep. */
const LONGEST = 1800;
/** How much larger than on the page a figure is measured. */
const LARGER = 4;

/** The words printed inside a box of a page, by their places on the picture of the box. */
async function wordsIn(
  doc: PDFDocumentProxy,
  number: number,
  [x, y, width, height]: Rect,
  scale: number,
): Promise<PrintedWord[]> {
  const [pdfjs, page, { content }] = await Promise.all([
    loadPdfjs(),
    doc.getPage(number),
    readPage(doc, number),
  ]);
  const viewport = page.getViewport({ scale, offsetX: -x * scale, offsetY: -y * scale });
  return content.items.flatMap((item) => {
    if (!("str" in item) || item.str.trim() === "") return [];
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = pdfjs.Util.transform(
      viewport.transform,
      item.transform,
    );
    const upright = Math.abs(b) > Math.abs(a);
    const high = Math.hypot(c, d);
    const long = item.width * scale;
    // What is seen of a digit is about seven tenths of its size, over the line it stands on.
    const cap = high * 0.7;
    const word: PrintedWord = upright
      ? { text: item.str, left: e - cap, right: e, top: f - long, bottom: f, upright }
      : { text: item.str, left: e, right: e + long, top: f - cap, bottom: f };
    const [cx, cy] = [(word.left + word.right) / 2, (word.top + word.bottom) / 2];
    return cx >= 0 && cy >= 0 && cx <= width * scale && cy <= height * scale ? [word] : [];
  });
}

/** What a figure of a page starts as (ADR-0082): its picture, and its axes when the page has their numbers as text. */
export async function chartOfFigure(
  doc: PDFDocumentProxy,
  page: number,
  rect: Rect,
  source: ChartSource,
  firstSeries: string,
): Promise<{ chart: ChartFile; picture: string }> {
  const [x, y, width, height] = rect;
  const scale = Math.min(LARGER, LONGEST / Math.max(width, height, 1));
  const canvas = await drawFigure(doc, page, rect, {
    scale,
    colours: undefined,
    urgency: URGENCY.inView,
  });
  // The picture can be smaller than what was asked. A page whose words cannot be read still has a picture.
  const axes = proposeAxes(
    await wordsIn(doc, page, rect, canvas.width / width).catch(() => []),
    canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height),
  );
  const none = { label: "", scale: "linear", known: [] } as const;
  return {
    picture: canvas.toDataURL("image/png"),
    chart: {
      version: 1,
      kind: "points",
      source: { ...source, page, box: [x, y, width, height] },
      // The server names the picture.
      picture: { path: "picture.png", width: canvas.width, height: canvas.height },
      x: axes.x ?? none,
      y: axes.y ?? none,
      series: [{ name: firstSeries, axis: "y", points: [] }],
    },
  };
}
