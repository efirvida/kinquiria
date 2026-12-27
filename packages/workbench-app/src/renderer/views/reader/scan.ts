/**
 * The text of a scan, read from the pictures of its pages when the person asks. Its lines become the text of the page as pdf.js
 * would give it, so that selecting, finding, noting and quoting are the same as in any other PDF.
 */
import type { Events, Methods } from "@kinquiria/workbench-server/protocol";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { TextContent } from "pdfjs-dist/types/src/display/api";
import { useCallback, useEffect, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import { readFromScan, readPage } from "../../pdf/page-work";
import type { OpenedPdf } from "../../pdf/pdf";

type ScanPage = Methods["reader.scan.page"]["result"];
export type ScanStatus = Methods["reader.scan"]["result"];
export type ScanReading = Events["reader.scan.changed"];
export type ScanLanguage = Methods["reader.scan.read"]["params"]["language"];

const FONT = "scan";
/** How much of the height of a line stands over the line it is written on. */
const ASCENT = 0.8;

/** `toPdf` takes a point of the page as it is seen, from its top left, to the space of the PDF. */
export function contentOfScan(
  { lines }: ScanPage,
  toPdf: (x: number, y: number) => readonly number[],
): TextContent {
  return {
    lang: null,
    styles: {
      [FONT]: { ascent: ASCENT, descent: ASCENT - 1, vertical: false, fontFamily: "sans-serif" },
    },
    items: lines.map(({ text, x, y, width, height }) => {
      const base = y + height * ASCENT;
      const [ax = 0, ay = 0] = toPdf(x, base);
      const [bx = 0, by = 0] = toPdf(x + height, base);
      const [cx = 0, cy = 0] = toPdf(x, base - height);
      return {
        str: text,
        dir: "ltr",
        width,
        height,
        // A page can be turned: the line goes the way the reader sees it.
        transform: [bx - ax, by - ay, cx - ax, cy - ay, ax, ay],
        fontName: FONT,
        hasEOL: true,
      };
    }),
  };
}

/** A long PDF is not read whole to know whether it is a scan: its first pages say it. */
const FIRST_PAGES = 3;
export function useBlankStart(doc: PDFDocumentProxy | undefined): boolean {
  const [blank, setBlank] = useState(false);
  useEffect(() => {
    setBlank(false);
    if (doc === undefined) return;
    let live = true;
    const first = Array.from({ length: Math.min(FIRST_PAGES, doc.numPages) }, (_, at) => at + 1);
    Promise.all(first.map((number) => readPage(doc, number))).then(
      (pages) => {
        if (live) setBlank(pages.every(({ text }) => text.text.trim() === ""));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [doc]);
  return blank;
}

/** What is known of the open PDF as a scan. `turn` changes when its pages have a new text. */
export function useScan(pdf: OpenedPdf | undefined, blank: boolean) {
  const bridge = useBridge();
  const [status, setStatus] = useState<ScanStatus>();
  const [reading, setReading] = useState<ScanReading>();
  const [turn, setTurn] = useState(0);
  const asked = pdf !== undefined && (blank || pdf.scanRead === true);
  const load = useCallback(async () => {
    if (pdf === undefined) return;
    const found = await bridge.request("reader.scan", { handle: pdf.handle });
    if (found.read !== undefined) {
      readFromScan(pdf.doc, async (number) => {
        const [page, lines] = await Promise.all([
          pdf.doc.getPage(number),
          bridge.request("reader.scan.page", { handle: pdf.handle, page: number }),
        ]);
        const view = page.getViewport({ scale: 1 });
        const ratio = view.width / lines.width;
        return contentOfScan(lines, (x, y) => view.convertToPdfPoint(x * ratio, y * ratio));
      });
      setTurn((now) => now + 1);
    }
    setStatus(found);
    setReading(found.reading);
  }, [bridge, pdf]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another file starts again.
  useEffect(() => {
    setStatus(undefined);
    setReading(undefined);
  }, [pdf]);
  useEffect(() => {
    if (asked) load().catch(() => undefined);
  }, [asked, load]);
  useEvent("reader.scan.changed", (next) => {
    if (next.byteHash !== pdf?.byteHash) return;
    setReading(next);
    if (next.state === "done")
      load().catch((error: unknown) =>
        setReading({ ...next, state: "failed", error: messageOf(error) }),
      );
  });
  return {
    status,
    reading,
    turn,
    read: async (language: ScanLanguage, download: boolean) => {
      if (pdf === undefined) return;
      // How it goes comes as events only: this answer may arrive after them, and tell what is no longer so.
      await bridge.request("reader.scan.read", {
        handle: pdf.handle,
        language,
        ...(download ? { download: true } : {}),
      });
    },
    stop: () => {
      if (pdf !== undefined)
        bridge.request("reader.scan.stop", { handle: pdf.handle }).catch(() => undefined);
    },
  };
}
