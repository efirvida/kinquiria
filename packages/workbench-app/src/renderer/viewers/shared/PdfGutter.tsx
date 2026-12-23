import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { FALLBACK_SIZE, ReaderPages, type Size } from "../../views/reader/ReaderPages";
import type { useOpenPdf } from "../../views/reader/useReader";
import "../../../../../../docs/design/mockups/reader.css";
import "../../views/reader/chrome.css";

/** What the Reader's page column asks of its owner, answered for a preview that only reads. */
const NO_MATCHES = { matches: [], current: undefined } as const;
const none = () => [];
const matchesNone = () => NO_MATCHES;
const nothing = () => undefined;
const noOverlay = () => null;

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
          jump={undefined}
          annotationsOf={none}
          objectsOf={none}
          matchesOf={matchesNone}
          activeId={undefined}
          pending={undefined}
          onPage={onPage}
          onSize={onSize}
          onPending={nothing}
          onMenu={nothing}
          onOpenAnnotation={nothing}
          overlay={noOverlay}
        />
      )}
    </div>
  );
}
