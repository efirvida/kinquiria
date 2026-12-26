import { type Placement, reanchor } from "@kinquiria/library/annotations";
import { useLingui } from "@lingui/react/macro";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import type { PageText } from "./anchor";
import { readPage, URGENCY, workOf } from "./page-work";
import { isWhole } from "./passages";
import { type OpenedPdf, openPdf, releasePdf } from "./pdf";
import type { ReaderTarget } from "./target";
import type { Annotation } from "./types";

export type Opening =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly message: string }
  | { readonly state: "ready"; readonly pdf: OpenedPdf };

/** Open the PDF the address names; a refusal is kept in words. */
export function useOpenPdf(target: ReaderTarget | undefined): Opening {
  const { t } = useLingui();
  const bridge = useBridge();
  const [opening, setOpening] = useState<Opening>({ state: "loading" });
  const key = JSON.stringify(target);
  /** A refusal from the server reads as it is; a PDF that pdf.js cannot parse is said in words. */
  const messageFor = useRef(messageOf);
  messageFor.current = (error) => {
    const name = (error as { name?: string } | null)?.name;
    if (name === "InvalidPDFException" || name === "FormatError" || name === "MissingPDFException")
      return t`This PDF could not be read: it is damaged or not a PDF.`;
    if (name === "PasswordException")
      return t`This PDF is password-protected, and the reader cannot open it.`;
    return messageOf(error);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `target`.
  useEffect(() => {
    if (target === undefined) {
      setOpening({
        state: "failed",
        message: t`No PDF was named. Open one from a reference or from Files.`,
      });
      return;
    }
    let live = true;
    let opened: PDFDocumentProxy | undefined;
    setOpening({ state: "loading" });
    openPdf(bridge, target).then(
      (pdf) => {
        if (!live) return releasePdf(pdf.doc);
        opened = pdf.doc;
        setOpening({ state: "ready", pdf });
      },
      (error: unknown) => {
        if (live) setOpening({ state: "failed", message: messageFor.current(error) });
      },
    );
    return () => {
      live = false;
      if (opened !== undefined) releasePdf(opened);
    };
  }, [bridge, key]);
  return opening;
}

/** The annotations of the open PDF, and the ways to change them. They come back after every write. */
export function useAnnotations(target: ReaderTarget | undefined, byteHash: string | undefined) {
  const bridge = useBridge();
  const [items, setItems] = useState<readonly Annotation[]>([]);
  const [error, setError] = useState<string>();
  const where = useMemo(
    () =>
      target === undefined
        ? undefined
        : "ref" in target
          ? { qualifiedRef: target.ref }
          : { path: target.path },
    [target],
  );
  const whereKey = JSON.stringify(where);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `whereKey` stands for `where`.
  const reload = useCallback(async () => {
    if (where === undefined || byteHash === undefined) return;
    try {
      setItems((await bridge.request("annotations.list", { ...where, byteHash })).annotations);
      setError(undefined);
    } catch (failure) {
      setError(messageOf(failure));
    }
  }, [bridge, whereKey, byteHash]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEvent("annotations.changed", () => void reload());
  return { items, error, reload, where };
}

/** A PDF of at most this many pages has its text read in the background; a longer one only when something needs it. */
export const SCAN_ALL_UP_TO = 60;
/** How many pages are read before the reader hears of them. */
const READ_STEP = 8;

/**
 * The text of every page, read in the background: search, re-anchoring and the "text layer" status use it.
 * Reading a page's text fetches the page, so for a long PDF it waits until `enabled` (a search, or a note made
 * on another revision, or it is a scan) and a large file is otherwise read by the pages that are drawn (ADR-0056 decision 5).
 */
export function usePageTexts(doc: PDFDocumentProxy | undefined, enabled: boolean, turn: number) {
  const texts = useRef(new Map<number, PageText>());
  const [scanned, setScanned] = useState(0);
  const [withText, setWithText] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new document, or a new text of it, resets the text map.
  useEffect(() => {
    texts.current = new Map();
    setScanned(0);
    setWithText(0);
  }, [doc, turn]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text of the same document is read again.
  useEffect(() => {
    if (doc === undefined || !enabled) return;
    let live = true;
    let found = 0;
    let forget = () => {};
    const read = (number: number) => {
      forget = workOf(doc).add({
        urgency: () => URGENCY.background,
        run: async () => {
          // A page that cannot be read is one without text.
          const text = (await readPage(doc, number).catch(() => undefined))?.text;
          if (!live) return;
          if (text !== undefined) texts.current.set(number, text);
          if (text !== undefined && text.text.trim() !== "") found += 1;
          const last = number === doc.numPages;
          // What was read is said now and then: each time, the whole reader is drawn again.
          if (last || number % READ_STEP === 0) {
            setScanned(number);
            setWithText(found);
          }
          if (!last) read(number + 1);
        },
      });
    };
    read(1);
    return () => {
      live = false;
      forget();
    };
  }, [doc, enabled, turn]);
  return { texts: texts.current, scanned, withText };
}

/** Where each annotation of another revision of the PDF is now (ADR-0056 decision 3); none until every page is read. */
export function usePlacements(
  items: readonly Annotation[],
  pdf: OpenedPdf | undefined,
  texts: ReadonlyMap<number, PageText>,
  scanned: number,
): ReadonlyMap<string, Placement> {
  return useMemo(() => {
    const placed = new Map<string, Placement>();
    if (pdf === undefined || scanned < pdf.pages) return placed;
    for (const item of items) {
      // A note on the whole source has no place to lose.
      if (item.current || isWhole(item)) continue;
      placed.set(
        item.id,
        reanchor(
          {
            asset: item.anchor.asset,
            page: item.anchor.page,
            selectors: item.anchor.selectors as never,
            rects: item.anchor.rects as never,
          },
          pdf.byteHash,
          (page) => texts.get(page),
          pdf.pages,
        ),
      );
    }
    return placed;
  }, [items, pdf, texts, scanned]);
}
