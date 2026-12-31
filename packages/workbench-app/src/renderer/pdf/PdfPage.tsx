import type { Rect } from "@kinquiria/library/annotations";
import { Trans, useLingui } from "@lingui/react/macro";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  type CSSProperties,
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../ui/Icon";
import { type Match, type PageText, pageRects, selectionRange, wholeLines } from "./anchor";
import { ChosenFigure } from "./ChosenFigure";
import { boxesOfRange, pointOfBoundary, rectsOfTextRange } from "./dom";
import { LEAST_SIDE, objectAt, regionOf } from "./figures";
import { drawPage } from "./page-colours";
import { readPage, URGENCY, workOf } from "./page-work";
import { isRegion, quoteIn } from "./passages";
import { loadPdfjs } from "./pdf";
import type { Annotation, DetectedObject, PageActions, Pending, Tool } from "./types";
import { useFigureName, useObjectName } from "./useFigureName";
import { usePageColours } from "./usePageColours";

/** Where a mark is drawn: its lines, or the box of its figure. */
const linesOf = (item: Annotation): readonly Rect[] => {
  const rects = item.anchor.rects as unknown as readonly Rect[];
  return isRegion(item) ? rects : wholeLines(rects);
};

export interface PageInfo {
  readonly text: PageText;
  readonly hasText: boolean;
}

/** How long the zoom rests before the page is painted at its new size, in milliseconds. */
const ZOOM_RESTS = 140;
/** The largest picture of one page. Beyond it the page is painted a little less sharp instead of filling the memory. */
const MOST_PIXELS = 2 ** 24;
/** The words are measured large, where a letter's width is not rounded to the pixel, so they fit at every zoom. */
const MEASURED_AT = 4;

const contains = (rect: Rect, x: number, y: number) =>
  x >= rect[0] && x <= rect[0] + rect[2] && y >= rect[1] && y <= rect[1] + rect[3];

/**
 * One page of the PDF: the canvas pdf.js draws, its text layer (so words can be selected and found),
 * the person's highlights and the search matches over it, and `children` (the popover) inside the stage.
 */
