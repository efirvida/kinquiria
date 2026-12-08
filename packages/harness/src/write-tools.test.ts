import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { CheckRecord } from "@kinquiria/core";
import {
  CANONICALIZATION_VERSION,
  DraftClaims,
  type EvidenceLinkRecord,
  FileLedger,
  revisionHash,
  sha256Hex,
} from "@kinquiria/ledger";
import { admitImport, ingestBibtex, loadCatalogState, loadLibraryState } from "@kinquiria/library";
import {
  bindKeywordConcept,
  importRun,
  LIBRARY_QUERIES,
  promoteDraft,
  queryLibrary,
  retractSource,
} from "./index.js";

const TS = "2026-10-24T12:00:00Z";
const claim = { id: "C-1", text: "Meshes reduce error.", questionIds: [] };
const evidence: EvidenceLinkRecord = {
  id: "E-1",
  claimId: "C-1",
  relation: "supports" as const,
  target: { kind: "source", id: "S-1" },
  locator: {
    assetId: "sha256:paper",
    selectors: [
      {
        type: "FragmentSelector" as const,
        conformsTo: "http://tools.ietf.org/rfc/rfc3778" as const,
        value: "page=1",
      },
      { type: "TextQuoteSelector" as const, exact: "meshes reduce error" },
    ],
  },
};

let workspace: string;
let ledger: FileLedger;
beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "write-tools-"));
  ledger = new FileLedger(join(workspace, "research"));
  const bytes = JSON.stringify({ kind: "source", id: "S-1", title: "A paper" });
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: "seed",
      phase: "commit",
      ts: TS,
      author: { id: "fixture" },
      canonicalization: CANONICALIZATION_VERSION,
      baseRevisions: [],
      eventId: "seed",
      changes: [
        {
          path: "sources/S-1.json",
          operation: "create",
          newByteHash: sha256Hex(bytes),
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id: "seed",
      ts: TS,
      type: "derivation",
      activity: { kind: "fetch", instrument: "fixture", capabilityVersion: "1" },
      used: [],
      generated: [{ kind: "source", id: "S-1" }],
      agent: { id: "fixture" },
      outcome: "success",
    },
    contents: { "sources/S-1.json": bytes },
  });
  assert.equal(result.accepted, true);
  await ledger.reindex();
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

async function stage(withCheck = true) {
  const check = (draft: {
    subject: CheckRecord["subject"];
    target: CheckRecord["subject"];
  }): CheckRecord => ({
    id: "CHK-1",
    dimension: "locator-validity",
    subject: draft.subject,
    inputs: [draft.target],
    procedure: { id: "locator", version: "1" },
    performedBy: { id: "tool", exposure: "mechanical" },
    outcome: "pass",
    reason: "the quote was found inside the addressed region",
    limitations: [],
  });
  await new DraftClaims(ledger).stage(claim, evidence, withCheck ? check : undefined);
}

const person = (answer: boolean) => {
  const asked: { title: string; message: string }[] = [];
  return {
    asked,
    ui: {
      hasUI: true,
      confirm: async (title: string, message: string) => {
        asked.push({ title, message });
        return answer;
      },
    },
  };
};
const nobody = { hasUI: false, confirm: async () => false };
const base = () => ({ workspace, ledgerRoot: "research" });

