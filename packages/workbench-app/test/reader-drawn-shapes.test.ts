import assert from "node:assert/strict";
import { test } from "node:test";
import { drawnShapes } from "../src/renderer/views/reader/drawn-shapes.ts";

const OPS = {
  save: 1,
  restore: 2,
  transform: 3,
  constructPath: 4,
  stroke: 5,
  fill: 6,
  endPath: 7,
  clip: 8,
  setStrokeRGBColor: 9,
  setFillRGBColor: 10,
  setDash: 11,
  paintFormXObjectBegin: 12,
  paintFormXObjectEnd: 13,
};
const SIZE = { width: 200, height: 100 };
/** The page of the file has its y going up. */
const VIEW = [1, 0, 0, -1, 0, 100] as const;
const shapes = (...list: readonly (readonly [number, unknown[]?])[]) =>
  drawnShapes(
    { fnArray: list.map(([fn]) => fn), argsArray: list.map(([, args]) => args ?? null) },
    OPS,
    VIEW,
    SIZE,
  );
const path = (how: number, data: number[], box: number[]): [number, unknown[]] => [
  OPS.constructPath,
  [how, [new Float32Array(data)], new Float32Array(box)],
];
const LINE = path(OPS.stroke, [0, 10, 10, 1, 60, 40, 2, 70, 50, 80, 50, 90, 20], [10, 10, 90, 50]);

test("a path has its colour, its strokes and its corners on the picture; the middle of a curve is not one", () => {
  assert.deepEqual(shapes([OPS.setStrokeRGBColor, ["#0072b2"]], [OPS.setDash, [[4, 2], 0]], LINE), [
    {
      points: [
        [10, 90],
        [60, 60],
        [90, 80],
      ],
      closed: false,
      stroke: [0, 114, 178],
      dash: "4.0 2.0",
    },
  ]);
});

test("what is moved by a matrix is where it is seen, and the matrix ends with its group", () => {
  const [moved, back] = shapes(
    [OPS.save],
    [OPS.transform, [1, 0, 0, 1, 20, 0]],
    LINE,
    [OPS.restore],
    LINE,
  );
  assert.deepEqual(moved?.points[0], [30, 90]);
  assert.deepEqual(back?.points[0], [10, 90]);
});

test("a layer that is cut away is left out", () => {
  const hidden = path(OPS.endPath, [0, 150, 0, 1, 160, 0, 1, 160, 10, 4], [150, 0, 160, 10]);
  assert.deepEqual(shapes([OPS.clip], hidden, LINE), []);
  assert.deepEqual(
    shapes(
      [OPS.paintFormXObjectBegin, [null, [150, 0, 160, 10]]],
      LINE,
      [OPS.paintFormXObjectEnd],
      LINE,
    ).length,
    1,
  );
});
