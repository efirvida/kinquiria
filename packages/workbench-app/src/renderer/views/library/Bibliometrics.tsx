import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { BibliometricsCountries } from "./BibliometricsCountries";
import { BibliometricsNetwork } from "./BibliometricsNetwork";
import { BibliometricsWorks } from "./BibliometricsWorks";
import {
  type CountTable,
  collectProjectSelection,
  coverageExplanation,
  downloadJSON,
  EMPTY_FILTERS,
  type Filters,
  fiveYearPeriods,
  kindLabel,
  type ProjectSelection,
  type ProjectSummary,
  type ProjectWorkQuery,
  projectSelectionParams,
  snapshotDates,
} from "./bibliometrics";
import { type Location, nameOf } from "./types";

/** Bibliometrics aggregates every library selected in project.yaml, independent of the active sidebar row. */
export function Bibliometrics({
  projectLibraries,
  onOpenReference,
}: {
  projectLibraries: readonly Location[];
  onOpenReference(qualifiedRef: string): void;
}) {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const choices = useRequest("project.bibliometrics", {});
  const [revision, setRevision] = useState(0);
  const reloadChoices = choices.reload;
  const reload = useCallback(() => {
    reloadChoices();
    setRevision((value) => value + 1);
  }, [reloadChoices]);
  const projectMembership = JSON.stringify(projectLibraries.map((location) => location.id));
  const previousMembership = useRef(projectMembership);
  useEffect(() => {
    if (previousMembership.current === projectMembership) return;
    previousMembership.current = projectMembership;
    reload();
  }, [projectMembership, reload]);
  useEvent("project.changed", reload);
  useEvent("library.changed", (event) => {
    if (!projectLibraries.some((location) => location.id === event.libraryId)) return;
    reload();
  });
  const params = projectSelectionParams(filters);
  const change = (field: keyof Filters, value: string) => {
    const period =
      field === "since"
        ? fiveYearPeriods(choices.data?.choices.years ?? []).find(
            (item) => String(item.from) === value,
          )
        : undefined;
    setFilters((current) => ({
      ...current,
      [field]: value,
      ...(field === "since" ? { until: period ? String(period.to) : "" } : {}),
    }));
  };
  return (
    <BibliometricsSelection
      key={`${JSON.stringify(params)}:${revision}`}
      projectLibraries={projectLibraries}
      params={params}
      filters={filters}
      choices={choices.data?.choices}
      onChange={change}
      onOpenReference={onOpenReference}
      onReset={() => setFilters((current) => ({ ...EMPTY_FILTERS, provider: current.provider }))}
    />
  );
}

