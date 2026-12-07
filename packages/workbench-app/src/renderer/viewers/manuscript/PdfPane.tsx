import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { FALLBACK_SIZE, ReaderPages, type Size } from "../../views/reader/ReaderPages";
import { useOpenPdf } from "../../views/reader/useReader";
import { type Build, paneOf } from "./build";
import "../../../../../../docs/design/mockups/reader.css";
import "../../views/reader/chrome.css";

/** What the Reader's page column asks of its owner, answered for a preview that only reads. */
const NO_MATCHES = { matches: [], current: undefined } as const;
const none = () => [];
const matchesNone = () => NO_MATCHES;
const nothing = () => undefined;
const noOverlay = () => null;

/** The pane's head as files-manuscript.html draws it: the PDF's name, `children` (the page count), the "synced to line" chip. */
function Head({ name, line, children }: { name: string; line: number; children?: ReactNode }) {
  return (
    <div className="pane-head">
      <span className="path">{name}</span>
      {children}
      <span className="grow" />
      <span
        className="chip chip-notrun"
        {...unavailable("Following the cursor in the PDF (SyncTeX)")}
      >
        <Icon name="refresh" />
        Synced to line <span className="tnum">{line}</span>
      </span>
    </div>
  );
}

/**
 * The built PDF, opened the way the Reader opens a file of the project (`useOpenPdf` by path) and drawn by the Reader's own
 * page column (`ReaderPages`), fitted to the pane's width. It tells its owner how many pages the PDF has.
 */
function BuiltPane({
  path,
  name,
  line,
  onPages,
}: {
  path: string;
  name: string;
  line: number;
  onPages(pages: number | undefined): void;
}) {
  const target = useRef({ path }).current;
  const opening = useOpenPdf(target);
  const gutter = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<ReadonlyMap<number, Size>>(new Map());
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(1);
  const pdf = opening.state === "ready" ? opening.pdf : undefined;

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

  // The page count is the PDF's; the Build panel says it.
  const pages = pdf?.pages;
  useEffect(() => {
    onPages(pages);
    return () => onPages(undefined);
  }, [pages, onPages]);

  // The page is laid out to the pane's width (the mockup's page fills the pane), whatever the pane is dragged to.
  useEffect(() => {
    const box = gutter.current;
    if (box === null) return;
    const measure = () => setWidth(box.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  const zoom = width === 0 ? 1 : Math.max(0.25, Math.min(4, (width - 32) / first.width));

  const shown = pdf === undefined ? undefined : Math.min(Math.max(1, page), pdf.pages);
  const count = pdf === undefined || shown === undefined ? "" : `page ${shown} of ${pdf.pages}`;
  return (
    <section className="pane" aria-label="PDF preview">
      <Head name={name} line={line}>
        {count !== "" && <span className="muted tnum">{count}</span>}
      </Head>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the scroll area ("PDF page 1 of 9") with aria-label on the div */}
      <div
        className="pdf-gutter"
        ref={gutter}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the mockup's .pdf-gutter is a focusable scroll area (tabindex 0)
        tabIndex={0}
        aria-label={pdf === undefined ? "PDF" : `PDF ${count}`}
      >
        {opening.state === "loading" && (
          <p className="empty" role="status">
            Opening the PDF…
          </p>
        )}
        {opening.state === "failed" && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {opening.message}
          </p>
        )}
        {pdf !== undefined && (
          <ReaderPages
            doc={pdf.doc}
            pages={pdf.pages}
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
            onPage={setPage}
            onSize={onSize}
            onPending={nothing}
            onMenu={nothing}
            onOpenAnnotation={nothing}
            overlay={noOverlay}
          />
        )}
      </div>
    </section>
  );
}

/**
 * The PDF preview as files-manuscript.html draws it: the PDF's name, the page count and the "synced to line" chip, then the
 * pages. A built PDF is shown by the Reader's own components; a build that has not made one says why, in words. SyncTeX
 * follows the cursor only with a toolchain this app does not drive, so the chip is drawn unavailable.
 */
export function PdfPane({
  file,
  line,
  build,
  onPages,
}: {
  file: string;
  line: number;
  build: Build;
  onPages(pages: number | undefined): void;
}) {
  const view = paneOf(build, file);
  if (view.kind === "pdf")
    return <BuiltPane path={view.target.path} name={view.name} line={line} onPages={onPages} />;
  return (
    <section className="pane" aria-label="PDF preview">
      <Head name={file.replace(/\.tex$/i, ".pdf")} line={line} />
      <div className="pane-body pdf-state" aria-live="polite">
        {view.kind === "empty" && <p className="empty">{view.text}</p>}
        {view.kind === "unavailable" && (
          <div className="notice is-warn">
            <Icon name="alert" />
            <div>
              <p className="build-title">{view.title}</p>
              <p className="meta">{view.reason}</p>
            </div>
          </div>
        )}
        {view.kind === "failed" && (
          <p className="notice is-error">
            <Icon name="alert" />
            {view.message}
          </p>
        )}
      </div>
    </section>
  );
}
