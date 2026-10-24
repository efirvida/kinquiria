/** T1 / S3–S6: bounded public-interface reproductions, not a corpus evaluation. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
  type AdmissionCounts,
  admitImport,
  admitReferences,
  hashText,
  ingest,
  LibraryCatalog,
  loadLibraryState,
} from "./index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-m2-regressions-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const ZERO: AdmissionCounts = {
  imports: 0,
  sources: 0,
  versions: 0,
  authors: 0,
  authorships: 0,
  keywords: 0,
  pending: 0,
  mentions: 0,
  edges: 0,
};
const TS = "2026-10-17T12:00:00.000Z";
const ISBN = "978-3-16-148410-0";
function bib(key: string, fields: string, kind = "article"): string {
  return `@${kind}{${key}, ${fields}}`;
}
async function admit(text: string, importId = "I-0001") {
  const input = ingest("bibtex", text);
  assert.deepEqual(input.problems, []);
  const state = loadLibraryState(root);
  assert.deepEqual(state.problems, []);
  return admitImport({
    root,
    importId,
    format: input.format,
    adapterVersion: input.adapterVersion,
    payloadHash: input.payloadHash,
    entries: input.entries,
    state,
    actor: { id: "m2-fixture" },
    ts: TS,
  });
}
function catalog() {
  const result = LibraryCatalog.open(root);
  assert.deepEqual(result.problems, []);
  return result;
}
function canonical(c = catalog()) {
  const { sources, versions, authors, authorships, keywordLabels, edges, mentions } = c.state;
  return { sources, versions, authors, authorships, keywordLabels, edges, mentions };
}
/** Search only the public catalog serialization, without prescribing a new raw schema. */
function hasValue(value: unknown, wanted: string): boolean {
  if (value === wanted) return true;
  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).some((child) => hasValue(child, wanted))
  );
}
function hasField(value: unknown, field: string, expected: string): boolean {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record[field] === expected ||
    Object.values(record).some((child) => hasField(child, field, expected))
  );
}
function retainedRaw(raw: string) {
  assert.ok(hasValue(JSON.parse(catalog().snapshot()), raw), "exact input remains queryable");
}

for (const reverse of [false, true]) {
  it(`B1 mixed uncertain/identified batch accounts for both positions (reverse=${reverse})`, async () => {
    const raws = [
      bib("noId", "title={Same uncertain work}"),
      bib("hasId", "title={Same uncertain work},doi={10.1000/order}"),
    ];
    if (reverse) raws.reverse();
    const result = await admit(raws.join("\n"));
    assert.equal(result.accepted, true);
    assert.equal(result.replay, false);
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.counts, { ...ZERO, imports: 1, sources: 1, versions: 1, pending: 1 });
    assert.deepEqual(
      result.entries,
      raws.map((raw, position) =>
        raw.includes("hasId")
          ? { position, action: "admitted-new", sourceId: "S-0001", versionId: "V-0001" }
          : { position, action: "pending", pendingId: "Q-0001", reason: "no-identifier-match" },
      ),
    );
    const c = catalog();
    assert.deepEqual(
      c.state.imports[0]?.resolutions,
      result.entries.map(({ reason: _reason, ...entry }) => entry),
    );
    assert.deepEqual(
      c.state.imports[0]?.entryRecords?.map(({ position, rawText, rawHash }) => ({
        position,
        rawText,
        rawHash,
      })),
      raws.map((rawText, position) => ({ position, rawText, rawHash: hashText(rawText) })),
    );
    assert.deepEqual(
      c.aliases("I-0001").map(({ position, key }) => ({ position, key })),
      raws.map((raw, position) => ({ position, key: raw.includes("hasId") ? "hasId" : "noId" })),
    );
    assert.deepEqual(c.pendingReferences()[0]?.candidateIds, ["S-0001"]);
    assert.deepEqual(
      c.byIdentifier("doi", "10.1000/order").map(({ id }) => id),
      ["S-0001"],
    );
    const before = canonical();
    const retry = await admit(raws.join("\n"), "I-0002");
    assert.deepEqual(retry.counts, { ...ZERO, imports: 1 });
    assert.deepEqual(canonical(), before);
  });
}

