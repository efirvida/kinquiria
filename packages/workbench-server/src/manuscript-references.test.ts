/**
 * What the editor's pickers and completion list (ADR-0068 decisions 3, 8, 9): `manuscript.references` by type. Each row's
 * state and reason come from the check the build itself makes, so the words are the ones the PDF would carry.
 */
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { admit, run, tamper } from "./kq-test-ledger.js";
import {
  build,
  dir,
  keepFigure,
  keepPassage,
  keepTable,
  keyOf,
  PAPER,
  png,
  skip,
  withTools,
} from "./kq-test-support.js";
import type { Harness } from "./test-support.js";
import { withHarness } from "./test-support.js";

const SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#c00"/></svg>`,
);

async function rows<T extends "figure" | "table" | "value" | "passage">(h: Harness, type: T) {
  const result = await h.call("manuscript.references", { type });
  assert.equal(result.type, type);
  return result as Extract<typeof result, { type: T }>;
}

test("a figure and a table that were kept again since say so, with the one that can take their place", () =>
  withHarness(async (h) => {
    const later = { createdAt: "2026-12-05T10:00:00.000Z" };
    keepFigure(h, { id: "R-11111111", title: "Lives" });
    keepFigure(h, {
      id: "R-22222222",
      file: "again.png",
      bytes: png(9, 40),
      title: "Lives, again",
      ...later,
    });
    const newer = async () =>
      Object.fromEntries((await rows(h, "figure")).figures.map((one) => [one.id, one.newer]));
    assert.deepEqual(await newer(), {
      "R-11111111": { title: "Lives, again", id: "R-22222222" },
      "R-22222222": undefined,
    });
    keepTable(h, { id: "R-33333333", file: "fit.csv", title: "Fit", csv: "a,b\n1,2\n" });
    keepTable(h, {
      id: "R-44444444",
      file: "fit-2.csv",
      title: "Fit",
      csv: "a,b\n1,3\n",
      ...later,
    });
    const { tables } = await rows(h, "table");
    assert.deepEqual(tables.find(({ id }) => id === "R-33333333")?.newer, {
      title: "Fit",
      id: "R-44444444",
    });

    // The check before submitting tells it where the text uses the older one.
    const path = "manuscript/main.tex";
    writeFileSync(
      join(h.fixture.projectDir, path),
      "\\documentclass{article}\n\\begin{document}\n\\kqfigure{R-11111111}\n\\kqfigure{R-22222222}\n\\kqtable{R-33333333}\n\\end{document}\n",
    );
    const { check } = await h.call("submission.check", { path });
    const found = check?.sections
      .find(({ id }) => id === "numbers")
      ?.findings.filter(({ kind }) => kind === "result_newer");
    assert.deepEqual(
      found?.map(({ state, values, passages }) => [state, values, passages[0]?.line]),
      [
        ["look", { title: "Lives", newer: "Lives, again" }, 3],
        ["look", { title: "Fit", newer: "Fit" }, 5],
      ],
    );
  }));

