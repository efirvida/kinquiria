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
  lies,
  type Pixels,
  type Place,
  pointBack,
  turnedArea,
  turnedBack,
  turnedPixels,
  turnedPlace,
  turnedPoint,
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

/** The bars of a colour, as this kind of chart has them, standing or lying. */
export function lookForBars(
  chart: Pick<ChartFile, "kind" | "lying">,
  pixels: Pixels,
  area: Area,
  colour: Colour,
): Found {
  const { kind } = chart;
  const find = kind === "histogram" ? findIntervals : kind === "stacked" ? findPieces : findBars;
  if (!lies(chart)) return find(pixels, area, colour);
  const { points, unsure } = find(turnedPixels(pixels), turnedArea(area, pixels.width), colour);
  return {
    points: points.map((one) => pointBack(one, pixels.width)),
    unsure: unsure.map((place) => turnedBack(place, pixels.width)),
  };
}

const eachPoint = (
  chart: ChartFile,
  turn: (point: ChartPoint, width: number) => ChartPoint,
): ChartFile => ({
  ...chart,
  series: chart.series.map((series) => ({
    ...series,
    points: series.points.map((point) => turn(point, chart.picture.width)),
  })),
});
/** What is done to a chart whose bars stand, done to one whose bars may lie. */
export const standing = (chart: ChartFile, change: (chart: ChartFile) => ChartFile): ChartFile =>
  lies(chart) ? eachPoint(change(eachPoint(chart, turnedPoint)), pointBack) : change(chart);
/** A place of the picture as the bars that stand have it. */
export const placeIn = (chart: ChartFile, at: Place): Place =>
  lies(chart) ? turnedPlace(at, chart.picture.width) : at;
export const pointIn = (chart: ChartFile, point: ChartPoint): ChartPoint =>
  lies(chart) ? turnedPoint(point, chart.picture.width) : point;
/** The picture, and a part of it, in which the bars stand. */
export const pictureIn = (chart: ChartFile, pixels: Pixels, area: Area) =>
  lies(chart)
    ? { pixels: turnedPixels(pixels), area: turnedArea(area, pixels.width) }
    : { pixels, area };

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
  whole: Pixels,
  part: Area,
  points: readonly ChartPoint[],
  colour: Colour | undefined,
): readonly ChartPoint[] {
  if (chart.errorBars !== true || chart.kind === "stacked" || colour === undefined) return points;
  const { pixels, area } = pictureIn(chart, whole, part);
  return points.map((point) => {
    const { at } = pointIn(chart, point);
    const bar =
      hasBars(chart.kind) || point.bar
        ? findErrorBar(pixels, area, DARK, at, 1)
        : findErrorBar(pixels, area, colour, at, chart.picture.width / 130);
    if (bar === undefined) return point;
    const whole = { ...pointIn(chart, point), ...bar };
    return lies(chart) ? pointBack(whole, chart.picture.width) : whole;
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
    ? lookForBars(chart, pixels, area, colour)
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
