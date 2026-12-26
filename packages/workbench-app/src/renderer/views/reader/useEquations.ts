import { equationsOfPage, type PrintedText } from "@kinquiria/formats";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useMemo, useState } from "react";
import { objectAt } from "../../pdf/figures";
import { readPage } from "../../pdf/page-work";
import { loadPdfjs } from "../../pdf/pdf";
import type { DetectedObject } from "../../pdf/types";

/** The words of a page and where they stand, in points at scale 1. */
async function wordsOf(doc: PDFDocumentProxy, number: number): Promise<PrintedText[]> {
  const [pdfjs, page, { content }] = await Promise.all([
    loadPdfjs(),
    doc.getPage(number),
    readPage(doc, number),
  ]);
  const { transform } = page.getViewport({ scale: 1 });
  return content.items.flatMap((item): PrintedText[] => {
    if (!("str" in item) || item.str === "") return [];
    const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = pdfjs.Util.transform(
      transform,
      item.transform,
    );
    // What is turned (a stamp at the side of the page) is not of its lines.
    if (Math.abs(b) > Math.abs(a) * 0.05) return [];
    return [
      { text: item.str, x, y, width: item.width, size: Math.hypot(c, d), font: item.fontName },
    ];
  });
}

/**
 * The numbered equations of the pages around the one that is looked at, with what was found in the whole PDF: they are told from
 * the text of each page, when it is near.
 */
export function useEquations(
  doc: PDFDocumentProxy | undefined,
  shown: number,
  objects: ReadonlyMap<number, readonly DetectedObject[]>,
): ReadonlyMap<number, readonly DetectedObject[]> {
  const [found, setFound] = useState<ReadonlyMap<number, readonly DetectedObject[]>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: another PDF has other equations.
  useEffect(() => setFound(new Map()), [doc]);
  useEffect(() => {
    if (doc === undefined) return;
    let live = true;
    for (const page of [shown, shown + 1, shown - 1]) {
      if (page < 1 || page > doc.numPages || found.has(page)) continue;
      wordsOf(doc, page).then(
        (words) => {
          if (!live) return;
          const own = equationsOfPage(words).map(
            ({ label, ...box }): DetectedObject => ({
              page,
              kind: "formula",
              caption: label,
              ...box,
            }),
          );
          setFound((known) => (known.has(page) ? known : new Map(known).set(page, own)));
        },
        // A page whose words cannot be read has none to show: an area can still be marked by hand.
        () => undefined,
      );
    }
    return () => {
      live = false;
    };
  }, [doc, shown, found]);
  return useMemo(() => {
    const all = new Map(objects);
    for (const [page, equations] of found) {
      const known = objects.get(page) ?? [];
      const more = equations.filter(
        ({ x, y, width, height }) =>
          objectAt(known, { x: x + width / 2, y: y + height / 2 }) === undefined,
      );
      if (more.length > 0) all.set(page, [...known, ...more]);
    }
    return all;
  }, [objects, found]);
}
