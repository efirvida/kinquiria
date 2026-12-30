import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { go } from "../../route";
import type { ChartData } from "../../ui/chart-export";
import type { MenuRow } from "../../ui/Menu";
import { CountryMap, countryRows } from "./BibliometricsCountries";
import {
  type CountTable,
  countedOn,
  kindLabel,
  type ProjectSummary,
  type ProjectWorkQuery,
  providerName,
} from "./bibliometrics-data";
import { ChartBlock } from "./ChartBlock";
import { NothingToDraw } from "./NothingToDraw";
import { Bins, Ranking, type RankRow, ShowAll, TOP, useRankRows } from "./Ranking";
import type { BibliometricsState } from "./useBibliometrics";

type Dimension = NonNullable<ProjectWorkQuery["dimension"]>;

const ranked = (
  table: CountTable,
  label = (row: CountTable["rows"][number]) => row.label ?? row.key,
) =>
  table.rows
    .map((row) => ({ key: row.key, label: label(row), count: row.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

/** The narrowest space a year needs for its own name under the bar. */
const YEAR_WIDTH = 34;

function YearChart({ years }: { years: readonly RankRow[] }) {
  const { t } = useLingui();
  const most = Math.max(1, ...years.map((year) => year.count));
  const step = 530 / Math.max(1, years.length);
  const bar = step - Math.min(9, step / 4);
  const every = Math.ceil(YEAR_WIDTH / step);
  return (
    <svg
      viewBox="0 0 580 190"
      role="img"
      aria-label={t`Works per year. The numbers are in More, Show the numbers`}
    >
      <line x1="30" y1="155" x2="570" y2="155" className="axis" />
      {years.map(({ key, count }, index) => {
        const x = 35 + index * step;
        const height = (count / most) * 110;
        return (
          <g key={key}>
            <title>{t`${key}: ${plural(count, { one: "# work", other: "# works" })}`}</title>
            <rect x={x} y={155 - height} width={bar} height={height} />
            {step >= 16 && (
              <text x={x + bar / 2} y={148 - height} textAnchor="middle">
                {count}
              </text>
            )}
            {index % every === 0 && (
              <text x={x + bar / 2} y="177" textAnchor="middle">
                {key}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function MostCited({
  rows,
  open,
  onToggle,
  onChoose,
}: {
  rows: ProjectSummary["citations"]["rows"];
  open: boolean;
  onToggle(): void;
  onChoose(qualifiedRef: string): void;
}) {
  const { t } = useLingui();
  const shown = rows.slice(0, open ? 50 : TOP);
  const props = useRankRows((index) => {
    const row = shown[index];
    if (row !== undefined) onChoose(row.qualifiedRef);
  });
  return (
    <>
      <table
        className="analysis-table"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup's table is a grid whose rows open a work
        role="grid"
        aria-label={t`Most-cited works`}
      >
        <thead>
          <tr>
            <th scope="col">{t`Work`}</th>
            <th scope="col">{t`Citations`}</th>
          </tr>
        </thead>
        <tbody id="cited-table">
          {shown.map((row, index) => (
            <tr key={row.qualifiedRef} {...props(index)}>
              <td>
                <span className="rank-link">{row.title}</span>
                <small>{row.year ?? t`No year`}</small>
              </td>
              <td>{row.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ShowAll
        total={Math.min(50, rows.length)}
        open={open}
        controls="cited-table"
        onToggle={onToggle}
      />
    </>
  );
}

/** The charts of the selection (library-bibliometrics.html `#view-charts`). */
export function BibliometricsCharts({
  state,
  data,
}: {
  state: BibliometricsState;
  data: ProjectSummary;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [asList, setAsList] = useState(false);
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const works = data.selectedWorks;
  const times = data.authorships;
  const drill = (kind: Dimension) => (row: RankRow) =>
    state.choose({
      type: "works",
      kind,
      title: row.label,
      query: { dimension: kind, key: row.key },
    });
  const provider = data.citations.provider;
  const source =
    provider === null ? "" : `${providerName(provider)}, ${countedOn(data.citations.dateRange)}`;
  const thisYear = String(new Date().getFullYear());
  const numbers = (rows: readonly RankRow[], count: string): ChartData => ({
    head: [t`Name`, count],
    rows: rows.map((row) => [row.label, row.count]),
  });
  const nothing = (lacks: string, completes = true): ReactNode => (
    <NothingToDraw completes={completes}>{lacks}</NothingToDraw>
  );
  const asWorks = (count: number) => t`${plural(count, { one: "work", other: "works" })}`;
  const asTimes = (count: number) => t`${plural(count, { one: "time", other: "times" })}`;
  const nowhere = t`It is not known where the authors of these works work.`;
  const rankBlock = (
    id: string,
    title: string,
    kind: Dimension,
    rows: readonly RankRow[],
    note: string,
    unit: "works" | "times",
    /** What none of the works has, when there is nothing to rank. */
    lacks: string,
    extra: readonly MenuRow[] = [],
  ) => {
    const head = unit === "works" ? t`Works` : t`Times`;
    return (
      <ChartBlock
        id={id}
        title={title}
        note={note}
        data={numbers(rows, head)}
        drawn={numbers(open.has(id) ? rows : rows.slice(0, TOP), head)}
        extra={extra}
      >
        <Ranking
          id={id}
          label={title}
          rows={rows}
          empty={nothing(lacks, kind !== "keyword" && kind !== "institution")}
          of={unit === "works" ? works : times}
          unit={unit === "works" ? asWorks : asTimes}
          open={open.has(id)}
          onToggle={() => toggle(id)}
          onChoose={drill(kind)}
        />
      </ChartBlock>
    );
  };
  const years = ranked(data.byYear).sort((a, b) => Number(a.key) - Number(b.key));
  const countries = countryRows(ranked(data.byCountry));
  const counted = (key: string) => data.coverage.find((entry) => entry.key === key)?.counted ?? 0;
  const venues = counted("venue");
  const keywords = counted("keywords");
  const cited = data.citations.counted;
  return (
    <>
      <dl className="dashboard-kpis" id="kpis" aria-label={t`Selection overview`}>
        {(
          [
            [
              t`Works`,
              works,
              t`from ${data.libraries.length} of ${plural(state.path.length, { one: "# library", other: "# libraries" })}`,
            ],
            [
              t`Years`,
              data.period === null
                ? "—"
                : data.period.from === data.period.to
                  ? data.period.from
                  : `${data.period.from}–${data.period.to}`,
              t`${data.byYear.counted} of ${works} have a year`,
            ],
            [
              t`Authors`,
              data.representedAuthors,
              t`in ${plural(works, { one: "# work", other: "# works" })}`,
            ],
            [t`Venues`, data.distinctVenues, t`${venues} of ${works} have one`],
            [t`With citations`, cited, source === "" ? t`of ${works}` : t`of ${works} · ${source}`],
          ] as const
        ).map(([label, value, sub]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            <dd className="kpi-sub">{sub}</dd>
          </div>
        ))}
      </dl>
      <div className="analysis-grid analytical-columns">
        <div className="analysis-column analysis-stack">
          <ChartBlock
            id="production"
            title={t`Publications per year`}
            note={[
              t`${data.byYear.counted} of ${works} works; ${plural(data.byYear.missing, { one: "# has no year", other: "# have no year" })}.`,
              ...(years.some((year) => year.key === thisYear)
                ? [t`${thisYear} is not complete.`]
                : []),
            ].join(" ")}
            data={{ head: [t`Year`, t`Works`], rows: years.map((year) => [year.key, year.count]) }}
          >
            <div id="production-chart" className="production-chart">
              {years.length > 0 ? (
                <YearChart years={years} />
              ) : (
                nothing(
                  t`${plural(works, { one: "This work has no year.", other: "None of these # works has a year." })}`,
                )
              )}
            </div>
          </ChartBlock>
          <ChartBlock
            id="citations"
            title={t`Most-cited works`}
            note={[
              t`${cited} of ${works} works; ${plural(data.citations.missing, { one: "# has no count", other: "# have no count" })}, which is not zero.`,
              ...(source === "" ? [] : [`${source}.`]),
            ].join(" ")}
            data={{
              head: [t`Work`, t`Citations`],
              rows: data.citations.rows.map((row) => [row.title, row.count]),
            }}
            drawn={{
              head: [t`Work`, t`Citations`],
              rows: data.citations.rows
                .slice(0, open.has("cited") ? 50 : TOP)
                .map((row) => [row.title, row.count]),
            }}
            extra={data.choices.providers
              .filter((id) => id !== provider)
              .flatMap((id, index) => [
                ...(index === 0 ? ["-" as const] : []),
                {
                  label: t`Use the counts of ${providerName(id)}`,
                  icon: "refresh" as const,
                  run: () => state.setFilter("provider", id),
                },
              ])}
          >
            {cited === 0 ? (
              nothing(t`None of these works has a citation count.`)
            ) : (
              <>
                <MostCited
                  rows={data.citations.rows}
                  open={open.has("cited")}
                  onToggle={() => toggle("cited")}
                  onChoose={(qualifiedRef) => state.choose({ type: "work", qualifiedRef })}
                />
                <Bins rows={data.citations.distribution} of={cited} />
              </>
            )}
          </ChartBlock>
          <ChartBlock
            id="countries"
            title={t`Countries`}
            note={t`${data.byCountry.counted} of ${times} times; ${plural(data.byCountry.missing, { one: "# has no country", other: "# have no country" })}. Where the authors work, not their nationality.`}
            data={numbers(countries, t`Times`)}
            drawn={numbers(open.has("countries") ? countries : countries.slice(0, TOP), t`Times`)}
            extra={[
              "-",
              {
                label: asList ? t`Show as a map` : t`Show as a list`,
                icon: asList ? "compass" : "table",
                run: () => setAsList(!asList),
              },
            ]}
          >
            {countries.length === 0 ? (
              nothing(nowhere, false)
            ) : asList ? (
              <div id="countries-ranking">
                <Ranking
                  id="countries"
                  label={t`Countries`}
                  rows={countries}
                  empty={null}
                  of={times}
                  unit={asTimes}
                  open={open.has("countries")}
                  onToggle={() => toggle("countries")}
                  onChoose={drill("country")}
                />
              </div>
            ) : (
              <div id="countries-map">
                <CountryMap rows={countries} onChoose={drill("country")} />
              </div>
            )}
          </ChartBlock>
        </div>
        <div className="analysis-column analysis-stack">
          {rankBlock(
            "types",
            t`Kinds of work`,
            "kind",
            ranked(data.byKind, (row) => kindLabel(row.key)),
            t`${plural(works, { one: "# work", other: "# works" })}; the kind of ${data.byKind.missing} is unknown.`,
            "works",
            t`The kind of these works is not known.`,
          )}
          {rankBlock(
            "venues",
            t`Venues`,
            "venue",
            ranked(data.byVenue),
            t`${venues} of ${works} works; ${plural(works - venues, { one: "# has no venue", other: "# have no venue" })}.`,
            "works",
            t`None of these works has a venue.`,
          )}
          {rankBlock(
            "keywords",
            t`Keywords`,
            "keyword",
            ranked(data.byKeyword),
            t`${keywords} of ${works} works; ${works - keywords} have none. One work can have several.`,
            "works",
            t`None of these works has a keyword.`,
            [
              "-",
              {
                label: t`Open in Vocabulary`,
                icon: "tag",
                run: () => go("keywords"),
              },
            ],
          )}
          {rankBlock(
            "authors",
            t`Authors`,
            "author",
            ranked(data.byAuthor),
            t`${plural(data.representedAuthors, { one: "# author", other: "# authors" })}, ${plural(times, { one: "# time", other: "# times" })} in all. A work with two versions counts twice.`,
            "times",
            t`None of these works has an author.`,
          )}
          {rankBlock(
            "institutions",
            t`Institutions`,
            "institution",
            ranked(data.byInstitution),
            t`${data.byInstitution.counted} of ${times} times; ${plural(data.byInstitution.missing, { one: "# has no institution", other: "# have no institution" })}.`,
            "times",
            nowhere,
          )}
        </div>
      </div>
    </>
  );
}
