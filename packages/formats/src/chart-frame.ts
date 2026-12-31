/** How far the plot goes: the line of an axis says it, and not the two values that a person marked on it (ADR-0082). Pure. */
import { paperOf } from "./chart-colours.js";
import type { Place } from "./chart-data.js";
import type { Pixels } from "./chart-find.js";

/** So much darker than the paper is ink, of 255. */
const INK = 60;
/** How far from the marked places, in parts of the picture, the line of the axis is looked for. */
const BESIDE = 0.012;
/** A break of the line that is not its end: the grain of a scan, a soft place. */
const BREAK = 2;
/** The part of the axis between the marked places that has to be ink for it to be a line. */
const DRAWN = 0.95;

/**
 * The two ends of the line of an axis that goes through `from` and `to`, along it. `way` 0: it is horizontal; 1: vertical. Nothing
 * when the axis has no line there. It never ends before the places that were marked.
 */
export function axisLine(
  pixels: Pixels,
  from: Place,
  to: Place,
  way: 0 | 1,
): readonly [start: number, end: number] | undefined {
  const { width, height, data } = pixels;
  const [whole, across] = way === 0 ? [width, height] : [height, width];
  const light = ([red = 0, green = 0, blue = 0]: ArrayLike<number> & Iterable<number>) =>
    0.299 * red + 0.587 * green + 0.114 * blue;
  const paper = light(paperOf(pixels, { left: 0, top: 0, right: width, bottom: height }));
  const dark = (along: number, beside: number) => {
    const i = (way === 0 ? beside * width + along : along * width + beside) * 4;
    return paper - light(data.subarray(i, i + 3)) >= INK;
  };
  const other = way === 0 ? 1 : 0;
  const [first, last] = [from[way], to[way]].sort((a, b) => a - b).map(Math.floor) as [
    number,
    number,
  ];
  const middle = Math.round((from[other] + to[other]) / 2);
  const reach = Math.max(3, Math.round(across * BESIDE));
  let best: readonly [number, number] | undefined;
  for (let beside = middle - reach; beside <= middle + reach; beside++) {
    if (beside < 0 || beside >= across) continue;
    let inked = 0;
    for (let along = first; along <= last; along++) if (dark(along, beside)) inked++;
    if (inked < (last - first + 1) * DRAWN) continue;
    /** The last place of the line on one side of a marked one. */
    const end = (start: number, step: 1 | -1) => {
      let [seen, gap] = [start, 0];
      for (let along = start; along >= 0 && along < whole && gap <= BREAK; along += step)
        if (dark(along, beside)) [seen, gap] = [along, 0];
        else gap++;
      return seen;
    };
    const line = [end(first, -1), end(last, 1)] as const;
    if (best === undefined || line[1] - line[0] > best[1] - best[0]) best = line;
  }
  return best;
}
