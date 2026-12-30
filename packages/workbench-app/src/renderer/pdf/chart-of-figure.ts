import {
  type Area,
  type ChartFile,
  type ChartSource,
  type DrawnChart,
  drawnChart,
  drawnPanels,
  matrixOf,
  type PrintedWord,
  proposeAxes,
} from "@kinquiria/formats";
import type { Rect } from "@kinquiria/library/annotations";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { drawnShapes } from "./drawn-shapes";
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

/** The series of a figure that is a drawing of the PDF, from its own lines and marks. */
async function drawnIn(
  doc: PDFDocumentProxy,
  number: number,
  [x, y]: Rect,
  scale: number,
  size: { width: number; height: number },
  words: readonly PrintedWord[],
): Promise<{ drawn: DrawnChart | undefined; panels: readonly Area[] }> {
  const [{ OPS }, page] = await Promise.all([loadPdfjs(), doc.getPage(number)]);
  const { transform } = page.getViewport({ scale, offsetX: -x * scale, offsetY: -y * scale });
  const list = await page.getOperatorList();
  const shapes = drawnShapes(list, OPS, matrixOf(transform), size);
  return { drawn: drawnChart(shapes, size, words), panels: drawnPanels(shapes, size) };
}

/**
 * What a figure of a page starts as (ADR-0082): its picture, its axes when the page has their numbers as text, and its series when it
 * is a drawing of the PDF and not a picture.
 */
export async function chartOfFigure(
  doc: PDFDocumentProxy,
  page: number,
  rect: Rect,
  source: ChartSource,
  seriesName: (number: number) => string,
): Promise<{ chart: ChartFile; picture: string }> {
  const [x, y, width, height] = rect;
  const scale = Math.min(LARGER, LONGEST / Math.max(width, height, 1));
  const canvas = await drawFigure(doc, page, rect, {
    scale,
    colours: undefined,
    urgency: URGENCY.inView,
  });
  // The picture can be smaller than what was asked. A page whose words cannot be read still has a picture.
  const words = await wordsIn(doc, page, rect, canvas.width / width).catch(() => []);
  const { drawn, panels } = await drawnIn(
    doc,
    page,
    rect,
    canvas.width / width,
    canvas,
    words,
  ).catch(() => ({ drawn: undefined, panels: [] }));
  const axes = proposeAxes(
    words,
    canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height),
  );
  const seen = { path: "picture.png", width: canvas.width, height: canvas.height };
  const none = { label: "", scale: "linear", known: [] } as const;
  return {
    picture: canvas.toDataURL("image/png"),
    chart: {
      version: 1,
      kind: drawn?.kind ?? "points",
      ...(drawn?.lying && { lying: true }),
      source: { ...source, page, box: [x, y, width, height] },
      // The server names the picture.
      picture: seen,
      ...(panels.length === 0
        ? {}
        : { figure: { picture: seen, box: [x, y, width, height], panels } }),
      x: axes.x ?? none,
      y: axes.y ?? none,
      ...(drawn === undefined ? {} : { area: drawn.area }),
      series: drawn?.series.map(({ name, colour, points }, i) => ({
        name: name ?? seriesName(i + 1),
        axis: "y",
        colour,
        points,
      })) ?? [{ name: seriesName(1), axis: "y", points: [] }],
    },
  };
}
