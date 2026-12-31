import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { admitImport } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog, loadCatalogState, loadLibraryState } from "./catalog.js";
import { sourceViews } from "./source-query.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "catalog-cache-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const admit = async (importId: string, bib: string) => {
  const ingested = ingestBibtex(bib);
  const result = await admitImport({
    root,
    importId,
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: { id: "agent-1" },
    ts: "2026-10-27T00:00:00.000Z",
  });
  assert.equal(result.accepted, true, JSON.stringify(result.problems));
};

describe("one read per library until it changes on disk (ADR-0027)", () => {
  it("an unchanged library is read once; the catalog and the views are shared", async () => {
    await admit(
      "I-0001",
      "@article{a, title={Wake}, author={Wei, Li}, year={2024}, doi={10.1000/a}}",
    );
    const first = loadCatalogState(root);
    assert.equal(loadCatalogState(root), first);
    const catalog = LibraryCatalog.open(root);
    assert.equal(LibraryCatalog.open(root), catalog);
    assert.equal(sourceViews(catalog, "lib"), sourceViews(LibraryCatalog.open(root), "lib"));
  });

  it("a write is seen by the next read, by every path", async () => {
    await admit(
      "I-0001",
      "@article{a, title={Wake}, author={Wei, Li}, year={2024}, doi={10.1000/a}}",
    );
    const before = LibraryCatalog.open(root);
    assert.equal(sourceViews(before, "lib").length, 1);
    await admit(
      "I-0002",
      "@article{b, title={Floating}, author={Wei, Li}, year={2023}, doi={10.1000/b}}",
    );
    const after = LibraryCatalog.open(root);
    assert.notEqual(after, before);
    assert.equal(after.state.sources.length, 2);
    assert.deepEqual(
      sourceViews(after, "lib")
        .map((v) => v.title)
        .sort(),
      ["Floating", "Wake"],
    );
    assert.equal(
      sourceViews(before, "lib").length,
      1,
      "an earlier snapshot is not changed under its holder",
    );
  });

  it("a removed record is seen too", async () => {
    await admit(
      "I-0001",
      "@article{a, title={Wake}, author={Wei, Li}, year={2024}, doi={10.1000/a}}\n@article{b, title={Floating}, author={Wei, Li}, year={2023}, doi={10.1000/b}}",
    );
    assert.equal(loadCatalogState(root).state.sources.length, 2);
    const dir = join(root, "library", "sources");
    rmSync(join(dir, readdirSync(dir)[0] as string));
    // Another program's change is seen when the watcher's event arrives: a few milliseconds later, or more in a busy computer.
    const until = Date.now() + 10_000;
    while (loadCatalogState(root).state.sources.length !== 1 && Date.now() < until)
      await new Promise((done) => setTimeout(done, 50));
    assert.equal(loadCatalogState(root).state.sources.length, 1);
  });

  it("a library that does not exist yet is read as empty, and seen once it does", async () => {
    assert.equal(loadCatalogState(root).state.sources.length, 0);
    await admit(
      "I-0001",
      "@article{a, title={Wake}, author={Wei, Li}, year={2024}, doi={10.1000/a}}",
    );
    assert.equal(loadCatalogState(root).state.sources.length, 1);
  });
});

describe("one change is one file read (a large library)", () => {
  it("keeps the records of the files that did not move, and reads the one that did", async () => {
    await admit(
      "I-0001",
      "@article{a, title={Wake}, author={Wei, Li}, year={2024}, doi={10.1000/a}}\n@article{b, title={Floating}, author={Wei, Li}, year={2023}, doi={10.1000/b}}",
    );
    const before = loadCatalogState(root).state;
    const folder = join(root, "library", "imports");
    const file = join(folder, readdirSync(folder)[0] as string);
    const until = Date.now() + 5000;
    // Another program writes. On macOS a folder begins to be watched a moment after it is asked for: it writes until it is seen.
    do {
      writeFileSync(file, `${readFileSync(file, "utf8")}\n`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (loadCatalogState(root).state === before && Date.now() < until);
    const after = loadCatalogState(root).state;
    assert.notEqual(after, before);
    assert.notEqual(after.imports[0], before.imports[0]);
    assert.deepEqual(after.imports, before.imports);
    assert.equal(after.authors[0], before.authors[0]);
  });
});
