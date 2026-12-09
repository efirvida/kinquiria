import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
  type AcquisitionRecord,
  ASSET_MEDIA_TYPE,
  acquisitionHistory,
  acquisitionState,
  admitImport,
  attachFullText,
  ingestBibtex,
  LIBRARY_RECORD_VERSION,
  LibraryCatalog,
  lastAcquisition,
  loadCatalogState,
  loadLibraryState,
  recordAcquisition,
  storeAsset,
  validateAcquisitionRecord,
} from "./index.js";

const actor = { id: "agent-1" };
const ts = "2026-10-24T12:00:00.000Z";
const attempt = {
  source: "unpaywall",
  url: "https://api.unpaywall.org/v2/10.1/x",
  outcome: "miss",
};
const record: AcquisitionRecord = {
  recordVersion: LIBRARY_RECORD_VERSION,
  id: "Z-0001",
  sourceId: "S-0001",
  ts,
  status: "not_found",
  attempts: [attempt],
  provenance: { importId: "acquisition-Z-0001", origin: "record-acquisition:Z-0001" },
};
let root: string;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "acquisitions-"));
  const ingested = ingestBibtex("@article{p, title={Meshes}, doi={10.1000/paper}}");
  const result = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor,
    ts,
  });
  assert.equal(result.accepted, true);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const write = (extra = {}) =>
  recordAcquisition({
    root,
    sourceId: "S-0001",
    ts,
    status: "not_found",
    attempts: [attempt],
    actor,
    ...extra,
  });

it("validates the exact bounded acquisition shape and all statuses", () => {
  for (const status of ["stored", "not_found", "budget_exhausted", "error"] as const) {
    assert.deepEqual(
      validateAcquisitionRecord({ ...record, status, versionId: "V-0001", assetIds: ["A-0001"] }),
      [],
    );
  }
  for (const bad of [
    null,
    { ...record, recordVersion: "bad" },
    { ...record, id: "A-0001" },
    { ...record, sourceId: "V-0001" },
    { ...record, versionId: "S-0001" },
    { ...record, assetIds: ["S-0001"] },
    { ...record, status: "unknown" },
    { ...record, extra: true },
    { ...record, attempts: Array(31).fill(attempt) },
    { ...record, attempts: [{ ...attempt, extra: true }] },
    { ...record, attempts: [{ ...attempt, url: `${attempt.url}?email=a@b.c` }] },
    { ...record, attempts: [{ ...attempt, url: `${attempt.url}#secret` }] },
    { ...record, provenance: { ...record.provenance, extra: true } },
    ...["source", "url", "outcome", "detail"].map((field) => ({
      ...record,
      attempts: [{ ...attempt, [field]: "x".repeat(2001) }],
    })),
  ])
    assert.notEqual(validateAcquisitionRecord(bad).length, 0, JSON.stringify(bad));
  assert.deepEqual(
    validateAcquisitionRecord({
      ...record,
      attempts: Array(30).fill({ ...attempt, detail: "x".repeat(2000) }),
    }),
    [],
  );
});

it("writes a known source through admission and strips query strings and fragments", async () => {
  const result = await write({
    status: "stored",
    versionId: "V-0001",
    assetIds: ["A-0001"],
    attempts: [
      { ...attempt, url: `${attempt.url}?email=a@b.c#secret` },
      { ...attempt, url: `${attempt.url}#secret` },
    ],
  });
  assert.equal(result.accepted, true, JSON.stringify(result.problems));
  assert.equal(result.replay, false);
  assert.equal(result.acquisitionId, "Z-0001");
  const loaded = loadCatalogState(root);
  assert.deepEqual(loaded.problems, []);
  assert.equal(loaded.state.acquisitions.length, 1);
  const saved = loaded.state.acquisitions[0];
  assert.deepEqual(
    saved?.attempts.map((a) => a.url),
    [attempt.url, attempt.url],
  );
  assert.equal(saved?.versionId, "V-0001");
  assert.deepEqual(saved?.assetIds, ["A-0001"]);
  assert.equal(saved?.status, "stored");
  assert.equal(saved?.ts, ts);
  assert.ok(
    !readFileSync(join(root, "library/acquisitions/Z-0001.json"), "utf8").includes("a@b.c"),
  );
  assert.deepEqual(
    JSON.parse(LibraryCatalog.open(root).snapshot()).acquisitions,
    loaded.state.acquisitions,
  );
});

it("refuses an unknown source without changing the snapshot or allocating an id", async () => {
  const before = LibraryCatalog.open(root).snapshot();
  assert.deepEqual(await write({ sourceId: "S-9999" }), {
    accepted: false,
    replay: false,
    problems: ["source S-9999 does not exist"],
  });
  assert.equal(LibraryCatalog.open(root).snapshot(), before);
  assert.equal((await write()).acquisitionId, "Z-0001");
});

