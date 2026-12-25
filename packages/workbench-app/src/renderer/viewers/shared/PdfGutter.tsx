import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { FALLBACK_SIZE, ReaderPages, type Size } from "../../views/reader/ReaderPages";
import { NO_MATCHES, READS_ONLY } from "../../views/reader/types";
import type { useOpenPdf } from "../../views/reader/useReader";

/** What the Reader's page column asks of its owner, answered for a preview that only reads. */
const NOTHING: readonly never[] = [];
const none = () => NOTHING;
const matchesNone = () => NO_MATCHES;
const noOverlay = () => null;

/** A rectangle of a page, in PDF points from its top left corner. */
export interface PageRect {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** Places to show: the first is scrolled to, and all are marked for a moment. A new `n` is a new request. */
export interface Shown {
  readonly rects: readonly PageRect[];
  readonly n: number;
}

/**
 * The pages of a PDF to look at, drawn by the Reader's own page column (`ReaderPages`) and laid out to the width they have,
 * whatever it is dragged to. `widest` stops the page from growing past that zoom; `whole` shows a whole page at a time.
 */
export function PdfGutter({
  opening,
  name,
  label,
  widest = 4,
  whole = false,
  opens,
  onPage,
  shown,
  onPoint,
}: {
  opening: ReturnType<typeof useOpenPdf>;
  name: string;
  /** The name of the scroll area. */
  label: string;
  widest?: number;
  whole?: boolean;
  /** What it says while the PDF opens. */
  opens: ReactNode;
  onPage(page: number): void;
  shown?: Shown | undefined;
  /** Ctrl and a press on a page: the place pressed, in PDF points. */
  onPoint?: ((place: { page: number; x: number; y: number }) => void) | undefined;
}) {
  const gutter = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<ReadonlyMap<number, Size>>(new Map());
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const onSize = useCallback((number: number, size: Size) => {
    setSizes((known) => {
      const had = known.get(number);
      if (
        had !== undefined &&
        Math.abs(had.width - size.width) < 0.5 &&
        Math.abs(had.height - size.height) < 0.5
      )
        return known;
      return new Map(known).set(number, size);
    });
  }, []);
  const first = sizes.get(1) ?? FALLBACK_SIZE;
  const sizeOf = useCallback((number: number): Size => sizes.get(number) ?? first, [sizes, first]);
  useEffect(() => {
    const box = gutter.current;
    if (box === null) return;
    const measure = () => setRoom({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  const fits = Math.min(
    widest,
    (room.width - 32) / first.width,
    whole ? (room.height - 32) / first.height : widest,
  );
  const zoom = room.width === 0 ? 1 : Math.max(0.25, fits);
  // Ctrl and a press say a place of a page. It is a way of pointing: the keyboard goes from the text to the PDF.
  const pointed = useRef(onPoint);
  pointed.current = onPoint;
  const points = onPoint !== undefined;
  useEffect(() => {
    const box = gutter.current;
    if (box === null || !points) return;
    const press = (event: MouseEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const slot = (event.target as HTMLElement).closest<HTMLElement>(".rd-slot");
      const page = Number(slot?.dataset.page);
      if (slot === null || !Number.isInteger(page)) return;
      const at = slot.getBoundingClientRect();
      event.preventDefault();
      pointed.current?.({
        page,
        x: (event.clientX - at.left) / zoom,
        y: (event.clientY - at.top) / zoom,
      });
    };
    box.addEventListener("click", press);
    return () => box.removeEventListener("click", press);
  }, [points, zoom]);
  const jump = useMemo(() => {
    const mark = shown?.rects[0];
    return shown === undefined || mark === undefined
      ? undefined
      : // Some lines of what is over it stay in view.
        { page: mark.page, y: Math.max(0, mark.y - 60), n: shown.n };
  }, [shown]);
  const overlay = useCallback(
    (page: number) =>
      shown?.rects
        .filter((rect) => rect.page === page)
        .map((rect) => (
          <span
            key={`${shown.n} ${rect.x} ${rect.y}`}
            className="pdf-sync"
            aria-hidden="true"
            style={{
              left: rect.x * zoom,
              top: rect.y * zoom,
              width: rect.width * zoom,
              height: rect.height * zoom,
            }}
          />
        )) ?? null,
    [shown, zoom],
  );
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the scroll area ("PDF page 1 of 9") with aria-label on the div
    <div
      className="pdf-gutter"
      ref={gutter}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the mockup's .pdf-gutter is a focusable scroll area (tabindex 0)
      tabIndex={0}
      aria-label={label}
    >
      {opening.state === "loading" && (
        <p className="empty" role="status">
          {opens}
        </p>
      )}
      {opening.state === "failed" && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {opening.message}
        </p>
      )}
      {opening.state === "ready" && (
        <ReaderPages
          doc={opening.pdf.doc}
          pages={opening.pdf.pages}
          name={name}
          zoom={zoom}
          tool="select"
          scroller={gutter}
          sizeOf={sizeOf}
          jump={jump}
          annotationsOf={none}
          objectsOf={none}
          matchesOf={matchesNone}
          activeId={undefined}
          pending={undefined}
          onPage={onPage}
          onSize={onSize}
          actions={READS_ONLY}
          overlay={shown === undefined ? noOverlay : overlay}
        />
      )}
    </div>
  );
}