async function references(payload: string, importId: string, citingVersionId = "V-0001") {
  const input = ingest("extracted-references", payload);
  assert.deepEqual(input.problems, []);
  return admitReferences({
    ...input,
    root,
    importId,
    citingVersionId,
    state: loadLibraryState(root),
    actor: { id: "m2-fixture" },
    ts: TS,
  });
}

it("B2 equivalent unresolved reference attempts reuse pending identity within citing scope", async () => {
  await admit(bib("citing", "title={Citing},doi={10.1000/citing}"));
  const payload = JSON.stringify({
    references: [
      { position: 0, key: "unknown", rawText: "Unknown reference", title: "Unknown reference" },
    ],
  });
  const first = await references(payload, "I-0002");
  assert.equal(first.accepted, true);
  assert.deepEqual(first.problems, []);
  assert.deepEqual(first.counts, { ...ZERO, imports: 1, pending: 1 });
  const before = canonical();
  const pending = catalog().pendingReferences();
  const second = await references(payload, "I-0003");
  assert.equal(second.accepted, true);
  assert.equal(second.replay, false);
  assert.deepEqual(second.problems, []);
  assert.deepEqual(second.counts, { ...ZERO, imports: 1 });
  assert.deepEqual(second.entries, first.entries);
  assert.deepEqual(canonical(), before);
  assert.deepEqual(catalog().pendingReferences(), pending);
  for (const id of ["I-0002", "I-0003"]) {
    const record = catalog().state.imports.find((entry) => entry.id === id);
    assert.equal(record?.payloadHash, hashText(payload));
    assert.deepEqual(
      record?.entryRecords?.map(({ rawText }) => rawText),
      ["Unknown reference"],
    );
    assert.deepEqual(record?.resolutions, [
      { position: 0, action: "pending", pendingId: "Q-0001" },
    ]);
    assert.deepEqual(catalog().aliases(id), [
      { position: 0, key: "unknown", rawHash: hashText("Unknown reference") },
    ]);
  }
  const noKeyPayload = JSON.stringify({
    references: [{ position: 0, rawText: "Unknown reference", title: "Unknown reference" }],
  });
  for (const id of ["I-0006", "I-0007"]) {
    const result = await references(noKeyPayload, id);
    assert.equal(result.accepted, true);
    assert.equal(result.replay, false);
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.counts, { ...ZERO, imports: 1 });
    assert.deepEqual(result.entries, first.entries);
    assert.deepEqual(catalog().aliases(id), []);
    assert.equal(
      catalog().state.imports.find((record) => record.id === id)?.payloadHash,
      hashText(noKeyPayload),
    );
    assert.deepEqual(canonical(), before);
    assert.deepEqual(catalog().pendingReferences(), pending);
  }
  const otherScope = await references(payload, "I-0004", "V-0002");
  assert.deepEqual(otherScope.counts, { ...ZERO, imports: 1, pending: 1 });
  assert.notEqual(otherScope.entries[0]?.pendingId, first.entries[0]?.pendingId);
  const imported = await admitImport({
    ...ingest("extracted-references", payload),
    root,
    importId: "I-0005",
    state: loadLibraryState(root),
    actor: { id: "m2-fixture" },
    ts: TS,
  });
  assert.deepEqual(imported.counts, { ...ZERO, imports: 1, pending: 1 });
  assert.deepEqual(canonical(), before);
});

