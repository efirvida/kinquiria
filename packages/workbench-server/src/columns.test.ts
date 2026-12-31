import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type ColumnSaid, columnTools } from "@kinquiria/harness";
import { tableMetadata } from "./columns.js";
import { errorOf, withHarness } from "./test-support.js";

test("what the columns of a table are is kept beside it, follows the file and is not written over when damaged", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const { projectDir } = fixture;
    mkdirSync(join(projectDir, "data"), { recursive: true });
    const table = "id,cycles\nA,5\n";
    writeFileSync(join(projectDir, "data/a.csv"), table);
    const path = "data/a.csv";
    assert.deepEqual(await call("columns.read", { path }), { columns: [] });
    await call("columns.save", {
      path,
      columns: [
        { name: "cycles", what: " Cycles to\n failure ", unit: "" },
        { name: "id", what: "The coupon", unit: "" },
      ],
    });
    // A column that is not given stays, and one with nothing said goes.
    await call("columns.save", { path, columns: [{ name: "id", what: "", unit: " " }] });
    assert.deepEqual((await call("columns.read", { path })).columns, [
      { name: "cycles", what: "Cycles to failure" },
    ]);
    assert.equal(readFileSync(join(projectDir, path), "utf8"), table);
    await call("files.rename", { from: path, to: "data/b.csv" });
    assert.equal((await call("columns.read", { path: "data/b.csv" })).columns.length, 1);
    assert.equal((await call("columns.read", { path })).columns.length, 0);
    const long = [{ name: "id", what: "", unit: "x".repeat(41) }];
    assert.equal(
      errorOf(await raw("columns.save", { path, columns: long })).code,
      "invalid_params",
    );
    const file = join(projectDir, ".kinquiria/columns.json");
    writeFileSync(file, "{");
    assert.equal(errorOf(await raw("columns.save", { path, columns: [] })).code, "rejected");
    assert.equal(readFileSync(file, "utf8"), "{");
  }));

test("the table of a chart says what its columns are from the axes, until the person says it in other words", () =>
  withHarness(async ({ call, fixture }) => {
    const { projectDir } = fixture;
    mkdirSync(join(projectDir, "data/charts"), { recursive: true });
    const axis = (label: string, at: readonly (readonly [number, number])[]) => ({
      label,
      scale: "linear",
      known: [
        { at: at[0], value: "0" },
        { at: at[1], value: "10" },
      ],
    });
    const write = (label: string) => {
      const file = join(projectDir, "data/charts/a.chart.json");
      const chart = {
        version: 1,
        kind: "points",
        source: { name: "Figure 5", work: "Wang and Li 2022" },
        picture: { path: "data/charts/a.png", width: 900, height: 600 },
        x: axis("Life", [
          [100, 500],
          [800, 500],
        ]),
        y: axis(label, [
          [100, 500],
          [100, 50],
        ]),
        series: [{ name: "T1", axis: "y", points: [{ at: [450, 275], made: "hand" }] }],
      };
      writeFileSync(file, `${JSON.stringify(chart, null, 2)}\n`);
    };
    const path = "data/charts/a.csv";
    const said = async () => (await call("columns.read", { path })).columns;
    write("Stress (MPa)");
    assert.deepEqual(await said(), []);
    await call("charts.table", { path: "data/charts/a.chart.json" });
    assert.deepEqual(await said(), [
      { name: "x", what: "Life" },
      { name: "y", what: "Stress", unit: "MPa" },
    ]);
    // What the window of the columns gives back unchanged is still of the axes, and follows them.
    await call("columns.save", {
      path,
      columns: [
        { name: "x", what: "Cycles to failure", unit: "" },
        { name: "y", what: "Stress", unit: "MPa" },
      ],
    });
    write("Peak stress (MPa)");
    await call("charts.table", { path: "data/charts/a.chart.json" });
    assert.deepEqual(await said(), [
      { name: "x", what: "Cycles to failure" },
      { name: "y", what: "Peak stress", unit: "MPa" },
    ]);
  }));

test("the agent reads what was said and writes only what the person allows", async () => {
  let table: ColumnSaid[] = [{ name: "stress (MPa)" }, { name: "r", what: "Load ratio" }];
  const [read, write] = columnTools({
    read: async () => table,
    describe: async (_, said) => {
      table = table.map((one) => said.find(({ name }) => name === one.name) ?? one);
    },
  });
  const said = JSON.stringify(await read?.execute({ path: "a.csv" }));
  assert.match(said, /partly/);
  assert.match(said, /unitInName/);
  const asked: string[] = [];
  const person = (answer: boolean) =>
    ({
      ui: {
        hasUI: true,
        confirm: async (_: string, text: string) => {
          asked.push(text);
          return answer;
        },
      },
    }) as unknown as Parameters<NonNullable<typeof write>["execute"]>[1];
  const params = {
    path: "a.csv",
    columns: [{ name: "r", what: "Minimum over maximum", unit: "" }],
  };
  assert.match(JSON.stringify(await write?.execute(params, person(false))), /declined/);
  assert.equal(table[1]?.what, "Load ratio");
  const done = JSON.stringify(await write?.execute(params, person(true)));
  assert.match(done, /written/);
  assert.match(done, /stress \(MPa\)/);
  assert.equal(table[1]?.what, "Minimum over maximum");
  assert.match(asked[0] ?? "", /before: r: Load ratio/);
  const wrong = { path: "a.csv", columns: [{ name: "zz", what: "x", unit: "" }] };
  assert.match(JSON.stringify(await write?.execute(wrong, person(true))), /unknown_columns/);
});

test("a program reads the columns in the W3C's form, each one in its place", () => {
  assert.deepEqual(
    tableMetadata(
      "a b.tsv",
      { delimiter: "\t", columns: [{ name: "id" }, { name: "s", what: "Stress", unit: "MPa" }] },
      "en",
    ),
    {
      "@context": ["http://www.w3.org/ns/csvw", { "@language": "en" }],
      url: "a%20b.tsv",
      dialect: { delimiter: "\t" },
      tableSchema: {
        columns: [
          { titles: "id" },
          { titles: "s", "dc:description": "Stress", "schema:unitText": "MPa" },
        ],
      },
    },
  );
});