function BibliometricsSelection({
  projectLibraries,
  params,
  filters,
  choices,
  onChange,
  onOpenReference,
  onReset,
}: {
  projectLibraries: readonly Location[];
  params: ProjectSelection;
  filters: Filters;
  choices: ProjectSummary["choices"] | undefined;
  onChange(field: keyof Filters, value: string): void;
  onOpenReference(qualifiedRef: string): void;
  onReset(): void;
}) {
  const request = useRequest("project.bibliometrics", params);
  const bridge = useBridge();
  const data = request.data;
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string>();
  const exportController = useRef<AbortController | null>(null);
  const [drill, setDrill] = useState<{ title: string; query: ProjectWorkQuery }>();
  const [yearMax, setYearMax] = useState(false);
  const [citationsExpanded, setCitationsExpanded] = useState(false);
  const yearButton = useRef<HTMLAnchorElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => () => exportController.current?.abort(), []);
  useExpanded(scroll, yearMax, "is-year-max", () => setYearMax(false), yearButton);
  const exportSelection = async () => {
    if (exporting || !data) return;
    const controller = new AbortController();
    exportController.current = controller;
    setExporting(true);
    setExportError(undefined);
    try {
      const page = await collectProjectSelection(
        bridge,
        params,
        projectLibraries.map((location) => location.id),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      downloadJSON("bibliometrics-selection.json", {
        scope: "project",
        libraries: data.byProjectOrder,
        filters: params,
        exportedAt: new Date().toISOString(),
        unit: "distinct source works; authorship metrics version-level",
        provenance: {
          provider: data.citations.provider,
          dateRange: data.citations.dateRange,
          providerCompleteness: "unknown",
          selectionStatus: data.selectionStatus,
          omittedLibraries: data.omittedLibraries,
          consistency:
            "No project or library change observed while paging; not a transactional snapshot.",
        },
        summary: data,
        works: page.rows,
        total: page.total,
        invalidRecords: data.invalidRecords,
      });
    } catch (error) {
      if (!controller.signal.aborted) setExportError(messageOf(error));
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };
  const open = (
    dimension: NonNullable<ProjectWorkQuery["dimension"]>,
    key: string,
    title: string,
  ) => setDrill({ title, query: { ...params, dimension, key } });
  const table = (value: CountTable | undefined) =>
    value ?? { rows: [], counted: 0, missing: 0, note: "" };
  const count = data?.selectedWorks ?? 0;
  const production = table(data?.byYear);
  const period = data?.period ? `${data.period.from}–${data.period.to}` : "No dated works";
  const provider = data?.citations.provider ?? "No provider metadata";
  const dates = snapshotDates(data?.citations.dateRange ?? null);
  return (
    <>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup labels this scroll region with aria-label (docs/design/mockups/library-bibliometrics.html) */}
      <div
        className="dashboard-scroll"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region; the mockup keeps it focusable (docs/design/mockups/library-bibliometrics.html)
        tabIndex={0}
        aria-label="Bibliometrics dashboard"
        aria-busy={request.loading}
        ref={scroll}
      >
        {request.loading && (
          <div className="dashboard-loading" role="progressbar" aria-label="Loading bibliometrics">
            <span />
          </div>
        )}
        <header className="dashboard-heading">
          <div>
            <h1>Bibliometrics</h1>
            <p>
              All libraries in this project <span aria-hidden="true">/</span> project analysis
            </p>
          </div>
          <button
            className="btn btn-sm"
            id="dashboard-export"
            type="button"
            disabled={!data || exporting}
            aria-busy={exporting}
            onClick={() => void exportSelection()}
          >
            <Icon name="download" />
            Export selection · JSON
          </button>
        </header>
        <form
          className="dashboard-filters"
          onSubmit={(event) => event.preventDefault()}
          aria-label="Bibliometric selection"
        >
          <label>
            Collection
            <select
              className="select"
              id="scope-collection"
              value={filters.collection}
              onChange={(event) => onChange("collection", event.target.value)}
            >
              <option value="">All collections</option>
              {choices?.collections.map((id) => {
                const [libraryId, recordId] = id.split("::");
                const location = projectLibraries.find((item) => item.id === libraryId);
                return (
                  <option
                    value={id}
                    key={id}
                    title={`Collection record ${recordId}; no label is available from the library API`}
                  >
                    {location ? nameOf(location) : libraryId} · {recordId}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            Period
            <select
              className="select"
              id="scope-since"
              value={filters.since}
              onChange={(event) => onChange("since", event.target.value)}
            >
              <option value="">All years + undated</option>
              {fiveYearPeriods(choices?.years ?? []).map((period) => (
                <option key={period.from} value={period.from}>
                  {period.from}–{period.to}
                </option>
              ))}
            </select>
          </label>
          <label>
            Work kind
            <select
              className="select"
              id="scope-kind"
              value={filters.kind}
              onChange={(event) => onChange("kind", event.target.value)}
            >
              <option value="">All kinds</option>
              {choices?.workKinds.map((kind) => (
                <option key={kind} value={kind}>
                  {kindLabel(kind)}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-ghost btn-sm" id="scope-reset" type="button" onClick={onReset}>
            Reset
          </button>
        </form>
        <p className="meta" id="library-scope-note">
          Project context: all libraries selected in project.yaml. Collection options identify their
          library; registered-only libraries are excluded.
        </p>
        <p className="dashboard-selection" id="scope-note" role="status" aria-live="polite">
          {request.loading
            ? "Loading selection…"
            : request.error
              ? request.error
              : data
                ? `${count} selected works · ${projectContributionNote(data, projectLibraries)} ${data.undatedExcluded ? `${data.undatedExcluded} undated works excluded by temporal filter.` : `${production.missing} undated works included in totals, excluded from production chart.`}`
                : "Loading selection…"}
        </p>
        {exportError && (
          <p className="notice is-error" role="alert">
            {exportError}
          </p>
        )}
        <dl className="dashboard-kpis" id="kpis" aria-label="Selection overview">
          {[
            ["Selected works", data ? count : "—", "distinct sources"],
            [
              "Publication period",
              data ? period : "—",
              `${production.counted}/${count} dated works`,
            ],
            [
              "Represented authors",
              data?.representedAuthors ?? "—",
              `${data?.authorships ?? 0} version-level authorships`,
            ],
            [
              "Venues",
              data?.distinctVenues ?? "—",
              `${data?.byVenue.counted ?? 0}/${count} works with venue`,
            ],
            [
              "Citation snapshots",
              data ? `${data.citations.counted}/${count}` : "—",
              `${provider} · ${dates}`,
            ],
          ].map(([label, value, note]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
              <span>{note}</span>
            </div>
          ))}
        </dl>
        <div className="analysis-grid analytical-columns">
          <div className="analysis-column">
            <div className="analysis-stack production-grid">
              <Block
                id="production"
                title="Publications per year"
                subtitle="When was the selected literature published?"
              >
                <div className="analysis-actions">
                  {/* A link, as in library-bibliometrics.html; ADR-0031 expands the same panel in place instead of leaving. */}
                  <a
                    className="btn btn-ghost btn-sm"
                    href={HREF.bibliometrics}
                    ref={yearButton}
                    title={
                      yearMax
                        ? "Return to Bibliometrics; the filters stay"
                        : "Expand this chart here; the filters stay"
                    }
                    onClick={(event) => {
                      event.preventDefault();
                      setYearMax((value) => !value);
                    }}
                  >
                    <Icon name={yearMax ? "minimize" : "maximize"} />
                    {yearMax ? "Collapse chart and return to Bibliometrics" : "Expand year chart"}
                  </a>
                </div>
                <YearChart data={production} />
                <p className="denominator" id="production-note">
                  {production.counted}/{count} works plotted; {production.missing} lack a year.{" "}
                  {production.note} Axis: year (20xx) / works.
                </p>
                <details className="analysis-details">
                  <summary>Year data &amp; expansion scope</summary>
                  <p>The expanded chart uses this selection; returning preserves its filters.</p>
                  <table className="analysis-table">
                    <caption className="sr-only">Selected production by year</caption>
                    <thead>
                      <tr>
                        <th>Year</th>
                        <th>Works</th>
                      </tr>
                    </thead>
                    <tbody id="production-table">
                      {production.rows.map((row) => (
                        <tr key={row.key}>
                          <th scope="row">{row.key}</th>
                          <td>{row.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </Block>
              <Ranking
                id="venues"
                title="Sources & venues"
                subtitle="Where does this literature appear?"
                data={table(data?.byVenue)}
                denominator={count}
                unit="works"
                onDrill={(row) => open("venue", row.key, row.label ?? row.key)}
              />
            </div>
            <div className="analysis-stack subjects-grid">
              <Ranking
                id="keywords"
                title="Keyword themes"
                subtitle="Which declared keyword normal forms recur?"
                action={
                  <a className="btn btn-ghost btn-sm" id="manage-keywords" href={HREF.keywords}>
                    <Icon name="tag" />
                    Manage keywords
                  </a>
                }
                data={table(data?.byKeyword)}
                denominator={count}
                unit="works"
                limit={data?.rankingLimit}
                onDrill={(row) => open("keyword", row.key, row.label ?? row.key)}
              />
              <Block
                id="citations"
                title="Most-cited works"
                subtitle="Which selected works have the highest provider snapshot counts?"
              >
                <label className="snapshot-provider">
                  Provider{" "}
                  <select
                    className="select"
                    id="citation-provider"
                    value={filters.provider || data?.citations.provider || ""}
                    onChange={(event) => onChange("provider", event.target.value)}
                    disabled={!choices?.providers.length}
                  >
                    {!choices?.providers.length && <option value="">No provider metadata</option>}
                    {choices?.providers.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </select>
                  <span>{dates}</span>
                </label>
                <table className="analysis-table">
                  <thead>
                    <tr>
                      <th scope="col">Work</th>
                      <th scope="col">Citations</th>
                    </tr>
                  </thead>
                  <tbody id="cited-table">
                    {data?.citations.rows
                      .slice(0, citationsExpanded ? undefined : 10)
                      .map((row) => (
                        <tr key={row.qualifiedRef}>
                          <td>
                            <button
                              className="rank-link"
                              type="button"
                              onClick={() => onOpenReference(row.qualifiedRef)}
                            >
                              {row.title}
                            </button>
                            <small>
                              {row.libraryId} · {row.qualifiedRef} · {row.asOf}
                              {row.duplicateSources?.length
                                ? ` · Also in ${row.duplicateSources.map((source) => source.libraryId).join(", ")}`
                                : ""}
                            </small>
                          </td>
                          <td>{row.count}</td>
                        </tr>
                      ))}
                    {!data?.citations.rows.length && (
                      <tr>
                        <td colSpan={2}>No snapshots for this selection.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <RankDisclosure
                  id="cited-table"
                  count={data?.citations.rows.length ?? 0}
                  expanded={citationsExpanded}
                  onToggle={() => setCitationsExpanded((value) => !value)}
                  limited={data?.citations.truncated ?? false}
                />
                <p className="denominator" id="citations-note">
                  {data?.citations.counted ?? 0}/{count} works with {provider} count;{" "}
                  {data?.citations.missing ?? 0} missing, not zero. {data?.citations.note}{" "}
                  {citationsExpanded
                    ? `Showing all ${data?.citations.rows.length ?? 0} available rows.`
                    : "Top 10."}{" "}
                  {data?.citations.truncated &&
                    `API ranking is incomplete: only ${data.citations.rows.length} rows returned. Full selected works remain available in the selection export.`}{" "}
                  {dates}.
                </p>
                <h4 className="snapshot-heading">How are snapshot counts distributed?</h4>
                <p className="meta">
                  Citation-count bands / works with a snapshot from the selected provider; missing
                  works excluded.
                </p>
                <RankRows
                  id="snapshot-list"
                  data={data?.citations.distribution ?? []}
                  denominator={data?.citations.counted ?? 0}
                  unit="works"
                />
              </Block>
            </div>
          </div>
          <div className="analysis-column">
            <Ranking
              id="types"
              title="Document types"
              subtitle="What kinds of work are represented?"
              data={table(data?.byKind)}
              denominator={count}
              unit="works"
              onDrill={(row) => onChange("kind", row.key)}
              label={(row) => kindLabel(row.key)}
            />
            <div className="analysis-stack people-grid">
              <Ranking
                id="authors"
                title="Productive authors"
                subtitle="Who contributes most authorship records? Version-level authorships, not unique papers."
                data={table(data?.byAuthor)}
                denominator={data?.authorships ?? 0}
                unit="authorships"
                limit={data?.rankingLimit}
                onDrill={(row) => open("author", row.key, row.label ?? row.key)}
              />
              <Ranking
                id="institutions"
                title="Institutions"
                subtitle="Which affiliations appear on the work?"
                data={table(data?.byInstitution)}
                denominator={data?.authorships ?? 0}
                unit="authorships"
                limit={data?.rankingLimit}
                onDrill={(row) => open("institution", row.key, row.label ?? row.key)}
              />
              <BibliometricsCountries
                data={table(data?.byCountry)}
                denominator={data?.authorships ?? 0}
                {...(data ? { limit: data.rankingLimit } : {})}
                onDrill={(row) => open("country", row.key, row.label ?? row.key)}
              />
            </div>
          </div>
        </div>
        <section aria-labelledby="connections-section">
          <h2 className="analysis-section-title" id="connections-section">
            Connections <span>Stored relationships, not inferred communities</span>
          </h2>
          <BibliometricsNetwork params={params} scroll={scroll} onOpenReference={onOpenReference} />
        </section>
        <section aria-labelledby="coverage-section">
          <h2 className="analysis-section-title" id="coverage-section">
            Available &amp; missing data
          </h2>
          <Block
            id="coverage"
            title="What’s recorded for this selection?"
            subtitle="See which details are available for the charts, and where information is missing. This is not a score of scientific quality."
          >
            <div className="coverage-layout">
              <table className="analysis-table">
                <caption>Selected works · counts update with filters and provider.</caption>
                <thead>
                  <tr>
                    <th scope="col">Recorded field</th>
                    <th scope="col">Available</th>
                    <th scope="col">Missing</th>
                  </tr>
                </thead>
                <tbody id="coverage-table">
                  {data?.coverage.map((row) => (
                    <tr key={row.key}>
                      <th scope="row">
                        {(
                          {
                            year: "Publication year",
                            kind: "Work kind",
                            venue: "Venue",
                            keywords: "Keywords",
                            references: "Stored references",
                            citations: `Citation snapshot (${provider})`,
                          } as Record<string, string>
                        )[row.key] ?? row.key}
                      </th>
                      <td>
                        {row.counted} of {row.denominator}
                      </td>
                      <td>
                        {row.missing} of {row.denominator}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="provenance-copy">
                <p>
                  <strong>Read the gaps with care</strong>
                </p>
                <p id="coverage-example">
                  {data ? coverageExplanation(production, count) : "Loading selection…"}
                </p>
                <p>
                  Missing does not mean zero. Stored references may be incomplete. Citation counts
                  come from the selected provider only; providers are never added together.
                </p>
                <p>
                  These counts are works. People charts count version-level authorships, so their
                  totals can differ.
                </p>
              </div>
            </div>
            <details className="analysis-details">
              <summary>How missing data and counting affect the charts</summary>
              <div className="provenance-copy">
                <p>
                  Missing venues and keywords leave works out of those rankings. An unknown work
                  kind is shown as “Unknown”, rather than guessed. Missing information can make a
                  pattern look less common than it really is.
                </p>
                <p>
                  <strong>References and citations are different</strong>
                </p>
                <p>
                  Stored references are links to works a paper cites; they feed the reference
                  networks. Here, “available” means at least one link is stored, not a complete
                  reference list. No stored links does not mean the paper cites nothing. Stored
                  references may be incomplete; provider completeness is unknown.
                </p>
                <p>
                  Citation snapshots count how often other works cite a paper, according to the
                  selected provider. A missing snapshot is not zero citations. Providers stay
                  separate and are never added together.
                </p>
                <p>
                  <strong>People charts count authorships, not works</strong>
                </p>
                <p>
                  An authorship is one person credited on one version of a work; repeated versions
                  count again. One authorship can have several institutions or countries, so those
                  row totals need not match the number of authorships with affiliation data. The
                  table here counts each selected work once per field.
                </p>
                <p>
                  Keywords are library metadata grouped by normal form. Concepts and taxonomy
                  judgements remain project-local; this view does not merge them.
                </p>
                <p>
                  Stored snapshots: {provider}. {dates}. No provider requests or refresh happen
                  here. {data?.invalidRecords ?? 0} invalid records excluded.
                </p>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  disabled
                  {...unavailable("No dashboard provider-snapshot refresh operation is available.")}
                  aria-describedby="refresh-unavailable"
                >
                  Refresh provider snapshots
                </button>
                <p className="meta" id="refresh-unavailable">
                  Unavailable: no dashboard provider-snapshot refresh operation is available.
                </p>
              </div>
            </details>
          </Block>
        </section>
      </div>
      {drill && (
        <BibliometricsWorks
          key={JSON.stringify(drill)}
          {...drill}
          onOpenReference={onOpenReference}
          onClose={() => setDrill(undefined)}
        />
      )}
    </>
  );
}

function projectContributionNote(
  data: ProjectSummary,
  projectLibraries: readonly Location[],
): string {
  const total = data.libraries.length + data.omittedLibraries.length;
  if (!data.omittedLibraries.length)
    return `${data.libraries.length} of ${total} project libraries contributed.`;
  const omitted = data.omittedLibraries
    .map(({ libraryId, reason }) => {
      const location = projectLibraries.find((item) => item.id === libraryId);
      return `${location ? nameOf(location) : libraryId} is omitted (${reason})`;
    })
    .join("; ");
  return `Partial results: ${omitted}. Project totals are incomplete. ${data.libraries.length} of ${total} project libraries contributed.`;
}

export function Block({
  id,
  title,
  subtitle,
  wide,
  action,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  wide?: boolean;
  /** A control at the right of the heading (library-bibliometrics.html: Keyword themes › Manage keywords). */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article
      className={`analysis-block ${wide ? "span-two" : ""}`}
      id={`${id}-panel`}
      aria-labelledby={`${id}-title`}
    >
      <header className="analysis-head">
        <div>
          <h3 id={`${id}-title`}>{title}</h3>
          <p>{subtitle}</p>
        </div>
        {action}
      </header>
      {children}
    </article>
  );
}

type Row = CountTable["rows"][number];
function RankRows({
  id,
  data,
  denominator,
  unit,
  onDrill,
  label,
}: {
  id: string;
  data: readonly Row[];
  denominator: number;
  unit: string;
  onDrill?(row: Row): void;
  label?(row: Row): string;
}) {
  return (
    <ol className={`analysis-ranking ${id === "snapshot-list" ? "snapshot-bins" : ""}`} id={id}>
      {data.length ? (
        data.map((row, index) => (
          <li key={row.key}>
            <span className="rank-number">{index + 1}</span>
            <span className="rank-label">
              {onDrill ? (
                <button className="rank-link" type="button" onClick={() => onDrill(row)}>
                  {label?.(row) ?? row.label ?? row.key}
                </button>
              ) : (
                (row.label ?? row.key)
              )}
              <span className="rank-track">
                <span style={{ width: `${(100 * row.count) / Math.max(1, denominator)}%` }} />
              </span>
            </span>
            <b>{row.count}</b>
            <span className="rank-unit">{unit}</span>
          </li>
        ))
      ) : (
        <li>No data in this selection.</li>
      )}
    </ol>
  );
}
function RankDisclosure({
  id,
  count,
  expanded,
  onToggle,
  limited,
}: {
  id: string;
  count: number;
  expanded: boolean;
  onToggle(): void;
  limited: boolean;
}) {
  return count > 10 ? (
    <button
      className="btn btn-ghost btn-sm rank-disclosure"
      type="button"
      aria-expanded={expanded}
      aria-controls={id}
      onClick={onToggle}
    >
      {expanded ? "Show top 10" : limited ? "Show all available rows" : "Show all"}
    </button>
  ) : null;
}
function Ranking({
  id,
  title,
  subtitle,
  wide,
  action,
  data,
  denominator,
  unit,
  onDrill,
  label,
  limit,
}: {
  id: string;
  title: string;
  subtitle: string;
  wide?: boolean;
  action?: ReactNode;
  data: CountTable;
  denominator: number;
  unit: string;
  onDrill(row: Row): void;
  label?(row: Row): string;
  limit?: number | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  // These summary tables do not expose a total entity count or a truncation flag.
  const limited = limit !== undefined && data.rows.length >= limit;
  return (
    <Block id={id} title={title} subtitle={subtitle} wide={wide ?? false} action={action}>
      <RankRows
        id={`${id}-list`}
        data={data.rows.slice(0, expanded ? undefined : 10)}
        denominator={denominator}
        unit={unit}
        onDrill={onDrill}
        {...(label ? { label } : {})}
      />
      <RankDisclosure
        id={`${id}-list`}
        count={data.rows.length}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        limited={limited}
      />
      <p className="denominator" id={`${id}-note`}>
        {data.counted}/{denominator} {unit} counted; {data.missing} missing.{" "}
        {expanded ? `Showing all ${data.rows.length} available rows. ` : "Top 10. "}
        {limited &&
          `API returns at most ${limit} rows; this ranking may be incomplete. Full selected works remain available in the selection export. `}
        {data.note}
        {id === "authors" && " Repeated versions count again; not unique papers."}
        {id === "countries" && " Countries of affiliations, not nationality."}
        {id === "keywords" && " Library metadata, not project concepts or themes."}
      </p>
    </Block>
  );
}
function YearChart({ data }: { data: CountTable }) {
  const max = Math.max(1, ...data.rows.map((row) => row.count));
  return (
    <div id="production-chart" className="production-chart">
      <svg
        viewBox="0 0 580 190"
        role="img"
        aria-label="Works by earliest issued year; exact values in table below"
      >
        <line x1="30" y1="155" x2="570" y2="155" className="axis" />
        {data.rows.map((row, index) => {
          const width = 530 / Math.max(1, data.rows.length),
            x = 35 + index * width,
            height = (row.count / max) * 110;
          return (
            <g key={row.key}>
              <title>
                {row.key}: {row.count} works
              </title>
              <rect x={x} y={155 - height} width={Math.max(1, width - 9)} height={height} />
              <text x={x + (width - 9) / 2} y={148 - height} textAnchor="middle">
                {row.count}
              </text>
              <text x={x + (width - 9) / 2} y="177" textAnchor="middle">
                {row.key}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Share the mockup's in-place expansion, restoring scroll/focus without navigating to fixtures. */
export function useExpanded(
  scroll: React.RefObject<HTMLElement | null>,
  expanded: boolean,
  className: string,
  collapse: () => void,
  toggle: React.RefObject<HTMLElement | null>,
) {
  const previous = useRef(0);
  const latestCollapse = useRef(collapse);
  latestCollapse.current = collapse;
  useEffect(() => {
    if (!expanded) return;
    const host = scroll.current;
    const workbench = host?.closest(".workbench");
    previous.current = host?.scrollTop ?? 0;
    workbench?.classList.add(className);
    if (host) host.scrollTop = 0;
    toggle.current?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector(
          'dialog[open], [role="menu"]:not([hidden]), .nc:not([hidden]), #tasks:not([hidden])',
        )
      )
        return;
      event.preventDefault();
      latestCollapse.current();
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      workbench?.classList.remove(className);
      document.removeEventListener("keydown", onEscape);
      if (host) host.scrollTop = previous.current;
      toggle.current?.focus();
    };
  }, [expanded, className, scroll, toggle]);
}
