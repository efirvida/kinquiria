import { useState } from "react";
import type { CountTable } from "./bibliometrics";
import { COUNTRY_MAP_SHAPES } from "./country-map-data";

type CountryRow = CountTable["rows"][number];
type CountryView = "map" | "ranking";

const countryAliases: Record<string, string> = {
  "united states of america": "united states",
  "united republic of tanzania": "tanzania",
  "iran islamic republic of": "iran",
  "syrian arab republic": "syria",
  "lao peoples democratic republic": "laos",
  "bolivia plurinational state of": "bolivia",
  "venezuela bolivarian republic of": "venezuela",
  "russian federation": "russia",
  "republic of korea": "south korea",
  "korea republic of": "south korea",
  "democratic peoples republic of korea": "north korea",
  "korea democratic peoples republic of": "north korea",
  "congo the democratic republic of the": "democratic republic of the congo",
  "congo kinshasa": "democratic republic of the congo",
  "congo brazzaville": "republic of the congo",
  "cote divoire": "ivory coast",
  "cote d ivoire": "ivory coast",
  "timor leste": "east timor",
  "viet nam": "vietnam",
  turkiye: "turkey",
  "moldova republic of": "moldova",
};

function countryKey(name: string): string {
  const normalized = name
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return countryAliases[normalized] ?? normalized;
}

function CountryRanking({
  rows,
  limit,
  expanded,
  onToggle,
  onDrill,
}: {
  rows: readonly CountryRow[];
  limit: number;
  expanded: boolean;
  onToggle(): void;
  onDrill(row: CountryRow): void;
}) {
  const visible = rows.slice(0, expanded ? undefined : 10);
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <>
      <ol className="analysis-ranking" id="countries-list">
        {visible.length ? (
          visible.map((row, index) => (
            <li key={row.key}>
              <span className="rank-number">{index + 1}</span>
              <span className="rank-label">
                <button className="rank-link" type="button" onClick={() => onDrill(row)}>
                  {row.label ?? row.key}
                </button>
                <span className="rank-track">
                  <span style={{ width: `${(100 * row.count) / max}%` }} />
                </span>
              </span>
              <b>{row.count}</b>
              <span className="rank-unit">authorships</span>
            </li>
          ))
        ) : (
          <li>No data in this selection.</li>
        )}
      </ol>
      {rows.length > 10 && (
        <button
          className="btn btn-ghost btn-sm rank-disclosure"
          type="button"
          aria-expanded={expanded}
          aria-controls="countries-list"
          onClick={onToggle}
        >
          {expanded ? "Show top 10" : rows.length >= limit ? "Show all available rows" : "Show all"}
        </button>
      )}
    </>
  );
}

