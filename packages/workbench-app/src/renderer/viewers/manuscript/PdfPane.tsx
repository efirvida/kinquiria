import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { FALLBACK_SIZE, ReaderPages, type Size } from "../../views/reader/ReaderPages";
import { useOpenPdf } from "../../views/reader/useReader";
import { Parts } from "./BuildPanel";
import { type Build, type NoPdf, type Part, paneOf } from "./build";
import "../../../../../../docs/design/mockups/reader.css";
import "../../views/reader/chrome.css";

/** What the Reader's page column asks of its owner, answered for a preview that only reads. */
const NO_MATCHES = { matches: [], current: undefined } as const;
const none = () => [];
const matchesNone = () => NO_MATCHES;
const nothing = () => undefined;
const noOverlay = () => null;

/** The pane's head as files-manuscript.html draws it: the PDF's name, `children` (the page count), then the chip that says where the PDF stands. */
function Head({ name, children, chip }: { name: string; children?: ReactNode; chip: ReactNode }) {
  return (
    <div className="pane-head">
      <span className="path">{name}</span>
      {children}
      <span className="grow" />
      {chip}
    </div>
  );
}

/** The "synced to line" chip: SyncTeX follows the cursor only with a toolchain this app does not drive, so it is drawn unavailable. */
function Synced({ line }: { line: number }) {
  return (
    <span
      className="chip chip-notrun"
      {...unavailable("Following the cursor in the PDF (SyncTeX)")}
    >
      <Icon name="refresh" />
      Synced to line <span className="tnum">{line}</span>
    </span>
  );
}

/** files-manuscript-build.html: the PDF is not the current source's. */
function OutOfDate() {
  return (
    <span className="chip chip-inconclusive" title="This PDF does not show the current source">
      <Icon name="clock" />
      Out of date
    </span>
  );
}

/** A pane with no PDF, as files-manuscript-build.html draws it (#timeout, #unavailable). */
function NonePane({ name, view }: { name: string; view: NoPdf }) {
  return (
    <section className="pane" aria-label="PDF preview">
      <Head
        name={name}
        chip={
          <span className="chip chip-notrun">
            <Icon name="file" />
            No PDF
          </span>
        }
      />
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the focusable scroll area with aria-label on the div */}
      <div
        className="pdf-gutter pdf-none"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the mockup's .pdf-gutter is a focusable scroll area (tabindex 0)
        tabIndex={0}
        aria-label="No PDF"
      >
        <div className="pdf-empty">
          <Icon name={view.icon} size="lg" />
          <h2>{view.title}</h2>
          <p>{view.text}</p>
        </div>
      </div>
    </section>
  );
}

/**
 * A PDF of the project, opened the way the Reader opens a file of the project (`useOpenPdf` by path) and drawn by the Reader's
 * own page column (`ReaderPages`), fitted to the pane's width. It tells its owner how many pages the PDF has. The PDF the build
 * has just made is `built`; the one an earlier build left beside the .tex, while a build runs or has failed, is `previous`: it
 * carries `note` and the "Out of date" chip, and when there is no such file the pane says `none` instead.
 */
function PdfView({
  path,
  name,
  line,
  previous,
  fallback,
  unresolvedNote,
  onPages,
}: {
  path: string;
  name: string;
  line: number;
  previous?: { note: string; none: NoPdf | { kind: "empty"; text: string } };
  /** What to say when there is no PDF to open, for a pane with no build behind it (no `previous` note either). */
  fallback?: string;
  /** A built PDF whose build could not resolve everything says so (files-manuscript-build.html #built-unresolved). */
  unresolvedNote?: readonly Part[];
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
  // A previous PDF that is not there is the build's news, not a failure of the pane.
  if (previous !== undefined && opening.state === "failed")
    return previous.none.kind === "none" ? (
      <NonePane name={name} view={previous.none} />
    ) : (
      <EmptyPane name={name} line={line} text={previous.none.text} />
    );
  if (fallback !== undefined && opening.state === "failed")
    return <EmptyPane name={name} line={line} text={fallback} />;
  const old = previous !== undefined && pdf !== undefined;
  return (
    <section className="pane" aria-label="PDF preview">
      <Head
        name={name}
        chip={previous === undefined ? <Synced line={line} /> : old ? <OutOfDate /> : null}
      >
        {count !== "" && <span className="muted tnum">{count}</span>}
      </Head>
      {old && (
        <div className="notice is-warn pdf-note" role="status">
          <Icon name="clock" />
          <p>{previous.note}</p>
        </div>
      )}
      {unresolvedNote !== undefined && (
        <div className="notice pdf-note" role="status">
          <Icon name="info" />
          <p>
            <Parts parts={unresolvedNote} />
          </p>
        </div>
      )}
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

/** The pane before a build, and while one runs with no PDF beside the .tex: a sentence in words. */
function EmptyPane({ name, line, text }: { name: string; line: number; text: string }) {
  return (
    <section className="pane" aria-label="PDF preview">
      <Head name={name} chip={<Synced line={line} />} />
      <div className="pane-body pdf-state" aria-live="polite">
        <p className="empty">{text}</p>
      </div>
    </section>
  );
}

/**
 * The PDF preview as files-manuscript.html and files-manuscript-build.html draw it: the PDF's name and the page count, the chip
 * that says where the PDF stands (synced, out of date, none), then the pages. A built PDF, and the previous one while a build
 * runs or has failed, are shown by the Reader's own components; a build that made none says why, in words. `serial` counts the
 * build's answers: the PDF is opened again after each one.
 */
export function PdfPane({
  path,
  line,
  build,
  serial,
  onPages,
}: {
  /** The .tex's project path. */
  path: string;
  line: number;
  build: Build;
  serial: number;
  onPages(pages: number | undefined): void;
}) {
  const view = paneOf(build, path);
  const named = pdfName(path);
  if (view.kind === "pdf")
    return (
      <PdfView
        key={`${serial}:${view.target.path}`}
        path={view.target.path}
        name={view.name}
        line={line}
        {...(view.note === undefined ? {} : { unresolvedNote: view.note })}
        onPages={onPages}
      />
    );
  if (view.kind === "previous")
    return (
      <PdfView
        key={`${serial}:${view.target.path}`}
        path={view.target.path}
        name={view.name}
        line={line}
        previous={{ note: view.note, none: view.none }}
        onPages={onPages}
      />
    );
  if (view.kind === "beside")
    return (
      <PdfView
        key={`${serial}:${view.target.path}`}
        path={view.target.path}
        name={view.name}
        line={line}
        fallback={view.none.text}
        onPages={onPages}
      />
    );
  if (view.kind === "none") return <NonePane name={named} view={view} />;
  return <EmptyPane name={named} line={line} text={view.text} />;
}

const pdfName = (path: string): string =>
  (path.split("/").at(-1) ?? path).replace(/\.tex$/i, ".pdf");