for (const [format, payload, expected] of [
  [
    "ris",
    "TY  - JOUR\nTI  - Legacy corporate\nAU  - Research and Development, Inc.\nDO  - 10.1000/legacy\nER  - \n",
    {
      displayName: "Inc. Research and Development",
      familyName: "Research and Development",
      givenName: "Inc.",
    },
  ],
  [
    "csl-json",
    JSON.stringify([
      {
        title: "Legacy suffix",
        DOI: "10.1000/legacy",
        author: [{ family: "Anderson, Jr", given: "John D." }],
      },
    ]),
    { displayName: "Jr, John D. Anderson", familyName: "Anderson", givenName: "Jr, John D." },
  ],
  [
    "csl-json",
    JSON.stringify([
      {
        title: "Legacy protected",
        DOI: "10.1000/legacy",
        author: [{ literal: "{Research and Development, Inc.}" }],
      },
    ]),
    {
      displayName: "Inc.} {Research and Development",
      familyName: "{Research and Development",
      givenName: "Inc.}",
    },
  ],
] as const) {
  it(`B3 ${format} ${expected.displayName} retains exact legacy names and query results`, async () => {
    const result = await admitImport({
      ...ingest(format, payload),
      root,
      importId: "I-0001",
      state: loadLibraryState(root),
      actor: { id: "m2-fixture" },
      ts: TS,
    });
    assert.equal(result.accepted, true);
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.counts, {
      ...ZERO,
      imports: 1,
      sources: 1,
      versions: 1,
      authors: 1,
      authorships: 1,
    });
    assert.deepEqual(
      catalog().state.authors.map((author) =>
        Object.fromEntries(Object.entries(author).filter(([key]) => key !== "canonicalHash")),
      ),
      [
        {
          recordVersion: "library-record.v1",
          id: "P-0001",
          ...expected,
          orcids: [],
          aliases: [],
          provenance: { importId: "I-0001", origin: "I-0001@0" },
        },
      ],
    );
    for (const query of [
      "Research and Development, Inc.",
      "{Research and Development, Inc.}",
      "{Anderson, Jr}, John D.",
      "Anderson, Jr, John D.",
    ])
      assert.deepEqual(catalog().byAuthor(query), []);
    assert.deepEqual(
      catalog()
        .byAuthor(expected.displayName)
        .map(({ id }) => id),
      ["S-0001"],
    );
    const before = canonical();
    const retry = await admitImport({
      ...ingest(format, payload),
      root,
      importId: "I-0002",
      state: loadLibraryState(root),
      actor: { id: "m2-fixture" },
      ts: TS,
    });
    assert.equal(retry.accepted, true);
    assert.deepEqual(retry.problems, []);
    assert.deepEqual(retry.counts, { ...ZERO, imports: 1 });
    assert.deepEqual(canonical(), before);
  });
}

it("B4 negative reference position preserves exact rejection and unchanged state", async () => {
  const before = catalog().snapshot();
  const result = await references(
    JSON.stringify({ references: [{ position: -1, key: "bad", rawText: "Bad reference" }] }),
    "I-0001",
  );
  assert.equal(result.accepted, false);
  assert.equal(result.replay, false);
  assert.deepEqual(result.counts, ZERO);
  assert.deepEqual(result.problems, [
    "library/pending/Q-0001.json: position: must be a non-negative integer",
    "library/imports/I-0001.json: aliases[0].position: must be a non-negative integer",
    "library/imports/I-0001.json: resolutions[0].position: must be a non-negative integer",
  ]);
  assert.deepEqual(result.entries, [
    { position: -1, action: "pending", pendingId: "Q-0001", reason: "no-identifier-match" },
  ]);
  assert.equal(catalog().snapshot(), before);
});

for (const ambiguous of [false, true]) {
  for (const title of [undefined, "", "   "]) {
    it(`#62 missing-title context survives identifier conflict (ambiguous=${ambiguous}, title=${JSON.stringify(title)})`, async () => {
      await admit(bib("seed", `title={Seed contribution},isbn={${ISBN}}`, "inproceedings"));
      if (ambiguous) {
        await admit(bib("other", "title={Other work},doi={10.1000/other}"), "I-0002");
      }
      const seeds = canonical();
      const invalid = bib(
        "missingTitle",
        `isbn={${ISBN}}${ambiguous ? ",doi={10.1000/other}" : ""}${title === undefined ? "" : `,title={${title}}`}`,
        "inproceedings",
      );
      const sibling = bib("validSibling", "title={Valid sibling},doi={10.1000/sibling}");
      const input = `${invalid}\n${sibling}`;
      const first = await admit(input, "I-0003");
      assert.equal(first.accepted, true);
      assert.equal(first.replay, false);
      assert.deepEqual(first.problems, []);
      assert.deepEqual(first.counts, { ...ZERO, imports: 1, sources: 1, versions: 1, pending: 1 });
      const reason = ambiguous ? "ambiguous-identifier" : "metadata-conflict";
      assert.deepEqual(first.entries[0], {
        position: 0,
        action: "pending",
        pendingId: "Q-0001",
        reason,
      });
      const c = catalog();
      const pending = c.pendingReferences()[0];
      assert.equal(pending?.reason, reason);
      assert.deepEqual(pending?.candidateIds, ambiguous ? ["S-0001", "S-0002"] : ["S-0001"]);
      assert.equal(pending?.rawText, invalid);
      assert.equal(pending?.payloadHash, hashText(invalid));
      assert.match(pending?.detail ?? "", /missingTitle/);
      assert.match(pending?.detail ?? "", /no title/);
      assert.ok(
        pending?.detail?.includes(
          ambiguous
            ? "one declared identifier matches 2 canonical sources"
            : "shared container ISBN cannot establish work identity",
        ),
      );
      for (const source of seeds.sources) assert.deepEqual(c.source(source.id), source);
      assert.equal(
        c.state.imports.find((i) => i.id === "I-0003")?.entryRecords?.[0]?.rawText,
        invalid,
      );
      const before = canonical();
      const pendingBefore = c.pendingReferences();
      const second = await admit(input, "I-0004");
      assert.equal(second.accepted, true);
      assert.equal(second.replay, false);
      assert.deepEqual(second.problems, []);
      assert.deepEqual(second.counts, { ...ZERO, imports: 1 });
      assert.deepEqual(second.entries[0], first.entries[0]);
      assert.deepEqual(canonical(), before);
      assert.deepEqual(catalog().pendingReferences(), pendingBefore);
    });
  }
}

