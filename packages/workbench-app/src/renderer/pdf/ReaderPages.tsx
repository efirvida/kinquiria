import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ofProject } from "../ui/of-project";
import { PdfPage } from "./PdfPage";
import "./reader.css";
import type { Annotation, DetectedObject, PageActions, PageMatches, Pending, Tool } from "./types";

/** The gap between two pages in the column, and how many pages beyond the ones in view are kept drawn. */
export const PAGE_GAP = 12;
const OVERSCAN = 1;
/** How many pages keep their picture after they leave the view, and the most pixels they may hold between them. */
const KEPT_PAGES = 10;
const KEPT_PIXELS = 48_000_000;
/** A jump shorter than this many screens scrolls smoothly; a longer one lands at once, so a far page does not draw the pages between. */
const SMOOTH_SCREENS = 3;

export interface Size {
  readonly width: number;
  readonly height: number;
}
export const FALLBACK_SIZE: Size = { width: 612, height: 792 };

interface View {
  /** The pages that touch the viewport, and the one with most of its area in it. */
  readonly first: number;
  readonly last: number;
  readonly current: number;
}

/** The first index whose `tops[i] + heights[i]` passes `y` (binary search over a sorted column). */
function firstBelow(tops: readonly number[], heights: readonly number[], y: number): number {
  let low = 0;
  let high = tops.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((tops[middle] ?? 0) + (heights[middle] ?? 0) > y) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * The pages one after another in a scrolling column (reader.html, ADR-0056 decision 13). Every page has its
 * place from the start, so the scroll bar is the whole file's; only the pages near the viewport are drawn
 * (canvas, text layer, marks) and the others are empty slots of the same size.
 */
export interface Jump {
  readonly page: number;
  readonly y?: number | "match" | undefined;
  readonly n: number;
}
/** Where the match that is shown is on its page, in points. */
interface PlacedMatch {
  readonly page: number;
  readonly y: number;
  readonly height: number;
}
/** What a match in view keeps between it and the edge. */
const MATCH_MARGIN = 24;

/** Where each PDF was left, until the window closes: a page, and how far down it. */
const left = ofProject(new Map<string, { readonly page: number; readonly fraction: number }>());

export function ReaderPages({
  doc,
  place,
  pages,
  name,
  zoom,
  tool,
  scroller,
  sizeOf,
  jump,
  annotationsOf,
  matchesOf,
  activeId,
  pending,
  onPage,
  onSize,
  objectsOf,
  actions,
  chosen,
  withText,
  textTurn,
  overlay,
}: {
  doc: PDFDocumentProxy;
  /** What names this PDF: with it, a PDF that is opened again is where it was left. */
  place?: string | undefined;
  pages: number;
  name: string;
  zoom: number;
  tool: Tool;
  /** The scrolling element the column lives in. */
  scroller: RefObject<HTMLDivElement | null>;
  /** A page's size at scale 1. */
  sizeOf(page: number): Size;
  /** Asks the column to go to a page, to a height of it in points or to the match that is shown on it; a new `n` is a new request. */
  jump: Jump | undefined;
  annotationsOf(page: number): readonly Annotation[];
  matchesOf(page: number): PageMatches;
  activeId: string | undefined;
  pending: Pending | undefined;
  /** The page with most of its area in view, as the person scrolls. */
  onPage(page: number): void;
  onSize(page: number, size: Size): void;
  /** The figures, tables and formulas found on a page. */
  objectsOf(number: number): readonly DetectedObject[];
  actions: PageActions;
  /** The figure or the box that is chosen, with its corners to adjust it. */
  chosen?: Pending | undefined;
  /** The PDF has text: a page of it without any says so. A scan is said once, over the pages. */
  withText?: boolean;
  /** Changes when the pages have a new text: that of a scan was read. */
  textTurn?: number | undefined;
  /** What floats over one page: the card of a passage, the bar of a selection. */
  overlay(page: number): ReactNode;
}) {
  const column = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ first: 1, last: 1, current: 1 });
  const locked = useRef(false);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const anchor = useRef({ page: 1, fraction: 0 });
  /**
   * The page that was asked for, and where the scroll was left for it. It is the page shown until the person moves, also when the
   * next one takes as much of the view: a passage at the end of page 11 is on page 11.
   */
  const wanted = useRef<{ readonly page: number; readonly at?: number }>(undefined);

  const { tops, heights } = useMemo(() => {
    const tops: number[] = [];
    const heights: number[] = [];
    let at = 0;
    for (let page = 1; page <= pages; page++) {
      const height = sizeOf(page).height * zoom;
      tops.push(at);
      heights.push(height);
      at += height + PAGE_GAP;
    }
    return { tops, heights };
  }, [pages, zoom, sizeOf]);

  /** Where the column starts inside the scrolling element's content. */
  const base = useCallback((): number => {
    const box = scroller.current;
    const host = column.current;
    if (box === null || host === null) return 0;
    return host.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  }, [scroller]);

  const measure = useCallback(() => {
    const box = scroller.current;
    if (box === null || tops.length === 0) return;
    const top = box.scrollTop - base();
    const bottom = top + box.clientHeight;
    const first = firstBelow(tops, heights, top);
    let last = first;
    let current = first;
    let best = -1;
    for (let index = first; index < tops.length && (tops[index] ?? 0) < bottom; index++) {
      last = index;
      const from = Math.max(top, tops[index] ?? 0);
      const to = Math.min(bottom, (tops[index] ?? 0) + (heights[index] ?? 0));
      if (to - from > best) {
        best = to - from;
        current = index;
      }
    }
    const sought = (wanted.current?.page ?? 0) - 1;
    if (sought >= first && sought <= last) current = sought;
    if (!locked.current) {
      const height = heights[current] ?? 1;
      anchor.current = {
        page: current + 1,
        // Less than nothing when the page begins lower than the view.
        fraction: (top - (tops[current] ?? 0)) / height,
      };
      if (place !== undefined) left.set(place, anchor.current);
    }
    setView((now) =>
      now.first === first + 1 &&
      now.last === last + 1 &&
      (locked.current || now.current === current + 1)
        ? now
        : { first: first + 1, last: last + 1, current: locked.current ? now.current : current + 1 },
    );
  }, [scroller, tops, heights, base, place]);

  // The Hand tool moves the page: dragging it scrolls the column both ways, as a hand on paper. A drag is never a click on what it
  // started over (a highlight, a note), and a press on a control or a card is left to it.
  useEffect(() => {
    const box = scroller.current;
    if (box === null || tool !== "hand") return;
    let from: { x: number; y: number; left: number; top: number; id: number } | undefined;
    let moved = false;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      if (
        event.target.closest(
          "button, a, input, textarea, select, [role=dialog], [role=menu], [role=toolbar], .rd-pop, .rd-handle",
        )
      )
        return;
      from = {
        x: event.clientX,
        y: event.clientY,
        left: box.scrollLeft,
        top: box.scrollTop,
        id: event.pointerId,
      };
      moved = false;
    };
    const onMove = (event: PointerEvent) => {
      if (from === undefined || event.pointerId !== from.id) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) {
        moved = true;
        box.setPointerCapture(from.id);
        box.classList.add("is-panning");
      }
      box.scrollLeft = from.left - dx;
      box.scrollTop = from.top - dy;
    };
    const onUp = (event: PointerEvent) => {
      if (from === undefined || event.pointerId !== from.id) return;
      if (moved) {
        box.releasePointerCapture(from.id);
        box.classList.remove("is-panning");
        const swallow = (click: Event) => {
          click.stopPropagation();
          click.preventDefault();
        };
        box.addEventListener("click", swallow, { capture: true, once: true });
        // A drag that ends with no click event leaves the listener behind: it goes with the next turn.
        setTimeout(() => box.removeEventListener("click", swallow, { capture: true }), 0);
      }
      from = undefined;
    };
    box.addEventListener("pointerdown", onDown);
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerup", onUp);
    box.addEventListener("pointercancel", onUp);
    return () => {
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerup", onUp);
      box.removeEventListener("pointercancel", onUp);
      box.classList.remove("is-panning");
    };
  }, [scroller, tool]);

  const [landed, setLanded] = useState(0);
  /** The end of a scroll to a page that was asked for: some time with no movement. */
  const settle = useCallback(() => {
    clearTimeout(idle.current);
    idle.current = setTimeout(() => {
      locked.current = false;
      if (wanted.current !== undefined && scroller.current !== null)
        wanted.current = { page: wanted.current.page, at: scroller.current.scrollTop };
      measure();
      setLanded((times) => times + 1);
    }, 140);
  }, [measure, scroller]);

  // The page number follows the scroll; while the column is scrolling to a page it was asked for, it does not.
  // Once it is there the page is told: it is the one asked for, so nothing else would say it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `landed` is the end of such a scroll.
  useEffect(() => {
    if (!locked.current) onPage(view.current);
  }, [view.current, landed, onPage]);

  useEffect(() => {
    const box = scroller.current;
    if (box === null) return;
    const onScroll = () => {
      const left = wanted.current?.at;
      if (!locked.current && left !== undefined && Math.abs(box.scrollTop - left) > 1)
        wanted.current = undefined;
      measure();
      if (locked.current) settle();
    };
    // The wheel is the person's, also before the scroll that was asked for has settled.
    const onWheel = () => {
      wanted.current = undefined;
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("wheel", onWheel, { passive: true });
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    measure();
    // The sizes of the pages came while it was going there, and this effect let go of its clock.
    if (locked.current) settle();
    return () => {
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("wheel", onWheel);
      resize.disconnect();
      clearTimeout(idle.current);
    };
  }, [scroller, measure, settle]);

  /** The layout that the scroll was last set for. */
  const laidOut = useRef(tops);
  // A different PDF starts at its top, or where it was left.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `doc` is the PDF.
  useLayoutEffect(() => {
    const was = place === undefined ? undefined : left.get(place);
    const { page, fraction } =
      was !== undefined && was.page <= pages ? was : { page: 1, fraction: 0 };
    if (scroller.current !== null)
      scroller.current.scrollTop =
        was === undefined
          ? 0
          : base() + (tops[page - 1] ?? 0) + fraction * (heights[page - 1] ?? 0);
    anchor.current = { page, fraction };
    // It says the page that it said, also when the next one takes more of the view.
    wanted.current = was === undefined ? undefined : { page, at: scroller.current?.scrollTop ?? 0 };
    laidOut.current = tops;
  }, [doc, scroller]);

  // A zoom, and the size of a page that was only supposed until it was read, keep what is in view in view, at the same place in it.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box === null || laidOut.current === tops) return;
    laidOut.current = tops;
    const { page, fraction } = anchor.current;
    box.scrollTop = base() + (tops[page - 1] ?? 0) + fraction * (heights[page - 1] ?? 0);
    if (wanted.current?.at !== undefined)
      wanted.current = { page: wanted.current.page, at: box.scrollTop };
  }, [tops, heights, scroller, base]);

  /** Scrolls a page, from `down` pixels of it, to the top: smooth when it is near, at once when it is far or when motion is reduced. */
  const scrollTo = useCallback(
    (page: number, down: number) => {
      const box = scroller.current;
      if (box === null) return;
      const target = Math.max(0, base() + (tops[page - 1] ?? 0) + down);
      const near = Math.abs(target - box.scrollTop) < SMOOTH_SCREENS * box.clientHeight;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      locked.current = true;
      wanted.current = { page };
      anchor.current = { page, fraction: down / (heights[page - 1] ?? 1) };
      if (place !== undefined) left.set(place, anchor.current);
      setView((now) => ({ ...now, current: page }));
      box.scrollTo({ top: target, behavior: near && !calm ? "smooth" : "auto" });
      settle();
    },
    [tops, heights, scroller, base, settle, place],
  );
  /** Brings the match in view, with some lines over it. One that is in view already does not move the page. */
  const showMatch = useCallback(
    ({ page, y, height }: PlacedMatch) => {
      const box = scroller.current;
      if (box === null) return;
      const top = base() + (tops[page - 1] ?? 0) + y * zoom - box.scrollTop;
      const inView = top >= MATCH_MARGIN && top + height * zoom <= box.clientHeight - MATCH_MARGIN;
      if (!inView || locked.current) scrollTo(page, y * zoom - box.clientHeight / 3);
    },
    [scroller, base, tops, zoom, scrollTo],
  );

  // A request to go to a page. Its match is placed when the page is drawn, which may be later: until then the page is at its top.
  const asked = useRef<Jump>(undefined);
  const placed = useRef<PlacedMatch>(undefined);
  const awaited = useRef(false);
  useLayoutEffect(() => {
    if (jump === undefined || jump.n === asked.current?.n) return;
    asked.current = jump;
    awaited.current = false;
    if (jump.y !== "match") {
      // A place in the page keeps a line of what is over it.
      scrollTo(jump.page, jump.y === undefined ? -8 : jump.y * zoom - 28);
    } else if (placed.current?.page === jump.page) showMatch(placed.current);
    else {
      awaited.current = true;
      scrollTo(jump.page, -8);
    }
  }, [jump, zoom, scrollTo, showMatch]);
  const show = useRef(showMatch);
  show.current = showMatch;
  const onMatch = useCallback((page: number, match: Omit<PlacedMatch, "page"> | undefined) => {
    if (match === undefined) {
      if (placed.current?.page === page) placed.current = undefined;
      return;
    }
    placed.current = { page, ...match };
    if (!awaited.current || asked.current?.page !== page) return;
    awaited.current = false;
    show.current(placed.current);
  }, []);
  // Who moves the page meanwhile is not taken from there.
  useEffect(() => {
    const box = scroller.current;
    const stay = () => {
      awaited.current = false;
    };
    box?.addEventListener("wheel", stay, { passive: true });
    box?.addEventListener("pointerdown", stay);
    return () => {
      box?.removeEventListener("wheel", stay);
      box?.removeEventListener("pointerdown", stay);
    };
  }, [scroller]);

  // The pages near the view, and those read last while they fit: going back to one does not draw it again.
  const held = useRef<{ doc: PDFDocumentProxy; zoom: number; pages: readonly number[] }>(undefined);
  const drawnPages = useMemo(() => {
    const from = Math.max(1, view.first - OVERSCAN);
    const to = Math.min(pages, view.last + OVERSCAN);
    const near = Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => from + at);
    const ratio = window.devicePixelRatio || 1;
    const pixels = (page: number) => {
      const size = sizeOf(page);
      return size.width * size.height * (zoom * ratio) ** 2;
    };
    let room = KEPT_PIXELS - near.reduce((sum, page) => sum + pixels(page), 0);
    const before = held.current;
    for (const page of before?.doc === doc && before.zoom === zoom ? before.pages : []) {
      if (near.includes(page)) continue;
      room -= pixels(page);
      if (room < 0 || near.length >= KEPT_PAGES) break;
      near.push(page);
    }
    held.current = { doc, zoom, pages: near };
    return new Set(near);
  }, [doc, pages, sizeOf, view.first, view.last, zoom]);
  return (
    <div className="rd-column" ref={column}>
      {Array.from({ length: pages }, (_, index) => {
        const number = index + 1;
        const size = sizeOf(number);
        const space = { width: size.width * zoom, height: size.height * zoom };
        const drawn = drawnPages.has(number);
        const shown = matchesOf(number);
        return (
          <div
            key={number}
            className="rd-slot"
            data-page={number}
            style={{
              width: space.width,
              height: space.height,
              marginTop: index === 0 ? 0 : PAGE_GAP,
            }}
          >
            {drawn && (
              <PdfPage
                doc={doc}
                name={name}
                number={number}
                scale={zoom}
                width={space.width}
                height={space.height}
                visible={number >= view.first && number <= view.last}
                tool={tool}
                annotations={annotationsOf(number)}
                objects={objectsOf(number)}
                activeId={activeId}
                pending={pending?.page === number ? pending : undefined}
                matches={shown.matches}
                currentMatch={shown.current}
                onSize={onSize}
                onMatch={onMatch}
                actions={actions}
                chosen={chosen?.page === number ? chosen : undefined}
                withText={withText}
                textTurn={textTurn}
              >
                {overlay(number)}
              </PdfPage>
            )}
          </div>
        );
      })}
    </div>
  );
}
