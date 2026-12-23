import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import {
  barsOf,
  binsOf,
  type Choice,
  type Column,
  type Datum,
  type Drawn,
  extent,
  heatOf,
  type Mean,
  type Role,
  rolesOf,
  sampleOf,
  short,
  shorts,
  surfaceOf,
  ticksOf,
} from "./chart";

/** The drawing's own units, as files-table.js has them; the SVG scales to its place. */
export const WIDTH = 700;
export const HEIGHT = 600;
const LEFT = 64;
const RIGHT = 16;
const TOP = 12;
const BOTTOM = 48;
const FLOOR = HEIGHT - BOTTOM;

const colourOf = (group: number) => `var(--series-${group + 1})`;
const shadeOf = (percent: number) =>
  `color-mix(in srgb, var(--series-1) ${percent.toFixed(0)}%, var(--surface))`;
const px = (value: number) => Number(value.toFixed(1));

/** Each group has a shape besides its colour. */
export function shapeOf(group: number, x: number, y: number, r: number): string {
  if (group % 3 === 0)
    return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
  if (group % 3 === 1) return `M${x - r} ${y - r}h${2 * r}v${2 * r}h${-2 * r}z`;
  return `M${x} ${y - r * 1.25}L${x + r * 1.2} ${y + r}H${x - r * 1.2}z`;
}
/** A bar from the line of zero to `y`, its far end rounded. */
function barPath(x: number, y: number, width: number, zero: number): string {
  const r = Math.min(4, width / 2, Math.abs(zero - y));
  const s = y <= zero ? r : -r;
  return `M${px(x)} ${px(zero)}V${px(y + s)}q0 ${-s} ${r} ${-s}h${px(width - 2 * r)}q${r} 0 ${r} ${s}V${px(zero)}z`;
}

interface Scale {
  (value: number): number;
  readonly ticks: readonly number[];
}
function scaleOf(values: readonly number[], from: number, to: number, zero = false): Scale {
  let [low, high] = extent(values);
  if (zero) {
    low = Math.min(0, low);
    high = Math.max(0, high);
  } else {
    const room = (high - low) * 0.05 || 1;
    low = low >= 0 && low < room ? 0 : low - room;
    high += room;
  }
  return Object.assign(
    (value: number) => from + ((value - low) / (high - low || 1)) * (to - from),
    { ticks: ticksOf(low, high) },
  );
}

/** The lines, the marks and the names of the two axes. */
function Frame({
  across,
  down,
  x,
  y,
}: {
  across: readonly (readonly [number, string])[];
  down: Scale;
  x: string;
  y: string;
}) {
  const said = shorts(down.ticks);
  return (
    <>
      {down.ticks.map((value, at) => (
        <g key={value}>
          <path className="g" d={`M${LEFT} ${px(down(value))}H${WIDTH - RIGHT}`} />
          <text x={LEFT - 8} y={px(down(value) + 4)} textAnchor="end">
            {said[at]}
          </text>
        </g>
      ))}
      {across.map(([at, label]) => (
        <text key={at} x={px(at)} y={FLOOR + 18} textAnchor="middle">
          {label}
        </text>
      ))}
      <path className="ax" d={`M${LEFT} ${FLOOR}H${WIDTH - RIGHT}`} />
      <text className="t" x={(LEFT + WIDTH - RIGHT) / 2} y={HEIGHT - 8} textAnchor="middle">
        {x}
      </text>
      <text
        className="t"
        transform={`translate(14 ${(TOP + FLOOR) / 2}) rotate(-90)`}
        textAnchor="middle"
      >
        {y}
      </text>
    </>
  );
}
const marksOf = (scale: Scale) => {
  const said = shorts(scale.ticks);
  return scale.ticks.map((value, at) => [scale(value), said[at] ?? ""] as const);
};
/** A value as it fits in `width`. */
const cut = (value: string, width: number) => {
  const most = Math.max(2, Math.floor(width / 7));
  return value.length > most ? `${value.slice(0, most - 1)}…` : value;
};