it("#62 missing title is accounted for without rolling back its valid sibling", async () => {
  const invalid = bib("missingTitle", "doi = {10.1000/invalid}, author = {Doe, Jane}");
  const valid = bib("validSibling", "title = {Valid sibling}, doi = {10.1000/valid}");
  assert.deepEqual(ingest("bibtex", invalid).entries[0]?.problems, ["entry has no title"]);
  const outcome = await admit(`${invalid}\n${valid}`);
  assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
  assert.equal(outcome.replay, false);
  assert.deepEqual(outcome.problems, []);
  assert.deepEqual(
    outcome.entries.map((e) => e.action),
    ["pending", "admitted-new"],
  );
  assert.deepEqual(outcome.counts, { ...ZERO, imports: 1, sources: 1, versions: 1, pending: 1 });
  const c = catalog();
  assert.deepEqual(
    c.state.sources.map((s) => s.title),
    ["Valid sibling"],
  );
  assert.deepEqual(c.state.authors, []);
  assert.deepEqual(c.state.authorships, []);
  assert.deepEqual(c.state.edges, []);
  assert.deepEqual(c.state.mentions, []);
  const pending = c.pendingReferences();
  assert.equal(pending.length, 1);
  assert.equal(pending[0]?.rawText, invalid);
  assert.equal(pending[0]?.payloadHash, hashText(invalid));
  assert.equal(pending[0]?.position, 0);
  assert.equal(pending[0]?.importId, "I-0001");
  assert.deepEqual(pending[0]?.candidateIds, []);
  assert.match(pending[0]?.detail ?? "", /missingTitle/);
  assert.match(pending[0]?.detail ?? "", /title/);
  assert.deepEqual(
    c.aliases("I-0001").map((a) => a.key),
    ["missingTitle", "validSibling"],
  );
  assert.deepEqual(c.provenance("S-0001")?.importIds, ["I-0001"]);
});

for (const incomingTitle of ["title = {Shared chapter title},", ""]) {
  it(`#63 container ISBN cannot silently reuse a chapter (${incomingTitle ? "equal" : "absent incoming"} title)`, async () => {
    const first = bib(
      "chapterA",
      `title = {Shared chapter title}, isbn = {${ISBN}}, doi = {10.1000/chapter-a}`,
      "inproceedings",
    );
    assert.equal((await admit(first)).accepted, true);
    const before = canonical();
    const raw = bib(
      "chapterB",
      `${incomingTitle} isbn = {${ISBN}}, doi = {10.2514/6.2017-4215}, url = {https://example.org/chapter-b}`,
      "inproceedings",
    );
    const outcome = await admit(raw, "I-0002");
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(
      outcome.entries.map((e) => e.action),
      ["pending"],
    );
    assert.deepEqual(outcome.counts, { ...ZERO, imports: 1, pending: 1 });
    assert.deepEqual(canonical(), before);
    const c = catalog();
    assert.equal(c.pendingReferences().length, 1);
    assert.equal(c.pendingReferences()[0]?.rawText, raw);
    assert.deepEqual(c.pendingReferences()[0]?.candidateIds, ["S-0001"]);
    assert.ok(c.pendingReferences()[0]?.detail, "abstention has an inspectable reason");
    assert.deepEqual(c.byIdentifier("doi", "10.2514/6.2017-4215"), []);
    assert.deepEqual(
      c.provenance("S-0001")?.assertions,
      before.sources[0]?.externalIds.map(({ scheme, value, origin }) => ({
        scheme,
        value,
        origin,
      })),
    );
    assert.deepEqual(c.aliases("I-0002"), [
      { position: 0, key: "chapterB", rawHash: hashText(raw) },
    ]);
  });
}