export function BibliometricsCountries({
  data,
  denominator,
  limit = 100,
  onDrill,
}: {
  data: CountTable;
  denominator: number;
  limit?: number;
  onDrill(row: CountryRow): void;
}) {
  const [view, setView] = useState<CountryView>("map");
  const [expanded, setExpanded] = useState(false);
  const rows = [...data.rows].sort(
    (a, b) => b.count - a.count || (a.label ?? a.key).localeCompare(b.label ?? b.key),
  );
  const byName = new Map(rows.map((row) => [countryKey(row.label ?? row.key), row]));
  const maximum = Math.max(0, ...rows.map((row) => row.count));
  const topLabels = rows.slice(0, 10);
  const choose = (row: CountryRow) => {
    onDrill(row);
  };

  return (
    <article className="analysis-block" id="countries-panel" aria-labelledby="countries-title">
      <header className="analysis-head">
        <div>
          <h3 id="countries-title">Countries</h3>
          <p>Where are the recorded affiliations?</p>
        </div>
      </header>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this segmented control as role=group (docs/design/mockups/library-bibliometrics.html) */}
      <div className="seg country-views" role="group" aria-label="Country view">
        <button
          type="button"
          aria-pressed={view === "map"}
          aria-controls="countries-map"
          onClick={() => setView("map")}
        >
          Map
        </button>
        <button
          type="button"
          aria-pressed={view === "ranking"}
          aria-controls="countries-ranking"
          onClick={() => setView("ranking")}
        >
          Ranking
        </button>
      </div>
      <div id="countries-map" hidden={view !== "map"}>
        {/* biome-ignore lint/a11y/useSemanticElements: an SVG map has no semantic element for role=group (docs/design/mockups/library-bibliometrics.html) */}
        <svg
          className="country-geography"
          viewBox="0 0 720 350"
          role="group"
          aria-labelledby="country-map-title"
          aria-describedby="country-map-help countries-note"
        >
          <title id="country-map-title">World map of recorded affiliation countries</title>
          <g className="country-shapes">
            {COUNTRY_MAP_SHAPES.map((shape) => {
              const row = byName.get(countryKey(shape.name));
              const level =
                row && maximum > 0 ? Math.max(1, Math.ceil((row.count / maximum) * 4)) : 0;
              const label = row?.label ?? shape.name;
              const activate = () => {
                if (row) choose(row);
              };
              return (
                // biome-ignore lint/a11y/noStaticElementInteractions: SVG country shapes are given role=button, tabIndex and key handlers when they have data, as in the mockup (docs/design/mockups/library-bibliometrics.html)
                <path
                  key={shape.name}
                  data-country={shape.name}
                  data-level={level}
                  data-count={row?.count ?? 0}
                  {...(row
                    ? {
                        role: "button",
                        tabIndex: 0,
                        "aria-label": `${label}: ${row.count} affiliation authorships; open selected works`,
                      }
                    : {})}
                  onClick={row ? activate : undefined}
                  onKeyDown={
                    row
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            activate();
                          }
                        }
                      : undefined
                  }
                  d={shape.path}
                >
                  <title>
                    {row
                      ? `${label} — ${row.count} recorded affiliation authorships`
                      : `${shape.name} — no recorded affiliation data in this selection`}
                  </title>
                </path>
              );
            })}
          </g>
        </svg>
        <p className="meta" id="country-map-status" role="status" aria-live="polite">
          {rows.length
            ? `${rows.length} countries with recorded affiliation data; ${maximum} authorships at most.`
            : "No recorded affiliation data in this selection. Missing data is not zero."}
        </p>
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup labels the country labels list with aria-label (docs/design/mockups/library-bibliometrics.html) */}
        <div
          className="country-labels"
          id="country-map-labels"
          aria-label="Recorded affiliation countries"
        >
          {topLabels.map((row) => (
            <button
              className="country-label"
              key={row.key}
              type="button"
              data-country-label={row.key}
              onClick={() => choose(row)}
            >
              {row.label ?? row.key} <b>{row.count}</b>
            </button>
          ))}
        </div>
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup labels the legend with aria-label (docs/design/mockups/library-bibliometrics.html) */}
        <div className="legend country-legend" aria-label="Map legend">
          <span>
            <i className="country-no-data" />
            No recorded data · not zero
          </span>
          <span>
            <i className="country-scale" />
            <span id="country-map-scale">Up to {maximum} affiliation authorships</span>
          </span>
        </div>
        <p className="meta" id="country-map-help">
          Select a shaded country or its label to see works. Ranking offers larger targets. Natural
          Earth · equirectangular · illustrative boundaries, not geopolitical authority.
        </p>
      </div>
      <div id="countries-ranking" hidden={view !== "ranking"}>
        <CountryRanking
          rows={rows}
          limit={limit}
          expanded={expanded}
          onToggle={() => setExpanded((value) => !value)}
          onDrill={choose}
        />
      </div>
      <p className="denominator" id="countries-note">
        {data.counted}/{denominator} version-level authorships with recorded affiliation countries;{" "}
        {data.missing} lack a country. Countries are affiliations, not nationality.{" "}
        {view === "ranking"
          ? expanded
            ? `Showing all ${rows.length} available rows.`
            : "Top 10."
          : `Map labels show the top ${Math.min(10, rows.length)} countries; Ranking shows the full list.`}
      </p>
    </article>
  );
}