describe("promoteDraft", () => {
  it("asks a person, showing the claim, the source and the check, then promotes with the draft's own mechanical check", async () => {
    await stage();
    const { asked, ui } = person(true);
    const result = await promoteDraft(
      { ...base(), draftId: "C-1" },
      { ui, now: () => new Date(TS) },
    );
    assert.equal(result.status, "promoted");
    assert.equal(asked.length, 1);
    assert.match(asked[0]?.message ?? "", /Meshes reduce error\./);
    assert.match(asked[0]?.message ?? "", /source\/S-1/);
    assert.match(asked[0]?.message ?? "", /locator-validity: pass/);
    assert.ok(existsSync(join(workspace, "research/claims/C-1.json")));
    const events = readFileSync(join(workspace, "research/ledger/events.jsonl"), "utf8");
    assert.match(events, /"agent:harness"/);
  });

  it("changes nothing when the person declines", async () => {
    await stage();
    const result = await promoteDraft({ ...base(), draftId: "C-1" }, { ui: person(false).ui });
    assert.equal(result.status, "declined");
    assert.equal(existsSync(join(workspace, "research/claims/C-1.json")), false);
  });

  it("refuses without a person to ask, and a draft with no passing mechanical check", async () => {
    await stage();
    await assert.rejects(
      promoteDraft({ ...base(), draftId: "C-1" }, { ui: nobody }),
      /needs a person/,
    );
    await stage(false);
    await assert.rejects(
      promoteDraft({ ...base(), draftId: "C-1" }, { ui: person(true).ui }),
      /no mechanical locator check/,
    );
    await assert.rejects(
      promoteDraft({ ...base(), draftId: "C-9" }, { ui: person(true).ui }),
      /draft not found/,
    );
  });

  it("refuses a ledger outside the workspace", async () => {
    await assert.rejects(
      promoteDraft({ workspace, ledgerRoot: "..", draftId: "C-1" }, { ui: person(true).ui }),
      /inside caller workspace/,
    );
  });
});

describe("retractSource", () => {
  it("asks a person for the reason, records the retraction, and the claim becomes stale", async () => {
    await stage();
    await promoteDraft(
      { ...base(), draftId: "C-1" },
      { ui: person(true).ui, now: () => new Date(TS) },
    );
    const { asked, ui } = person(true);
    const result = await retractSource(
      { ...base(), sourceId: "S-1", reason: "withdrawn by the publisher" },
      { ui },
    );
    assert.equal(result.status, "retracted");
    assert.match(asked[0]?.message ?? "", /withdrawn by the publisher/);
    const stale = await new FileLedger(join(workspace, "research")).stale();
    assert.deepEqual(
      stale.claims.map((c) => [c.id, c.because]),
      [["C-1", ["S-1"]]],
    );
  });

  it("changes nothing when declined, and needs a person and a reason", async () => {
    const declined = await retractSource(
      { ...base(), sourceId: "S-1", reason: "x reason" },
      { ui: person(false).ui },
    );
    assert.equal(declined.status, "declined");
    assert.deepEqual(
      (await new FileLedger(join(workspace, "research")).stale()).retractedSources,
      [],
    );
    await assert.rejects(
      retractSource({ ...base(), sourceId: "S-1", reason: "x reason" }, { ui: nobody }),
      /needs a person/,
    );
    await assert.rejects(
      retractSource({ ...base(), sourceId: "S-1", reason: "  " }, { ui: person(true).ui }),
      /reason/,
    );
  });
});

