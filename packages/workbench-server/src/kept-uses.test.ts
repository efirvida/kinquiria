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

test("what uses a file: the texts that name it from where they are, what was kept from it, and the claims on that", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-uses-"));
  try {
    const put = (path: string, text: string) => {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    const claims: { id: string; claims: string[] }[] = [];
    const service = createKeptUses({
      projectDir: dir,
      notes: () => listNotes(dir),
      claims: async () => claims,
      deleted: () => undefined,
    });
    const names = async (path: string) =>
      (await service.usesOfFile({ path })).uses.map(({ kind, name }) => `${kind} ${name}`);
    put("data/coupons.csv", "a\n1\n");
    // Other files that are called the same, or whose name only begins or ends like it.
    put(
      "no.py",
      'read("old/data/coupons.csv"); read("data/coupons.csv.bak"); read("mydata/coupons.csv")',
    );
    put("analysis/no.py", 'read("../coupons.csv")');
    assert.deepEqual(await names("data/coupons.csv"), []);

    put("root.py", 'read("data/coupons.csv")');
    put("analysis/fit.ipynb", '{"source": ["read(\\"../data/coupons.csv\\")"]}');
    put("data/clean.R", 'read.csv("coupons.csv")');
    const record = await keepFile(dir, {
      kept: { extension: "png", mime: "image/png", kind: "figure", bytes: Buffer.from("x") },
      name: "Cycles by batch",
      source: { notebook: "analysis/fit.ipynb", cellIndex: 2, output: 0 },
      now: new Date(Date.UTC(2026, 0, 1)),
      data: [{ path: "data/coupons.csv" }],
    });
    claims.push({ id: keptId(record), claims: ["C-004"] });
    assert.deepEqual((await names("data/coupons.csv")).sort(), [
      "claim C-004",
      "file data/clean.R",
      "file root.py",
      "kept_figure cycles-by-batch",
      "notebook analysis/fit.ipynb",
    ]);

    // A manuscript names its parts from its own folder, and without their ending.
    put("paper/main.tex", "\\input{sections/results}\\bibliography{a,refs}");
    put("paper/sections/results.tex", "\\includegraphics{figures/setup}");
    put("paper/refs.bib", "");
    put("paper/figures/setup.pdf", "");
    assert.deepEqual(await names("paper/sections/results.tex"), ["manuscript paper/main.tex"]);
    assert.deepEqual(await names("paper/refs.bib"), ["manuscript paper/main.tex"]);
    assert.deepEqual(await names("paper/figures/setup.pdf"), [
      "manuscript paper/sections/results.tex",
    ]);
    // Where a manuscript looks for its figures holds for its chapters too.
    put("book/main.tex", "\\graphicspath{{img/}{plots/}}\\input{one}");
    put("book/one.tex", "\\includegraphics{rig}");
    put("book/plots/rig.pdf", "");
    assert.deepEqual(await names("book/plots/rig.pdf"), ["manuscript book/one.tex"]);
    await assert.rejects(service.usesOfFile({ path: "none.csv" }), /not found/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
