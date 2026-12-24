import type { Area, ChartFile, Place } from "@kinquiria/formats";
import { useLingui } from "@lingui/react/macro";
import { type PointerEvent as Pointer, type RefObject, useEffect, useState } from "react";
import { type AxisName, knownName, type PointAt } from "./chart-edit";
import type { ChartPicture } from "./useChartPicture";

export type StageMode =
  /** Known values of the axes are put and moved. */
  | "axes"
  | "corners"
  | "move"
  | "add"
  | "delete"
  /** A click takes a colour; a drag draws the part to look in. */
  | "pick"
  /** The same, over a whole figure: a click takes the chart that is there. */
  | "part"
  | "look";

export type Held =
  | { readonly kind: "known"; readonly axis: AxisName; readonly index: number }
  | { readonly kind: "corner"; readonly index: number }
  | ({ readonly kind: "point" } & PointAt);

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
  unsure: readonly Place[];
  area: Area | undefined;
  corners: readonly Place[] | undefined;
  svg: RefObject<SVGSVGElement | null>;
  onPress(place: Place): void;
  onMove(held: Held, place: Place, done: boolean): void;
  onArea(area: Area): void;
  onPoint(point: PointAt): void;
  onMenu(point: PointAt, at: { x: number; y: number }): void;
  onHover(place: Place | undefined): void;
}

/** The picture of a chart with what a person puts on it (chart-data.html, `cd-stage`). Places are in pixels of the picture. */
export function Stage(props: StageProps) {
  const { chart, picture, mode, current, svg, marks } = props;
  const { t } = useLingui();
  const { width, height } = chart.picture;
  const [size, setSize] = useState(width);
  const [held, setHeld] = useState<Held>();
  const [from, setFrom] = useState<Place>();
  const [pointer, setPointer] = useState<Place>();
  useEffect(() => {
    const own = svg.current;
    if (own === null) return;
    const watch = new ResizeObserver(() => setSize(own.getBoundingClientRect().width || width));
    watch.observe(own);
    return () => watch.disconnect();
  }, [svg, width]);
  /** One pixel of the screen, in pixels of the picture. */
  const unit = width / size;
  const placeOf = (event: { clientX: number; clientY: number }): Place => {
    const box = svg.current?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return [0, 0];
    return [
      Math.min(width, Math.max(0, ((event.clientX - box.left) * width) / box.width)),
      Math.min(height, Math.max(0, ((event.clientY - box.top) * height) / box.height)),
    ];
  };
  const axes = (["x", "y", "y2"] as const).flatMap((axis) =>
    (chart[axis]?.known ?? []).flatMap((known, index) =>
      known.at ? [{ axis, index, at: known.at, scale: chart[axis]?.scale ?? "linear" }] : [],
    ),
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
      for (const { axis, index, at } of axes) offer(at, { kind: "known", axis, index });
    else if (mode !== "look" && mode !== "part")
      chart.series.forEach((one, series) => {
        one.points.forEach(({ at }, point) => {
          offer(at, { kind: "point", series, point });
        });
      });
    return best;
  };
  const down = (event: Pointer<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const place = placeOf(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    // The first values of two axes are often on one corner: what is being placed goes where the press is, over any mark.
    const mark = props.placing ? undefined : near(place);
    if (mode === "pick" || mode === "part") return setFrom(place);
    if (mark?.kind === "point") {
      props.onPoint(mark);
      if (mode === "delete") return;
    }
    // A press on a mark takes it, also with the tool that adds: two points on one place are never meant.
    if (mark !== undefined) return setHeld(mark);
    props.onPress(place);
  };
  const move = (event: Pointer<SVGSVGElement>) => {
    const place = placeOf(event);
    setPointer(place);
    props.onHover(place);
    if (held !== undefined) props.onMove(held, place, false);
  };
  const up = (event: Pointer<SVGSVGElement>) => {
    const place = placeOf(event);
    if (held !== undefined) props.onMove(held, place, true);
    if (from !== undefined) {
      if (Math.hypot(place[0] - from[0], place[1] - from[1]) < 6 * unit) props.onPress(place);
      else
        props.onArea({
          left: Math.min(from[0], place[0]),
          right: Math.max(from[0], place[0]),
          top: Math.min(from[1], place[1]),
          bottom: Math.max(from[1], place[1]),
        });
    }
    setHeld(undefined);
    setFrom(undefined);
  };
  const drawing =
    from && pointer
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
  const closer = held !== undefined || mode === "add" || props.placing;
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
        {mode === "axes" &&
          axes.map(({ axis, index, at, scale }) => {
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
                  {knownName(axis, scale, index)}
                </text>
              </g>
            );
          })}
        {marks && mode !== "axes" && mode !== "corners" && mode !== "part" && (
          <g className="cd-over">
            {chart.series.flatMap((one, series) =>
              one.points.flatMap((point, i) => [
                ...(point.low !== undefined && point.high !== undefined
                  ? [
                      <path
                        // biome-ignore lint/suspicious/noArrayIndexKey: a point has no name but its order in its series
                        key={`${series}-${i}-bar`}
                        className="cd-whisker"
                        d={`M${point.at[0]} ${point.high}V${point.low}`}
                        vectorEffect="non-scaling-stroke"
                      />,
                    ]
                  : []),
                cross(
                  point.at,
                  `${series}-${i}`,
                  mode !== "look" && current?.series === series && current.point === i,
                ),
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
      </svg>
      {closer && pointer && (
        <Loupe chart={chart} picture={picture} at={pointer} svg={svg} unit={unit} />
      )}
    </>
  );
}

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
