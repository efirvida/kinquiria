/** The mark that an axis has beside a printed number (ADR-0082 decision 3): the number says the value, and the mark says where. */
import type { Place } from "./chart-data.js";
import type { Pixels } from "./chart-find.js";

/** How far from the number, along the axis and towards it, a mark is looked for, in heights of the number. */
const ALONG = 0.9;
const TOWARDS = 2.4;
/** The frame of a chart is as long as this or longer; a mark is shorter. In heights of the number. */
const LONG = 3;
/** So much darker than the paper is ink, of 255. */
const INK = 60;

/**
 * The mark beside a number, or undefined when none is told apart from the line of the axis. `direction` 0: a horizontal axis,
 * whose marks are over the number; 1: a vertical one, whose marks are on its right. `middle` is the middle of the number along the
 * axis, and `edge` its side that faces the axis.
 */
export function findTick(
  pixels: Pixels,
  direction: 0 | 1,
  middle: number,
  edge: number,
  size: number,
): { at: Place; spread: number } | undefined {
  /** Lightness at a step `along` the axis and `away` from the number. */
  const start = direction === 0 ? Math.floor(edge) - 2 : Math.ceil(edge) + 1;
  const light = (along: number, away: number): number | undefined => {
    const x = direction === 0 ? along : start + away;
    const y = direction === 0 ? start - away : along;
    if (x < 0 || y < 0 || x >= pixels.width || y >= pixels.height) return undefined;
    const i = (y * pixels.width + x) * 4;
    const { data } = pixels;
    return 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
  };
  const [from, to] = [Math.floor(middle - size * ALONG), Math.ceil(middle + size * ALONG)];
  const reach = Math.ceil(size * TOWARDS);
  const long = Math.ceil(size * LONG);
  const nearest: number[] = [];
  for (let along = from; along <= to; along++) {
    const here = light(along, 0);
    if (here !== undefined) nearest.push(here);
  }
  const paper = nearest.sort((a, b) => a - b)[nearest.length >> 1];
  if (paper === undefined) return undefined;
  const ink = (along: number, away: number) => Math.max(0, paper - (light(along, away) ?? paper));
  /** For each step along the axis, where its ink begins and how far it goes without a gap. */
  const runs = Array.from({ length: to - from + 1 }, (_, i) => {
    let begin = 0;
    while (begin < reach && ink(from + i, begin) < INK) begin++;
    if (begin === reach) return { begin, length: 0 };
    let end = begin;
    while (end - begin < long && ink(from + i, end) >= INK) end++;
    return { begin, length: end - begin };
  });
  const drawn = runs.map(({ length }) => length).filter((length) => length > 0);
  if (drawn.length === 0) return undefined;
  // Most steps cross the line of the axis alone, whose thickness is the usual length. An axis without a line has marks alone.
  const thickness =
    drawn.length * 2 < runs.length ? 0 : (drawn.sort((a, b) => a - b)[drawn.length >> 1] ?? 0);
  if (thickness >= long) return undefined;
  const least = thickness + Math.max(2, size * 0.15);
  const marks: { middle: number; begin: number; length: number }[] = [];
  for (let i = 0; i < runs.length; i++) {
    if ((runs[i]?.length ?? 0) < least) continue;
    let last = i;
    while ((runs[last + 1]?.length ?? 0) >= least) last++;
    const own = runs.slice(i, last + 1);
    const best = own.reduce((a, b) => (b.length > a.length ? b : a));
    // The soft edges of the mark count by how dark they are.
    let sum = 0;
    let weight = 0;
    for (let along = i - 1; along <= last + 1; along++)
      for (let away = best.begin; away < best.begin + best.length; away++) {
        const dark = ink(from + along, away);
        sum += dark * (from + along + 0.5);
        weight += dark;
      }
    // Wider than a line: a letter, or the edge of something drawn.
    if (own.length <= size * 0.6 && weight > 0) marks.push({ middle: sum / weight, ...best });
    i = last;
  }
  const short = Math.max(0, ...marks.filter((mark) => mark.length < long).map((m) => m.length));
  // The small marks between two numbers are shorter than those with a number. The frame counts as one that has it.
  const [found] = marks
    .filter((mark) => mark.length >= long || mark.length >= short * 0.8)
    .sort((a, b) => Math.abs(a.middle - middle) - Math.abs(b.middle - middle));
  if (found === undefined) return undefined;
  const away = found.begin + Math.min(found.length, size * 0.5) / 2;
  return {
    at: direction === 0 ? [found.middle, start - away] : [start + away, found.middle],
    spread: 0.5,
  };
}
