import { buildAnchor, type PdfAnchor, quoteOf } from "@kinquiria/library/annotations";
import { buildPageText, findPassage, pageRects } from "./anchor";
import { rectsOfTextRange } from "./dom";
import { loadPdfjs, type OpenedPdf } from "./pdf";
import type { Annotation } from "./types";

/**
 * The place of a note's words on a page of the open PDF, for a note made on another file of the same source (ADR-0056
 * amendment 3). The page need not be on screen: its text is laid out out of sight, as the reader lays it out, and measured.
 */
export async function placeAgain(
  pdf: OpenedPdf,
  item: Annotation,
  page: number,
): Promise<PdfAnchor | undefined> {
  const quote = quoteOf(item.anchor as unknown as PdfAnchor);
  if (quote === undefined) return undefined;
  const pdfjs = await loadPdfjs();
  const source = await pdf.doc.getPage(page);
  const content = await source.getTextContent();
  const text = buildPageText(
    content.items.filter((part): part is typeof part & { str: string } => "str" in part),
  );
  const found = findPassage(text.text, quote.exact);
  if (found === undefined) return undefined;
  const viewport = source.getViewport({ scale: 1 });
  const host = document.createElement("div");
  host.className = "rd-text";
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    position: "fixed",
    inset: "0 auto auto 0",
    width: `${viewport.width}px`,
    height: `${viewport.height}px`,
    visibility: "hidden",
  });
  host.style.setProperty("--total-scale-factor", "1");
  document.body.append(host);
  try {
    const layer = new pdfjs.TextLayer({ textContentSource: content, container: host, viewport });
    await layer.render();
    const rects = pageRects(
      rectsOfTextRange(layer.textDivs, text, found.start, found.end),
      host.getBoundingClientRect(),
      1,
    );
    if (rects.length === 0) return undefined;
    return buildAnchor({
      asset: pdf.byteHash,
      page,
      rects,
      quote: { pageText: text.text, start: found.start, end: found.end },
    });
  } finally {
    host.remove();
  }
}
