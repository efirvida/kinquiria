import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { csvOf, saveFile } from "../../ui/chart-export";
import { isoDay } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { MenuButton } from "../../ui/Menu";
import { BibliometricsCharts } from "./BibliometricsCharts";
import { BibliometricsNetwork } from "./BibliometricsNetwork";
import {
  filtersOn,
  fiveYearPeriods,
  kindLabel,
  type ProjectSummary,
  providerName,
} from "./bibliometrics-data";
import { FullChart } from "./ChartBlock";
import { FilterField, FilterPanel } from "./FilterPanel";
import { CompleteLink, Completing, NoWorks } from "./NothingToDraw";
import { nameOf } from "./types";
import type { BibliometricsState, BibliometricsView } from "./useBibliometrics";

function Toolbar({
  state,
  slot,
  onComplete,
}: {
  state: BibliometricsState;
  slot: HTMLElement | null;
  onComplete(): void;
}) {
  const { t, i18n } = useLingui();
  const { data, filters, path } = state;
  const views: readonly (readonly [BibliometricsView, string])[] = [
    ["charts", t`Charts`],
    ["network", t`Networks`],
    ["missing", t`What is missing`],
  ];
  const libraryName = (id: string) => {
    const location = path.find((item) => item.id === id);
    return location === undefined ? id : nameOf(location);
  };
  const list = (ids: readonly { readonly libraryId: string }[]) =>
    new Intl.ListFormat(i18n.locale || "en").format(
      ids.map(({ libraryId }) => libraryName(libraryId)),
    );
  const note = () => {
    if (state.loading) return t`Counting again…`;
    if (data === undefined) return "";
    const works = plural(data.selectedWorks, { one: "# work", other: "# works" });
    const from =
      data.libraries.length === 0 ? `${works}.` : t`${works} from ${list(data.libraries)}.`;
    return data.omittedLibraries.length === 0
      ? from
      : `${from} ${t`${list(data.omittedLibraries)} could not be read.`}`;
  };
  const exportWorks = () =>
    state.exportWorks(({ rows, total }) => {
      const names = (table: ProjectSummary["byAuthor"] | undefined) =>
        new Map(table?.rows.map((row) => [row.key, row.label ?? row.key]));
      const authors = names(data?.byAuthor);
      const keywords = names(data?.byKeyword);
      saveFile(
        "works.csv",
        csvOf(t`${plural(total, { one: "# work", other: "# works" })} of the selection`, {
          head: [
            t`Reference`,
            t`Title`,
            t`Year`,
            t`Kind`,
            t`Venue`,
            t`Authors`,
            t`Keywords`,
            t`Citations`,
            t`Counted by`,
          ],
          rows: rows.map((row) => [
            row.qualifiedRef,
            row.title,
            row.year ?? "",
            kindLabel(row.workKind),
            row.venues.join("; "),
            row.authorIds.map((id) => authors.get(id) ?? id).join("; "),
            row.keywords.map((key) => keywords.get(key) ?? key).join("; "),
            row.citation?.count ?? "",
            row.citation === null
              ? ""
              : `${providerName(row.citation.provider)}, ${isoDay(row.citation.asOf)}`,
          ]),
        }),
        "text/csv",
      );
    });
  const on = filtersOn(filters);
  return (
    <div className="toolbar" role="toolbar" aria-label={t`Bibliometrics`}>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this segmented control as role=group */}
      <div className="seg" role="group" aria-label={t`Show`}>
        {views.map(([view, label]) => (
          <button
            key={view}
            type="button"
            aria-pressed={state.view === view}
            onClick={() => state.setView(view)}
          >
            {label}
          </button>
        ))}
      </div>
      <FilterPanel
        id="scope-filter"
        icon="filter"
        text={on === 0 ? t`Filters` : t`Filters · ${on}`}
        label={t`Filters`}
        slot={slot}
      >
        <FilterField label={t`Collection`} htmlFor="scope-collection">
          <select
            className="select"
            id="scope-collection"
            value={filters.collection}
            onChange={(event) => state.setFilter("collection", event.target.value)}
          >
            <option value="">{t`All collections`}</option>
            {data?.choices.collections.map((id) => {
              const [libraryId = "", recordId] = id.split("::");
              return (
                <option value={id} key={id}>
                  {libraryName(libraryId)} · {recordId}
                </option>
              );
            })}
          </select>
        </FilterField>
        <FilterField label={t`Period`} htmlFor="scope-since">
          <select
            className="select"
            id="scope-since"
            value={filters.since}
            onChange={(event) => state.setFilter("since", event.target.value)}
          >
            <option value="">{t`All years, and undated`}</option>
            {fiveYearPeriods(data?.choices.years ?? []).map((period) => (
              <option value={period.from} key={period.from}>
                {period.from}–{period.to}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label={t`Kind`} htmlFor="scope-kind">
          <select
            className="select"
            id="scope-kind"
            value={filters.kind}
            onChange={(event) => state.setFilter("kind", event.target.value)}
          >
            <option value="">{t`All kinds`}</option>
            {data?.choices.workKinds.map((kind) => (
              <option value={kind} key={kind}>
                {kindLabel(kind)}
              </option>
            ))}
          </select>
        </FilterField>
        <button
          className="btn btn-ghost btn-sm"
          id="scope-reset"
          type="button"
          onClick={state.clearFilters}
        >
          <Trans>Clear filters</Trans>
        </button>
      </FilterPanel>
      <span className="grow" />
      <span className="meta tnum" id="scope-note" role="status">
        {note()}
      </span>
      <MenuButton
        commands={t`Bibliometrics`}
        label={t`More`}
        id="bib-more"
        className="btn btn-sm btn-ghost btn-icon"
        rows={[
          { label: t`Complete this library…`, icon: "download", run: onComplete },
          {
            label: t`Export the works`,
            icon: "table",
            ...(state.exporting ? { reason: t`The works are being read.` } : { run: exportWorks }),
          },
        ]}
      />
    </div>
  );
}

/** What each detail of the works is known for, and how the charts count (`#view-missing`). */
function WhatIsMissing({ data }: { data: ProjectSummary }) {
  const { t } = useLingui();
  const provider = data.citations.provider;
  const names: Record<string, string> = {
    year: t`Year`,
    kind: t`Kind`,
    venue: t`Venue`,
    keywords: t`Keywords`,
    references: t`References it cites`,
    citations: provider === null ? t`Citation count` : t`Citation count, ${providerName(provider)}`,
  };
  return (
    <article className="analysis-block" id="coverage-panel" aria-labelledby="coverage-title">
      <header className="analysis-head">
        <h2 className="lb-h" id="coverage-title">
          <Trans>What is known of these works</Trans>
        </h2>
        <CompleteLink />
      </header>
      <table className="analysis-table" id="coverage">
        <thead>
          <tr>
            <th scope="col">{t`Detail`}</th>
            <th scope="col">{t`Known`}</th>
            <th scope="col">{t`Missing`}</th>
          </tr>
        </thead>
        <tbody id="coverage-table">
          {data.coverage.map((row) => (
            <tr key={row.key}>
              <th scope="row">{names[row.key] ?? row.key}</th>
              <td>{t`${row.counted} of ${row.denominator}`}</td>
              <td>{row.missing}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="denominator meta">
        <Trans>Missing is not zero: a work without a count may still be cited.</Trans>
      </p>
      <Fold label={t`How the charts count`}>
        <div className="provenance-copy">
          <p>
            <Trans>
              <b>People.</b> One author on one version of a work counts once, so an author can count
              twice for one work. Totals can differ from the number of works.
            </Trans>
          </p>
          <p>
            <Trans>
              <b>Citations.</b> How often other works cite a paper, as OpenAlex or Crossref say. The
              two are never added.
            </Trans>
          </p>
          <p>
            <Trans>
              <b>Reference networks.</b> They use the references stored for each work. A list can be
              incomplete, and no list does not mean that it cites nothing.
            </Trans>
          </p>
          <p>
            <Trans>
              <b>Countries.</b> Where the authors work, not their nationality. The borders of the
              map (Natural Earth) are only for orientation.
            </Trans>
          </p>
        </div>
      </Fold>
    </article>
  );
}

/** Three views of one selection of the project's works: charts, networks, and what is missing (library-bibliometrics.html). */
export function Bibliometrics({
  state,
  onComplete,
}: {
  state: BibliometricsState;
  onComplete(): void;
}) {
  const { t } = useLingui();
  const { data, view } = state;
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const none = data?.selectedWorks === 0;
  return (
    <Completing value={onComplete}>
      <FullChart value={state}>
        <Toolbar state={state} slot={slot} onComplete={onComplete} />
        <div className="lb-slot" ref={setSlot} />
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it */}
        <div
          className="dashboard-scroll"
          role="region"
          aria-label={t`Bibliometrics`}
          aria-busy={state.loading}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
          tabIndex={0}
        >
          {state.loading && (
            <div
              className="dashboard-loading"
              role="progressbar"
              aria-label={t`Loading bibliometrics`}
            >
              <span />
            </div>
          )}
          <h1 className="sr-only">
            <Trans>Bibliometrics</Trans>
          </h1>
          {state.error !== undefined && <Failure>{state.error}</Failure>}
          {none && <NoWorks state={state} />}
          {data !== undefined && !none && view === "charts" && (
            <section id="view-charts" aria-label={t`Charts`}>
              <BibliometricsCharts state={state} data={data} />
            </section>
          )}
          {!none && view === "network" && (
            <section id="view-network" aria-label={t`Networks`}>
              <BibliometricsNetwork state={state} slot={slot} />
            </section>
          )}
          {data !== undefined && !none && view === "missing" && (
            <section id="view-missing" aria-label={t`What is missing`}>
              <WhatIsMissing data={data} />
            </section>
          )}
        </div>
      </FullChart>
    </Completing>
  );
}
