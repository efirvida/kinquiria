/** A file of the project in a manuscript: a copy of it as it was, the words that credit a table of a paper, and what is refused. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { contentHash } from "@kinquiria/core/content-hash";
import { serializeTable } from "@kinquiria/formats";
import { createCameFrom } from "./came-from.js";
import { MANUSCRIPT } from "./fixture.js";
import { createManuscriptService } from "./manuscript.js";
import { ownResult } from "./own-results.js";
import { errorOf, type Harness, withHarness } from "./test-support.js";

const put = (h: Harness, path: string, text: string | Buffer) => {
  mkdirSync(join(h.fixture.projectDir, path, ".."), { recursive: true });
  writeFileSync(join(h.fixture.projectDir, path), text);
};
const tables = async (h: Harness) => {
  const result = await h.call("manuscript.references", { type: "table" });
  assert.ok(result.type === "table");
  return result.tables;
};
const keep = (h: Harness, path: string) => h.call("manuscript.file.keep", { path });
const refused = async (h: Harness, path: string) =>
  errorOf(await h.raw("manuscript.file.keep", { path })).message;

test("the text names a copy of the file as it was; the same bytes are the same copy, and others are a newer one", () => {
  let clock = Date.parse("2026-12-27T10:00:00Z");
  return withHarness(
    async (h) => {
      put(h, "data/life-by-batch.csv", "batch,life\nB1,10\n");
      const first = await keep(h, "data/life-by-batch.csv");
      assert.equal(first.type, "table");
      assert.deepEqual(await keep(h, "data/life-by-batch.csv"), first);
      const [row] = await tables(h);
      assert.deepEqual(
        [row?.id, row?.title, row?.file, row?.insertable, row?.printed],
        [first.reference, "Life by batch", "data/life-by-batch.csv", true, undefined],
      );
      put(h, "data/life-by-batch.csv", "batch,life\nB1,11\n");
      clock += 60_000;
      const second = await keep(h, "data/life-by-batch.csv");
      assert.notEqual(second.reference, first.reference);
      const before = (await tables(h)).find(({ id }) => id === first.reference);
      assert.deepEqual([before?.state, before?.newer?.id], ["kept", second.reference]);
      // What is kept is in the project already.
      assert.deepEqual(await keep(h, row?.artifact ?? ""), first);
    },
    { now: () => new Date(clock) },
  );
});

test("a result that was copied from another computer says so, while it is what was copied", () =>
  withHarness(async (h) => {
    const text = "time,thrust\n1,2184\n";
    put(h, "data/joint/forces.csv", text);
    const at = "2026-12-29T10:00:00.000Z";
    createCameFrom({ projectDir: h.fixture.projectDir }).record({
      "data/joint/forces.csv": {
        computer: "campus",
        folder: "/home/a/joint",
        path: "/home/a/joint/forces.csv",
        written: at,
        at,
        revision: contentHash(text),
        number: "11",
      },
    });
    const from = async () =>
      ownResult(h.fixture.projectDir, (await keep(h, "data/joint/forces.csv")).reference)?.from;
    assert.equal(await from(), "forces.csv, campus, 11");
    put(h, "data/joint/forces.csv", "time,thrust\n1,1\n");
    assert.equal(await from(), "forces.csv");
  }));

test("a table with other separators is kept with commas, and one a page does not take is refused in words", () =>
  withHarness(async (h) => {
    put(h, "a.csv", "batch;life\nB1;1,5\n");
    await keep(h, "a.csv");
    const [row] = await tables(h);
    assert.deepEqual([row?.rows, row?.columns], [1, 2]);
    put(h, "long.csv", `n\n${"1\n".repeat(41)}`);
    put(h, "wide.csv", `${"n,".repeat(12)}n\n${"1,".repeat(12)}1\n`);
    put(h, "empty.csv", "n\n");
    put(h, "notes.txt", "words");
    assert.match(await refused(h, "long.csv"), /41 rows, and 40/);
    assert.match(await refused(h, "wide.csv"), /13 columns, and 12/);
    assert.match(await refused(h, "empty.csv"), /no rows yet/);
    assert.match(await refused(h, "notes.txt"), /only a CSV/);
    assert.equal((await tables(h)).length, 1);
  }));

test("a table read from a paper has its caption, and says whose numbers they are, also one of them alone", () =>
  withHarness(async (h) => {
    put(h, "data/tables/t2.csv", "batch,life\nB1,10\n");
    put(
      h,
      "data/tables/t2.table.json",
      serializeTable({
        version: 1,
        source: { name: "Table 2", work: "Wang & Li 2022" },
        caption: "Life of the joints",
        headRows: 1,
        printed: [
          ["batch", "life"],
          ["B1", "10"],
        ],
        changed: [],
      }),
    );
    const { reference } = await keep(h, "data/tables/t2.csv");
    const [row] = await tables(h);
    const credit = "read from Table 2 of Wang \\& Li 2022";
    assert.equal(row?.title, "Life of the joints");
    assert.equal(row?.estimate, undefined);
    assert.deepEqual(row?.printed, { from: "Table 2, Wang & Li 2022", credit });
    const look = await h.call("manuscript.value.look", { result: reference, row: 0, column: 1 });
    assert.deepEqual([look.value, look.credit, look.estimate], ["10", credit, undefined]);
  }));

test("a picture is a figure, and its note in the list says how a manuscript has it", () =>
  withHarness(async (h) => {
    put(h, "figures/s-n curve.svg", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"/>');
    const { type, reference } = await keep(h, "figures/s-n curve.svg");
    assert.equal(type, "figure");
    const { notes } = await h.call("notes.list", {});
    assert.deepEqual(notes.find(({ title }) => title === "S n curve")?.insert, {
      kind: "figure",
      id: reference,
    });
  }));

test("the agent begins slides from the manuscript, with a free path for them", () =>
  withHarness(async (h) => {
    const port = createManuscriptService({
      projectDir: h.fixture.projectDir,
      now: () => new Date("2026-12-27T10:00:00Z"),
      changed: () => {},
      talk: (params) => h.call("manuscript.talk", params),
    }).portFor(() => []);
    const { rows } = await port.have({ type: "slides" });
    assert.match(rows[0]?.id ?? "", /-slides\.tex$/);
    assert.match(rows[0]?.text ?? "", /\{beamer\}[\s\S]*\\begin\{frame\}/);
  }));

test("the agent gets the exact text that puts a file in, and the line the manuscript lacks for it", () =>
  withHarness(async (h) => {
    const { projectDir } = h.fixture;
    put(h, "data/life.csv", "batch,life\nB1,10\n");
    const port = createManuscriptService({
      projectDir,
      now: () => new Date("2026-12-27T10:00:00Z"),
      changed: () => {},
    }).portFor(() => []);
    const { rows, definitions } = await port.have({ file: "data/life.csv" });
    assert.equal(rows.length, 1);
    assert.match(rows[0]?.text ?? "", /^\\begin\{table\}[\s\S]*\\kqtable\{R-[0-9a-f]{8}\}/);
    assert.equal(rows[0]?.from, "data/life.csv");
    assert.deepEqual(definitions, {
      path: MANUSCRIPT,
      line: "\\input{kq-generated/references}",
    });
    // The same one is in the list, by its name, and the note of it says who made it.
    assert.deepEqual((await port.have({ type: "table", query: "LIFE" })).rows, rows);
    assert.deepEqual((await port.have({ type: "table", query: "none" })).rows, []);
    const { notes } = await h.call("notes.list", {});
    assert.equal(notes.find(({ insert }) => insert?.id === rows[0]?.id)?.by, "agent");
  }));

test("the agent gets the key each source is cited by, and a citation of a key that nothing has is refused", () =>
  withHarness(async (h) => {
    const { projectDir } = h.fixture;
    const { rows: held } = await h.call("library.sources", {});
    const [one, two] = held;
    assert.ok(one && two);
    const port = createManuscriptService({
      projectDir,
      now: () => new Date("2026-12-27T10:00:00Z"),
      changed: () => {},
      sources: () => held,
      citable: () => ({
        keys: Object.fromEntries(
          held.map((row) => [row.qualifiedRef, { key: row.citeKey, aliases: [] }]),
        ),
        where: new Map(
          held.map((row) => [row.qualifiedRef, { libraryRoot: "", sourceId: row.sourceId }]),
        ),
      }),
    }).portFor(() => ["add a citation of both works here"]);
    const asked = [one.qualifiedRef, two.qualifiedRef];
    const { rows } = await port.have({ type: "source", sources: asked });
    assert.deepEqual(
      rows.map(({ text }) => text).sort(),
      [`\\cite{${one.citeKey}}`, `\\cite{${two.citeKey}}`].sort(),
    );
    const line = "Joints fail by cumulative damage";
    const suggest = (keys: string) =>
      port.suggest({
        path: MANUSCRIPT,
        quote: line,
        prefix: "",
        suffix: "",
        replacement: `Joints~\\cite{${keys}} fail by cumulative damage`,
        why: "It rests on both.",
        asked: "add a citation of both works here",
      });
    await assert.rejects(
      suggest(`${one.citeKey},nobody1999`),
      /citation key nobody1999: take the key/,
    );
    assert.equal((await suggest(`${one.citeKey},${two.citeKey}`)).blocked, false);
  }));
