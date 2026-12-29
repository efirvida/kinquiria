import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type ChartFile, parseChart } from "@kinquiria/formats";
import type { AgentOptions } from "./agent-setup.js";
import { createCharts } from "./charts.js";
import { createDocumentService } from "./documents.js";
import { InvalidParams, MethodError } from "./errors.js";
import { fileStem } from "./free-name.js";
import { createPictureAsk, type PictureAskOptions } from "./picture-ask.js";
import { validateResult } from "./protocol.js";
import { listReferences } from "./reference-index.js";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const chart: ChartFile = {
  version: 1,
  kind: "points",
  source: { name: "Figure 5", work: "Wang and Li 2022", path: "papers/wang.pdf", page: 7 },
  picture: { path: "to-be-named.png", width: 900, height: 600 },
  x: {
    label: "Cycles",
    scale: "log10",
    known: [
      { at: [100, 500], value: "10³" },
      { at: [800, 500], value: "10⁷" },
    ],
  },
  y: {
    label: "Stress",
    scale: "linear",
    known: [
      { at: [100, 500], value: "100" },
      { at: [100, 50], value: "500" },
    ],
  },
  series: [{ name: "T1", axis: "y", points: [{ at: [450, 275], made: "hand" }] }],
};

type Ask = Awaited<ReturnType<NonNullable<AgentOptions["openModels"]>>>["ask"];
/** The person's model, which answers this. */
const model = { provider: "own", id: "see", family: "see" };
const answering = (ask: Ask): PictureAskOptions => ({
  agent: {
    createDriver: () => assert.fail("no conversation is needed"),
    openModels: async () => ({ ask, reaches: () => true, close: async () => undefined }),
  },
  routing: {
    get: () =>
      ({
        rows: [
          {
            kind: "conversation",
            model: { value: model },
            models: { value: [] },
            thinking: { value: null },
          },
        ],
      }) as never,
  },
  providers: {
    list: () => ({ providers: [{ id: "own", name: "My server", authMethod: "local" }] }) as never,
  },
});

