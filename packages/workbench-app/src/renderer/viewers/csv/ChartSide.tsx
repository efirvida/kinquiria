import { useLingui } from "@lingui/react/macro";
import {
  type Choice,
  type Column,
  firstChoice,
  KINDS,
  type Kind,
  MOST_GROUPS,
  needsNumbers,
  ROLES,
  type Role,
  rolesOf,
} from "./chart";

/** The names of the kinds and of the roles, as the panel, the chart and its empty states write them. */
export function useChartNames(): {
  kinds: Readonly<Record<Kind, string>>;
  roles: Readonly<Record<Role, string>>;
} {
  const { t } = useLingui();
  return {
    kinds: {
      points: t`Points`,
      line: t`Line`,
      bars: t`Bars`,
      histogram: t`Histogram`,
      heat: t`Heat map`,
      surface: t`Surface`,
    },
    roles: { x: "X", y: "Y", z: "Z", colour: t`Colour`, size: t`Size` },
  };
}

/** The tab Chart of the dock while a chart is shown: its kind, and a column for each thing that kind takes (ADR-0072 decision 12). */
export function ChartSide({
  choice,
  columns,
  tooMany,
  onChoose,
}: {
  choice: Choice;
  columns: readonly Column[];
  /** The colour's column has more values than colours: it is said, and the chart draws nothing by colour. */
  tooMany: boolean;
  onChoose(choice: Choice): void;
}) {
  const { t } = useLingui();
  const names = useChartNames();
  const { kind } = choice;
  return (
    <section className="dock-scroll ch-side" aria-label={t`Columns of the chart`}>
      <label className="row">
        <span>{t`Kind`}</span>
        <select
          className="select"
          value={kind}
          onChange={(event) => onChoose(firstChoice(event.target.value as Kind, columns))}
        >
          {KINDS.map((one) => (
            <option key={one} value={one}>
              {names.kinds[one]}
            </option>
          ))}
        </select>
      </label>
      {rolesOf(kind).map((role) => (
        <label className="row" key={role}>
          <span>{names.roles[role]}</span>
          <select
            className="select"
            value={choice[role] ?? ""}
            onChange={({ target: { value } }) => {
              const { [role]: _, ...others } = choice;
              onChoose(
                value === ""
                  ? (others as Choice)
                  : ({ ...others, [role]: Number(value) } as Choice),
              );
            }}
          >
            <option value="">{ROLES[kind][role] ? t`Choose a column` : t`None`}</option>
            {columns.map(
              ({ name, numbers }, at) =>
                (numbers || !needsNumbers(kind, role)) && (
                  // biome-ignore lint/suspicious/noArrayIndexKey: two columns may have one name; a column is its place
                  <option key={at} value={at}>
                    {name}
                  </option>
                ),
            )}
          </select>
        </label>
      ))}
      {tooMany && (
        <p className="meta">{t`The column for the colour has more than ${MOST_GROUPS} values, so nothing is drawn by colour.`}</p>
      )}
    </section>
  );
}
