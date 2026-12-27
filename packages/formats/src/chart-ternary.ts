/**
 * Ternary charts (ADR-0082 decision 4): three components that together are a whole. A place says how much there is of each by how far
 * it is from the side in front of its corner. Pure.
 */
import type { AxisProblem, ChartAxis, Place, ReadAxis } from "./chart-data.js";
import { chartNumber } from "./chart-data.js";

export interface ReadTernary {
  readonly axes: readonly [ReadAxis, ReadAxis, ReadAxis];
  /** The part of the whole, from 0 to 1, that the first and the second component are at a place. */
  straight(place: Place): Place;
}

/** Reads a ternary chart from the corner of each component, whose value is the whole; or why each cannot be read. */
export function readTernary(
  components: readonly [ChartAxis, ChartAxis, ChartAxis],
  /** How well a value is placed by hand, in pixels. */
  chosen: number,
): ReadTernary | readonly (AxisProblem | undefined)[] {
  const corners = components.map(({ known: [first] }) => ({
    at: first?.at,
    whole: chartNumber(first?.value.trim() ?? ""),
    spread: first?.spread ?? chosen,
  }));
  const [whole] = corners.flatMap(({ whole: one }) => (one === undefined ? [] : [one]));
  const problems = corners.map(({ at, whole: one }): AxisProblem | undefined => {
    if (at === undefined) return "few";
    if (one === undefined || one <= 0) return "value";
    return one === whole ? undefined : "whole";
  });
  const [a, b, c] = corners.flatMap(({ at }) => (at ? [at] : []));
  if (problems.some((one) => one !== undefined) || !a || !b || !c || whole === undefined)
    return problems;
  /** Twice the area of a triangle, with the way it turns. */
  const area = (p: Place, q: Place, r: Place) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
  const all = area(a, b, c);
  const sides = [
    [b, c],
    [c, a],
    [a, b],
  ] as const;
  const heights = sides.map(
    ([p, q]) => Math.abs(all) / Math.max(1, Math.hypot(q[0] - p[0], q[1] - p[1])),
  );
  // Three corners in a line are not a triangle.
  if (Math.min(...heights) < 5) return ["same", "same", "same"];
  const read = (height: number, i: number): ReadAxis => ({
    value: (part) => part * whole,
    uncertainty: (_, pixels) => (pixels / height) * whole,
    place: (value) => (typeof value === "number" ? value / whole : undefined),
    off: components[i]?.known.map(() => 0) ?? [],
    worst: 0,
    residual: 0,
    placing: corners[i]?.spread ?? chosen,
  });
  const [first = 1, second = 1, third = 1] = heights;
  return {
    axes: [read(first, 0), read(second, 1), read(third, 2)],
    straight: (place) => [area(b, c, place) / all, area(c, a, place) / all],
  };
}