export const PdfPage = memo(function PdfPage({
  doc,
  name,
  number,
  scale,
  width,
  height,
  visible,
  tool,
  annotations,
  objects,
  activeId,
  pending,
  matches,
  currentMatch,
  onSize,
  onMatch,
  actions,
  chosen,
  withText = true,
  textTurn = 0,
  children,
}: {
  doc: PDFDocumentProxy;
  /** The short name of the PDF, for the page's name ("Page 3 of Okonkwo 2019"). */
  name: string;
  number: number;
  scale: number;
  /** The page's size now (the column's layout): the page is laid out at this size before and while it is drawn. */
  width: number;
  height: number;
  /** In view: the page is named for assistive technology only while it is. */
  visible: boolean;
  /** Hand only reads: a selection or a drawn region creates nothing. */
  tool: Tool;
  annotations: readonly Annotation[];
  /** The figures, tables and formulas found on this page: with the hand or the Figure tool, a click takes one. */
  objects: readonly DetectedObject[];
  activeId: string | undefined;
  pending: Pending | undefined;
  matches: readonly Match[];
  currentMatch: number | undefined;
  /** The page's size at scale 1, once known. */
  onSize(number: number, size: { width: number; height: number }): void;
  /** Where the match that is shown is, in points, once the page is drawn; undefined when there is none any more. Always the same function. */
  onMatch?(number: number, match: { y: number; height: number } | undefined): void;
  actions: PageActions;
  /** The figure or the box that is chosen on this page. */
  chosen?: Pending | undefined;
  /** Other pages of the PDF have text, so a page without any says so. */
  withText?: boolean | undefined;
  /** Changes when the pages have a new text: that of a scan was read. */
  textTurn?: number | undefined;
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const { onPending, onSelected, onFigure, onMenu, onOpenAnnotation } = actions;
  const colours = usePageColours();
  const objectName = useObjectName();
  const figureName = useFigureName();
  const article = useRef<HTMLElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<
    PageInfo & { divs: HTMLElement[]; spans: Map<Element, number> }
  >();
  const [failure, setFailure] = useState<string>();
  /** The last press drew a box: the click that ends it is not one on what is under it. */
  const boxed = useRef(false);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number }>();

  // Read by the queue when it chooses what goes next.
  const seen = useRef(visible);
  seen.current = visible;
  // The page is painted again once the zoom rests; until then the picture there is stretches with it.
  const [painted, setPainted] = useState(scale);
  useEffect(() => {
    if (painted === scale) return;
    const rests = setTimeout(() => setPainted(scale), ZOOM_RESTS);
    return () => clearTimeout(rests);
  }, [scale, painted]);
  const failed = useCallback(
    (error: unknown) => {
      if ((error as { name?: string } | null)?.name === "RenderingCancelledException") return;
      setFailure(error instanceof Error ? error.message : t`This page could not be drawn`);
    },
    [t],
  );
  const latest = useRef({ onSize, failed });
  latest.current = { onSize, failed };

  // The picture of the page. A new one is made beside the old one and takes its place when it is whole.
  useEffect(() => {
    let task: { cancel(): void } | undefined;
    let cancelled = false;
    setFailure(undefined);
    const forget = workOf(doc).add({
      urgency: () => (seen.current ? URGENCY.inView : URGENCY.near),
      run: async () => {
        try {
          const pdfjs = await loadPdfjs();
          const page = await doc.getPage(number);
          const host = paper.current;
          if (cancelled || host === null) return;
          const native = page.getViewport({ scale: 1 });
          latest.current.onSize(number, { width: native.width, height: native.height });
          const viewport = page.getViewport({ scale: painted });
          const ratio = Math.min(
            window.devicePixelRatio || 1,
            Math.sqrt(MOST_PIXELS / (viewport.width * viewport.height)),
          );
          const element = document.createElement("canvas");
          element.className = "rd-canvas";
          element.width = Math.floor(viewport.width * ratio);
          element.height = Math.floor(viewport.height * ratio);
          // The first picture is seen as it is painted.
          if (host.firstChild === null) host.append(element);
          const render = drawPage(page, pdfjs.OPS, { canvas: element, viewport, ratio, colours });
          task = render;
          await render.promise;
          if (cancelled) return;
          // For who waits to show the page until it is there (the PDF of a new build).
          element.dataset.drawn = "";
          if (host.firstChild !== element) host.replaceChildren(element);
        } catch (error) {
          if (!cancelled) latest.current.failed(error);
        }
      },
    });
    return () => {
      cancelled = true;
      forget();
      task?.cancel();
    };
  }, [doc, number, painted, colours]);

  // The words over it, laid out once: they grow and shrink with the page by a property of the layer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text of the same page is laid out again.
  useEffect(() => {
    let cancelled = false;
    const forget = workOf(doc).add({
      urgency: () => (seen.current ? URGENCY.inView : URGENCY.near),
      run: async () => {
        try {
          const [pdfjs, page, { content, text }] = await Promise.all([
            loadPdfjs(),
            doc.getPage(number),
            readPage(doc, number),
          ]);
          if (cancelled) return;
          // pdf.js measures each word as it places it. Out of the document, that does not make the browser work out the
          // styles of the whole application for every word.
          const apart = document.createElement("div");
          const words = new pdfjs.TextLayer({
            textContentSource: content,
            container: apart,
            viewport: page.getViewport({ scale: MEASURED_AT }),
          });
          await words.render();
          const host = layer.current;
          if (cancelled || host === null) return;
          host.style.setProperty(
            "--min-font-size",
            apart.style.getPropertyValue("--min-font-size") || "1",
          );
          host.replaceChildren(...apart.childNodes);
          const divs = words.textDivs;
          setInfo({
            text,
            hasText: text.text.trim() !== "",
            divs,
            spans: new Map<Element, number>(divs.map((div, index) => [div, index])),
          });
        } catch (error) {
          if (!cancelled) latest.current.failed(error);
        }
      },
    });
    return () => {
      cancelled = true;
      forget();
    };
  }, [doc, number, textTurn]);

  /** A point of the page in PDF points at scale 1. */
  const pointOf = useCallback(
    (clientX: number, clientY: number) => {
      const box = article.current?.getBoundingClientRect();
      return box === undefined
        ? undefined
        : { x: (clientX - box.left) / scale, y: (clientY - box.top) / scale };
    },
    [scale],
  );

  /** The passage selected in this page, as the annotations take it. */
  const selectedPassage = useCallback((): Pending | undefined => {
    const selection = window.getSelection();
    const host = layer.current;
    const box = article.current?.getBoundingClientRect();
    if (
      info === undefined ||
      selection === null ||
      selection.rangeCount === 0 ||
      host === null ||
      box === undefined
    )
      return undefined;
    if (selection.isCollapsed) return undefined;
    const range = selection.getRangeAt(0);
    const a = pointOfBoundary(host, info.spans, range.startContainer, range.startOffset, false);
    const b = pointOfBoundary(host, info.spans, range.endContainer, range.endOffset, true);
    if (a === undefined || b === undefined) return undefined;
    const found = selectionRange(info.text, a, b);
    if (found === undefined) return undefined;
    const rects = pageRects(
      rectsOfTextRange(info.divs, info.text, found.start, found.end),
      box,
      scale,
    );
    const fallback = pageRects(boxesOfRange(range), box, scale);
    const chosen = rects.length > 0 ? rects : fallback;
    if (chosen.length === 0) return undefined;
    return {
      page: number,
      rects: chosen,
      quote: { pageText: info.text.text, start: found.start, end: found.end },
      words: info.text.text.slice(found.start, found.end),
    };
  }, [info, number, scale]);

  const readSelection = useCallback(() => {
    const made = selectedPassage();
    if (tool === "select") onSelected(made);
    else if (made !== undefined) onPending(made);
  }, [selectedPassage, onPending, onSelected, tool]);

  // A selection made with the keyboard (Shift + arrows) is read when the keys are released.
  const onKeyUp = (event: ReactKeyboardEvent) => {
    if (event.shiftKey || event.key === "Shift") readSelection();
  };

  const annotationAt = (at: { x: number; y: number }) =>
    annotations.find((item) => linesOf(item).some((rect) => contains(rect, at.x, at.y)));
  const onClick = (event: { target: EventTarget; clientX: number; clientY: number }) => {
    const selection = window.getSelection();
    if (boxed.current || (selection !== null && !selection.isCollapsed)) return;
    const at = pointOf(event.clientX, event.clientY);
    if (at === undefined) return;
    const hit = annotationAt(at);
    if (hit !== undefined) return onOpenAnnotation(hit.id);
    const object = figureAt(event);
    // A press inside the box a person drew leaves it as it is.
    if (object === undefined && chosen?.rects.some((rect) => contains(rect, at.x, at.y))) return;
    onFigure(object === undefined ? undefined : regionOf(object));
  };

  // A page with no text layer is marked by drawing a region (ADR-0056 decision 7).
  const noText = info !== undefined && !info.hasText;
  // The Figure tool draws a box on any page, round a figure, a table or an equation that was not found.
  const reading = tool === "hand" || tool === "select";
  const region = tool === "figure" || (noText && !reading);
  /**
   * The hand and the Figure tool take a figure whole, and so does Select where there is no word: what is written in a table is
   * selected as text. The signs of an equation are not words. Highlight and Note go over it.
   */
  const takesFigures = reading || tool === "figure";
  const [near, setNear] = useState<DetectedObject>();
  const figureAt = (event: { target: EventTarget; clientX: number; clientY: number }) => {
    if (!takesFigures) return undefined;
    const at = pointOf(event.clientX, event.clientY);
    const found = at === undefined ? undefined : objectAt(objects, at);
    const onWord =
      event.target instanceof Element && event.target.closest(".rd-text span") !== null;
    return tool === "select" && onWord && found?.kind !== "formula" ? undefined : found;
  };
  const onPointerDown = (event: ReactPointerEvent) => {
    boxed.current = false;
    if (!region || event.button !== 0) return;
    const at = pointOf(event.clientX, event.clientY);
    if (at === undefined) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ x0: at.x, y0: at.y, x1: at.x, y1: at.y });
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    if (drag === undefined) return;
    const at = pointOf(event.clientX, event.clientY);
    if (at !== undefined) setDrag({ ...drag, x1: at.x, y1: at.y });
  };
  const onPointerUp = () => {
    if (drag === undefined) return;
    const rect: Rect = [
      Math.min(drag.x0, drag.x1),
      Math.min(drag.y0, drag.y1),
      Math.abs(drag.x1 - drag.x0),
      Math.abs(drag.y1 - drag.y0),
    ];
    setDrag(undefined);
    // Less is a press, and the click that follows it takes the figure under it.
    if (rect[2] < LEAST_SIDE || rect[3] < LEAST_SIDE) return;
    boxed.current = true;
    const made = { page: number, rects: [rect], words: "" };
    if (tool === "figure") onFigure(made);
    else onPending(made);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: a place is in points of the page, so the zoom does not change it.
  const matchRects = useMemo(() => {
    const box = article.current?.getBoundingClientRect();
    if (info === undefined || box === undefined || matches.length === 0) return [];
    // The scale the words have on screen now, which a zoom under way is about to change.
    const now = (box.width / width) * scale;
    return matches.map((match) =>
      pageRects(rectsOfTextRange(info.divs, info.text, match.start, match.end), box, now),
    );
  }, [info, matches]);

  const [, matchY, , matchHeight] =
    (currentMatch === undefined ? undefined : matchRects[currentMatch]?.[0]) ?? [];
  const isPlaced = matchY !== undefined && matchHeight !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another match on the same line is another match.
  useEffect(() => {
    if (!isPlaced) return;
    onMatch?.(number, { y: matchY, height: matchHeight });
    return () => onMatch?.(number, undefined);
  }, [isPlaced, matchY, matchHeight, currentMatch, number, onMatch]);

  const px = (value: number) => value * scale;
  /** A mark is named by the words it is on; an area has none. */
  const label = (item: Annotation) =>
    quoteIn(item)?.trim() || figureName(item.anchor.rects[0], objects);

  return (
    <div className="stage" style={{ width }}>
      <article
        ref={article}
        className={`pdf-page rd-page is-${tool}`}
        aria-label={t`Page ${number} of ${name}`}
        aria-hidden={visible ? undefined : true}
        data-page={number}
        style={{ width, height }}
        onMouseUp={tool === "hand" ? undefined : readSelection}
        onKeyUp={tool === "hand" ? undefined : onKeyUp}
        // Under Select the figures let the pointer through, so that a word over them can be selected.
        onMouseMove={
          tool === "select" && objects.length > 0
            ? (event) => setNear(event.buttons === 0 ? figureAt(event) : undefined)
            : undefined
        }
        onMouseLeave={() => setNear(undefined)}
        onClick={onClick}
        onCopy={(event) => {
          // What is copied is what a note quotes. A selection that goes on in another page is the browser's.
          const made = selectedPassage();
          if (made === undefined) return;
          event.preventDefault();
          event.clipboardData.setData("text/plain", made.words);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          const at = pointOf(event.clientX, event.clientY);
          const object = at === undefined ? undefined : objectAt(objects, at);
          onMenu({
            x: event.clientX,
            y: event.clientY,
            made: selectedPassage(),
            annotation: at === undefined ? undefined : annotationAt(at),
            object: object === undefined ? undefined : regionOf(object),
          });
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <div ref={paper} className="rd-paper" />
        <div className="rd-marks" aria-hidden="true">
          {matchRects.map((lines, index) =>
            lines.map(([x, y, w, h], line) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: matches are positional
                key={`${index}-${line}`}
                className={`rd-match${index === currentMatch ? " is-current" : ""}`}
                style={{ left: px(x), top: px(y), width: px(w), height: px(h) }}
              />
            )),
          )}
          {pending?.page === number &&
            pending.quote !== undefined &&
            pending.rects.map(([x, y, w, h], line) => (
              <mark
                // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one passage are positional
                key={`pending-${line}`}
                className="hl hl-person is-active"
                style={{ left: px(x), top: px(y), width: px(w), height: px(h) }}
              />
            ))}
          {drag !== undefined && (
            <span
              className="rd-drag"
              style={{
                left: px(Math.min(drag.x0, drag.x1)),
                top: px(Math.min(drag.y0, drag.y1)),
                width: px(Math.abs(drag.x1 - drag.x0)),
                height: px(Math.abs(drag.y1 - drag.y0)),
              }}
            />
          )}
        </div>
        <div className="rd-marks">
          {annotations.map((item) =>
            linesOf(item).map((rect, line) => (
              <mark
                // biome-ignore lint/suspicious/noArrayIndexKey: a text line can repeat on a page
                key={`${item.id}-${line}`}
                // On a figure the mark is a frame: a wash of colour would change what the figure shows.
                className={`${isRegion(item) ? "rd-region is-framed" : `hl hl-person hl-${item.color ?? "yellow"}`}${item.id === activeId ? " is-active" : ""}`}
                data-note={item.id}
                {...(line === 0
                  ? {
                      // The click is the page's, which knows what is under the pointer; the keyboard's is here.
                      role: "button",
                      tabIndex: 0,
                      "aria-label": label(item),
                      onKeyDown: (event: ReactKeyboardEvent) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        event.stopPropagation();
                        onOpenAnnotation(item.id);
                      },
                    }
                  : {})}
                style={{
                  left: px(rect[0] ?? 0),
                  top: px(rect[1] ?? 0),
                  width: px(rect[2] ?? 0),
                  height: px(rect[3] ?? 0),
                  ...(isRegion(item)
                    ? ({ "--fr": `var(--hl-${item.color ?? "yellow"}-rule)` } as CSSProperties)
                    : {}),
                }}
              >
                {isRegion(item) && item.kind === "note" && (
                  <span className="rd-frame-sign" aria-hidden="true">
                    <Icon name="sticky-note" />
                  </span>
                )}
              </mark>
            )),
          )}
        </div>
        {annotations
          .filter((item) => item.kind === "note" && !isRegion(item))
          .map((item) => {
            // A passage that has a note carries its sign (ADR-0056 decision 4); the passage is what opens it.
            const last = linesOf(item).at(-1);
            if (last === undefined) return null;
            return (
              <span
                key={`mark-${item.id}`}
                className="rd-note-mark"
                aria-hidden="true"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenAnnotation(item.id);
                }}
                style={{ left: px((last[0] ?? 0) + (last[2] ?? 0)) + 2, top: px(last[1] ?? 0) }}
              >
                <Icon name="sticky-note" />
              </span>
            );
          })}
        <div
          ref={layer}
          className="rd-text"
          lang="en"
          style={{ "--total-scale-factor": scale } as CSSProperties}
        />
        {noText && withText && !failure && (
          <p className="rd-no-text" role="status">
            <Icon name="info" />
            <span>
              <Trans>
                This page has no text, so nothing on it can be selected or searched. You can still
                mark an area and note it.
              </Trans>
            </span>
          </p>
        )}
        {failure !== undefined && (
          <p className="rd-no-text notice is-error" role="alert">
            <Icon name="alert" />
            {failure}
          </p>
        )}
        {takesFigures &&
          objects.map((item) => (
            <div
              key={`${item.kind} ${item.x} ${item.y}`}
              className={item === near ? "rd-region is-near" : "rd-region"}
              aria-hidden="true"
              style={{
                left: px(item.x),
                top: px(item.y),
                width: px(item.width),
                height: px(item.height),
              }}
            >
              <span className="rd-region-name">{objectName(item)}</span>
            </div>
          ))}
        {chosen?.rects[0] !== undefined && drag === undefined && (
          <ChosenFigure
            rect={chosen.rects[0]}
            name={figureName(chosen.rects[0], objects)}
            scale={scale}
            page={{ width: width / scale, height: height / scale }}
            pointOf={pointOf}
            onChange={(rect) => onFigure({ ...chosen, rects: [rect] })}
          />
        )}
        <div className="pdf-pageno">{number}</div>
      </article>
      {children}
    </div>
  );
});
