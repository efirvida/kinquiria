import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  admitImport,
  copyIntoLibrary,
  createLibrary,
  ingestCslJson,
  inspectLibrary,
  type LibraryLocation,
  loadCatalogState,
  loadLibraryState,
} from "./index.js";

const ts = "2026-10-31T00:00:00Z";
const actor = { id: "person:ada" };

function makeLibrary(id: string): LibraryLocation {
  const root = mkdtempSync(join(tmpdir(), `copy-${id}-`));
  createLibrary({ root, id, name: id, ts });
  return inspectLibrary({ id, root });
}

async function admit(location: LibraryLocation, items: readonly object[], importId: string) {
  const ingested = ingestCslJson(JSON.stringify(items), { inputName: "fixture" });
  const outcome = await admitImport({
    root: location.root as string,
    importId,
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    inputName: "fixture",
    entries: ingested.entries,
    state: loadLibraryState(location.root as string),
    policy: { admitWithoutIdentifier: true },
    actor,
    ts,
  });
  assert.ok(outcome.accepted, outcome.problems.join("; "));
  return outcome;
}

/** Every file of a library with its bytes, so "unchanged" is a before/after comparison. */
function snapshot(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const relative = join(dir, entry.name);
      if (entry.isDirectory()) walk(relative);
      else files[relative] = readFileSync(join(root, relative), "utf8");
    }
  };
  walk("library");
  return files;
}

const article = {
  type: "article-journal",
  title: "Cohesive zones in fracture",
  author: [{ literal: "Ada Lovelace" }, { literal: "Alan Turing" }],
  issued: { "date-parts": [[2019]] },
  DOI: "10.1234/czm",
  "container-title": "Journal of Fracture",
  keyword: ["fracture", "cohesive zone"],
};

async function twoLibraries() {
  const thesis = makeLibrary("thesis");
  const shared = makeLibrary("shared");
  await admit(thesis, [article], "I-0001");
  return { thesis, shared };
}

test("copy creates a NEW source in the target with provenance 'copied from <library>:<source>'", async () => {
  const { thesis, shared } = await twoLibraries();
  const outcome = await copyIntoLibrary({
    from: thesis,
    to: shared,
    sourceId: "S-0001",
    actor,
    ts,
  });
  assert.equal(outcome.accepted, true, outcome.problems.join("; "));
  assert.equal(outcome.action, "copied");
  assert.equal(outcome.provenance, "copied from thesis:S-0001");
  const target = loadCatalogState(shared.root as string).state;
  assert.equal(target.sources.length, 1);
  const copy = target.sources[0];
  assert.equal(copy?.id, outcome.targetSourceId);
  assert.equal(copy?.title, article.title);
  assert.deepEqual(
    target.authors.map((author) => author.displayName),
    ["Ada Lovelace", "Alan Turing"],
  );
  assert.equal(target.keywordLabels.length, 2);
  const record = target.imports.find((item) => item.id === copy?.provenance.importId);
  assert.equal(record?.inputName, "copied from thesis:S-0001");
  assert.ok(record?.entryRecords?.[0]?.rawText.includes("copied from thesis:S-0001"));
});

test("copy is never a link: the target source owns its own records, and the original is untouched", async () => {
  const { thesis, shared } = await twoLibraries();
  const before = snapshot(thesis.root as string);
  const targetBefore = snapshot(shared.root as string);
  const outcome = await copyIntoLibrary({
    from: thesis,
    to: shared,
    sourceId: "S-0001",
    actor,
    ts,
  });
  assert.equal(outcome.action, "copied");
  // The original library is byte-identical: same id, same records, nothing added.
  assert.deepEqual(snapshot(thesis.root as string), before);
  // The target only gained files; none of the target's earlier files changed.
  const after = snapshot(shared.root as string);
  for (const [path, bytes] of Object.entries(targetBefore)) assert.equal(after[path], bytes);
  assert.ok(Object.keys(after).length > Object.keys(targetBefore).length);
  // A new source: its own id and its own version, not a pointer at thesis:S-0001.
  const target = loadCatalogState(shared.root as string).state;
  const copy = target.sources[0];
  assert.ok(copy);
  assert.equal(target.versions.filter((version) => version.sourceId === copy.id).length, 1);
  assert.equal(target.identityEvents.length, 0, "no merge or link record exists");
  assert.equal(loadCatalogState(thesis.root as string).state.sources.length, 1);
});

test("copy refuses a read-only target, a missing target, the same library and a missing source, creating nothing", async () => {
  const { thesis, shared } = await twoLibraries();
  const sharedBefore = snapshot(shared.root as string);
  const thesisBefore = snapshot(thesis.root as string);
  const attempts: Array<[string, Parameters<typeof copyIntoLibrary>[0], RegExp]> = [
    [
      "read-only",
      {
        from: thesis,
        to: { ...shared, policy: { read_only: true } },
        sourceId: "S-0001",
        actor,
        ts,
      },
      /read-only/,
    ],
    [
      "missing",
      { from: thesis, to: { id: "gone", status: "missing" }, sourceId: "S-0001", actor, ts },
      /missing/,
    ],
    ["same library", { from: thesis, to: thesis, sourceId: "S-0001", actor, ts }, /same library/],
    [
      "no such source",
      { from: thesis, to: shared, sourceId: "S-9999", actor, ts },
      /does not exist/,
    ],
  ];
  for (const [name, input, reason] of attempts) {
    const outcome = await copyIntoLibrary(input);
    assert.equal(outcome.accepted, false, name);
    assert.match(outcome.problems.join("; "), reason, name);
    assert.equal(outcome.targetSourceId, undefined, name);
  }
  assert.deepEqual(snapshot(shared.root as string), sharedBefore);
  assert.deepEqual(snapshot(thesis.root as string), thesisBefore);
});

test("copying the same source twice is decided by the target's identity rules (same DOI: reused, no second source)", async () => {
  const { thesis, shared } = await twoLibraries();
  const first = await copyIntoLibrary({ from: thesis, to: shared, sourceId: "S-0001", actor, ts });
  const second = await copyIntoLibrary({ from: thesis, to: shared, sourceId: "S-0001", actor, ts });
  assert.equal(first.action, "copied");
  assert.equal(second.accepted, true);
  assert.equal(second.action, "reused");
  assert.equal(second.targetSourceId, first.targetSourceId);
  assert.equal(loadCatalogState(shared.root as string).state.sources.length, 1);
});

test("copying a source with no identifier twice does not create a second source either (left pending by the identity rules)", async () => {
  const thesis = makeLibrary("thesis");
  const shared = makeLibrary("shared");
  await admit(
    thesis,
    [{ type: "document", title: "Unnumbered notes", author: [{ literal: "Ada Lovelace" }] }],
    "I-0001",
  );
  const first = await copyIntoLibrary({ from: thesis, to: shared, sourceId: "S-0001", actor, ts });
  const second = await copyIntoLibrary({ from: thesis, to: shared, sourceId: "S-0001", actor, ts });
  assert.equal(first.action, "copied");
  assert.equal(second.action, "pending");
  assert.equal(loadCatalogState(shared.root as string).state.sources.length, 1);
});

test("copy leaves the original's source id and records readable after the copy (id, title, DOI unchanged)", async () => {
  const { thesis, shared } = await twoLibraries();
  await copyIntoLibrary({ from: thesis, to: shared, sourceId: "S-0001", actor, ts });
  const original = loadCatalogState(thesis.root as string).state.sources[0];
  assert.equal(original?.id, "S-0001");
  assert.equal(original?.title, article.title);
  assert.equal(original?.externalIds[0]?.value, "10.1234/czm");
});
