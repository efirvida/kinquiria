import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  admitImport,
  compactFields,
  type DescriptorRecord,
  describeSource,
  hashText,
  type IngestedFields,
  LIBRARY_RECORD_VERSION,
  LibraryCatalog,
  loadCatalogState,
  loadLibraryState,
  validateDescriptorRecord,
} from "./index.js";

function descriptor(
  fields: DescriptorRecord["fields"],
  provider = "alpha",
  id = "D-0001",
): DescriptorRecord {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id,
    sourceId: "S-0001",
    importId: "I-0001",
    provider,
    asOf: "2026-01-01",
    fields,
    provenance: { importId: "I-0001", origin: "I-0001@0" },
  };
}

test("descriptor validation accepts all fields and exact bounds", () => {
  assert.deepEqual(
    validateDescriptorRecord(
      descriptor({
        pdfUrl: "https://example.org/a.pdf",
        openAccess: false,
        retracted: true,
        citations: 0,
        pageCount: 0,
        fieldsOfStudy: Array(200).fill("x"),
        subjects: ["s"],
        language: "en",
        funders: ["f"],
        issn: "1234-5678",
        sourceType: "journal",
        comments: "x".repeat(2000),
        referenceDois: Array(1000).fill("10.1234/a"),
        citedByDois: ["10.12345/b"],
      }),
    ),
    [],
  );
});

for (const [field, value] of Object.entries({
  pdfUrl: 1,
  openAccess: "true",
  retracted: 1,
  citations: -1,
  pageCount: 1.5,
  fieldsOfStudy: [1],
  subjects: Array(201).fill("x"),
  funders: "f",
  language: false,
  issn: 1,
  sourceType: [],
  comments: "x".repeat(2001),
  referenceDois: ["10.1234/UPPER"],
  citedByDois: ["not a doi"],
  title: "unknown",
})) {
  test(`descriptor validation rejects invalid ${field}`, () => {
    assert.ok(
      validateDescriptorRecord(descriptor({ [field]: value } as DescriptorRecord["fields"])).some(
        (p) => p.path.startsWith(`fields.${field}`),
      ),
    );
  });
}

test("descriptor validation rejects malformed records and oversized DOI lists", () => {
  for (const patch of [
    { id: "S-0001" },
    { sourceId: "bad" },
    { importId: "bad" },
    { provider: " " },
    { asOf: "" },
    { fields: null },
    { provenance: {} },
    { recordVersion: "bad" },
  ]) {
    assert.ok(validateDescriptorRecord({ ...descriptor({}), ...patch }).length > 0);
  }
  for (const value of [
    Array(1001).fill("10.1234/a"),
    ["10.123/a"],
    ["10.1234/a b"],
    ["x".repeat(2001)],
  ]) {
    assert.ok(validateDescriptorRecord(descriptor({ referenceDois: value })).length > 0);
  }
});

test("compactFields drops empty arrays but preserves false and zero", () => {
  assert.deepEqual(
    compactFields({ subjects: [], citations: 0, openAccess: false, comments: undefined }),
    { citations: 0, openAccess: false },
  );
});

function entry(fields: IngestedFields, position = 0) {
  const raw = JSON.stringify(fields);
  return { position, raw, rawHash: hashText(raw), fields, problems: [] };
}

function request(root: string, importId: string, fields: IngestedFields, provider?: string) {
  return {
    root,
    importId,
    format: "provider-json" as const,
    adapterVersion: "test.v1",
    payloadHash: hashText(`${importId}:${JSON.stringify(fields)}`),
    entries: [entry(fields)],
    state: loadLibraryState(root),
    actor: { id: "test" },
    ts: "2026-01-01T00:00:00Z",
    ...(provider === undefined ? {} : { provider }),
  };
}

