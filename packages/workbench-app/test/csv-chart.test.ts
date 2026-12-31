import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  barsOf,
  binsOf,
  type Choice,
  choiceOf,
  columnsOf,
  drawnOf,
  firstChoice,
  heatOf,
  numbersOf,
  sampleOf,
  shorts,
  surfaceOf,
  ticksOf,
  titleOf,
} from "../src/renderer/viewers/csv/chart.ts";
import { afterDelete, afterInsert, NO_VIEW } from "../src/renderer/viewers/csv/view.ts";

const NAMES = ["id", "batch", "stress", "cycles"];
const ROWS = [
  ["a", "B1", "60", "10"],
  ["b", "B1", "50", "30"],
  ["c", "B2", "40", "NA"],
  ["d", "B2", "30", "about 5"],
  ["e", "", "20", "50"],
  ["f", "B2", "10", "70"],
];
const columns = columnsOf(NAMES, ROWS);
const all = ROWS.map((_, at) => at);
const draw = (choice: Choice, shown = all) => drawnOf(choice, columns, ROWS, shown);

describe("the chart of a table", () => {
  it("reads a column as numbers when most of its values are", () => {
    assert.deepEqual(
      columns.map(({ numbers }) => numbers),
      [false, false, true, true],
    );
    assert.deepEqual(columns[1]?.values, ["B1", "B2"]);
  });

  it("counts the rows it leaves out, and why", () => {
    const { data, missing, notNumbers, shown } = draw({ kind: "points", x: 3, y: 2, colour: 1 });
    assert.deepEqual([data.length, missing, notNumbers, shown], [3, 2, 1, 6]);
    // A column that is not used leaves nothing out.
    assert.equal(draw({ kind: "points", x: 2, y: 2 }).data.length, 6);
  });

  it("draws the rows the table shows, and says which have not arrived", () => {
    assert.equal(draw({ kind: "histogram", x: 2 }, [0, 1]).data.length, 2);
    const late = drawnOf({ kind: "histogram", x: 2 }, columns, [ROWS[0], undefined], [0, 1]);
    assert.deepEqual([late.data.length, late.waiting], [1, 1]);
  });

  it("draws nothing by colour when there are more values than colours", () => {
    const names = Array.from({ length: 9 }, (_, at) => [`v${at}`, "1"]);
    const drawn = drawnOf(
      { kind: "points", x: 1, y: 1, colour: 0 },
      columnsOf(["v", "n"], names),
      names,
      names.map((_, at) => at),
    );
    assert.deepEqual([drawn.tooMany, drawn.groups.length, drawn.data.length], [true, 0, 9]);
  });

  it("starts with columns that vary, and forgets a choice that no longer fits", () => {
    assert.deepEqual(firstChoice("points", columns), { kind: "points", x: 2, y: 3, colour: 1 });
    assert.deepEqual(firstChoice("heat", columns), { kind: "heat", x: 1, colour: 3 });
    const chart: Choice = { kind: "histogram", x: 0 };
    assert.equal(choiceOf({ ...NO_VIEW, chart }, columns).kind, "points");
  });

  it("calls a column what was said of it when that is short, with its unit once", () => {
    assert.equal(titleOf("y", { what: "Stress", unit: "MPa" }), "Stress (MPa)");
    assert.equal(titleOf("stress (MPa)", { unit: "MPa" }), "stress (MPa)");
    assert.equal(
      titleOf("r", { what: "What the machine wrote each second of the whole test" }),
      "r",
    );
    assert.equal(titleOf("r", undefined), "r");
  });

  it("keeps its columns when others come and go", () => {
    const view = { ...NO_VIEW, chart: { kind: "points", x: 3, y: 2 } as Choice };
    assert.deepEqual(afterInsert(view, 0).chart, { kind: "points", x: 4, y: 3 });
    assert.deepEqual(afterDelete(view, [2]).chart, { kind: "points", x: 2 });
  });

  it("takes the mean where several rows share a place, and leaves an empty place empty", () => {
    const { places, cells } = barsOf(draw({ kind: "bars", x: 1, y: 2 }), 1);
    assert.deepEqual(places, ["B1", "B2"]);
    assert.deepEqual(cells[0], [{ mean: 55, n: 2 }]);
    const heat = heatOf(draw({ kind: "heat", x: 1, y: 0, colour: 2 }), 1, 0);
    assert.deepEqual(heat.cells[0], [{ mean: 60, n: 1 }, undefined]);
    assert.equal(heat.many, 0);
  });

  it("counts every row of a histogram once", () => {
    const { low, width, bins } = binsOf(draw({ kind: "histogram", x: 2 }));
    assert.equal(low, 10);
    assert.equal(bins.length, 4);
    assert.equal(width, 12.5);
    assert.equal(
      bins.flat().reduce((sum, n) => sum + n, 0),
      6,
    );
  });

  it("makes a surface only of one row for each pair", () => {
    assert.equal(surfaceOf(draw({ kind: "surface", x: 2, y: 2, z: 2 })).heights, undefined);
    const grid = [0, 1].flatMap((x) => [0, 1, 2].map((y) => [`${x}`, `${y}`, `${x + y}`]));
    const drawn = drawnOf(
      { kind: "surface", x: 0, y: 1, z: 2 },
      columnsOf(["x", "y", "z"], grid),
      grid,
      grid.map((_, at) => at),
    );
    assert.deepEqual(surfaceOf(drawn).heights, [
      [0, 1, 2],
      [1, 2, 3],
    ]);
  });

  it("samples evenly, and writes marks that can be told apart", () => {
    assert.deepEqual(sampleOf([0, 1, 2, 3, 4, 5], 3), [0, 2, 4]);
    assert.deepEqual(ticksOf(0, 1_200_000), [0, 500_000, 1_000_000]);
    assert.deepEqual(shorts([0, 500_000, 1_000_000]), ["0", "500 k", "1 M"]);
    assert.deepEqual(shorts([10_000, 10_500]), ["10 k", "10.5 k"]);
  });
});

