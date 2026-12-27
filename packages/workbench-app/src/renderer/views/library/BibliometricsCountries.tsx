import { useLingui } from "@lingui/react/macro";
import { countryName } from "./bibliometrics-data";
import { COUNTRY_MAP_SHAPES } from "./country-map-data";
import type { RankRow } from "./Ranking";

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

/** Where the authors work, on the world map; the chips under it say the same and are easier to press. */
export function CountryMap({
  rows,
  onChoose,
}: {
  /** `label` as the person reads it, and `name` as the source wrote it, which finds the shape. */
  rows: readonly (RankRow & { readonly name: string })[];
  onChoose(row: RankRow): void;
}) {
  const { t } = useLingui();
  const byName = new Map(rows.map((row) => [countryKey(row.name), row]));
  const most = Math.max(1, ...rows.map((row) => row.count));
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: an SVG map has no semantic element for role=group */}
      <svg
        className="country-geography"
        viewBox="0 0 720 350"
        role="group"
        aria-labelledby="country-map-title"
        aria-describedby="countries-note"
      >
        <title id="country-map-title">{t`World map of recorded affiliation countries`}</title>
        <g className="country-shapes">
          {COUNTRY_MAP_SHAPES.map((shape) => {
            const row = byName.get(countryKey(shape.name));
            const name = row?.label ?? shape.name;
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the chips under the map do the same with the keyboard
              <path
                key={shape.name}
                className={row === undefined ? undefined : "has-data"}
                style={
                  row === undefined ? undefined : { fillOpacity: 0.3 + (0.7 * row.count) / most }
                }
                d={shape.path}
                onClick={row === undefined ? undefined : () => onChoose(row)}
              >
                <title>
                  {row === undefined ? t`${name}: none known` : t`${name}: ${row.count} times`}
                </title>
              </path>
            );
          })}
        </g>
      </svg>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup groups the chips with role=group */}
      <div
        className="country-labels"
        id="country-map-labels"
        role="group"
        aria-label={t`Countries of the authors`}
      >
        {rows.map((row) => (
          <button className="chip" type="button" key={row.key} onClick={() => onChoose(row)}>
            {row.label} <b>{row.count}</b>
          </button>
        ))}
      </div>
    </>
  );
}

/** The rows of the countries, each under its name in the language of the person. */
export const countryRows = (
  rows: readonly { readonly key: string; readonly label?: string; readonly count: number }[],
) =>
  rows.map((row) => ({
    key: row.key,
    label: countryName(row),
    name: row.label ?? row.key,
    count: row.count,
  }));