it("#63 distinct chapter titles already abstain on shared ISBN (bounded non-reproduction)", async () => {
  assert.equal(
    (await admit(bib("a", `title = {Chapter A}, isbn = {${ISBN}}`, "inproceedings"))).accepted,
    true,
  );
  const before = canonical();
  const raw = bib("b", `title = {Chapter B}, isbn = {${ISBN}}`, "inproceedings");
  const outcome = await admit(raw, "I-0002");
  assert.equal(outcome.accepted, true);
  assert.deepEqual(outcome.problems, []);
  assert.deepEqual(outcome.counts, { ...ZERO, imports: 1, pending: 1 });
  assert.equal(outcome.entries[0]?.reason, "metadata-conflict");
  assert.deepEqual(canonical(), before);
  assert.equal(catalog().pendingReferences()[0]?.rawText, raw);
  assert.deepEqual(catalog().pendingReferences()[0]?.candidateIds, ["S-0001"]);
});

for (const [scheme, value] of [
  ["doi", "10.2514/6.2017-4215"],
  ["url", "https://example.org/incoming"],
] as const) {
  it(`#63 compatible reused entry retains its incoming ${scheme} assertion and origin`, async () => {
    const first = bib(
      "original",
      "title = {Compatible work}, eprint = {2401.00001}, archiveprefix = {arXiv}",
    );
    assert.equal((await admit(first)).accepted, true);
    const before = canonical();
    const raw = bib(
      "reused",
      `title = {Compatible work}, eprint = {2401.00001}, archiveprefix = {arXiv}, ${scheme} = {${value}}`,
    );
    const outcome = await admit(raw, "I-0002");
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.counts, { ...ZERO, imports: 1 });
    assert.equal(outcome.entries[0]?.action, "reused");
    assert.equal(outcome.entries[0]?.sourceId, "S-0001");
    const c = catalog();
    assert.deepEqual(
      c.provenance("S-0001")?.assertions.filter((a) => a.scheme === scheme),
      [{ scheme, value, origin: "I-0002@0" }],
    );
    assert.deepEqual(c.provenance("S-0001")?.importIds, ["I-0001", "I-0002"]);
    assert.equal(c.state.sources.length, 1);
    assert.deepEqual(c.state.versions, before.versions);
    assert.deepEqual(c.state.authorships, before.authorships);
    assert.deepEqual(c.state.edges, []);
    assert.deepEqual(c.pendingReferences(), []);
    assert.deepEqual(c.aliases("I-0002"), [{ position: 0, key: "reused", rawHash: hashText(raw) }]);
    retainedRaw(raw);
  });
}

it("#63 equivalent pending entry across new import IDs retains one identity, two attempts", async () => {
  const raw = bib("unresolved", "title = {Unresolved work}, author = {Doe, Jane}");
  const first = await admit(raw);
  assert.equal(first.accepted, true);
  assert.deepEqual(first.counts, { ...ZERO, imports: 1, pending: 1 });
  const before = canonical();
  const second = await admit(raw, "I-0002");
  assert.equal(second.accepted, true, JSON.stringify(second.problems));
  assert.equal(second.replay, false, "a new attempt is not an exact transaction retry");
  assert.deepEqual(second.problems, []);
  assert.deepEqual(second.counts, { ...ZERO, imports: 1 });
  assert.equal(second.entries[0]?.pendingId, first.entries[0]?.pendingId);
  assert.deepEqual(canonical(), before);
  const c = catalog();
  assert.equal(c.pendingReferences().length, 1);
  assert.equal(c.pendingReferences()[0]?.rawText, raw);
  assert.equal(c.pendingReferences()[0]?.reason, "no-identifier-match");
  assert.deepEqual(c.pendingReferences()[0]?.candidateIds, []);
  assert.deepEqual(
    c.state.imports.map((i) => [i.id, i.resolutions?.[0]?.pendingId]),
    [
      ["I-0001", first.entries[0]?.pendingId],
      ["I-0002", first.entries[0]?.pendingId],
    ],
  );
  assert.deepEqual(c.aliases("I-0001"), c.aliases("I-0002"));
});