/** From three numbers between 0 and 1 to a place in the drawing. */
const project = (a: number, b: number, c: number) =>
  [px(350 + (a - b) * 240), px(400 + (a + b) * 70 - c * 330)] as const;
const from = (...at: Parameters<typeof project>) => project(...at).join(" ");
const unit = (values: readonly number[]) => {
  const [low, high] = extent(values);
  return Object.assign((value: number) => (value - low) / (high - low || 1), {
    ends: [short(low), short(high)] as const,
  });
};
type Unit = ReturnType<typeof unit>;

/** The box of a chart of three dimensions, with the ends of each axis. */
function Box({
  units: [x, y, z],
  names,
}: {
  units: readonly [Unit, Unit, Unit];
  names: readonly string[];
}) {
  const text = (
    [a, b]: readonly [number, number],
    dx: number,
    dy: number,
    value: string | undefined,
    anchor: "start" | "middle" | "end",
    name = false,
  ) => (
    <text className={name ? "t" : undefined} x={a + dx} y={b + dy} textAnchor={anchor}>
      {value}
    </text>
  );
  return (
    <>
      <path
        className="g"
        fill="none"
        d={`M${from(0, 0, 0)}L${from(1, 0, 0)}L${from(1, 1, 0)}L${from(0, 1, 0)}zM${from(0, 0, 0)}L${from(0, 0, 1)}M${from(1, 0, 0)}L${from(1, 0, 1)}L${from(0, 0, 1)}L${from(0, 1, 1)}L${from(0, 1, 0)}`}
      />
      {text(project(1, 1, 0), 0, 24, `${x.ends[1]} / ${y.ends[1]}`, "middle")}
      {text(project(1, 0, 0), 10, 16, y.ends[0], "start")}
      {text(project(0, 1, 0), -10, 16, x.ends[0], "end")}
      {text(project(0, 1, 0), -10, 0, z.ends[0], "end")}
      {text(project(0, 1, 1), -10, 4, z.ends[1], "end")}
      {text(project(0.5, 1, 0), -14, 26, names[0], "end", true)}
      {text(project(1, 0.5, 0), 14, 26, names[1], "start", true)}
      {text(project(0, 1, 0.5), -10, 4, names[2], "end", true)}
    </>
  );
}

export interface Drawing {
  readonly body: ReactNode;
  readonly caption: string;
  /** Above the chart: the groups, or the scale of the colour. */
  readonly key: ReactNode;
  /** What the drawing leaves out besides the rows. */
  readonly notes: readonly string[];
}