describe("importRun", () => {
  const yes = person(true).ui;
  const OPENALEX = JSON.stringify({
    results: [
      {
        id: "https://openalex.org/W1",
        display_name: "Mesh refinement",
        publication_year: 2019,
        doi: "https://doi.org/10.1/aaa",
        authorships: [{ author: { display_name: "Ada Lovelace" } }],
      },
      {
        id: "https://openalex.org/W2",
        display_name: "Adaptive FEM",
        publication_year: 2021,
        doi: "https://doi.org/10.1/bbb",
        authorships: [],
      },
    ],
  });
  const saveRun = (payloads: unknown[]) => {
    mkdirSync(join(workspace, "runs"), { recursive: true });
    writeFileSync(join(workspace, "runs/run-1.json"), JSON.stringify({ query: "mesh", payloads }));
  };

  it("admits a saved discovery run into the library with counts, and repeating it adds no sources", async () => {
    saveRun([
      { provider: "openalex", request: "https://api.openalex.org/works?x", text: OPENALEX },
    ]);
    const first = await importRun(
      { workspace, libraryRoot: "lib", runPath: "runs/run-1.json" },
      { ui: yes, now: () => new Date(TS) },
    );
    assert.equal(first.imports[0]?.accepted, true, JSON.stringify(first));
    assert.equal(loadCatalogState(join(workspace, "lib")).state.sources.length, 2);
    const second = await importRun(
      { workspace, libraryRoot: "lib", runPath: "runs/run-1.json" },
      { ui: yes, now: () => new Date(TS) },
    );
    assert.equal(second.imports[0]?.accepted, true);
    assert.equal(
      loadCatalogState(join(workspace, "lib")).state.sources.length,
      2,
      "no inflation on repeat",
    );
  });

  it("reports a payload it cannot read instead of skipping it, and imports the rest", async () => {
    saveRun([
      { provider: "openalex", request: "r1", text: "not json" },
      { provider: "openalex", request: "r2", text: OPENALEX },
    ]);
    const result = await importRun(
      { workspace, libraryRoot: "lib", runPath: "runs/run-1.json" },
      { ui: yes },
    );
    assert.equal(result.imports.length, 2);
    assert.ok(result.imports[0]?.problems.length);
    assert.equal(loadCatalogState(join(workspace, "lib")).state.sources.length, 2);
  });

  const payload = (count: number, abstract = "") => ({
    provider: "openalex",
    request: "recorded-openalex",
    text: JSON.stringify({
      results: Array.from({ length: count }, (_, i) => ({
        id: `https://openalex.org/W${i + 1}`,
        display_name: `Mesh refinement study ${i + 1}`,
        doi: `https://doi.org/10.1000/mesh-${i + 1}`,
        publication_year: 2020,
        authorships: [{ author: { display_name: `Author ${i + 1}` } }],
        abstract,
      })),
    }),
  });

  it("uses consecutive batches of at most 25, including exact and empty boundaries", async () => {
    for (const count of [0, 1, 25, 26, 50, 51]) {
      const libraryRoot = `lib-${count}`;
      const saved = payload(count);
      saveRun([saved]);
      const result = await importRun(
        { workspace, libraryRoot, runPath: "runs/run-1.json" },
        { ui: yes, now: () => new Date(TS) },
      );
      assert.deepEqual(result.imports, [
        {
          provider: saved.provider,
          request: saved.request,
          accepted: count > 0,
          entries: count,
          batches: Math.ceil(count / 25),
          problems: [],
        },
      ]);
      const catalog = loadCatalogState(join(workspace, libraryRoot)).state;
      assert.equal(catalog.sources.length, count);
      assert.deepEqual(
        catalog.imports.map((record) => record.id),
        Array.from(
          { length: Math.ceil(count / 25) },
          (_, i) => `I-${String(i + 1).padStart(4, "0")}`,
        ),
      );
      assert.deepEqual(
        catalog.imports.map((record) => record.entries),
        Array.from({ length: Math.ceil(count / 25) }, (_, batch) =>
          Math.min(25, count - batch * 25),
        ),
      );
    }
  });

  it("keeps every read-only library tool usable after importing 300 entries", async () => {
    saveRun([payload(300, "Detailed mesh refinement evidence. ".repeat(100))]);
    const request = { workspace, libraryRoot: "lib", runPath: "runs/run-1.json" };
    const result = await importRun(request, { ui: yes, now: () => new Date(TS) });
    assert.equal(result.imports[0]?.accepted, true);
    assert.equal(result.imports[0]?.entries, 300);
    const catalog = loadCatalogState(join(workspace, "lib")).state;
    assert.equal(catalog.sources.length, 300);
    for (const query of LIBRARY_QUERIES) {
      const view = await queryLibrary(query, { ...request, id: catalog.sources[0]?.id ?? "" });
      assert.deepEqual((view as { problems: string[] }).problems, [], query);
    }
    const journal = join(workspace, "lib/ledger/journal");
    const largest = Math.max(
      ...readdirSync(journal).map((name) => statSync(join(journal, name)).size),
    );
    assert.ok(largest < 1024 * 1024, `largest journal: ${largest} bytes`);
    assert.deepEqual(result.imports, [
      {
        provider: "openalex",
        request: "recorded-openalex",
        accepted: true,
        entries: 300,
        batches: 12,
        problems: [],
      },
    ]);
    const repeated = await importRun(request, { ui: yes, now: () => new Date(TS) });
    assert.equal(repeated.imports[0]?.accepted, true);
    assert.equal(loadCatalogState(join(workspace, "lib")).state.sources.length, 300);
  });

  it("asks a person, naming the entry count and the saved run, before admitting anything", async () => {
    saveRun([{ provider: "openalex", request: "r", text: OPENALEX }]);
    const asker = person(true);
    await importRun(
      { workspace, libraryRoot: "lib", runPath: "runs/run-1.json" },
      { ui: asker.ui, now: () => new Date(TS) },
    );
    assert.equal(asker.asked.length, 1);
    assert.match(asker.asked[0]?.message ?? "", /2 entries/);
    assert.match(asker.asked[0]?.message ?? "", /runs\/run-1\.json/);
    assert.equal(loadCatalogState(join(workspace, "lib")).state.sources.length, 2);
  });

  it("admits nothing when the person declines", async () => {
    saveRun([{ provider: "openalex", request: "r", text: OPENALEX }]);
    const result = await importRun(
      { workspace, libraryRoot: "lib", runPath: "runs/run-1.json" },
      { ui: person(false).ui },
    );
    assert.equal(result.status, "declined");
    assert.deepEqual(result.imports, []);
    assert.equal(loadCatalogState(join(workspace, "lib")).state.sources.length, 0);
  });

  it("refuses without a person and admits nothing", async () => {
    saveRun([{ provider: "openalex", request: "r", text: OPENALEX }]);
    await assert.rejects(
      importRun({ workspace, libraryRoot: "lib", runPath: "runs/run-1.json" }, { ui: nobody }),
      /needs a person to confirm/,
    );
    assert.equal(loadCatalogState(join(workspace, "lib")).state.sources.length, 0);
  });

  it("refuses a run file outside the workspace or that is not a run", async () => {
    await assert.rejects(
      importRun({ workspace, libraryRoot: "lib", runPath: "../x.json" }, { ui: yes }),
      /inside caller workspace/,
    );
    writeFileSync(join(workspace, "bad.json"), "{}");
    await assert.rejects(
      importRun({ workspace, libraryRoot: "lib", runPath: "bad.json" }, { ui: yes }),
      /not a saved discovery run/,
    );
  });
});

