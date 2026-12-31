import { useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import type { OpenedPdf } from "../../pdf/pdf";
import { useOpenPdf } from "../../pdf/useReader";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { ofProject } from "../../ui/of-project";
import { PdfGutter, type Shown } from "../shared/PdfGutter";
import type { BuildState } from "./build";

/** Where the person is in the PDF: the scroll of its column. */
type Place = { readonly top: number; readonly left: number };

/** One reading of the PDF file. While `hidden` it is drawn behind the one on screen, and says when its page is there. */
function Reading({
  path,
  hidden,
  at,
  onReady,
  onFailed,
  onPages,
  onPlace,
  sync,
  onPoint,
}: {
  sync: Shown | undefined;
  onPoint: ((place: { page: number; x: number; y: number }) => void) | undefined;
  path: string;
  hidden: boolean;
  at: Place;
  /** Its pages are drawn at the place asked for. */
  onReady(): void;
  onFailed(): void;
  onPages(page: number, pdf: OpenedPdf | undefined): void;
  onPlace(place: Place): void;
}) {
  const { t } = useLingui();
  const target = useRef({ path }).current;
  const opening = useOpenPdf(target);
  const layer = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const pdf = opening.state === "ready" ? opening.pdf : undefined;
  const latest = useRef({ at, onReady, onFailed, onPlace });
  latest.current = { at, onReady, onFailed, onPlace };

  useEffect(() => {
    if (opening.state === "failed") latest.current.onFailed();
  }, [opening.state]);

  // The page is there when the canvas of the one in view has been drawn; until then the old PDF stays on screen.
  useEffect(() => {
    if (pdf === undefined) return;
    const box = layer.current?.querySelector<HTMLElement>(".pdf-gutter");
    if (!box) return;
    let frame = 0;
    let waited = 0;
    let ready = false;
    const look = () => {
      const { top, left } = latest.current.at;
      if (Math.abs(box.scrollTop - top) > 1 && box.scrollHeight - box.clientHeight >= 1)
        box.scrollTop = top;
      box.scrollLeft = left;
      const settled =
        Math.abs(box.scrollTop - Math.min(top, box.scrollHeight - box.clientHeight)) <= 1;
      const view = box.getBoundingClientRect();
      const drawn = [...box.querySelectorAll<HTMLElement>(".rd-slot")]
        .filter((slot) => {
          const { top, bottom } = slot.getBoundingClientRect();
          return bottom > view.top && top < view.bottom;
        })
        .every((slot) => slot.querySelector("canvas[data-drawn]"));
      // A page that cannot be drawn never will be: it is shown with what it says.
      if ((settled && drawn) || waited++ > 180) {
        ready = true;
        latest.current.onReady();
      } else frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    // It opens at its top and is then taken to its place: only from there on it is moved by somebody.
    const moved = () => {
      if (ready) latest.current.onPlace({ top: box.scrollTop, left: box.scrollLeft });
    };
    box.addEventListener("scroll", moved, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      box.removeEventListener("scroll", moved);
    };
  }, [pdf]);

  const shown = pdf === undefined ? 1 : Math.min(Math.max(1, page), pdf.pages);
  useEffect(() => {
    if (!hidden) onPages(shown, pdf);
  }, [hidden, shown, pdf, onPages]);
  const pages = pdf?.pages;
  return (
    <div className={hidden ? "ms-pdf is-next" : "ms-pdf"} ref={layer} inert={hidden}>
      <PdfGutter
        opening={opening}
        name={path.split("/").at(-1) ?? path}
        label={pages === undefined ? t`PDF` : t`PDF page ${shown} of ${pages}`}
        opens={t`Opening the PDF…`}
        onPage={setPage}
        shown={sync}
        onPoint={onPoint}
      />
    </div>
  );
}

/** Where each PDF was left: the chapters of a manuscript have the same one, and going from one to another does not lose the page. */
const places = ofProject(new Map<string, Place>());

/**
 * The PDF beside the text (files-manuscript.html). It is the file the last good build left: a new one takes its place at the same
 * page and the same scroll once it is drawn, so the pane is never blank in between (ADR-0071 decision 4). `made` counts the PDFs of
 * this session: each one is opened again.
 */
export function PdfPane({
  path,
  made,
  state,
  onPdf,
  sync,
  onPoint,
}: {
  /** The place of the text to show in the pages (SyncTeX). */
  sync?: Shown | undefined;
  /** Ctrl and a press on a page: the text goes to where that place comes from. */
  onPoint?: ((place: { page: number; x: number; y: number }) => void) | undefined;
  /** The PDF's project path. */
  path: string;
  made: number;
  state: BuildState;
  /** The PDF on screen, for what is said of it and for saving it elsewhere. */
  onPdf(pdf: OpenedPdf | undefined): void;
}) {
  const { t } = useLingui();
  const [shown, setShown] = useState<{ key: string; missing: boolean }>({
    key: `${path} ${made}`,
    missing: false,
  });
  const wanted = `${path} ${made}`;
  const place = useRef<Place>(places.get(path) ?? { top: 0, left: 0 });
  const [count, setCount] = useState<{ page: number; pages: number }>();
  const onPages = useCallback(
    (page: number, pdf: OpenedPdf | undefined) => {
      setCount(pdf === undefined ? undefined : { page, pages: pdf.pages });
      onPdf(pdf);
    },
    [onPdf],
  );
  useEffect(() => () => onPdf(undefined), [onPdf]);
  const layers = shown.key === wanted ? [wanted] : [...(shown.missing ? [] : [shown.key]), wanted];
  const none = shown.missing && shown.key === wanted ? state.none : undefined;
  const empty = none ?? {
    icon: "clock" as const,
    title: t`No PDF yet`,
    text: t`It is made the first time the manuscript is built.`,
  };
  const [page, pages] = [count?.page, count?.pages];
  return (
    <section className="pane" id="pdf" aria-label={t`PDF preview`}>
      {state.note !== undefined && !shown.missing && (
        <div className="notice is-slim" role="status">
          <Icon name={state.look === "" ? "clock" : state.icon} />
          <p>{state.note}</p>
        </div>
      )}
      {shown.missing && shown.key === wanted ? (
        <div className="fx-empty">
          <Icon name={empty.icon} />
          <h2>{empty.title}</h2>
          <p>{empty.text}</p>
          {"setUp" in empty && empty.setUp && (
            <a className="btn btn-primary" href={HREF["settings-latex"]}>
              {t`Set up LaTeX…`}
            </a>
          )}
        </div>
      ) : (
        <div className="ms-pdfs">
          {layers.map((key) => (
            <Reading
              key={key}
              path={path}
              hidden={key !== shown.key}
              sync={key === shown.key ? sync : undefined}
              onPoint={onPoint}
              at={place.current}
              onReady={() => setShown({ key, missing: false })}
              onFailed={() => key === wanted && setShown({ key, missing: true })}
              onPages={onPages}
              onPlace={(at) => {
                if (key !== shown.key) return;
                place.current = at;
                places.set(path, at);
              }}
            />
          ))}
        </div>
      )}
      {!shown.missing && page !== undefined && pages !== undefined && (
        <span className="ms-page tnum" aria-hidden="true">{t`${page} of ${pages}`}</span>
      )}
    </section>
  );
}