it("#63 changed citekeys and entry order retain equivalent pending identities", async () => {
  const a = bib("a", "title = {Pending A}, author = {Doe, Jane}");
  const b = bib("b", "title = {Pending B}");
  const first = await admit(`${a}\n${b}`);
  assert.deepEqual(first.counts, { ...ZERO, imports: 1, pending: 2 });
  const before = canonical();
  const second = await admit(
    `${bib("renamedB", "title = {Pending B}")}\n${bib("renamedA", "title = {Pending A}, author = {Doe, Jane}")}`,
    "I-0002",
  );
  assert.equal(second.accepted, true);
  assert.deepEqual(second.problems, []);
  assert.deepEqual(second.counts, { ...ZERO, imports: 1 });
  assert.deepEqual(
    second.entries.map((e) => e.pendingId),
    [...first.entries].reverse().map((e) => e.pendingId),
  );
  assert.deepEqual(canonical(), before);
  assert.equal(catalog().pendingReferences().length, 2);
  assert.deepEqual(
    catalog()
      .aliases("I-0002")
      .map((a) => a.key),
    ["renamedB", "renamedA"],
  );
});

it("#63 pending title candidates cannot silently become a new identified work", async () => {
  assert.equal((await admit(bib("uncertain", "title = {Uncertain identity}"))).accepted, true);
  const before = canonical();
  const raw = bib("identified", "title = {Uncertain identity}, doi = {10.1000/new-evidence}");
  const result = await admit(raw, "I-0002");
  assert.equal(result.accepted, true);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.counts, { ...ZERO, imports: 1, pending: 1 });
  assert.equal(result.entries[0]?.reason, "no-identifier-match");
  assert.deepEqual(canonical(), before);
  retainedRaw(raw);
  assert.equal(catalog().pendingReferences().length, 2);
});

for (const [label, fields, expectedTitle, names] of [
  [
    "LaTeX title",
    String.raw`title = {Windm{\"u}hlen}, author = {Doe, Jane}`,
    "Windmühlen",
    ["Jane Doe"],
  ],
  [
    "LaTeX author",
    String.raw`title = {Author decoding}, author = {Windm{\"u}hlen, Jane}`,
    "Author decoding",
    ["Jane Windmühlen"],
  ],
  [
    "brace-aware Jr name",
    "title = {Suffix}, author = {{Anderson, Jr}, John D.}",
    "Suffix",
    ["John D. Anderson, Jr"],
  ],
  [
    "corporate author",
    "title = {Corporate}, author = {{Research and Development, Inc.}}",
    "Corporate",
    ["Research and Development, Inc."],
  ],
  [
    "literal others",
    "title = {Truncated list}, author = {Doe, Jane and others}",
    "Truncated list",
    ["Jane Doe"],
  ],
] as const) {
  it(`#64 ${label} has exact canonical display values without invented authors`, async () => {
    const raw = bib("fidelity", `${fields}, doi = {10.1000/fidelity}`);
    const outcome = await admit(raw);
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(outcome.problems, []);
    const c = catalog();
    assert.equal(c.source("S-0001")?.title, expectedTitle);
    assert.deepEqual(
      c.provenance("S-0001")?.authorships.map((a) => a.displayName),
      names,
    );
    assert.deepEqual(outcome.counts, {
      ...ZERO,
      imports: 1,
      sources: 1,
      versions: 1,
      authors: names.length,
      authorships: names.length,
    });
    assert.deepEqual(c.provenance("S-0001")?.importIds, ["I-0001"]);
    assert.deepEqual(c.pendingReferences(), []);
    assert.deepEqual(c.state.edges, []);
    retainedRaw(raw);
  });
}