describe("bindKeywordConcept", () => {
  beforeEach(async () => {
    const ingested = ingestBibtex(
      "@article{a,\n title = {A},\n doi = {10.1000/a},\n author = {X, A.},\n year = 2015,\n keywords = {FEM}\n}\n@article{b,\n title = {B},\n doi = {10.1000/b},\n author = {Y, B.},\n year = 2016,\n keywords = {finite element method}\n}\n",
    );
    const lib = join(workspace, "lib");
    const out = await admitImport({
      root: lib,
      importId: "I-0001",
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: loadLibraryState(lib),
      actor: { id: "a" },
      ts: TS,
    });
    assert.equal(out.accepted, true);
  });
  const ids = () => loadCatalogState(join(workspace, "lib")).state.keywordLabels.map((l) => l.id);
  const req = () => ({
    workspace,
    libraryRoot: "lib",
    preferredLabel: "finite element method",
    labelIds: ids(),
  });

  it("shows the person the labels and the concept, and records the binding only on a yes", async () => {
    const { asked, ui } = person(true);
    const result = await bindKeywordConcept(req(), { ui, now: () => new Date(TS) });
    assert.equal(result.status, "bound");
    assert.match(asked[0]?.message ?? "", /FEM/);
    assert.match(asked[0]?.message ?? "", /finite element method/);
    const concepts = loadCatalogState(join(workspace, "lib")).state.concepts;
    assert.equal(concepts.length, 1);
    assert.match(concepts[0]?.equivalences[0]?.approvedBy ?? "", /^human:/);
  });

  it("changes nothing when declined, and refuses without a person", async () => {
    assert.equal((await bindKeywordConcept(req(), { ui: person(false).ui })).status, "declined");
    assert.equal(loadCatalogState(join(workspace, "lib")).state.concepts.length, 0);
    await assert.rejects(bindKeywordConcept(req(), { ui: nobody }), /needs a person/);
  });
});
