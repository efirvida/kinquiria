import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  admitImport,
  bindConcept,
  findKeywordLabels,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
} from "./index.js";

const TS = "2026-10-24T12:00:00.000Z";
const ACTOR = { id: "agent:harness" };
let root: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "concepts-"));
  const ingested = ingestBibtex(
    "@article{a,\n title = {A},\n doi = {10.1000/a},\n author = {X, A.},\n year = 2015,\n keywords = {FEM; mesh}\n}\n@article{b,\n title = {B},\n doi = {10.1000/b},\n author = {Y, B.},\n year = 2016,\n keywords = {finite element method}\n}\n",
  );
  const out = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: ACTOR,
    ts: TS,
  });
  assert.equal(out.accepted, true, JSON.stringify(out.problems));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const labels = () => loadCatalogState(root).state.keywordLabels;
const idOf = (text: string) => labels().find((l) => l.label === text)?.id as string;
const bind = (extra: Record<string, unknown> = {}) =>
  bindConcept({
    root,
    preferredLabel: "finite element method",
    labelIds: [idOf("FEM"), idOf("finite element method")],
    approvedBy: "human:confirmed-in-session",
    actor: ACTOR,
    ts: TS,
    ...extra,
  } as never);

describe("bindConcept", () => {
  it("records an explicit, attributed concept that joins labels no normal form would", async () => {
    const outcome = await bind();
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    const { concepts } = loadCatalogState(root).state;
    assert.equal(concepts.length, 1);
    assert.deepEqual(
      concepts[0]?.equivalences.map((e) => [e.labelId, e.kind, e.approvedBy]),
      [
        [idOf("FEM"), "explicit", "human:confirmed-in-session"],
        [idOf("finite element method"), "explicit", "human:confirmed-in-session"],
      ],
    );
    const found = findKeywordLabels(labels(), "FEM", { expansion: "concepts", concepts });
    assert.deepEqual(found.labelIds, [idOf("FEM"), idOf("finite element method")].sort());
  });

  it("is idempotent: the same binding twice is one concept", async () => {
    await bind();
    const again = await bind();
    assert.equal(again.accepted, true);
    assert.equal(loadCatalogState(root).state.concepts.length, 1);
  });

  it("refuses an unknown label, an unattributed approval, and fewer than two labels", async () => {
    assert.match(
      (await bind({ labelIds: [idOf("FEM"), "K-9999"] })).problems.join(" "),
      /K-9999 does not exist/,
    );
    assert.match((await bind({ approvedBy: "  " })).problems.join(" "), /approvedBy/);
    assert.match(
      (await bind({ labelIds: [idOf("FEM")] })).problems.join(" "),
      /at least two labels/,
    );
    assert.equal(loadCatalogState(root).state.concepts.length, 0);
  });

  it("refuses to bind a label that already belongs to another concept, so concepts never silently merge", async () => {
    await bind();
    const clash = await bind({ preferredLabel: "meshing", labelIds: [idOf("FEM"), idOf("mesh")] });
    assert.equal(clash.accepted, false);
    assert.match(clash.problems.join(" "), /already bound to concept/);
    assert.equal(loadCatalogState(root).state.concepts.length, 1);
  });
});
