import {
  type Area,
  type ChartFile,
  type ChartPoint,
  curveOf,
  lies,
  type Place,
} from "@kinquiria/formats";
import { useLingui } from "@lingui/react/macro";
import { type PointerEvent as Pointer, type RefObject, useEffect, useMemo, useState } from "react";
import { type AxisName, axisNames, knownName, type Placing, type PointAt } from "./chart-edit";
import type { ChartPicture } from "./useChartPicture";

export type StageMode =
  /** Known values of the axes are put and moved. */
  | "axes"
  | "corners"
  | "move"
  | "add"
  | "delete"
  /** Clicks put the corners of a line, straight or curved; a drag draws a straight one. */
  | "line"
  | "curve"
  /** A drag from the base of a bar to its end, or from an end along its error bar. */
  | "bar"
  | "measure"
  /** A click takes a colour; a drag draws the part to look in. */
  | "pick"
  /** The same, over a whole figure: a click takes the chart that is there. */
  | "part"
  | "look";

export type Held =
  | ({ readonly kind: "known" } & Placing)
  | { readonly kind: "corner"; readonly index: number }
  | ({ readonly kind: "point" } & PointAt)
  /** A place that a person chose for a line, and the line itself. */
  | { readonly kind: "knot"; readonly series: number; readonly index: number }
  | { readonly kind: "line"; readonly series: number };
export interface Stroke {
  readonly from: Place;
  readonly to: Place;
  /** Shift was held: it goes straight across or straight up. */
  readonly straight: boolean;
  /** It began on this point. */
  readonly point?: PointAt;
}

/** How near, in pixels of the screen, a press takes a mark. */
const REACH = 9;
/** The same with the tool that adds: marks that touch are added one by one, so only a press on a mark itself takes it. */
const REACH_ADDING = 4;
const CROSS = "M-7 0h14M0 -7v14";
/** How many pixels of the picture the magnifier shows. */
const LOUPE = 28;

export interface StageProps {
  chart: ChartFile;
  picture: ChartPicture;
  label: string;
  mode: StageMode;
  /** A press puts a known value, so what is under the pointer is shown larger. */
  placing: boolean;
  zoom: number | undefined;
  marks: boolean;
  current: PointAt | undefined;
  /** The series that is worked on: the places of its line can be moved. */
  selected: number;
  /** The first place of a line that has no other yet, and whether the line goes on to the pointer. */
  first: Place | undefined;
  open: boolean;
  measured: readonly [Place, Place] | undefined;
  /** The axes that were drawn in one drag. */
  traced: ReadonlySet<AxisName>;
  /** The value beside a bar that was drawn. */
  valueOf(point: PointAt): string;
  unsure: readonly Place[];
  area: Area | undefined;
  corners: readonly Place[] | undefined;
  svg: RefObject<SVGSVGElement | null>;
  onPress(place: Place): void;
  onMove(held: Held, place: Place, done: boolean): void;
  onArea(area: Area): void;
  onStroke(stroke: Stroke): void;
  /** A press with the tool that deletes. */
  onDelete(held: Held): void;
  onPoint(point: PointAt): void;
  onMenu(point: PointAt, at: { x: number; y: number }): void;
  onHover(place: Place | undefined): void;
}

