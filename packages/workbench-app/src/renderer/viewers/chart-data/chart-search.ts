import {
  type Area,
  type ChartFile,
  type ChartPoint,
  type Colour,
  type Found,
  findBand,
  findBars,
  findErrorBar,
  findIntervals,
  findLine,
  findMarks,
  findPieces,
  hasBars,
  type Pixels,
  type Place,
  unrolled,
} from "@kinquiria/formats";
import { asFound } from "./chart-edit";

/** What is looked for in the colour of a series on the picture of a chart, by the kind of chart that it is. Pure. */

/** What is looked for by its colour. */
export type Look = "marks" | "line" | "band";

/** A line that is found becomes about this many points along the plot. */
const LINE_POINTS = 60;
/** The ink of the error bars that go over a bar. */
export const DARK: Colour = [35, 35, 35];

/** The bars of a colour, as this kind of chart has them. */
export const lookForBars = (kind: ChartFile["kind"], ...where: [Pixels, Area, Colour]): Found =>
  (kind === "histogram" ? findIntervals : kind === "stacked" ? findPieces : findBars)(...where);

/** The line around a centre, followed on the chart unrolled. */
function aroundCentre(pixels: Pixels, centre: Place, reach: number, colour: Colour): Found {
  const flat = unrolled(pixels, centre, reach);
  const { width, height } = flat.pixels;
  const whole = { left: 0, top: 0, right: width, bottom: height };
  const { points, unsure } = findLine(flat.pixels, whole, colour, width / LINE_POINTS);
  return {
    points: points.map(({ at, spread }) => ({ at: flat.back(at), ...(spread && { spread }) })),
    unsure: unsure.map(flat.back),
  };
}

/** The points with their error bars, when the chart is said to have them. */
export function withErrorBars(
  chart: ChartFile,
  pixels: Pixels,
  area: Area,
  points: readonly ChartPoint[],
  colour: Colour | undefined,
): readonly ChartPoint[] {
  if (chart.errorBars !== true || chart.kind === "stacked" || colour === undefined) return points;
  return points.map((point) => {
    const bar =
      hasBars(chart.kind) || point.bar
        ? findErrorBar(pixels, area, DARK, point.at, 1)
        : findErrorBar(pixels, area, colour, point.at, chart.picture.width / 130);
    return bar === undefined ? point : { ...point, ...bar };
  });
}

/** What is found of a colour, and the places where it could not be told. */
export function lookFor(
  chart: ChartFile,
  pixels: Pixels,
  area: Area,
  colour: Colour,
  look: Look,
): { readonly points: readonly ChartPoint[]; readonly unsure: readonly Place[] } {
  const wide = area.right - area.left;
  const found = hasBars(chart.kind)
    ? lookForBars(chart.kind, pixels, area, colour)
    : look === "marks"
      ? findMarks(pixels, area, colour)
      : chart.kind === "polar" && chart.centre
        ? aroundCentre(pixels, chart.centre, wide / 2, colour)
        : (look === "band" ? findBand : findLine)(pixels, area, colour, wide / LINE_POINTS);
  const points = asFound(found);
  // A band has its two edges already.
  return {
    points: look === "band" ? points : withErrorBars(chart, pixels, area, points, colour),
    unsure: found.unsure,
  };
}
