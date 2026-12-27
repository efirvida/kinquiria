/** One number of a kept table in the text (ADR-0084 decision 7): what is printed, how it is admitted, and what is said when its table changes. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { contentHash } from "@kinquiria/core/content-hash";
import { writeProjectLibraryPath } from "@kinquiria/harness";
import { build, dir, keepTable, PAPER, skip, textOf, withTools } from "./kq-test-support.js";
import { rowName } from "./own-values.js";
import { errorOf, type Harness, withHarness } from "./test-support.js";

const TABLE = "R-6a2fd1b8";
const CSV = ",taxon,b,n\n0,Mammalia,0.7094,48\n1,Aves,0.685,12\n";
const TITLE = "Scaling exponents of mammals and birds";
const keep = (
  h: Harness,
  csv = CSV,
  more: { id?: string; file?: string; createdAt?: string } = {},
) => keepTable(h, { id: TABLE, file: "scaling.csv", title: TITLE, csv, ...more });
const values = async (h: Harness) => {
  const result = await h.call("manuscript.references", { type: "value" });
  assert.ok(result.type === "value");
  return result;
};
const own = async (h: Harness, entity: string) =>
  (await values(h)).values.find((one) => one.name === `${entity}/value`)?.own;
const admitted = (root: string) =>
  existsSync(join(root, "artifacts")) ? readdirSync(join(root, "artifacts")).sort() : [];

test("a row is called by its words, not by the numbering of a data frame, and by as many as tell it apart", () => {
  const named = (csv: string, row: number, column: number) =>
    rowName(
      csv.split("\n").map((line) => line.split(",")),
      row,
      column,
    );
  assert.equal(named(",taxon,b\n0,Mammalia,0.7\n1,Aves,0.6", 1, 2), "Aves");
  assert.equal(named("Series,N,±,S,±\nA,10,1 %,4,1\nA,20,1 %,3,1\nB,10,1 %,2,1", 1, 3), "A, 20");
  assert.equal(named("N,±,S,±\n10,1 %,4,1\n20,1 %,3,1", 1, 2), "20");
  assert.equal(named("mean\n0.7", 0, 0), "");
});

test("the server reads the cell, says what will be printed, and writes nothing until it is put in the text", () =>
  withHarness(async (h) => {
    keep(h);
    const cell = { result: TABLE, row: 0, column: 2 };
    const whole = await h.call("manuscript.value.look", cell);
    assert.deepEqual([whole.value, whole.exact], ["0.7094", "0.7094"]);
    const look = await h.call("manuscript.value.look", { ...cell, decimals: 3 });
    assert.deepEqual(look, {
      entity: look.entity,
      value: "0.709",
      exact: "0.7094",
      row: "Mammalia",
      column: "b",
      rowAt: 1,
      columnAt: 3,
      result: TABLE,
      resultTitle: TITLE,
      file: ".kinquiria/kept-outputs/files/scaling.csv",
      from: "coupons.ipynb, cell 4",
      notebook: "analysis/coupons.ipynb",
      n: "48",
    });
    assert.match(look.entity, /^V-[0-9a-f]{8}$/);
    assert.notEqual(look.entity, whole.entity, "another number is another record");
    assert.deepEqual(admitted(h.fixture.thesisRoot), []);

    // What the person wrote of the column goes with the number, and it is another record.
    const path = ".kinquiria/kept-outputs/files/scaling.csv";
    await h.call("columns.save", { path, columns: [{ name: "b", what: "Slope", unit: "W/kg" }] });
    const described = await h.call("manuscript.value.look", { ...cell, decimals: 3 });
    assert.equal(described.unit, "W/kg");
    assert.notEqual(described.entity, look.entity);
    await h.call("columns.save", { path, columns: [{ name: "b", what: "", unit: "" }] });

    // The number and the table it is of, each its own record; the same again is the same record.
    assert.deepEqual(await h.call("manuscript.value.keep", { ...cell, decimals: 3 }), look);
    assert.deepEqual(await h.call("manuscript.value.keep", { ...cell, decimals: 3 }), look);
    assert.deepEqual(admitted(h.fixture.thesisRoot), [`${TABLE}.json`, `${look.entity}.json`]);
    const record = JSON.parse(
      readFileSync(join(h.fixture.thesisRoot, "artifacts", `${look.entity}.json`), "utf8"),
    );
    assert.deepEqual(
      [record.kind, record.type, record.title, record.value, record.exact, record.byteHash],
      ["artifact", "value", "b · Mammalia", "0.709", "0.7094", contentHash(Buffer.from(CSV))],
    );
    // The number and what stands beside it are values of the study: not the title of its table, nor its hash.
    const listed = await values(h);
    assert.equal(listed.closed, undefined);
    assert.deepEqual(
      listed.values
        .filter(({ kind }) => kind === "artifact")
        .map(({ name, value }) => [name, value]),
      [
        [`${look.entity}/value`, "0.709"],
        [`${look.entity}/n`, "48"],
      ],
    );
    assert.deepEqual(listed.values.find(({ entity }) => entity === look.entity)?.own, {
      ...look,
      state: "kept",
    });
  }));

test("a cell without a number, one that is not there, a figure and a table that changed are refused in words", () =>
  withHarness(async (h) => {
    const { path } = keep(h);
    const refused = async (params: { result: string; row: number; column: number }) =>
      errorOf(await h.raw("manuscript.value.keep", params));
    for (const [row, column] of [
      [0, 1],
      [9, 2],
      [0, 9],
    ] as const)
      assert.match((await refused({ result: TABLE, row, column })).message, /not hold a number/);
    assert.equal((await refused({ result: TABLE, row: -1, column: 2 })).code, "invalid_params");
    assert.match(
      (await refused({ result: "R-00000000", row: 0, column: 2 })).message,
      /not a table the project keeps/,
    );
    writeFileSync(path, CSV.replace("0.7094", "0.9"));
    assert.match(
      (await refused({ result: TABLE, row: 0, column: 2 })).message,
      /changed since kept/,
    );
    assert.deepEqual(admitted(h.fixture.thesisRoot), []);
  }));

test("when the table is kept again, what the text says stays, and a newer number is told; so is a file that changed or went", () =>
  withHarness(async (h) => {
    const { path } = keep(h);
    const { entity } = await h.call("manuscript.value.keep", {
      result: TABLE,
      row: 0,
      column: 2,
      decimals: 3,
    });
    const again = (n: number, csv: string) =>
      keep(h, csv, {
        id: `R-0000000${n}`,
        file: `scaling-${n}.csv`,
        createdAt: `2026-12-0${n}T10:00:00.000Z`,
      });
    // The rows in another order: the cell is found by its names.
    again(2, ",taxon,b,n\n0,Aves,0.685,12\n1,Mammalia,0.7219,50\n");
    assert.deepEqual((await own(h, entity))?.newer, { title: TITLE, value: "0.722" });
    // Printed the same, it is not another number.
    again(3, ",taxon,b,n\n0,Mammalia,0.7091,48\n1,Aves,0.685,12\n");
    assert.equal((await own(h, entity))?.newer, undefined);
    again(4, "taxon,slope\nReptilia,0.4\n");
    assert.deepEqual((await own(h, entity))?.newer, { title: TITLE });
    // Back to what it was.
    again(5, CSV);
    assert.equal((await own(h, entity))?.newer, undefined);

    writeFileSync(path, "changed");
    assert.deepEqual(
      [(await own(h, entity))?.state, (await own(h, entity))?.value],
      ["changed", "0.709"],
    );
    rmSync(path);
    assert.equal((await own(h, entity))?.state, "missing");
  }));

test("a number read from a figure says how sure it is and cites its source, and is kept in the library of that source", () =>
  withHarness(async (h) => {
    keepTable(h, {
      id: TABLE,
      file: "sn.csv",
      title: "Stress against cycles",
      csv: "Cycles,±,Stress (MPa),±\n100000,2.1 %,41.2,0.3\n",
      chart: {
        chart: "data/charts/sn.chart.json",
        figure: "Figure 5",
        work: "Wang and Li 2022",
        ref: "thesis:S-0001",
      },
    });
    const look = await h.call("manuscript.value.keep", { result: TABLE, row: 0, column: 2 });
    assert.deepEqual(
      [look.value, look.uncertainty, look.estimate, look.from, look.row],
      ["41.2", "0.3", true, "Figure 5, Wang and Li 2022", "100000"],
    );
    assert.match(look.credit ?? "", /^read from Figure 5 of~\\cite\{[^}]+\}$/);
    const listed = (await values(h)).values.filter(({ entity }) => entity === look.entity);
    assert.deepEqual(
      listed.map(({ field, value }) => [field, value]),
      [
        ["value", "41.2"],
        ["uncertainty", "0.3"],
      ],
    );
    const record = JSON.parse(
      readFileSync(join(h.fixture.thesisRoot, "artifacts", `${look.entity}.json`), "utf8"),
    );
    assert.deepEqual([record.estimate, record.source], [true, "thesis:S-0001"]);
  }));

test(
  "the PDF prints the number that was put in, also when its table was kept again and its file is gone",
  { skip },
  () =>
    withTools(async (h) => {
      const { path } = keep(h, CSV.replace("0.685", "−0.685"));
      const { entity } = await h.call("manuscript.value.keep", {
        result: TABLE,
        row: 0,
        column: 2,
        decimals: 3,
      });
      // A minus sign is a character pdfLaTeX does not know.
      const minus = await h.call("manuscript.value.keep", { result: TABLE, row: 1, column: 2 });
      rmSync(path);
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(`b is \\kqvalue{${entity}/value}. a is \\kqvalue{${minus.entity}/value}.`),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      assert.match(await textOf(join(dir(h), "main.pdf")), /b is 0\.709\. a is .0\.685\./);
    }),
);

test("the number goes to the library of its source, then to one that has its table, then to the first; with none it says so", () =>
  withHarness(async (h) => {
    const { projectDir, registry, thesisRoot, labRoot } = h.fixture;
    const path = (
      resolution: string[],
      policies: Record<string, { read_only: boolean }> = { "lab-shared": { read_only: false } },
    ) => writeProjectLibraryPath({ projectDir, registry, resolution, policies });
    const cell = { result: TABLE, row: 0, column: 2 };
    path(["lab-shared", "thesis"]);
    keep(h);
    await h.call("manuscript.value.keep", cell);
    assert.equal(admitted(labRoot).length, 2, "the first on the path");
    assert.deepEqual(admitted(thesisRoot), []);
    path(["thesis", "lab-shared"]);
    await h.call("manuscript.value.keep", cell);
    assert.deepEqual(admitted(thesisRoot), [], "it has it already");
    await h.call("manuscript.value.keep", { ...cell, decimals: 1 });
    assert.equal(admitted(labRoot).length, 3, "where its table is");

    path(["thesis"], { thesis: { read_only: true } });
    assert.equal((await values(h)).closed, "read_only");
    assert.equal(errorOf(await h.raw("manuscript.value.keep", cell)).code, "read_only_library");
    path([], {});
    assert.equal((await values(h)).closed, "no_library");
    assert.match(
      errorOf(await h.raw("manuscript.value.keep", cell)).message,
      /the project has none/,
    );
  }));