it("truncates attempts and long strings without rejecting the call", async () => {
  const long = "x".repeat(2001);
  assert.equal(
    (
      await write({
        attempts: Array(31).fill({ source: long, url: long, outcome: long, detail: long }),
      })
    ).accepted,
    true,
  );
  const saved = loadCatalogState(root).state.acquisitions[0];
  assert.equal(saved?.attempts.length, 30);
  for (const item of saved?.attempts ?? []) {
    for (const value of Object.values(item)) assert.equal(String(value).length, 2000);
  }
});

it("keeps one append-only record per call, including identical calls", async () => {
  assert.equal((await write()).acquisitionId, "Z-0001");
  assert.equal((await write()).acquisitionId, "Z-0002");
  const saved = loadCatalogState(root).state.acquisitions;
  assert.deepEqual(
    saved.map((a) => a.id),
    ["Z-0001", "Z-0002"],
  );
  assert.equal(saved.length, 2);
});

it("omits empty acquisitions from the existing snapshot", () => {
  const catalog = LibraryCatalog.open(root);
  assert.deepEqual(catalog.state.acquisitions, []);
  assert.equal(Object.hasOwn(JSON.parse(catalog.snapshot()), "acquisitions"), false);
  assert.equal(catalog.snapshot(), LibraryCatalog.open(root).snapshot());
});

it("returns history newest first without mutating input or mixing sources", () => {
  const newer = { ...record, id: "Z-0002", ts: "2026-10-25T12:00:00.000Z" };
  const input = Object.freeze([record, { ...record, sourceId: "S-0002" }, newer]);
  assert.deepEqual(acquisitionHistory(input, "S-0001"), [newer, record]);
  assert.deepEqual(lastAcquisition(input, "S-0001"), newer);
  assert.deepEqual(acquisitionHistory(input, "S-9999"), []);
  assert.equal(lastAcquisition(input, "S-9999"), undefined);
  assert.equal(input[0], record);
});

it("reports never_tried and failed with the latest attempt metadata, purely", async () => {
  assert.deepEqual(acquisitionState(loadCatalogState(root).state, "S-0001"), {
    state: "never_tried",
  });
  await write();
  const state = loadCatalogState(root).state;
  const before = JSON.stringify(state);
  assert.deepEqual(acquisitionState(state, "S-0001"), { state: "failed", ts, status: "not_found" });
  assert.equal(JSON.stringify(state), before);
});

for (const [mediaType, bytes, expected] of [
  [ASSET_MEDIA_TYPE.pdf, "%PDF-1.7\nbody\n%%EOF", "stored_no_text"],
  [ASSET_MEDIA_TYPE.jats, "<article><body><p>Extracted text.</p></body></article>", "has_text"],
] as const) {
  it(`reports ${expected} from assets across source versions even after a failed attempt`, async () => {
    const stored = storeAsset(root, Buffer.from(bytes));
    const result = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "publication",
      acquired: { byteHash: stored.byteHash, bytes: stored.bytes, mediaType, retrievedAt: ts },
      actor,
      ts,
    });
    assert.equal(result.accepted, true);
    assert.deepEqual(acquisitionState(loadCatalogState(root).state, "S-0001"), {
      state: expected,
    });
    await write();
    assert.deepEqual(acquisitionState(loadCatalogState(root).state, "S-0001"), {
      state: expected,
      ts,
      status: "not_found",
    });
    assert.deepEqual(acquisitionState(loadCatalogState(root).state, "S-9999"), {
      state: "never_tried",
    });
  });
}

const profiled = { ...attempt, profile: { id: "wiley", origin: "user", version: 2 } };

it("keeps the publisher profile an attempt records (ADR-0070), and reads records written without it", async () => {
  assert.equal((await write({ attempts: [profiled, attempt] })).accepted, true);
  const saved = lastAcquisition(loadCatalogState(root).state.acquisitions, "S-0001");
  assert.deepEqual(saved?.attempts[0]?.profile, { id: "wiley", origin: "user", version: 2 });
  assert.equal(saved?.attempts[1]?.profile, undefined);
  assert.deepEqual(validateAcquisitionRecord({ ...record, attempts: [profiled, attempt] }), []);
  assert.deepEqual(validateAcquisitionRecord(record), []);
});

it("refuses a profile of the wrong shape", () => {
  for (const profile of [
    "wiley",
    { id: "wiley" },
    { id: "wiley", origin: "elsewhere", version: 1 },
    { id: "wiley", origin: "user", version: "1" },
    { id: "wiley", origin: "user", version: 1, extra: true },
  ])
    assert.notDeepEqual(
      validateAcquisitionRecord({ ...record, attempts: [{ ...attempt, profile }] }),
      [],
    );
});