describe("the numbers of a chart", () => {
  const words = { mean: "mean", rows: "rows", from: "from", to: "to" };
  const numbers = (choice: Choice) => numbersOf(choice, columns, draw(choice), words);

  it("are the rows drawn, with each column it uses once", () => {
    assert.deepEqual(numbers({ kind: "points", x: 3, y: 2, size: 2, colour: 1 }), {
      head: ["cycles", "stress", "batch"],
      rows: [
        ["10", "60", "B1"],
        ["30", "50", "B1"],
        ["70", "10", "B2"],
      ],
    });
  });

  it("are the mean and how many rows it is of, and a pair that no row has is not there", () => {
    assert.deepEqual(numbers({ kind: "bars", x: 1, y: 2 }), {
      head: ["batch", "stress, mean", "rows"],
      rows: [
        ["B1", 55, 2],
        ["B2", 80 / 3, 3],
      ],
    });
    assert.deepEqual(numbers({ kind: "bars", x: 0, y: 2, colour: 1 }).rows, [
      ["a", "B1", 60, 1],
      ["b", "B1", 50, 1],
      ["c", "B2", 40, 1],
      ["d", "B2", 30, 1],
      ["f", "B2", 10, 1],
    ]);
  });

  it("are the ends of each group of a histogram and its rows, which add up to the rows drawn", () => {
    const { head, rows } = numbers({ kind: "histogram", x: 2 });
    assert.deepEqual(head, ["stress, from", "to", "rows"]);
    assert.equal(rows[0]?.[0], 10);
    assert.equal(rows.at(-1)?.[1], 60);
    assert.equal(
      rows.reduce((sum, row) => sum + Number(row[2]), 0),
      6,
    );
  });
});