/** What is drawn for a choice; `undefined` for a surface whose columns do not make one. */
export function useDrawing(): (
  choice: Choice,
  columns: readonly Column[],
  drawn: Drawn,
) => Drawing | undefined {
  const { t, i18n } = useLingui();
  return (choice, columns, drawn) => {
    const { kind } = choice;
    const { groups, shaded } = drawn;
    const colOf = (role: Role) => choice[role] ?? -1;
    const nameOf = (role: Role) => columns[colOf(role)]?.name ?? "";
    const [x, y, z, colour] = [nameOf("x"), nameOf("y"), nameOf("z"), nameOf("colour")];
    const first = columns[0]?.name;
    const used = rolesOf(kind).filter((role) => choice[role] !== undefined);
    const tipOf = ({ row }: Datum) =>
      [
        ...(first === undefined || used.some((role) => choice[role] === 0) ? [] : [row[0]]),
        ...used.map((role) => `${nameOf(role)}: ${row[colOf(role)]}`),
      ].join("\n");
    const rows = (n: number) => (n === 1 ? t`1 row` : t`${i18n.number(n)} rows`);
    const said = ({ mean, n }: Mean) => `${t`mean ${short(mean)}`}, n = ${n}`;
    const ramp = (label: string, [low, high]: readonly [number, number]) => (
      <>
        <span>{label}</span>
        <span>
          {short(low)}
          <i className="ch-ramp" />
          {short(high)}
        </span>
      </>
    );
    const groupKey =
      groups.length > 1
        ? groups.map((name, at) => (
            <span key={name}>
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path
                  d={kind === "points" ? shapeOf(at, 6, 6, 4.5) : "M1 1h10v10h-10z"}
                  fill={colourOf(at)}
                />
              </svg>
              {name}
            </span>
          ))
        : null;
    const over = (n: number, name: string) =>
      n === 0 ? [] : [t`${i18n.number(n)} more values of ${name} have no place here.`];

    if (kind === "bars") {
      const { places, over: more, cells } = barsOf(drawn, colOf("x"));
      const down = scaleOf(
        cells.flat().flatMap((cell) => cell?.mean ?? []),
        FLOOR,
        TOP + 14,
        true,
      );
      const slot = (WIDTH - RIGHT - LEFT) / places.length;
      const many = Math.max(1, groups.length);
      const width = Math.max(2, Math.min(56, (slot - Math.min(24, slot / 4)) / many));
      const start = (at: number) => LEFT + (at + 0.5) * slot - (width * many) / 2;
      return {
        body: (
          <>
            <Frame
              across={places.map((place, at) => [LEFT + (at + 0.5) * slot, cut(place, slot)])}
              down={down}
              x={x}
              y={t`${y}, mean`}
            />
            {cells.flatMap((row, at) =>
              row.map((cell, group) => {
                if (cell === undefined) return null;
                const place = [places[at], groups[group]].filter(Boolean).join(", ");
                const left = start(at) + group * width;
                return (
                  <g key={place}>
                    <path
                      className="m"
                      data-tip={`${place}\n${said(cell)}`}
                      d={barPath(left, down(cell.mean), width, down(0))}
                      fill={colourOf(group)}
                    />
                    {width >= 36 && (
                      <text
                        x={px(left + width / 2)}
                        y={px(down(cell.mean) + (cell.mean < 0 ? 16 : -6))}
                        textAnchor="middle"
                      >{`n = ${cell.n}`}</text>
                    )}
                  </g>
                );
              }),
            )}
          </>
        ),
        caption: t`Mean ${y} for each ${x}`,
        key: groupKey,
        notes: over(more, x),
      };
    }

    if (kind === "heat") {
      const { across, down, cells, many } = heatOf(drawn, colOf("x"), colOf("y"));
      const ends = extent(cells.flat().flatMap((cell) => cell?.mean ?? []));
      const left = LEFT + 24;
      const width = (WIDTH - RIGHT - left) / across.places.length;
      const height = (FLOOR - TOP) / down.places.length;
      return {
        body: (
          <>
            {down.places.map((place, i) => (
              <g key={place}>
                <text x={left - 8} y={px(TOP + (i + 0.5) * height + 4)} textAnchor="end">
                  {cut(place, left - 8)}
                </text>
                {across.places.map((column, j) => {
                  const cell = cells[i]?.[j];
                  const share = cell ? (cell.mean - ends[0]) / (ends[1] - ends[0] || 1) : 0;
                  const none = t`no rows`;
                  return (
                    <g key={column}>
                      <rect
                        className="m"
                        x={px(left + j * width)}
                        y={px(TOP + i * height)}
                        width={px(width)}
                        height={px(height)}
                        fill={cell ? shadeOf(8 + share * 52) : "var(--surface)"}
                        data-tip={`${column}, ${place}\n${cell ? said(cell) : none}`}
                      />
                      {width >= 64 && height >= 18 && (
                        <text
                          x={px(left + (j + 0.5) * width)}
                          y={px(TOP + (i + 0.5) * height + 4)}
                          textAnchor="middle"
                          style={{ fill: "var(--ink)", pointerEvents: "none" }}
                        >
                          {cell ? `${short(cell.mean)} (${cell.n})` : none}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            ))}
            {across.places.map((column, j) => (
              <text
                key={column}
                x={px(left + (j + 0.5) * width)}
                y={FLOOR + 18}
                textAnchor="middle"
              >
                {cut(column, width)}
              </text>
            ))}
            <text className="t" x={(LEFT + WIDTH) / 2} y={HEIGHT - 8} textAnchor="middle">
              {x}
            </text>
          </>
        ),
        caption: t`Mean ${colour} for each ${x} and ${y}`,
        key: ramp(t`${colour}, mean`, ends),
        notes: [
          ...(many === 0
            ? []
            : [
                many === 1
                  ? t`1 cell holds more than one row; the number in brackets says how many.`
                  : t`${i18n.number(many)} cells hold more than one row; the number in brackets says how many.`,
              ]),
          ...over(across.over, x),
          ...over(down.over, y),
        ],
      };
    }

    if (kind === "histogram") {
      const { low, width: step, bins } = binsOf(drawn);
      const span = WIDTH - RIGHT - LEFT - 6;
      const place = (value: number) => LEFT + 6 + ((value - low) / (step * bins.length)) * span;
      const down = scaleOf(bins.flat(), FLOOR, TOP, true);
      const counts: Scale = Object.assign((value: number) => down(value), {
        ticks: down.ticks.filter(Number.isInteger),
      });
      const edges = Array.from({ length: bins.length + 1 }, (_, at) => low + at * step);
      const labels = shorts(edges);
      const width = (span / bins.length - 2) / Math.max(1, groups.length);
      return {
        body: (
          <>
            <Frame
              across={edges.map((edge, at) => [place(edge), labels[at] ?? ""])}
              down={counts}
              x={x}
              y={t`rows`}
            />
            {bins.flatMap((bin, at) =>
              bin.map((n, group) => {
                if (n === 0) return null;
                const [a, b] = [labels[at] ?? "", labels[at + 1] ?? ""];
                const name = groups[group];
                return (
                  <path
                    className="m"
                    key={`${edges[at]} ${name}`}
                    data-tip={`${t`${a} to ${b}`}\n${name === undefined ? "" : `${name}: `}${rows(n)}`}
                    d={barPath(place(edges[at] ?? low) + 1 + group * width, down(n), width, FLOOR)}
                    fill={colourOf(group)}
                  />
                );
              }),
            )}
          </>
        ),
        caption:
          bins.length === 1
            ? t`${x} in 1 group, ${short(step)} wide`
            : t`${x} in ${bins.length} groups, each ${short(step)} wide`,
        key: groupKey,
        notes: [],
      };
    }

    const data = sampleOf(drawn.data);
    const notes =
      data.length === drawn.data.length
        ? []
        : [
            t`An even sample of ${i18n.number(data.length)} rows is drawn: there are too many to draw them all.`,
          ];
    const shade = scaleOf(
      data.map((datum) => datum.shade),
      20,
      100,
    );
    const inkOf = (datum: Datum) =>
      shaded
        ? {
            fill: shadeOf(shade(datum.shade)),
            style: { stroke: "var(--series-1)", strokeWidth: 1 },
          }
        : { fill: colourOf(datum.group) };
    const key = shaded ? ramp(colour, extent(data.map((datum) => datum.shade))) : groupKey;

    const size = sizes(data, choice);
    if (kind === "surface" || choice.z !== undefined) {
      const units = [
        unit(data.map((datum) => datum.x)),
        unit(data.map((datum) => datum.y)),
        unit(data.map((datum) => datum.z)),
      ] as const;
      const [ux, uy, uz] = units;
      const box = <Box units={units} names={[x, y, z]} />;
      const caption = t`${z} against ${x} and ${y}`;
      if (kind === "surface") {
        const { xs, ys, heights } = surfaceOf(drawn);
        if (heights === undefined) return undefined;
        const faces = xs.slice(1).flatMap((x1, i) =>
          ys.slice(1).map((y1, j) => {
            const [x0, y0] = [xs[i] ?? 0, ys[j] ?? 0];
            const corners = [
              [x0, y0, heights[i]?.[j] ?? 0],
              [x1, y0, heights[i + 1]?.[j] ?? 0],
              [x1, y1, heights[i + 1]?.[j + 1] ?? 0],
              [x0, y1, heights[i]?.[j + 1] ?? 0],
            ] as const;
            return { corners, depth: ux(x0) + uy(y0) };
          }),
        );
        return {
          body: (
            <>
              {box}
              {/* The faces at the back are drawn first. */}
              {faces
                .sort((a, b) => a.depth - b.depth)
                .map(({ corners }) => {
                  const height = corners.reduce((sum, [, , c]) => sum + c, 0) / 4;
                  const d = corners.map(([a, b, c]) => from(ux(a), uy(b), uz(c))).join("L");
                  return (
                    <path
                      className="m"
                      key={d}
                      style={{ strokeWidth: 0.5 }}
                      d={`M${d}z`}
                      fill={shadeOf(20 + uz(height) * 80)}
                      data-tip={corners
                        .map(([a, b, c]) => `${x}: ${a}, ${y}: ${b}, ${z}: ${c}`)
                        .join("\n")}
                    />
                  );
                })}
            </>
          ),
          caption,
          key: ramp(z, extent(data.map((datum) => datum.z))),
          notes,
        };
      }
      return {
        body: (
          <>
            {box}
            {[...data]
              .sort((a, b) => ux(a.x) + uy(a.y) - ux(b.x) - uy(b.y))
              .map((datum, at) => {
                const [a, b] = project(ux(datum.x), uy(datum.y), uz(datum.z));
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: two rows may be the same
                  <g key={at}>
                    <path className="g" d={`M${a} ${b}L${from(ux(datum.x), uy(datum.y), 0)}`} />
                    <path
                      className="m"
                      data-tip={tipOf(datum)}
                      d={shapeOf(datum.group, a, b, size(datum))}
                      {...inkOf(datum)}
                    />
                  </g>
                );
              })}
          </>
        ),
        caption,
        key,
        notes,
      };
    }

    const across = scaleOf(
      data.map((datum) => datum.x),
      LEFT + 6,
      WIDTH - RIGHT,
    );
    const down = scaleOf(
      data.map((datum) => datum.y),
      FLOOR,
      TOP,
    );
    const marks =
      kind === "points"
        ? data.map((datum, at) => (
            <path
              className="m"
              // biome-ignore lint/suspicious/noArrayIndexKey: two rows may be the same
              key={at}
              data-tip={tipOf(datum)}
              d={shapeOf(datum.group, px(across(datum.x)), px(down(datum.y)), size(datum))}
              {...inkOf(datum)}
            />
          ))
        : Array.from({ length: Math.max(1, groups.length) }, (_, group) => {
            const line = data.filter((datum) => datum.group === group).sort((a, b) => a.x - b.x);
            const points = line.map((datum) => [px(across(datum.x)), px(down(datum.y))] as const);
            return (
              <g key={groups[group] ?? ""}>
                <path
                  className="l"
                  stroke={colourOf(group)}
                  d={points.map(([a, b], at) => `${at === 0 ? "M" : "L"}${a} ${b}`).join("")}
                />
                {line.map((datum, at) => (
                  <circle
                    className="m"
                    // biome-ignore lint/suspicious/noArrayIndexKey: two rows may be the same
                    key={at}
                    style={{ stroke: "transparent" }}
                    data-tip={tipOf(datum)}
                    cx={points[at]?.[0]}
                    cy={points[at]?.[1]}
                    r="7"
                    fill="transparent"
                  />
                ))}
              </g>
            );
          });
    return {
      body: (
        <>
          <Frame across={marksOf(across)} down={down} x={x} y={y} />
          {marks}
        </>
      ),
      caption: t`${y} against ${x}`,
      key,
      notes,
    };
  };
}

/** The radius of a point: 5, or between 3 and 11 by the column chosen for the size. */
function sizes(data: readonly Datum[], { size }: Choice): (datum: Datum) => number {
  if (size === undefined) return () => 5;
  const scale = scaleOf(
    data.map((datum) => datum.size),
    3,
    11,
  );
  return (datum) => px(scale(datum.size));
}