async function withCharts(
  run: (ctx: {
    dir: string;
    charts: ReturnType<typeof createCharts>;
    docs: ReturnType<typeof createDocumentService>;
  }) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "wb-charts-"));
  const docs = createDocumentService({ projectDir: dir, changed: () => undefined });
  try {
    await run({
      dir,
      docs,
      charts: createCharts(
        docs,
        createPictureAsk(answering(() => assert.fail("no model is asked"))),
        { projectDir: dir, now: () => new Date("2026-12-24T10:00:00Z") },
      ),
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("a name for files from any title", () => {
  assert.equal(fileStem("Wang and Li 2022, Figure 5", "chart"), "wang-and-li-2022-figure-5");
  assert.equal(fileStem("Ñandú / ../../etc", "chart"), "nandu-etc");
  assert.equal(fileStem("图 5", "chart"), "5");
  assert.equal(fileStem("…", "chart"), "chart");
});

test("a chart is made with its picture under the first free name, and never over a table that is there", async () => {
  await withCharts(async ({ dir, charts, docs }) => {
    const first = await charts.create({ chart, name: "Wang 2022, Figure 5", picture: PNG });
    assert.deepEqual(first, { path: "data/charts/wang-2022-figure-5.chart.json" });
    await writeFile(join(dir, "data/charts/wang-2022-figure-5-2.csv"), "mine\n");
    const second = await charts.create({ chart, name: "Wang 2022, Figure 5", picture: PNG });
    assert.equal(second.path, "data/charts/wang-2022-figure-5-3.chart.json");
    const read = await docs.read({ path: first.path });
    assert.deepEqual(validateResult("files.read2", read), []);
    assert.equal(read.format, "chart");
    assert.equal(read.viewer, "chart-data");
    assert.deepEqual(read.facts, { series: 1, points: 1 });
    const saved = parseChart(await readFile(join(dir, first.path), "utf8"));
    assert.ok(!("problem" in saved));
    assert.equal(saved.picture.path, "data/charts/wang-2022-figure-5.png");
    assert.equal((await readFile(join(dir, saved.picture.path))).subarray(1, 4).toString(), "PNG");
  });
});

test("an image of the project has no copy, and what is not a chart or a picture is refused", async () => {
  await withCharts(async ({ dir, charts }) => {
    const own = { ...chart, picture: { ...chart.picture, path: "figures/sn.png" } };
    await charts.create({ chart: own, name: "sn" });
    assert.deepEqual(await readdir(join(dir, "data/charts")), ["sn.chart.json"]);
    const refused = async (params: Parameters<typeof charts.create>[0]) =>
      assert.rejects(charts.create(params), InvalidParams);
    await refused({ chart: { version: 1 }, name: "a" });
    await refused({ chart, name: "a", picture: "data:image/png;base64,aGVsbG8=" });
    await refused({ chart, name: "a", picture: "data:image/svg+xml;base64,PHN2Zy8+" });
    await refused({
      chart: { ...chart, picture: { path: "../out.png", width: 1, height: 1 } },
      name: "a",
    });
    assert.deepEqual(await readdir(join(dir, "data/charts")), ["sn.chart.json"]);
  });
});

test("the table is written again after each save, but one that was changed by hand is kept until told", async () => {
  await withCharts(async ({ dir, charts, docs }) => {
    const { path } = await charts.create({ chart, name: "sn", picture: PNG });
    const table = join(dir, "data/charts/sn.csv");
    assert.deepEqual(await charts.table({ path }), { path: "data/charts/sn.csv", rows: 1 });
    const first = await readFile(table, "utf8");
    assert.match(first, /\nT1,100000,300,/);
    // The same chart again changes nothing, not even the chart file.
    const before = (await docs.read({ path })).revision;
    await charts.table({ path });
    assert.equal((await docs.read({ path })).revision, before);
    // A point more, saved: the table follows.
    const saved = parseChart(await readFile(join(dir, path), "utf8"));
    assert.ok(!("problem" in saved));
    const more = {
      ...saved,
      series: [
        {
          ...chart.series[0],
          points: [...(chart.series[0]?.points ?? []), { at: [625, 320], made: "hand" }],
        },
      ],
    };
    await docs.write({ path, text: JSON.stringify(more), baseRevision: before });
    assert.equal((await charts.table({ path })).rows, 2);
    // Changed by a person.
    await writeFile(table, `${first}# mine\n`);
    assert.deepEqual(await charts.table({ path }), {
      path: "data/charts/sn.csv",
      rows: 2,
      changed: true,
    });
    assert.match(await readFile(table, "utf8"), /# mine/);
    assert.deepEqual(await charts.table({ path, replace: true }), {
      path: "data/charts/sn.csv",
      rows: 2,
    });
    assert.doesNotMatch(await readFile(table, "utf8"), /# mine/);
  });
});

test("a chart of a figure with several: its own picture, and which parts of the figure were read", async () => {
  await withCharts(async ({ dir, charts }) => {
    const area = { left: 0, top: 0, right: 450, bottom: 600 };
    const figure = { picture: chart.picture, panels: [area, { ...area, left: 450, right: 900 }] };
    const { path } = await charts.create({ chart: { ...chart, figure }, name: "sn", picture: PNG });
    const saved = parseChart(await readFile(join(dir, path), "utf8"));
    assert.ok(!("problem" in saved));
    const picture = "data/charts/sn.png";
    assert.equal(saved.figure?.picture.path, picture);
    // Nothing is read until one is chosen.
    assert.deepEqual(await charts.parts({ picture }), { parts: [] });
    assert.deepEqual(await charts.picture({ path, picture: PNG }), {
      path: "data/charts/sn-part.png",
    });
    assert.deepEqual(await charts.picture({ path, picture: PNG }), {
      path: "data/charts/sn-part-2.png",
    });
    const other = await charts.create({
      chart: {
        ...chart,
        figure: { ...figure, picture: { ...chart.picture, path: picture }, part: area },
      },
      name: "sn",
      picture: PNG,
    });
    const out = await charts.parts({ picture });
    assert.deepEqual(out, { parts: [{ path: other.path, part: area }] });
    assert.deepEqual(validateResult("charts.parts", out), []);
    await assert.rejects(
      charts.create({
        chart: { ...chart, figure: { picture: { ...chart.picture, path: "../a.png" } } },
        name: "a",
      }),
      InvalidParams,
    );
  });
});

test("for a manuscript the table is kept once, with the chart it was read from; a changed chart is another one", async () => {
  await withCharts(async ({ dir, charts, docs }) => {
    const { path } = await charts.create({ chart, name: "sn", picture: PNG });
    const title = "Stress against Cycles";
    const { reference } = await charts.keep({ path, title });
    assert.deepEqual(await charts.keep({ path, title }), { reference });
    const [kept, ...others] = listReferences(dir);
    assert.equal(others.length, 0);
    assert.ok(kept?.type === "table");
    assert.deepEqual([kept.id, kept.title, kept.anchor.chart], [reference, title, path]);
    assert.match(
      await readFile(join(dir, kept.anchor.artifact), "utf8"),
      /^Cycles,±,Stress,±\n100000,/,
    );
    const saved = parseChart(await readFile(join(dir, path), "utf8"));
    assert.ok(!("problem" in saved));
    const many = (count: number) => ({
      ...saved,
      series: [
        {
          name: "T1",
          axis: "y",
          points: Array.from({ length: count }, (_, i) => ({
            at: [110 + i * 10, 275],
            made: "hand",
          })),
        },
      ],
    });
    const write = async (count: number) =>
      docs.write({
        path,
        text: JSON.stringify(many(count)),
        baseRevision: (await docs.read({ path })).revision,
      });
    await write(2);
    assert.notEqual((await charts.keep({ path, title })).reference, reference);
    await write(41);
    await assert.rejects(charts.keep({ path, title }), /41 rows, and 40 is the most/);
    await write(0);
    await assert.rejects(charts.keep({ path, title }), /no points yet/);
    assert.equal(listReferences(dir).length, 2);
  });
});

test("no table from axes that cannot be read, nor from a file that is not a chart", async () => {
  await withCharts(async ({ dir, charts }) => {
    const { path } = await charts.create({
      chart: { ...chart, x: { ...chart.x, known: [] } },
      name: "empty",
      picture: PNG,
    });
    await assert.rejects(charts.table({ path }), (error: unknown) => {
      assert.ok(error instanceof MethodError);
      assert.match(error.message, /axis x cannot be read/);
      return true;
    });
    await mkdir(join(dir, "docs"));
    await writeFile(join(dir, "docs/a.json"), "{}");
    await assert.rejects(charts.table({ path: "docs/a.json" }), InvalidParams);
    assert.ok(!(await readdir(join(dir, "data/charts"))).includes("empty.csv"));
  });
});

test("a model is asked with the picture alone, and an answer with points goes back", async () => {
  await withCharts(async ({ docs }) => {
    const asked: Parameters<Ask>[0][] = [];
    const said = {
      kind: "points",
      shows: "Points",
      x: { label: "Cycles", scale: "log10", from: "10^3", to: "10^7" },
      y: { label: "Stress", scale: "linear", from: "100", to: "500" },
      series: ["T1"],
    };
    let answer = `Here it is: ${JSON.stringify(said)}`;
    const withPoints = JSON.stringify({ ...said, points: [[1000, 500]] });
    const options = answering(async (request) => {
      asked.push(request);
      return { text: asked.length === 1 ? withPoints : answer, tokens: 1 };
    });
    const pictures = createPictureAsk(options);
    const charts = createCharts(docs, pictures, { projectDir: ".", now: () => new Date(0) });
    assert.deepEqual(pictures.looker(), { provider: "My server", local: true });
    const out = await charts.look({ picture: PNG });
    assert.deepEqual(validateResult("charts.look", out), []);
    assert.deepEqual(out, { reading: said, by: "see" });
    assert.equal(asked.length, 2);
    assert.match(asked[1]?.user ?? "", /\$\.points: is not part of the message/);
    assert.deepEqual(asked[1]?.picture, asked[0]?.picture);
    assert.deepEqual(asked[0]?.picture, { data: PNG.split(",")[1], mimeType: "image/png" });
    const life = { label: "Life (kcycles)", scale: "linear", from: "0", to: "200" };
    answer = JSON.stringify({ ...said, kind: "map", series: [], c: life });
    const map = await charts.look({ picture: PNG });
    assert.deepEqual(validateResult("charts.look", map), []);
    assert.deepEqual([map.reading.kind, map.reading.c], ["map", life]);
    answer = "I cannot see a chart.";
    await assert.rejects(charts.look({ picture: PNG }), /could be read/);
    await assert.rejects(charts.look({ picture: "data:text/plain;base64,aGk=" }), InvalidParams);
    const none = createPictureAsk({
      ...options,
      agent: { createDriver: options.agent.createDriver },
    });
    assert.match(none.looker().reason ?? "", /Settings/);
  });
});