test("admission preserves dated provider assertions on new, reuse and replay", async () => {
  const root = mkdtempSync(join(tmpdir(), "descriptors-"));
  try {
    const fields = { title: "A work", doi: "10.1234/a", openAccess: false, citations: 2 };
    const first = request(root, "I-0001", fields, "alpha");
    const outcome = await admitImport(first);
    assert.equal(outcome.accepted, true, outcome.problems.join(";"));
    assert.equal(outcome.counts.sources, 1);
    assert.equal(outcome.counts.descriptors, 1);
    let state = loadCatalogState(root).state;
    assert.equal(state.descriptors.length, 1);
    assert.deepEqual(state.descriptors[0], {
      ...descriptor({ openAccess: false, citations: 2 }),
      asOf: first.ts,
      canonicalHash: (state.descriptors[0] as unknown as { canonicalHash: string }).canonicalHash,
    });
    const second = request(root, "I-0002", { ...fields, openAccess: true, citations: 7 }, "beta");
    const reused = await admitImport(second);
    assert.equal(reused.accepted, true, reused.problems.join(";"));
    assert.equal(reused.entries[0]?.action, "reused");
    assert.equal(reused.counts.sources, 0);
    assert.equal(reused.counts.descriptors, 1);
    state = loadCatalogState(root).state;
    assert.deepEqual(
      state.descriptors.map((d) => d.id),
      ["D-0001", "D-0002"],
    );
    assert.equal(state.sources.length, 1);
    const before = LibraryCatalog.open(root).snapshot();
    for (const input of [first, { ...second, state: loadLibraryState(root) }]) {
      const replay = await admitImport(input);
      assert.equal(replay.accepted, true, replay.problems.join(";"));
      assert.equal(replay.replay, true);
      assert.ok(Object.values(replay.counts).every((n) => n === 0));
      assert.equal(LibraryCatalog.open(root).snapshot(), before);
    }
    assert.equal(JSON.parse(before).descriptors.length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("admission merges repeated source entries and uses import provider fallback", async () => {
  const root = mkdtempSync(join(tmpdir(), "descriptors-"));
  try {
    const fields = { title: "A work", doi: "10.1234/a", citations: 2, subjects: [" Math "] };
    const input = request(root, "I-0001", fields);
    const result = await admitImport({
      ...input,
      entries: [
        entry(fields),
        entry({ ...fields, citations: 9, subjects: ["math", "Physics"], openAccess: true }, 1),
      ],
    });
    assert.equal(result.accepted, true, result.problems.join(";"));
    assert.equal(result.counts.sources, 1);
    assert.equal(result.counts.descriptors, 1);
    const [stored] = loadCatalogState(root).state.descriptors;
    assert.equal(stored?.provider, "import:provider-json");
    assert.deepEqual(stored?.fields, {
      citations: 9,
      subjects: ["Math", "Physics"],
      openAccess: true,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("no descriptors for absent fields or pending entries; legacy snapshot stays unchanged", async () => {
  const root = mkdtempSync(join(tmpdir(), "descriptors-"));
  try {
    assert.deepEqual(JSON.parse(LibraryCatalog.open(root).snapshot()), {
      sources: [],
      versions: [],
      authors: [],
      authorships: [],
      keywordLabels: [],
      pending: [],
      edges: [],
      mentions: [],
      imports: [],
    });
    const admitted = await admitImport(
      request(root, "I-0001", { title: "A work", doi: "10.1234/a" }),
    );
    assert.equal(admitted.accepted, true);
    assert.equal(admitted.counts.sources, 1);
    assert.equal(admitted.counts.descriptors ?? 0, 0);
    const pending = await admitImport(request(root, "I-0002", { openAccess: true }));
    assert.equal(pending.accepted, true);
    assert.equal(pending.entries[0]?.action, "pending");
    assert.equal(pending.counts.descriptors ?? 0, 0);
    assert.deepEqual(loadCatalogState(root).state.descriptors, []);
    assert.equal("descriptors" in JSON.parse(LibraryCatalog.open(root).snapshot()), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("merged descriptor view is deterministic, attributed and exposes disagreement", () => {
  const a = descriptor({
    pdfUrl: "https://a",
    openAccess: false,
    retracted: false,
    citations: 2,
    fieldsOfStudy: [" Math ", "science"],
    subjects: ["Space"],
    funders: ["Agency"],
    language: "en",
    issn: "a",
    sourceType: "journal",
    pageCount: 2,
    comments: "short",
    referenceDois: ["10.1234/a"],
  });
  const b = descriptor(
    {
      pdfUrl: "https://a",
      openAccess: true,
      retracted: true,
      citations: 9,
      fieldsOfStudy: ["math", "Physics"],
      subjects: ["space", "Earth"],
      funders: ["agency", "Other"],
      language: "es",
      issn: "b",
      sourceType: "book",
      pageCount: 10,
      comments: "longer comment",
      referenceDois: ["10.1234/b"],
      citedByDois: ["10.1234/c"],
    },
    "beta",
    "D-0002",
  );
  const ignored = {
    ...descriptor({ citations: 100 }, "other", "D-0003"),
    sourceId: "S-0002",
  };
  const view = describeSource([b, ignored, a], "S-0001");
  assert.deepEqual(view, describeSource([a, b, ignored], "S-0001"));
  assert.deepEqual(view.foundIn, ["alpha", "beta"]);
  assert.deepEqual(view.pdfUrls, [{ url: "https://a", providers: ["alpha", "beta"] }]);
  assert.deepEqual(view.openAccess, { value: true, by: ["beta"] });
  assert.deepEqual(view.retracted, { asserted: true, by: ["beta"] });
  assert.deepEqual(view.citations, {
    max: 9,
    byProvider: [
      { provider: "alpha", count: 2, asOf: a.asOf },
      { provider: "beta", count: 9, asOf: b.asOf },
    ],
  });
  assert.deepEqual(view.fieldsOfStudy, ["Math", "Physics", "science"]);
  assert.deepEqual(view.subjects, ["Earth", "Space"]);
  assert.deepEqual(view.funders, ["Agency", "Other"]);
  assert.equal(view.language, "en");
  assert.equal(view.issn, "a");
  assert.equal(view.sourceType, "journal");
  assert.equal(view.pageCount, 10);
  assert.equal(view.comments, "longer comment");
  assert.deepEqual(view.referenceDois, ["10.1234/a", "10.1234/b"]);
  assert.deepEqual(view.citedByDois, ["10.1234/c"]);
  assert.deepEqual(
    view.conflicts.map((c) => c.field),
    ["language", "issn", "sourceType", "openAccess", "retracted"],
  );
  assert.deepEqual(view.conflicts[0]?.values, [
    { provider: "alpha", value: "en" },
    { provider: "beta", value: "es" },
  ]);
  assert.deepEqual(describeSource([a], "S-0001").openAccess, { value: false, by: ["alpha"] });
  const empty = describeSource([], "S-0001");
  assert.deepEqual(empty.openAccess, { value: "unknown", by: [] });
  assert.deepEqual(empty.retracted, { asserted: false, by: [] });
  assert.deepEqual(empty.citations, { max: undefined, byProvider: [] });
});
