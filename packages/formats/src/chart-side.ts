/**
 * A chart whose bars or boxes lie on their side (ADR-0082 decision 4) is one that stands, turned a quarter. So nothing is written
 * twice: the picture is turned, the bars are found and changed standing, and their places are turned back. In the file every place and both axes are those of the picture; what is said of a bar (its sides, its base, its error
 * bar) is along the axis of its value, or beside it, whichever way it lies.
 */
import type { Chart, ChartKind, Place } from "./chart-data.js";
import type { Area, Pixels } from "./chart-find.js";

/** The kinds that are also drawn on their side. */
export const canLie = (kind: ChartKind): boolean =>
  kind === "bars" || kind === "stacked" || kind === "histogram" || kind === "boxes";
export const lies = ({ kind, lying }: Partial<Pick<Chart, "kind" | "lying">>): boolean =>
  lying === true && kind !== undefined && canLie(kind);

/** What a point says of its bar besides its place. */
interface OfBar {
  readonly at: Place;
  readonly bar?: Place;
  readonly foot?: number;
  readonly quartiles?: readonly [number, number];
  readonly low?: number;
  readonly high?: number;
}

/** Turned a quarter to the left, a picture `width` wide has what was at its right on top: values that grow to the right grow up. */
export const turnedPlace = ([x, y]: Place, width: number): Place => [y, width - x];
export const turnedBack = ([x, y]: Place, width: number): Place => [width - y, x];
export const turnedArea = ({ left, top, right, bottom }: Area, width: number): Area => ({
  left: top,
  top: width - right,
  right: bottom,
  bottom: width - left,
});
/** What is along the value, the other way round; the sides of a bar are the same numbers in both pictures. */
const turned = <P extends OfBar>(point: P, at: Place, width: number): P => ({
  ...point,
  at,
  ...(point.bar && { bar: [point.bar[0], width - point.bar[1]] as const }),
  ...(point.foot !== undefined && { foot: width - point.foot }),
  ...(point.quartiles && {
    quartiles: [width - point.quartiles[0], width - point.quartiles[1]] as const,
  }),
  ...(point.low !== undefined && { low: width - point.low }),
  ...(point.high !== undefined && { high: width - point.high }),
});
export const turnedPoint = <P extends OfBar>(point: P, width: number): P =>
  turned(point, turnedPlace(point.at, width), width);
export const pointBack = <P extends OfBar>(point: P, width: number): P =>
  turned(point, turnedBack(point.at, width), width);

/** The last picture that was turned: every search in it asks for the same. */
let last: { readonly of: Pixels; readonly turned: Pixels } | undefined;
export function turnedPixels(pixels: Pixels): Pixels {
  if (last?.of === pixels) return last.turned;
  const { width, height } = pixels;
  const from = new Uint32Array(Uint8ClampedArray.from(pixels.data).buffer);
  const to = new Uint32Array(from.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) to[(width - 1 - x) * height + y] = from[y * width + x] ?? 0;
  const upright = { width: height, height: width, data: new Uint8ClampedArray(to.buffer) };
  last = { of: pixels, turned: upright };
  return upright;
}

/** The axes as the table has them: `x` is what each bar is of, and `y` what it measures. */
export function asRead<C extends Pick<Chart, "kind" | "x" | "y" | "lying" | "y2">>(chart: C): C {
  if (!lies(chart)) return chart;
  const { y2: _, lying: __, ...rest } = chart;
  return { ...rest, x: chart.y, y: chart.x } as C;
}
