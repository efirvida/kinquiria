import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useRequest } from "../../bridge/bridge";
import { goReference, HREF } from "../../route";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { kindLabel } from "./bibliometrics-data";
import { DockScroll } from "./LibraryDock";
import { SamePerson } from "./SamePerson";
import type { BibliometricsState, Chosen } from "./useBibliometrics";

/** How many works the Details list; References has them all. */
const LISTED = 10;
/** How many of the links of a dot are named. */
const LINKED = 6;

interface WorkLine {
  readonly qualifiedRef: string;
  readonly title: string;
  readonly year?: number | undefined;
  readonly venue?: string | undefined;
}

function Works({
  state,
  chosen,
}: {
  state: BibliometricsState;
  chosen: Chosen & { type: "works" };
}) {
  const { t } = useLingui();
  const { query, qualifiedRef, linked } = chosen;
  const listed = useRequest(
    "project.bibliometrics.works",
    query === undefined ? null : { ...state.params, ...query, limit: LISTED },
  );
  // A dot of a citation network is one work, or one that is not in the libraries.
  const single = useRequest(
    "library.source",
    query !== undefined || qualifiedRef === undefined ? null : { qualifiedRef },
  );
  const works: readonly WorkLine[] =
    query !== undefined
      ? (listed.data?.rows ?? []).map((row) => ({ ...row, venue: row.venues[0] }))
      : single.data === undefined
        ? []
        : [{ qualifiedRef: single.data.qualifiedRef, ...single.data.metadata }];
  const total = query === undefined ? works.length : listed.data?.total;
  const kinds = {
    kind: t`Kind of work`,
    venue: t`Venue`,
    keyword: t`Keyword`,
    term: t`Term`,
    author: t`Author`,
    institution: t`Institution`,
    country: t`Country`,
    dot: t`Dot`,
  };
  const error = listed.error ?? single.error;
  return (
    <>
      <section className="ref-sec">
        <div className="ref-kind">
          <span className="chip">{kinds[chosen.kind]}</span>
        </div>
        <h2 className="ref-title">{chosen.title}</h2>
        {total !== undefined && (
          <p className="ref-line">
            {t`${plural(total, { one: "# work", other: "# works" })} of this selection`}
          </p>
        )}
        {chosen.kind === "kind" && (
          <div className="ref-actions">
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => state.setFilter("kind", query?.key ?? "")}
            >
              <Icon name="filter" />
              <Trans>Show only these</Trans>
            </button>
          </div>
        )}
        {chosen.kind === "author" && query?.key !== undefined && (
          <SamePerson
            key={query.key}
            state={state}
            author={{ key: query.key, name: chosen.title }}
          />
        )}
        {linked !== undefined && (
          <>
            <h3 className="ref-label">{t`Linked to ${linked.length}`}</h3>
            <ul className="keywords">
              {linked.slice(0, LINKED).map((dot) => (
                <li key={dot.id}>
                  <button
                    className="chip"
                    type="button"
                    onClick={() => state.inspect.current?.(dot.id)}
                  >
                    {dot.label}
                  </button>
                </li>
              ))}
            </ul>
            {linked.length > LINKED && (
              <p className="meta">{t`The ${LINKED} strongest of ${linked.length}`}</p>
            )}
          </>
        )}
        {error !== undefined && <Failure>{error}</Failure>}
      </section>
      <section className="ref-sec">
        <h3 className="ref-label">
          <Trans>Works</Trans>
        </h3>
        <ul className="lb-works">
          {works.map((work) => (
            <li key={work.qualifiedRef}>
              <button
                className="rank-link"
                type="button"
                onClick={() => state.choose({ type: "work", qualifiedRef: work.qualifiedRef })}
              >
                {work.title}
              </button>
              <p className="meta">
                {work.year ?? t`No year`} · {work.venue ?? t`No venue`}
              </p>
            </li>
          ))}
        </ul>
        {total !== undefined && total > LISTED && (
          <p className="meta">
            <Trans>
              {LISTED} of {total} works. <a href={HREF.library}>See all in References</a>
            </Trans>
          </p>
        )}
      </section>
    </>
  );
}

function Work({ state, qualifiedRef }: { state: BibliometricsState; qualifiedRef: string }) {
  const { t } = useLingui();
  const request = useRequest("library.source", { qualifiedRef });
  const { back } = state;
  const work = request.data?.metadata;
  return (
    <section className="ref-sec">
      {back !== undefined && (
        <button
          className="btn btn-ghost btn-sm lb-back"
          type="button"
          onClick={() => state.choose(back)}
        >
          <Icon name="arrow-left" />
          {back.title}
        </button>
      )}
      {request.error !== undefined && <Failure>{request.error}</Failure>}
      {work !== undefined && (
        <>
          <div className="ref-kind">
            <span className="chip">
              <Icon name="file-text" />
              {work.workKind === undefined || work.workKind === "unknown"
                ? t`Unknown kind`
                : kindLabel(work.workKind)}
            </span>
          </div>
          <h2 className="ref-title">{work.title}</h2>
          <p className="lb-authors">{work.authors.join(", ")}</p>
          <p className="ref-line">
            {work.venue ?? t`No venue`} · {work.year ?? t`no year`} ·{" "}
            {work.citedBy === undefined ? t`citations unknown` : t`cited by ${work.citedBy.count}`}
          </p>
          <div className="ref-actions">
            <button className="btn" type="button" onClick={() => goReference(qualifiedRef)}>
              <Icon name="book-open" />
              <Trans>Open in References</Trans>
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** The Details of the Bibliometrics page: what was pressed in a chart or a network, and its works. */
export function BibliometricsDetails({ state }: { state: BibliometricsState }) {
  const { chosen } = state;
  if (chosen === undefined)
    return (
      <p className="muted lb-pad" id="ref-none">
        <Trans>Select an author, a venue, a dot or a work to see it here.</Trans>
      </p>
    );
  return <Selected state={state} chosen={chosen} />;
}

function Selected({ state, chosen }: { state: BibliometricsState; chosen: Chosen }) {
  const { t } = useLingui();
  return (
    <DockScroll label={t`Selection`}>
      {chosen.type === "work" ? (
        <Work state={state} qualifiedRef={chosen.qualifiedRef} />
      ) : (
        <Works state={state} chosen={chosen} />
      )}
    </DockScroll>
  );
}
