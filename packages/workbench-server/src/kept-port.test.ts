import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createKeptPort } from "./kept-port.js";
import { keepFile } from "./notebook-notes.js";

const source = { notebook: "analysis/fit.ipynb", cellIndex: 2, output: 0 };
const table = (text: string) => ({
  extension: "csv",
  mime: "text/csv",
  kind: "table" as const,
  bytes: Buffer.from(text),
});

test("the agent reads the kept results: which there are, the newer one, and a table with its cells", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-kept-"));
  try {
    const port = createKeptPort(dir);
    assert.deepEqual(await port.list(), []);
    const keep = (text: string, day: number) =>
      keepFile(dir, { kept: table(text), source, now: new Date(Date.UTC(2026, 0, day)) });
    const first = await keep('class,b\n"Aves, all",0.65\n', 1);
    await keep("class,b\nAves,0.66\n", 2);
    const [older, newer] = await port.list();
    assert.equal(older?.madeBy, "analysis/fit.ipynb, cell 3");
    assert.equal(older?.newer?.id, newer?.id);
    assert.equal(newer?.newer, undefined);
    const read = await port.read(older?.id as string);
    assert.deepEqual(
      [read.csv, read.rows, read.rowsShown],
      ['class,b\n"Aves, all",0.65', 1, undefined],
    );

    // A long table is cut, and says so.
    await keep(`n\n${Array.from({ length: 900 }, (_, n) => n).join("\n")}\n`, 3);
    const long = await port.read((await port.list()).at(-1)?.id as string);
    assert.deepEqual([long.rows, long.rowsShown], [900, 200]);

    // What is not what was kept is not read as if it were.
    writeFileSync(layoutPath(dir, "keptOutputs", first.file), "class,b\nAves,9\n");
    const changed = await port.read(older?.id as string);
    assert.match(changed.problem ?? "", /changed since it was kept/);
    assert.equal(changed.csv, undefined);
    await assert.rejects(port.read("R-00000000"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