/** The picture of a chart with what a person puts on it (chart-data.html, `cd-stage`). Places are in pixels of the picture. */
export function Stage(props: StageProps) {
  const { chart, picture, mode, current, svg, marks } = props;
  const { t } = useLingui();
  const { width, height } = chart.picture;
  const [wide, setWide] = useState(width);
  const [held, setHeld] = useState<Held>();
  const [from, setFrom] = useState<Place>();
  const [tail, setTail] = useState<PointAt>();
  const [shift, setShift] = useState(false);
  const [pointer, setPointer] = useState<Place>();
  useEffect(() => {
    const own = svg.current;
    if (own === null) return;
    const watch = new ResizeObserver(() => setWide(own.getBoundingClientRect().width || width));
    watch.observe(own);
    return () => watch.disconnect();
  }, [svg, width]);
  /** One pixel of the screen, in pixels of the picture. */
  const unit = width / wide;
  const placeOf = (event: { clientX: number; clientY: number }): Place => {
    const box = svg.current?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return [0, 0];
    return [
      Math.min(width, Math.max(0, ((event.clientX - box.left) * width) / box.width)),
      Math.min(height, Math.max(0, ((event.clientY - box.top) * height) / box.height)),
    ];
  };
  const axes = axisNames(chart).flatMap((axis) =>
    (chart[axis]?.known ?? []).flatMap((known, index) =>
      known.at ? [{ axis, index, at: known.at, scale: chart[axis]?.scale ?? "linear" }] : [],
    ),
  );
  const centre = chart.kind === "polar" ? chart.centre : undefined;
  const lines = useMemo(
    () => chart.series.map(({ trace }) => trace && (trace.tight ?? curveOf(trace))),
    [chart.series],
  );
  const near = (place: Place): Held | undefined => {
    let best: Held | undefined;
    let distance = (mode === "add" ? REACH_ADDING : REACH) * unit;
    const offer = (at: Place, one: Held) => {
      const far = Math.hypot(at[0] - place[0], at[1] - place[1]);
      if (far > distance) return;
      distance = far;
      best = one;
    };
    if (mode === "corners")
      props.corners?.forEach((at, index) => {
        offer(at, { kind: "corner", index });
      });
    else if (mode === "axes")
      for (const { axis, index, at } of [
        // The centre is under the value that is on it, so that this one can be taken away from it.
        ...(centre ? [{ axis: "centre" as const, index: 0, at: centre }] : []),
        ...axes,
      ])
        offer(at, { kind: "known", axis, index });
    else if (mode !== "look" && mode !== "part")
      chart.series.forEach((one, series) => {
        one.points.forEach(({ at, traced }, point) => {
          if (!traced) offer(at, { kind: "point", series, point });
        });
        if (one.trace === undefined || (mode !== "move" && mode !== "delete")) return;
        const reach = distance;
        if (mode === "delete")
          for (const at of lines[series] ?? []) offer(at, { kind: "line", series });
        // Its places are on the line: they are taken before it.
        distance = Math.min(reach, distance + 2 * unit);
        one.trace.knots.forEach((at, index) => {
          offer(at, { kind: "knot", series, index });
        });
      });
    return best;
  };
  const strokes = ["axes", "line", "curve", "bar", "measure"].includes(mode);
  const down = (event: Pointer<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const place = placeOf(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    // The first values of two axes are often on one corner: what is being placed goes where the press is, over any mark.
    const mark = props.placing ? undefined : near(place);
    if (mode === "bar") setTail(mark?.kind === "point" ? mark : undefined);
    if (["pick", "part", "line", "curve", "bar", "measure"].includes(mode)) return setFrom(place);
    if (mode === "delete") return mark ? props.onDelete(mark) : props.onPress(place);
    if (mark?.kind === "point") props.onPoint(mark);
    // A press on a mark takes it, also with the tool that adds: two points on one place are never meant.
    if (mark !== undefined) return setHeld(mark);
    // An axis is drawn with a drag, and a value of it is placed with a click.
    if (mode === "axes") return setFrom(place);
    props.onPress(place);
  };
  const move = (event: Pointer<SVGSVGElement>) => {
    const place = placeOf(event);
    setPointer(place);
    setShift(event.shiftKey);
    props.onHover(place);
    if (held !== undefined) props.onMove(held, place, false);
  };
  const up = (event: Pointer<SVGSVGElement>) => {
    const place = placeOf(event);
    if (held !== undefined) props.onMove(held, place, true);
    if (from !== undefined) {
      if (Math.hypot(place[0] - from[0], place[1] - from[1]) < 6 * unit) {
        if (mode === "bar" && tail) props.onPoint(tail);
        else props.onPress(place);
      } else if (strokes) {
        // What was drawn is looked at: the magnifier comes back when the pointer moves.
        setPointer(undefined);
        props.onStroke({
          from,
          to: event.shiftKey ? squared(from, place) : place,
          straight: event.shiftKey,
          ...(mode === "bar" && tail && { point: tail }),
        });
      } else
        props.onArea({
          left: Math.min(from[0], place[0]),
          right: Math.max(from[0], place[0]),
          top: Math.min(from[1], place[1]),
          bottom: Math.max(from[1], place[1]),
        });
    }
    setHeld(undefined);
    setFrom(undefined);
    setTail(undefined);
  };
  const drawing =
    from && pointer && !strokes
      ? {
          left: Math.min(from[0], pointer[0]),
          right: Math.max(from[0], pointer[0]),
          top: Math.min(from[1], pointer[1]),
          bottom: Math.max(from[1], pointer[1]),
        }
      : undefined;
  const area = drawing ?? props.area;
  const cross = (at: Place, key: string, on: boolean) => (
    <g
      key={key}
      className={on ? "is-on" : undefined}
      transform={`translate(${at[0]} ${at[1]}) scale(${unit})`}
    >
      <path className="cd-edge" d={CROSS} />
      <path d={CROSS} />
    </g>
  );
  const closer = held !== undefined || mode === "add" || props.placing || strokes;
  const to = from && pointer && (shift ? squared(from, pointer) : pointer);
  /** What the drag draws, or where the line that is open goes next. */
  const going: readonly Place[] | undefined =
    from && to && mode !== "bar"
      ? [from, to]
      : pointer && (mode === "line" || mode === "curve")
        ? props.first
          ? [props.first, pointer]
          : props.open
            ? [chart.series[props.selected]?.trace?.knots.at(-1) ?? pointer, pointer]
            : undefined
        : undefined;
  const path = (places: readonly Place[]) =>
    `M${places.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;
  const knot = (at: Place, key: string | number) => (
    <circle
      key={key}
      className="cd-knot"
      cx={at[0]}
      cy={at[1]}
      r={4.5 * unit}
      vectorEffect="non-scaling-stroke"
    />
  );
  const drawnPath = (places: readonly Place[], key: string, rough = false) => (
    <path
      key={key}
      className={`cd-drawn${rough ? " is-rough" : ""}`}
      d={path(places)}
      vectorEffect="non-scaling-stroke"
    />
  );
  const box = ([ax, ay]: Place, [bx, by]: Place, key: string) => (
    <rect
      key={key}
      className="cd-box"
      x={Math.min(ax, bx)}
      y={Math.min(ay, by)}
      width={Math.abs(ax - bx)}
      height={Math.abs(ay - by)}
      vectorEffect="non-scaling-stroke"
    />
  );
  const size = (at: Place, text: string, key: string) => (
    <text key={key} className="cd-size" x={at[0]} y={at[1]} style={{ fontSize: 12 * unit }}>
      {text}
    </text>
  );
  /** What is drawn of bars is drawn standing, and turned over with them. */
  const lying = lies(chart);
  const turn = lying ? "matrix(0 1 1 0 0 0)" : undefined;
  const placed = ([x, y]: Place): Place => (lying ? [y, x] : [x, y]);
  const working = mode !== "axes" && mode !== "corners" && mode !== "part";
  return (
    <>
      <svg
        ref={svg}
        className={`cd-pic is-${mode}`}
        viewBox={`0 0 ${width} ${height}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the point that is chosen on it (chart-data.html)
        tabIndex={0}
        role="img"
        aria-label={props.label}
        style={
          props.zoom === undefined
            ? undefined
            : { width: width * props.zoom, maxWidth: "none", maxHeight: "none" }
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={() => {
          setPointer(undefined);
          props.onHover(undefined);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          const mark = near(placeOf(event));
          if (mark?.kind !== "point") return;
          props.onPoint(mark);
          props.onMenu(mark, { x: event.clientX, y: event.clientY });
        }}
      >
        <image href={picture.url} width={width} height={height} preserveAspectRatio="none" />
        {area && (
          <path
            className="cd-area"
            d={`M${area.left} ${area.top}H${area.right}V${area.bottom}H${area.left}Z`}
            vectorEffect="non-scaling-stroke"
          />
        )}
        {props.corners && (
          <>
            <path
              className="cd-area"
              d={`M${props.corners.map((at) => at.join(" ")).join("L")}Z`}
              vectorEffect="non-scaling-stroke"
            />
            <g className="cd-axis">
              {props.corners.map((at, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the four corners are told apart by their order alone
                <circle key={i} cx={at[0]} cy={at[1]} r={6 * unit} strokeWidth={2 * unit} />
              ))}
            </g>
          </>
        )}
        {mode === "axes" && centre && (
          <g className="cd-axis" transform={`translate(${centre[0]} ${centre[1]}) scale(${unit})`}>
            <path className="cd-edge" d="M-12 0h24" />
            <path d="M-12 0h24" />
            <circle r="4" />
            <text x={16} y={-7}>{t`centre`}</text>
          </g>
        )}
        {mode === "axes" &&
          axes.map(({ axis, index, at, scale }) => {
            if (index < 2 && props.traced.has(axis)) {
              const [a, b] = [chart[axis]?.known[0]?.at, chart[axis]?.known[1]?.at];
              return (
                <g key={`${axis}${index}`}>
                  {index === 0 && a && b && drawnPath([a, b], "axis")}
                  {knot(at, "end")}
                  {size(
                    // Inside the axis, whichever of its ends it is.
                    [
                      at[0] + (axis === "x" && index === 1 ? -20 : 6) * unit,
                      at[1] + (axis !== "x" && index === 1 ? 14 : -10) * unit,
                    ],
                    knownName(axis, scale, index),
                    "name",
                  )}
                </g>
              );
            }
            const line = axis === "x" ? "M0 -12v24" : "M-12 0h24";
            return (
              <g
                key={`${axis}${index}`}
                className="cd-axis"
                transform={`translate(${at[0]} ${at[1]}) scale(${unit})`}
              >
                <path className="cd-edge" d={line} />
                <path d={line} />
                <circle r="4" />
                <text
                  x={axis === "x" ? 0 : 16}
                  y={axis === "x" ? 35 : -7}
                  textAnchor={axis === "x" ? "middle" : "start"}
                >
                  {centre && at[0] === centre[0] && at[1] === centre[1]
                    ? ""
                    : knownName(axis, scale, index)}
                </text>
              </g>
            );
          })}
        {marks &&
          working &&
          chart.series.map((one, series) => {
            const { trace } = one;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: two series can have one name while it is typed
              <g key={series}>
                {trace?.tight && mode !== "look" && drawnPath(curveOf(trace), "rough", true)}
                {lines[series] && drawnPath(lines[series], "line")}
                {trace &&
                  mode !== "look" &&
                  series === props.selected &&
                  trace.knots.map((at, i) => knot(at, i))}
                {mode !== "look" &&
                  one.points.map(
                    ({ at, bar, sides, quartiles, foot }, point) =>
                      (bar || (sides && (quartiles || foot !== undefined))) && (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a point has no name but its order in its series
                        <g key={point}>
                          <g transform={turn}>
                            {bar
                              ? box(
                                  [placed(at)[0] - bar[0], bar[1]],
                                  [placed(at)[0] + bar[0], placed(at)[1]],
                                  "bar",
                                )
                              : box(
                                  [sides![0], quartiles?.[0] ?? placed(at)[1]],
                                  [sides![1], quartiles?.[1] ?? foot!],
                                  "bar",
                                )}
                          </g>
                          {size(
                            lying
                              ? [at[0] + 6 * unit, at[1] + 4 * unit]
                              : [(bar ? at[0] + bar[0] : sides![1]) + 6 * unit, at[1] + 4 * unit],
                            props.valueOf({ series, point }),
                            "value",
                          )}
                        </g>
                      ),
                  )}
              </g>
            );
          })}
        {marks && working && (
          <g className="cd-over">
            {chart.series.flatMap((one, series) =>
              one.points.flatMap((point, i) => [
                ...(point.low !== undefined || point.high !== undefined || point.foot !== undefined
                  ? [
                      <path
                        // biome-ignore lint/suspicious/noArrayIndexKey: a point has no name but its order in its series
                        key={`${series}-${i}-bar`}
                        className="cd-whisker"
                        transform={turn}
                        d={whiskers({ ...point, at: placed(point.at) })}
                        vectorEffect="non-scaling-stroke"
                      />,
                    ]
                  : []),
                // While a line is worked on it is the line that is seen, and a bar is seen by its box.
                ...((point.traced || point.bar) && mode !== "look"
                  ? []
                  : [
                      cross(
                        point.at,
                        `${series}-${i}`,
                        mode !== "look" && current?.series === series && current.point === i,
                      ),
                    ]),
              ]),
            )}
            {mode !== "look" &&
              props.unsure.map((at) => (
                <circle
                  key={at.join()}
                  className="cd-unsure"
                  cx={at[0]}
                  cy={at[1]}
                  r={12 * unit}
                  vectorEffect="non-scaling-stroke"
                >
                  <title>{t`Not told apart: look at this place`}</title>
                </circle>
              ))}
          </g>
        )}
        {mode === "measure" && props.measured && from === undefined && (
          <g>
            {drawnPath(props.measured, "measured")}
            <path
              className="cd-area"
              d={`M${props.measured[0].join(" ")}V${props.measured[1][1]}H${props.measured[1][0]}`}
              vectorEffect="non-scaling-stroke"
            />
            {props.measured.map((at, i) => knot(at, i))}
          </g>
        )}
        {props.first && knot(props.first, "first")}
        {going && drawnPath(going, "going", from === undefined)}
        {mode === "bar" &&
          from &&
          to &&
          (tail
            ? drawnPath([from, lying ? [to[0], from[1]] : [from[0], to[1]]], "error")
            : box(from, to, "bar"))}
      </svg>
      {closer && pointer && (
        <Loupe chart={chart} picture={picture} at={pointer} svg={svg} unit={unit} />
      )}
    </>
  );
}