test("figures: kept, an SVG, changed since kept, file missing, too large, and a format that is not a figure", () =>
  withHarness(async (h) => {
    keepFigure(h, { id: "R-11111111", title: "Kept one" });
    keepFigure(h, { id: "R-22222222", file: "plot.svg", bytes: SVG, title: "An SVG" });
    const changed = keepFigure(h, { id: "R-33333333", file: "drift.png", title: "Changed" });
    writeFileSync(changed.path, png(9, 40));
    const gone = keepFigure(h, { id: "R-44444444", file: "gone.png", title: "Gone" });
    rmSync(gone.path);
    keepFigure(h, {
      id: "R-55555555",
      file: "huge.png",
      bytes: Buffer.alloc(65 * 1024 * 1024, 1),
      title: "Huge",
    });
    keepFigure(h, {
      id: "R-66666666",
      file: "anim.gif",
      bytes: Buffer.from("GIF89a"),
      title: "Gif",
    });
    const { figures } = await rows(h, "figure");
    const by = Object.fromEntries(figures.map((f) => [f.id, f]));
    assert.equal(figures.length, 6);
    assert.deepEqual(
      {
        state: by["R-11111111"]?.state,
        format: by["R-11111111"]?.format,
        title: by["R-11111111"]?.title,
      },
      { state: "kept", format: "png", title: "Kept one" },
    );
    assert.equal(by["R-11111111"]?.notebook, "analysis/coupons.ipynb");
    assert.equal(by["R-11111111"]?.cell, "c3");
    assert.equal(by["R-11111111"]?.cellNumber, 3);
    assert.equal(by["R-11111111"]?.run, 7);
    assert.equal(
      by["R-11111111"]?.artifact,
      ".kinquiria/kept-outputs/files/fatigue-cell-3-output-1.png",
    );
    assert.equal(by["R-11111111"]?.reason, undefined);
    assert.deepEqual([by["R-22222222"]?.state, by["R-22222222"]?.format], ["kept", "svg"]);
    assert.deepEqual(
      [by["R-33333333"]?.state, by["R-33333333"]?.reason],
      ["changed", "changed since kept"],
    );
    assert.deepEqual(
      [by["R-44444444"]?.state, by["R-44444444"]?.reason],
      ["missing", "file missing"],
    );
    assert.deepEqual(
      [by["R-55555555"]?.state, by["R-55555555"]?.reason],
      ["too_large", "file too large to include"],
    );
    assert.deepEqual(
      [by["R-66666666"]?.state, by["R-66666666"]?.reason],
      ["unsupported", "a .gif file cannot be included as a figure"],
    );
  }));

test("tables: rows and columns of the kept CSV, and the over-limit refusal in the build's words", () =>
  withHarness(async (h) => {
    keepTable(h, { id: "R-aaaaaaaa", title: "Small", csv: "a,b,c\n1,2,3\n4,5,6\n" });
    keepTable(h, {
      id: "R-bbbbbbbb",
      file: "long.csv",
      title: "Long",
      csv: `n\n${Array.from({ length: 46 }, (_, i) => String(i)).join("\n")}\n`,
    });
    const stale = keepTable(h, {
      id: "R-cccccccc",
      file: "stale.csv",
      title: "Stale",
      csv: "x\n1\n",
    });
    writeFileSync(stale.path, "x\n2\n");
    keepTable(h, { id: "R-dddddddd", file: "pic.png", title: "Not CSV", csv: "x" });
    const by = Object.fromEntries((await rows(h, "table")).tables.map((t) => [t.id, t]));
    assert.deepEqual(
      [by["R-aaaaaaaa"]?.state, by["R-aaaaaaaa"]?.rows, by["R-aaaaaaaa"]?.columns],
      ["kept", 2, 3],
    );
    assert.deepEqual(
      [by["R-bbbbbbbb"]?.state, by["R-bbbbbbbb"]?.rows, by["R-bbbbbbbb"]?.columns],
      ["too_large", 46, 1],
    );
    assert.equal(
      by["R-bbbbbbbb"]?.reason,
      "the table has 46 rows below the header and the limit is 40: it is not truncated, so it is not shown",
    );
    assert.deepEqual(
      [by["R-cccccccc"]?.state, by["R-cccccccc"]?.reason],
      ["changed", "changed since kept"],
    );
    assert.equal(by["R-dddddddd"]?.state, "unsupported");
    assert.equal(by["R-dddddddd"]?.reason, "a .png file cannot be included as a table");
  }));

test("values: admitted scalars as the build prints them; a drifted entity is listed with the build's reason and no value", () =>
  withHarness(async (h) => {
    const root = (await h.call("library.libraries", {})).path.find((x) => x.root !== undefined)
      ?.root as string;
    const files = await admit(root, [
      run("R-0001", { mean: 231400, n: 48, label: "fit & 50%", deep: { sd: 58.9 } }),
      run("R-0002", { count: 41 }),
    ]);
    tamper(files.get("R-0002") as string, (record) => {
      record.count = 42;
    });
    const { values } = await rows(h, "value");
    const by = Object.fromEntries(values.map((v) => [v.name, v]));
    assert.equal(by["R-0001/nested.a"], undefined, "arrays are not scalars");
    assert.equal(by["R-0001/result.mean"]?.value, "231400");
    assert.equal(by["R-0001/result.mean"]?.entity, "R-0001");
    assert.equal(by["R-0001/result.mean"]?.field, "result.mean");
    assert.equal(by["R-0001/result.mean"]?.state, "admitted");
    assert.equal(by["R-0001/result.label"]?.value, "fit & 50%");
    assert.equal(by["R-0001/result.deep.sd"]?.value, "58.9");
    assert.equal(by["R-0002/result.count"]?.state, "drifted");
    assert.equal(by["R-0002/result.count"]?.value, undefined);
    assert.match(
      by["R-0002/result.count"]?.reason ?? "",
      /^drifted: .*R-0002\.json differs from its admitted revision$/,
    );
    // The bookkeeping of the ledger's records is not a value of the study.
    assert.equal(
      values.some((v) => ["schemaVersion", "kind", "id", "canonicalHash"].includes(v.field)),
      false,
    );
  }));

