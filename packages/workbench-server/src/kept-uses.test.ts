import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { listNotes } from "@kinquiria/harness";
import { createKeptUses } from "./kept-uses.js";
import { keepFile, keptId } from "./notebook-notes.js";

test("a kept result is deleted only when no claim, note or file of the project names it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-uses-"));
  try {
    const claims: { id: string; claims: string[] }[] = [];
    const gone: string[] = [];
    const service = createKeptUses({
      projectDir: dir,
      notes: () => listNotes(dir),
      claims: async () => claims,
      deleted: (path) => gone.push(path),
    });
    const record = await keepFile(dir, {
      kept: { extension: "csv", mime: "text/csv", kind: "table", bytes: Buffer.from("b\n0.65\n") },
      name: "fit",
      source: { notebook: "fit.ipynb", cellIndex: 2, output: 0 },
      now: new Date(Date.UTC(2026, 0, 1)),
    });
    const id = keptId(record);
    const path = layoutRelative("keptOutputs", record.file);
    const names = async () => (await service.uses({ path })).uses.map(({ name }) => name);

    // A file of the same name, and an id that only begins like it, are not this result.
    writeFileSync(
      join(dir, "other.md"),
      `data/${record.file} and ${id}0 and my-artifacts/fit.csvx\n`,
    );
    assert.deepEqual(await names(), []);

    mkdirSync(join(dir, "paper", "kq-generated"), { recursive: true });
    writeFileSync(join(dir, "paper", "main.tex"), `\\kqtable{${id}}\n`);
    writeFileSync(join(dir, "paper", "kq-generated", "t.tex"), `${id}\n`);
    writeFileSync(
      join(dir, "idea.canvas"),
      JSON.stringify({ nodes: [{ type: "file", file: path }] }),
    );
    claims.push({ id, claims: ["C-004"] }, { id: "R-other", claims: ["C-009"] });
    assert.deepEqual(await names(), ["C-004", "idea.canvas", "paper/main.tex"]);
    await assert.rejects(
      service.delete({ path, revision: record.hash }),
      /Something in the project uses this result now/,
    );

    for (const file of ["paper/main.tex", "idea.canvas"]) rmSync(join(dir, file));
    claims.length = 0;
    await assert.rejects(
      service.delete({ path, revision: "sha256:0" }),
      /changed since it was read/,
    );
    assert.ok(existsSync(join(dir, path)));
    await service.delete({ path, revision: record.hash });
    assert.equal(existsSync(join(dir, path)), false);
    assert.equal(
      existsSync(layoutPath(dir, "keptOutputRecords", `${record.file}.artifact.json`)),
      false,
    );
    assert.deepEqual(gone, [path]);
    await assert.rejects(service.uses({ path: "other.md" }), /not a kept result/);
    await assert.rejects(service.uses({ path }), /not found/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