// Use existing work-kind vocabulary: conference contributions are chapters;
// a thesis is "other" with its original entry type retained, not a new enum here.
for (const [entryType, workKind] of [
  ["book", "book"],
  ["incollection", "chapter"],
  ["inproceedings", "chapter"],
  ["phdthesis", "other"],
] as const) {
  it(`#64 ${entryType} retains work kind ${workKind} and its declared entry type`, async () => {
    const raw = bib("kind", "title = {Kind fixture}, doi = {10.1000/kind}", entryType);
    const outcome = await admit(raw);
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.counts, { ...ZERO, imports: 1, sources: 1, versions: 1 });
    const c = catalog();
    assert.equal(c.source("S-0001")?.workKind, workKind);
    assert.ok(
      hasField(JSON.parse(c.snapshot()), "entryType", entryType),
      "declared entry type remains queryable",
    );
    assert.deepEqual(c.pendingReferences(), []);
    assert.deepEqual(c.provenance("S-0001")?.importIds, ["I-0001"]);
    retainedRaw(raw);
  });
}

for (const [field, declared, expected] of [
  ["entryType", "", "article"],
  ["container", "journal = {Journal of Exact Fixtures}", "Journal of Exact Fixtures"],
  ["volume", "volume = {17}", "17"],
  ["pages", "pages = {11--29}", "11--29"],
  ["publisher", "publisher = {Fixture Press}", "Fixture Press"],
] as const) {
  it(`#64 declared ${field} survives admission with exact value and origin`, async () => {
    const raw = bib(
      "metadata",
      `title = {Metadata fixture}, doi = {10.1000/metadata}${declared ? `, ${declared}` : ""}`,
    );
    assert.equal(ingest("bibtex", raw).entries[0]?.fields[field], expected);
    const outcome = await admit(raw);
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.counts, { ...ZERO, imports: 1, sources: 1, versions: 1 });
    const c = catalog();
    assert.ok(
      hasField(JSON.parse(c.snapshot()), field, expected),
      `${field}=${expected} remains queryable`,
    );
    assert.deepEqual(c.provenance("S-0001")?.importIds, ["I-0001"]);
    assert.deepEqual(c.source("S-0001")?.provenance, { importId: "I-0001", origin: "I-0001@0" });
    assert.equal(c.versionsOf("S-0001")[0]?.[field], expected);
    assert.deepEqual(c.versionsOf("S-0001")[0]?.provenance, {
      importId: "I-0001",
      origin: "I-0001@0",
    });
    assert.deepEqual(c.pendingReferences(), []);
    retainedRaw(raw);
  });
}

for (const [scheme, value, kind] of [
  ["doi", "10.1000/positive", "article"],
  ["isbn", ISBN, "book"],
  ["arxiv", "2401.00001", "article"],
] as const) {
  it(`PRESERVE compatible ${scheme} reuse does not inflate the canonical graph`, async () => {
    const fields = `title = {Positive reuse}, ${scheme} = {${value}}`;
    assert.equal((await admit(bib("first", fields, kind))).accepted, true);
    const before = canonical();
    const outcome = await admit(bib("second", fields, kind), "I-0002");
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.counts, { ...ZERO, imports: 1 });
    assert.equal(outcome.entries[0]?.action, "reused");
    assert.equal(outcome.entries[0]?.sourceId, "S-0001");
    assert.deepEqual(canonical(), before);
    assert.deepEqual(catalog().pendingReferences(), []);
    assert.equal(catalog().state.imports.length, 2);
    assert.deepEqual(
      catalog()
        .aliases("I-0002")
        .map((a) => a.key),
      ["second"],
    );
  });
}

it("#64 quoted accents and unknown commands retain their exact raw input", async () => {
  const raw = String.raw`@article{quoted, title = "Windm{\"u}hlen and \unknown{token}", author = "Windm{\"u}hlen, Jane", doi = {10.1000/quoted}}`;
  const outcome = await admit(raw);
  assert.equal(outcome.accepted, true);
  assert.deepEqual(outcome.problems, []);
  assert.deepEqual(outcome.counts, {
    ...ZERO,
    imports: 1,
    sources: 1,
    versions: 1,
    authors: 1,
    authorships: 1,
  });
  const c = catalog();
  assert.equal(c.source("S-0001")?.title, String.raw`Windmühlen and \unknown{token}`);
  assert.deepEqual(
    c.provenance("S-0001")?.authorships.map((a) => a.displayName),
    ["Jane Windmühlen"],
  );
  retainedRaw(raw);
});