test("passages: with a page, with none, of a project file, and of a source no library has", () =>
  withHarness(async (h) => {
    const key = await keyOf(h, "thesis:S-0001");
    keepPassage(h, { id: "R-b7d2e905", page: 7 });
    keepPassage(h, { id: "R-9e51c0d7", line: 4 });
    keepPassage(h, { id: "R-5d3b8e24", file: "data/batch-notes.txt" });
    keepPassage(h, { id: "R-7a7a7a7a", source: "nowhere:S-9999", page: 2 });
    const by = Object.fromEntries((await rows(h, "passage")).passages.map((p) => [p.id, p]));
    assert.deepEqual(
      [
        by["R-b7d2e905"]?.state,
        by["R-b7d2e905"]?.page,
        by["R-b7d2e905"]?.citeKey,
        by["R-b7d2e905"]?.quote,
      ],
      ["page", 7, key, "b = -0.092 at R = 0.1"],
    );
    assert.match(by["R-b7d2e905"]?.source ?? "", /Lovelace/);
    assert.deepEqual(
      [by["R-9e51c0d7"]?.state, by["R-9e51c0d7"]?.page, by["R-9e51c0d7"]?.citeKey],
      ["no_page", undefined, key],
    );
    assert.deepEqual(
      [by["R-5d3b8e24"]?.state, by["R-5d3b8e24"]?.reason, by["R-5d3b8e24"]?.source],
      [
        "no_key",
        "a passage of a project file has no citation key: its words can go in as a note",
        "data/batch-notes.txt",
      ],
    );
    assert.deepEqual(
      [by["R-7a7a7a7a"]?.state, by["R-7a7a7a7a"]?.reason],
      ["no_key", "the source of the passage is not in the project's libraries"],
    );
  }));

test("tables: one read from a figure says so and cites its source, or names it when no library has it", () =>
  withHarness(async (h) => {
    const key = await keyOf(h, "thesis:S-0001");
    const known = (at: [number, number], value: string) => ({ at, value });
    const chart = (ref: string) => ({
      version: 1,
      kind: "points",
      source: { name: "Figure 5", work: "Wang & Li 2022", ref },
      picture: { path: "figures/sn.png", width: 900, height: 600 },
      x: {
        label: "Cycles",
        scale: "log10",
        known: [known([100, 500], "10^3"), known([800, 500], "10^7")],
      },
      y: {
        label: "Stress",
        scale: "linear",
        known: [known([100, 500], "100"), known([100, 50], "500")],
      },
      series: [{ name: "T1", axis: "y", points: [{ at: [450, 275], made: "hand" }] }],
    });
    const ids: string[] = [];
    for (const ref of ["thesis:S-0001", "nowhere:S-9999"]) {
      const { path } = await h.call("charts.create", { chart: chart(ref), name: "sn" });
      ids.push((await h.call("charts.keep", { path, title: "Stress against Cycles" })).reference);
    }
    const by = Object.fromEntries((await rows(h, "table")).tables.map((t) => [t.id, t]));
    const [cited, named] = ids.map((id) => by[id]);
    assert.deepEqual(cited?.estimate, {
      chart: "data/charts/sn.chart.json",
      from: "Figure 5, Wang & Li 2022",
      credit: `read from Figure 5 of~\\cite{${key}}`,
    });
    assert.equal(cited?.insertable, true);
    assert.equal(named?.estimate?.credit, "read from Figure 5 of Wang \\& Li 2022");
  }));

