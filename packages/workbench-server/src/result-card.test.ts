import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { layoutPath } from "@kinquiria/core";
import { keepFile } from "./notebook-notes.js";
import { listReferences } from "./reference-index.js";
import { resultCard } from "./result-card.js";

test("a card holds the kept table itself, and what changed from an older one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-card-"));
  try {
    let cell = 0;
    const keep = async (text: string, extension = "csv") => {
      const before = new Set(listReferences(dir).map(({ id }) => id));
      const { file } = await keepFile(dir, {
        kept: {
          extension,
          mime: extension === "csv" ? "text/csv" : "image/png",
          kind: extension === "csv" ? "table" : "figure",
          bytes: Buffer.from(text),
        },
        source: { notebook: "fit.ipynb", cellIndex: cell++, output: 0 },
        now: new Date(Date.UTC(2026, 0, 1 + cell)),
      });
      const id = listReferences(dir).find((one) => !before.has(one.id))?.id as string;
      return { id, file };
    };
    const older = await keep("group,b\nmammals,0.72\nbirds,0.65\n");
    const newer = await keep("group,b\nmammals,0.73\nbirds,0.65\n");
    const alone = await resultCard(dir, { id: older.id });
    assert.deepEqual([alone.type, alone.result.keptAt], ["table", "2026-01-02T00:00:00.000Z"]);
    assert.deepEqual(alone.table?.numbers, [false, true]);
    assert.equal(alone.table?.compared, undefined);

    const both = await resultCard(dir, { id: older.id, newer: newer.id });
    assert.deepEqual(both.table?.compared, { values: 2, changed: 1 });
    assert.deepEqual(both.table?.rows[0]?.cells[1], { text: "0.73", was: "0.72" });

    // pandas gives the name of the index a row of its own: it is the name of the first column.
    const indexed = await keep(",slope,n\nclass,,\nbirds,0.68,4\n");
    const named = await resultCard(dir, { id: indexed.id });
    assert.deepEqual(named.table?.header, ["class", "slope", "n"]);
    assert.deepEqual(
      named.table?.rows.map(({ cells }) => cells[0]?.text),
      ["birds"],
    );

    // Another table: the newer one is shown, and it is said that they are not compared.
    const other = await keep("group,slope\nmammals,0.73\n");
    const apart = await resultCard(dir, { id: older.id, newer: other.id });
    assert.deepEqual([apart.apart, apart.table?.header], [true, ["group", "slope"]]);

    // Of two long tables, only the rows with a change.
    const long = (last: number) =>
      `n,x\n${Array.from({ length: 300 }, (_, n) => `${n},${n === 299 ? last : n}`).join("\n")}\n`;
    const [a, b] = [await keep(long(299)), await keep(long(7))];
    const cut = await resultCard(dir, { id: a.id, newer: b.id });
    assert.deepEqual([cut.table?.total, cut.table?.rows.length], [300, 1]);
    assert.equal((await resultCard(dir, { id: a.id })).table?.rows.length, 200);

    const figure = await keep("not really a picture", "png");
    assert.deepEqual((await resultCard(dir, { id: figure.id })).type, "figure");
    await assert.rejects(resultCard(dir, { id: older.id, newer: figure.id }), /Only two tables/);
    writeFileSync(layoutPath(dir, "keptOutputs", older.file), "group,b\nmammals,9\n");
    const changed = await resultCard(dir, { id: older.id });
    assert.deepEqual([changed.problem, changed.table], ["changed", undefined]);
    await assert.rejects(resultCard(dir, { id: "R-00000000" }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