it("#64 only unbraced others is omitted and corporate and suffix names keep order", async () => {
  const raw = bib(
    "names",
    "title = {Names}, doi = {10.1000/names}, author = {others and {others} and {Research and Development, Inc.} and {Anderson, Jr}, John D. and Doe, Jane}",
  );
  const outcome = await admit(raw);
  assert.equal(outcome.accepted, true);
  assert.deepEqual(outcome.problems, []);
  assert.deepEqual(outcome.counts, {
    ...ZERO,
    imports: 1,
    sources: 1,
    versions: 1,
    authors: 4,
    authorships: 4,
  });
  const c = catalog();
  assert.deepEqual(
    c.provenance("S-0001")?.authorships.map((a) => a.displayName),
    ["others", "Research and Development, Inc.", "John D. Anderson, Jr", "Jane Doe"],
  );
  assert.deepEqual(
    c.state.authorships.map((a) => a.position),
    [1, 2, 3, 4],
  );
  assert.equal(c.state.authors[1]?.givenName, undefined);
  assert.equal(c.state.authors[2]?.familyName, "Anderson, Jr");
  retainedRaw(raw);
});

for (const [format, payload, options] of [
  ["ris", "TY  - BOOK\nTI  - Preserved RIS\nAU  - Doe, Jane\nDO  - 10.1000/ris\nER  - \n", {}],
  [
    "csl-json",
    JSON.stringify([
      {
        id: "csl",
        title: "Preserved CSL",
        type: "book",
        DOI: "10.1000/csl",
        author: [{ family: "Doe", given: "Jane" }],
      },
    ]),
    {},
  ],
  [
    "provider-json",
    JSON.stringify({
      message: {
        items: [
          {
            title: ["Preserved provider"],
            type: "book",
            DOI: "10.1000/provider",
            author: [{ family: "Doe", given: "Jane" }],
          },
        ],
      },
    }),
    { provider: "crossref" as const },
  ],
] as const) {
  it(`PRESERVE ${format} admission retains names, article classification and replay counts`, async () => {
    const input = ingest(format, payload, options);
    const request = {
      ...input,
      root,
      importId: "I-0001",
      state: loadLibraryState(root),
      actor: { id: "m2-fixture" },
      ts: TS,
    };
    const outcome = await admitImport(request);
    assert.equal(outcome.accepted, true);
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.counts, {
      ...ZERO,
      ...(format === "provider-json" ? { descriptors: 1 } : {}),
      imports: 1,
      sources: 1,
      versions: 1,
      authors: 1,
      authorships: 1,
    });
    const c = catalog();
    assert.equal(c.source("S-0001")?.workKind, "article");
    assert.deepEqual(
      c.provenance("S-0001")?.authorships.map((a) => a.displayName),
      ["Jane Doe"],
    );
    assert.deepEqual(c.pendingReferences(), []);
    const before = c.snapshot();
    const retry = await admitImport({ ...request, state: loadLibraryState(root) });
    assert.equal(retry.accepted, true);
    assert.equal(retry.replay, true);
    assert.deepEqual(retry.counts, ZERO);
    assert.equal(catalog().snapshot(), before);
  });
}

for (const name of ["{Anderson, Jr}, John D.", "{Research and Development, Inc.}"]) {
  it(`#64 corrected ${name} remains compatible on identified work reimport`, async () => {
    const raw = bib("names", `title = {Repeat names}, doi = {10.1000/names}, author = {${name}}`);
    assert.equal((await admit(raw)).accepted, true);
    const before = canonical();
    const result = await admit(raw, "I-0002");
    assert.equal(result.accepted, true);
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.counts, { ...ZERO, imports: 1 });
    assert.equal(result.entries[0]?.action, "reused");
    assert.deepEqual(canonical(), before);
    assert.deepEqual(
      catalog()
        .byAuthor(name)
        .map((s) => s.id),
      ["S-0001"],
    );
    retainedRaw(raw);
  });
}

it("#64 unsupported LaTeX stays inspectable rather than silently disappearing", async () => {
  const raw = bib(
    "unsupported",
    String.raw`title = {A \unknown{token}}, doi = {10.1000/unsupported}`,
  );
  assert.equal((await admit(raw)).accepted, true);
  assert.ok(hasValue(JSON.parse(catalog().snapshot()), String.raw`A \unknown{token}`));
  retainedRaw(raw);
});