test("no references: every type answers an empty list", () =>
  withHarness(async (h) => {
    mkdirSync(layoutPath(h.fixture.projectDir, "notes"), { recursive: true });
    assert.deepEqual((await rows(h, "figure")).figures, []);
    assert.deepEqual((await rows(h, "table")).tables, []);
    assert.deepEqual((await rows(h, "value")).values, []);
    assert.deepEqual((await rows(h, "passage")).passages, []);
  }));

test("the values to insert are those of the study: links, checks, problems and hashes of files are not offered", () =>
  withHarness(async (h) => {
    const { path } = await h.call("library.libraries", {});
    const root = path.find((one) => one.root !== undefined)?.root;
    assert.ok(root, "a library with a root");
    const other = (kind: string, id: string) => ({
      kind,
      id,
      dir: `${kind}s`,
      fields: { statement: "What is said", relation: "supports" },
    });
    await admit(root, [
      run("R-0001", { mean: 4.25, input: `sha256:${"a".repeat(64)}` }),
      other("evidence-link", "E-0001"),
      other("check", "K-0001"),
      other("problem", "OP-0001"),
      other("problem-link", "OL-0001"),
    ]);
    const { values } = await rows(h, "value");
    assert.deepEqual(
      values.map(({ entity, field }) => `${entity}/${field}`),
      ["R-0001/result.mean"],
    );
  }));

test("definitions: the build's scan says a kq macro is used and whether the definitions are input, through the files it inputs", () =>
  withHarness(async (h) => {
    const main = h.fixture.manuscript;
    const folder = join(h.fixture.projectDir, "manuscript");
    writeFileSync(join(folder, "part.tex"), "\\kqvalue{C-1/x} and \\kqfigure{R-11111111}\n");
    writeFileSync(
      join(folder, "main.tex"),
      "\\documentclass{article}\n\\begin{document}\n\\input{part}\n\\end{document}\n",
    );
    assert.deepEqual(await h.call("manuscript.definitions", { path: main }), {
      uses: ["kqvalue", "kqfigure"],
      inputs: false,
      own: false,
    });
    writeFileSync(
      join(folder, "main.tex"),
      "\\documentclass{article}\n\\input{kq-generated/references}\n\\begin{document}\n\\input{part}\n\\end{document}\n",
    );
    assert.deepEqual(await h.call("manuscript.definitions", { path: main }), {
      uses: ["kqvalue", "kqfigure"],
      inputs: true,
      own: true,
    });
    writeFileSync(
      join(folder, "main.tex"),
      "\\documentclass{article}\n\\begin{document}\nNothing.\n\\end{document}\n",
    );
    assert.deepEqual(await h.call("manuscript.definitions", { path: main }), {
      uses: [],
      inputs: false,
      own: false,
    });
  }));

test("the picker's reason for a figure is the reason the build prints for it", { skip }, () =>
  withTools(async (h) => {
    const changed = keepFigure(h, { id: "R-33333333", file: "drift.png" });
    writeFileSync(changed.path, png(9, 40));
    const said = (await rows(h, "figure")).figures[0]?.reason;
    writeFileSync(join(dir(h), "main.tex"), PAPER("\\kqfigure{R-33333333}"));
    const result = await build(h);
    assert.ok(result.status === "built" || result.status === "failed", JSON.stringify(result));
    assert.equal(result.unresolvedReferences?.[0]?.reason, said);
  }),
);

test("a figure that nobody gave a name to is said to have none, for its caption to be written", () =>
  withHarness(async (h) => {
    keepFigure(h, { id: "R-11111111", title: "Lives by batch" });
    keepFigure(h, { id: "R-22222222", file: "b.png", title: "life-cell-2-output-1" });
    keepFigure(h, { id: "R-33333333", file: "c.png", title: "life-cell-2-output-1-3" });
    keepFigure(h, { id: "R-44444444", file: "d.png", title: "Output of cell 2" });
    keepTable(h, { id: "R-55555555", title: "fit-cell-4-output-1", csv: "a,b\n1,2\n" });
    assert.deepEqual(
      Object.fromEntries(
        (await rows(h, "figure")).figures.map(({ id, unnamed }) => [id, unnamed ?? false]),
      ),
      {
        "R-11111111": false,
        "R-22222222": true,
        "R-33333333": true,
        "R-44444444": false,
      },
    );
    assert.deepEqual(
      (await rows(h, "table")).tables.map(({ unnamed }) => unnamed),
      [true],
    );
  }));