/** From one end to the other; a box that has only one whisker begins at itself. */
const whiskers = ({ at, high, low, quartiles, foot }: ChartPoint): string =>
  quartiles
    ? `M${at[0]} ${high ?? quartiles[0]}V${quartiles[0]}M${at[0]} ${quartiles[1]}V${low ?? quartiles[1]}`
    : `M${at[0]} ${high ?? at[1]}V${low ?? foot ?? at[1]}`;

/** Straight across, or straight up. */
const squared = (from: Place, to: Place): Place =>
  Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1]) ? [to[0], from[1]] : [from[0], to[1]];

/** What is under the pointer, larger, beside it. */
function Loupe({
  chart,
  picture,
  at: [x, y],
  svg,
  unit,
}: {
  chart: ChartFile;
  picture: ChartPicture;
  at: Place;
  svg: RefObject<SVGSVGElement | null>;
  unit: number;
}) {
  const own = svg.current;
  if (own === null) return null;
  // Beside the pointer, on the side where there is room.
  const box = own.getBoundingClientRect();
  const frame = own.parentElement?.getBoundingClientRect();
  if (frame === undefined) return null;
  const px = box.left - frame.left + x / unit + (own.parentElement?.scrollLeft ?? 0);
  const py = box.top - frame.top + y / unit + (own.parentElement?.scrollTop ?? 0);
  return (
    <div
      className="cd-loupe"
      aria-hidden="true"
      style={{
        left: px + (x < chart.picture.width / 2 ? 24 : -156),
        top: Math.max(4, py - 156 < 0 ? py + 24 : py - 156),
      }}
    >
      {/* biome-ignore lint/a11y/noSvgWithoutTitle: the box around it is hidden from the accessible tree */}
      <svg viewBox={`${x - LOUPE / 2} ${y - LOUPE / 2} ${LOUPE} ${LOUPE}`}>
        <image
          href={picture.url}
          width={chart.picture.width}
          height={chart.picture.height}
          preserveAspectRatio="none"
        />
        <path
          className="cd-hair"
          d={`M${x - LOUPE / 2} ${y}h${LOUPE}M${x} ${y - LOUPE / 2}v${LOUPE}`}
        />
      </svg>
    </div>
  );
}
