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
import { Icon } from "../../ui/Icon";
import { type Match, type PageText, pageRects, selectionRange } from "./anchor";
import { boxesOfRange, pointOfBoundary, rectsOfTextRange } from "./dom";
import { drawPage } from "./page-colours";
import { readPage, URGENCY, workOf } from "./page-work";
import { quoteIn } from "./passages";
import { loadPdfjs } from "./pdf";
import type { Annotation, DetectedObject, PageActions, Pending, Tool } from "./types";
import { usePageColours } from "./usePageColours";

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
  actions,
  drawn,
  withText = true,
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
  /** The figures, tables and formulas found on this page: with Highlight or Note on, a click selects one. */
  objects: readonly DetectedObject[];
  activeId: string | undefined;
  pending: Pending | undefined;
  matches: readonly Match[];
  currentMatch: number | undefined;
  /** The page's size at scale 1, once known. */
  onSize(number: number, size: { width: number; height: number }): void;
  actions: PageActions;
  /** The box the Area tool drew and that is still there. */
  drawn?: Pending | undefined;
  /** Other pages of the PDF have text, so a page without any says so. */
  withText?: boolean | undefined;
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const { onPending, onSelected, onArea, onMenu, onOpenAnnotation } = actions;
  const colours = usePageColours();
  const objectName: Record<DetectedObject["kind"], string> = {
    figure: t`Figure`,
    table: t`Table`,
    formula: t`Formula`,
    image: t`Image`,
  };
  const article = useRef<HTMLElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<
    PageInfo & { divs: HTMLElement[]; spans: Map<Element, number> }
  >();
  const [failure, setFailure] = useState<string>();
  /** The detected object under the pointer, while Highlight or Note is on. */
  const [hover, setHover] = useState<DetectedObject>();
  const objectDown = useRef<DetectedObject | undefined>(undefined);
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
  }, [doc, number]);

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
    annotations.find((item) =>
      item.anchor.rects.some((rect) => contains(rect as unknown as Rect, at.x, at.y)),
    );
  const onClick = (event: { clientX: number; clientY: number }) => {
    const selection = window.getSelection();
    if (selection !== null && !selection.isCollapsed) return;
    const at = pointOf(event.clientX, event.clientY);
    const hit = at === undefined ? undefined : annotationAt(at);
    if (hit !== undefined) onOpenAnnotation(hit.id);
  };

  // A page with no text layer is marked by drawing a region (ADR-0056 decision 7).
  const noText = info !== undefined && !info.hasText;
  // The Area tool draws a box on any page, over a figure, a table or an equation (ADR-0056 decision 7, extended).
  const reading = tool === "hand" || tool === "select";
  const region = tool === "area" || (noText && !reading);
  /** The smallest detected object that holds the point: the cross cursor and the click that selects it. */
  const objectAt = (at: { x: number; y: number }): DetectedObject | undefined =>
    objects
      .filter(
        (item) =>
          at.x >= item.x &&
          at.x <= item.x + item.width &&
          at.y >= item.y &&
          at.y <= item.y + item.height,
      )
      .sort((a, b) => a.width * a.height - b.width * b.height)[0];
  /** The whole object is the passage. */
  const passageOf = (item: DetectedObject): Pending => ({
    page: number,
    rects: [[item.x, item.y, item.width, item.height]],
    words: item.caption ?? "",
  });
  const picksObjects = (tool === "highlight" || tool === "note") && drag === undefined;
  const onPointerDown = (event: ReactPointerEvent) => {
    if (picksObjects && event.button === 0) {
      // Read from where the press is, not from the hover state, which a press right after a move has not caught up with.
      const at = pointOf(event.clientX, event.clientY);
      const pressed = at === undefined ? undefined : objectAt(at);
      if (pressed !== undefined) {
        objectDown.current = pressed;
        return;
      }
    }
    if (!region || event.button !== 0) return;
    const at = pointOf(event.clientX, event.clientY);
    if (at === undefined) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ x0: at.x, y0: at.y, x1: at.x, y1: at.y });
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    if (picksObjects) {
      const at = pointOf(event.clientX, event.clientY);
      const found = at === undefined ? undefined : objectAt(at);
      setHover((now) => (now === found ? now : found));
    }
    if (drag === undefined) return;
    const at = pointOf(event.clientX, event.clientY);
    if (at !== undefined) setDrag({ ...drag, x1: at.x, y1: at.y });
  };
  const onPointerUp = (event: ReactPointerEvent) => {
    const down = objectDown.current;
    objectDown.current = undefined;
    if (down !== undefined && picksObjects) {
      const at = pointOf(event.clientX, event.clientY);
      // A click on the object, not a drag out of it.
      if (at !== undefined && objectAt(at) === down) onPending(passageOf(down));
      return;
    }
    if (drag === undefined) return;
    const rect: Rect = [
      Math.min(drag.x0, drag.x1),
      Math.min(drag.y0, drag.y1),
      Math.abs(drag.x1 - drag.x0),
      Math.abs(drag.y1 - drag.y0),
    ];
    setDrag(undefined);
    if (rect[2] < 6 || rect[3] < 6) return;
    const made = { page: number, rects: [rect], words: "" };
    if (tool === "area") onArea(made, event.clientX, event.clientY);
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

  const px = (value: number) => value * scale;
  /** A mark is named by the words it is on; an area has none. */
  const label = (item: Annotation) =>
    quoteIn(item)?.trim() || t`Marked area on p. ${item.anchor.page}`;

  return (
    <div className="stage" style={{ width }}>
      <article
        ref={article}
        className={`pdf-page rd-page is-${tool}${picksObjects && hover !== undefined ? " is-object" : ""}`}
        aria-label={t`Page ${number} of ${name}`}
        aria-hidden={visible ? undefined : true}
        data-page={number}
        style={{ width, height }}
        onMouseUp={tool === "hand" ? undefined : readSelection}
        onKeyUp={tool === "hand" ? undefined : onKeyUp}
        onClick={onClick}
        onContextMenu={(event) => {
          event.preventDefault();
          const at = pointOf(event.clientX, event.clientY);
          const object = at === undefined ? undefined : objectAt(at);
          onMenu({
            x: event.clientX,
            y: event.clientY,
            made: selectedPassage(),
            annotation: at === undefined ? undefined : annotationAt(at),
            object: object === undefined ? undefined : passageOf(object),
          });
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(undefined)}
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
            pending.rects.map(([x, y, w, h], line) => (
              <mark
                // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one passage are positional
                key={`pending-${line}`}
                className="hl hl-person is-active"
                style={{ left: px(x), top: px(y), width: px(w), height: px(h) }}
              />
            ))}
          {drag === undefined && drawn?.page === number && drawn.rects[0] !== undefined && (
            <span
              className="rd-drag"
              style={{
                left: px(drawn.rects[0][0]),
                top: px(drawn.rects[0][1]),
                width: px(drawn.rects[0][2]),
                height: px(drawn.rects[0][3]),
              }}
            />
          )}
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
            item.anchor.rects.map((rect, line) => (
              <mark
                // biome-ignore lint/suspicious/noArrayIndexKey: a text line can repeat on a page
                key={`${item.id}-${line}`}
                className={`hl hl-person hl-${item.color ?? "yellow"}${item.id === activeId ? " is-active" : ""}`}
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
                }}
              />
            )),
          )}
        </div>
        {annotations
          .filter((item) => item.kind === "note")
          .map((item) => {
            // A passage that has a note carries its sign (ADR-0056 decision 4); the passage is what opens it.
            const last = item.anchor.rects.at(-1);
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
        {picksObjects && hover !== undefined && (
          <div
            className="rd-object"
            aria-hidden="true"
            style={{
              left: px(hover.x),
              top: px(hover.y),
              width: px(hover.width),
              height: px(hover.height),
            }}
          >
            <span className="rd-object-kind">{objectName[hover.kind]}</span>
          </div>
        )}
        <div className="pdf-pageno">{number}</div>
      </article>
      {children}
    </div>
  );
});
