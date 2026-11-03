/**
 * Admission — ARCHITECTURE.md §22.2.2 step 4, ADR-0005.
 *
 * Admission is the only step that writes canonical state, and it writes through
 * the M1 recoverable transaction protocol: one transaction per import, staged,
 * snapshotted, published and committed together. Replaying the same import
 * adds nothing; a second import of the same work reuses canonical entities; an
 * entry that cannot be resolved writes a pending record and changes no count.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FileLedger } from "@kinquiria/ledger";
import { admitImport } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { describeSource } from "./descriptors.js";
import type { AuthorRecord, DescriptorRecord } from "./records.js";

const ACTOR = { id: "agent-1", session: "ses-1" };
const TS = "2026-10-17T12:00:00.000Z";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-library-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function article(options: {
  readonly key: string;
  readonly doi?: string;
  readonly title?: string;
  readonly authors?: readonly string[];
  readonly keywords?: string;
}): string {
  const fields = [
    `title = {${options.title ?? "A Hybrid Finite Element Formulation"}}`,
    options.doi === undefined ? undefined : `doi = {${options.doi}}`,
    options.authors === undefined ? undefined : `author = {${options.authors.join(" and ")}}`,
    "year = 2015",
    options.keywords === undefined ? undefined : `keywords = {${options.keywords}}`,
  ].filter((field): field is string => field !== undefined);
  return `@article{${options.key},\n  ${fields.join(",\n  ")}\n}\n`;
}

function admit(
  options: { readonly importId?: string; readonly text?: string; readonly format?: "bibtex" } = {},
) {
  const text = options.text ?? article({ key: "jeon2015", doi: "10.1016/j.compstruc.2014.12.003" });
  const ingested = ingestBibtex(text);
  return admitImport({
    root,
    importId: options.importId ?? "I-0001",
    format: options.format ?? "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    inputName: "library.bib",
    entries: ingested.entries,
    state: { sources: [] },
    actor: ACTOR,
    ts: TS,
  });
}

function filesIn(...segments: string[]): string[] {
  const directory = join(root, ...segments);
  return existsSync(directory) ? readdirSync(directory).sort() : [];
}

function readRecord(...segments: string[]): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, ...segments), "utf8")) as Record<string, unknown>;
}

describe("admission of a new work", () => {
  it("writes the import, source, version, authors and authorships in one transaction", async () => {
    const outcome = await admit({
      text: article({
        key: "jeon2015",
        doi: "10.1016/j.compstruc.2014.12.003",
        authors: ["Jeon, H. M.", "Lee, Y."],
        keywords: "finite elements; plates",
      }),
    });

    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.equal(outcome.replay, false);
    assert.deepEqual(
      outcome.entries.map((entry) => entry.action),
      ["admitted-new"],
    );
    assert.deepEqual(outcome.counts, {
      imports: 1,
      sources: 1,
      versions: 1,
      authors: 2,
      authorships: 2,
      keywords: 2,
      pending: 0,
      mentions: 0,
      edges: 0,
    });
    assert.deepEqual(filesIn("library", "sources"), ["S-0001.json"]);
    assert.deepEqual(filesIn("library", "versions"), ["V-0001.json"]);
    assert.deepEqual(filesIn("library", "authors"), ["P-0001.json", "P-0002.json"]);
    assert.deepEqual(filesIn("library", "authorships"), ["H-0001.json", "H-0002.json"]);
    assert.deepEqual(filesIn("library", "imports"), ["I-0001.json"]);

    const source = readRecord("library", "sources", "S-0001.json");
    assert.equal(source.title, "A Hybrid Finite Element Formulation");
    assert.deepEqual(
      (source.externalIds as { scheme: string; value: string }[]).map((id) => [
        id.scheme,
        id.value,
      ]),
      [["doi", "10.1016/j.compstruc.2014.12.003"]],
    );

    const ledger = new FileLedger(root);
    assert.deepEqual((await ledger.check()).drift, []);
  });

  it("reports the created entity ids on the entry outcome", async () => {
    const outcome = await admit();
    assert.deepEqual(outcome.entries[0]?.sourceId, "S-0001");
    assert.deepEqual(outcome.entries[0]?.versionId, "V-0001");
  });

  it("keeps declared author order in the authorship positions", async () => {
    await admit({
      text: article({ key: "k", doi: "10.1000/xyz", authors: ["Zed, A.", "Abel, B."] }),
    });
    const first = readRecord("library", "authorships", "H-0001.json");
    const second = readRecord("library", "authorships", "H-0002.json");
    assert.equal(first.position, 1);
    assert.equal(second.position, 2);
    assert.equal(first.authorId, "P-0001");
    assert.equal(second.authorId, "P-0002");
  });
});

describe("replay and reuse", () => {
  it("replays the same import without adding anything", async () => {
    const first = await admit();
    assert.equal(first.replay, false);
    const sourceBefore = readFileSync(join(root, "library", "sources", "S-0001.json"), "utf8");
    const ledger = new FileLedger(root);
    const watermarkBefore = ledger.watermark();

    const second = await admit();

    assert.equal(second.accepted, true);
    assert.equal(second.replay, true);
    assert.deepEqual(second.counts, {
      imports: 0,
      sources: 0,
      versions: 0,
      authors: 0,
      authorships: 0,
      keywords: 0,
      pending: 0,
      mentions: 0,
      edges: 0,
    });
    assert.equal(
      readFileSync(join(root, "library", "sources", "S-0001.json"), "utf8"),
      sourceBefore,
    );
    assert.deepEqual(ledger.watermark(), watermarkBefore);
    assert.deepEqual(filesIn("library", "imports"), ["I-0001.json"]);
    assert.deepEqual((await ledger.check()).drift, []);
  });

  it("reuses the source when a second import declares the same normalized DOI", async () => {
    await admit();
    const secondText = article({
      key: "other-key",
      doi: "https://doi.org/10.1016/J.COMPSTRUC.2014.12.003",
      authors: ["Jeon, H. M.", "Lee, Y."],
    });
    const ingested = ingestBibtex(secondText);
    const outcome = await admitImport({
      root,
      importId: "I-0002",
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: {
        sources: [{ source: readRecord("library", "sources", "S-0001.json") as never }],
      },
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.accepted, true);
    assert.deepEqual(
      outcome.entries.map((entry) => [entry.action, entry.sourceId]),
      [["reused", "S-0001"]],
    );
    assert.deepEqual(outcome.counts, {
      imports: 1,
      sources: 0,
      versions: 0,
      authors: 0,
      authorships: 0,
      keywords: 0,
      pending: 0,
      mentions: 0,
      edges: 0,
    });
    assert.deepEqual(filesIn("library", "sources"), ["S-0001.json"]);
    assert.deepEqual(filesIn("library", "imports"), ["I-0001.json", "I-0002.json"]);
  });

  it("admits one source when the same work appears twice in one import", async () => {
    const text = [
      article({ key: "a", doi: "10.1000/same" }),
      article({ key: "b", doi: "https://doi.org/10.1000/SAME" }),
    ].join("\n");
    const outcome = await admit({ text });
    assert.deepEqual(
      outcome.entries.map((entry) => entry.action),
      ["admitted-new", "reused"],
    );
    assert.equal(outcome.counts.sources, 1);
    assert.deepEqual(filesIn("library", "sources"), ["S-0001.json"]);
  });

  it("creates a distinct author when only the name matches", async () => {
    await admit({
      text: article({
        key: "jeon2015",
        doi: "10.1016/j.compstruc.2014.12.003",
        authors: ["Jeon, H. M.", "Lee, Y."],
      }),
    });
    const authorFiles = filesIn("library", "authors");
    const existingAuthors: AuthorRecord[] = authorFiles.map(
      (file) => readRecord("library", "authors", file) as unknown as AuthorRecord,
    );
    const text = article({
      key: "new-work",
      doi: "10.1000/other",
      title: "Another Study",
      authors: ["H. M. Jeon"],
    });
    const ingested = ingestBibtex(text);
    const outcome = await admitImport({
      root,
      importId: "I-0002",
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: {
        sources: [{ source: readRecord("library", "sources", "S-0001.json") as never }],
        authors: existingAuthors,
      },
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.counts.authors, 1);
    assert.equal(outcome.counts.authorships, 1);
    assert.deepEqual(filesIn("library", "authors"), ["P-0001.json", "P-0002.json", "P-0003.json"]);
  });

  it("reuses an author only when the same ORCID is declared", async () => {
    const first = ingestBibtex(article({ key: "a", doi: "10.1000/one", authors: ["Jeon, H. M."] }));
    const entryWithOrcid = {
      ...(first.entries[0] as (typeof first.entries)[number]),
      fields: { ...(first.entries[0]?.fields ?? {}), orcid: "0000-0002-1825-0097" },
    };
    await admitImport({
      root,
      importId: "I-0001",
      format: "bibtex",
      adapterVersion: first.adapterVersion,
      payloadHash: first.payloadHash,
      entries: [entryWithOrcid],
      state: { sources: [] },
      actor: ACTOR,
      ts: TS,
    });
    const existingAuthors: AuthorRecord[] = filesIn("library", "authors").map(
      (file) => readRecord("library", "authors", file) as unknown as AuthorRecord,
    );
    assert.deepEqual(
      existingAuthors[0]?.orcids.map((orcid) => orcid.value),
      ["0000-0002-1825-0097"],
    );

    const second = await admitImport({
      root,
      importId: "I-0002",
      format: "bibtex",
      adapterVersion: first.adapterVersion,
      payloadHash: "sha256:" + "b".repeat(64),
      entries: [
        {
          ...entryWithOrcid,
          fields: { ...entryWithOrcid.fields, doi: "10.1000/two", title: "Another Study" },
        },
      ],
      state: {
        sources: [{ source: readRecord("library", "sources", "S-0001.json") as never }],
        authors: existingAuthors,
      },
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(second.counts.authors, 0);
    assert.equal(second.counts.authorships, 1);
    assert.deepEqual(filesIn("library", "authors"), ["P-0001.json"]);
  });
});

describe("pending and rejection", () => {
  it("keeps a metadata conflict pending and writes no canonical entity", async () => {
    await admit();
    const text = article({
      key: "k",
      doi: "10.1016/j.compstruc.2014.12.003",
      title: "An entirely different title",
    });
    const ingested = ingestBibtex(text);
    const outcome = await admitImport({
      root,
      importId: "I-0002",
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: {
        sources: [{ source: readRecord("library", "sources", "S-0001.json") as never }],
      },
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(
      outcome.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "metadata-conflict"]],
    );
    assert.equal(outcome.counts.sources, 0);
    assert.equal(outcome.counts.pending, 1);
    assert.deepEqual(filesIn("library", "sources"), ["S-0001.json"]);
    assert.deepEqual(filesIn("library", "pending"), ["Q-0001.json"]);
    const pending = readRecord("library", "pending", "Q-0001.json");
    assert.equal(pending.reason, "metadata-conflict");
    assert.deepEqual(pending.candidateIds, ["S-0001"]);
    assert.deepEqual((await new FileLedger(root).check()).drift, []);
  });

  it("keeps an identifierless entry pending unless the policy admits it", async () => {
    const text = article({ key: "k", authors: ["Doe, J."] });
    const ingested = ingestBibtex(text);
    const base = {
      root,
      importId: "I-0001",
      format: "bibtex" as const,
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: { sources: [] },
      actor: ACTOR,
      ts: TS,
    };
    const pending = await admitImport(base);
    assert.deepEqual(
      pending.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "no-identifier-match"]],
    );
    assert.equal(pending.counts.sources, 0);
    assert.equal(pending.counts.pending, 1);

    const admitted = await admitImport({
      ...base,
      importId: "I-0002",
      policy: { admitWithoutIdentifier: true },
    });
    assert.equal(admitted.accepted, true, JSON.stringify(admitted.problems));
    assert.deepEqual(
      admitted.entries.map((entry) => entry.action),
      ["admitted-new"],
    );
    assert.equal(admitted.counts.sources, 1);
  });

  it("#62 keeps a missing-title entry pending under explicit admission policy", async () => {
    const text = "@misc{k, author = {Doe, J.}, year = 2020}\n";
    const ingested = ingestBibtex(text);
    const outcome = await admitImport({
      root,
      importId: "I-0001",
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: { sources: [] },
      policy: { admitWithoutIdentifier: true },
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.accepted, true);
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.entries, [
      { position: 0, action: "pending", pendingId: "Q-0001", reason: "metadata-conflict" },
    ]);
    assert.deepEqual(outcome.counts, {
      imports: 1,
      sources: 0,
      versions: 0,
      authors: 0,
      authorships: 0,
      keywords: 0,
      pending: 1,
      mentions: 0,
      edges: 0,
    });
    const pending = readRecord("library", "pending", "Q-0001.json");
    assert.equal(pending.rawText, ingested.entries[0]?.raw);
    assert.equal(pending.detail, 'entry "k" has no title; cannot create a canonical source');
    assert.deepEqual(filesIn("library", "sources"), []);
    assert.deepEqual(filesIn("library", "imports"), ["I-0001.json"]);
    assert.deepEqual((await new FileLedger(root).check()).drift, []);
  });

  it("PRESERVE invalid import structure rejects all planned records without advancing counters", async () => {
    const before = new FileLedger(root).watermark();
    const outcome = await admit({
      importId: "invalid",
      text: [
        "@misc{missing, doi = {10.1000/missing}}",
        article({ key: "valid", doi: "10.1000/valid" }),
      ].join("\n"),
    });
    assert.equal(outcome.accepted, false);
    assert.ok(outcome.problems.some((problem) => problem.includes("id")));
    assert.ok(Object.values(outcome.counts).every((count) => count === 0));
    assert.deepEqual(filesIn("library", "sources"), []);
    assert.deepEqual(filesIn("library", "pending"), []);
    assert.deepEqual(filesIn("library", "imports"), []);
    assert.deepEqual(new FileLedger(root).watermark(), before);
    const next = await admit();
    assert.equal(next.accepted, true);
    assert.equal(next.entries[0]?.sourceId, "S-0001");
    assert.deepEqual((await new FileLedger(root).check()).drift, []);
  });
});

describe("declared descriptor fields of a .bib entry", () => {
  const text = [
    "@article{jeon2015,",
    "  title = {A Hybrid Finite Element Formulation},",
    "  doi = {10.1016/j.compstruc.2014.12.003},",
    "  issn = {0045-7949},",
    "  language = {English},",
    "  note = {Preprint, under review}",
    "}",
  ].join("\n");

  it("stores issn, language and note as descriptors that read back from the source", async () => {
    const outcome = await admit({ text });
    assert.equal(outcome.accepted, true);
    assert.deepEqual(filesIn("library", "descriptors"), ["D-0001.json"]);
    const record = readRecord(
      "library",
      "descriptors",
      "D-0001.json",
    ) as unknown as DescriptorRecord;
    assert.equal(record.sourceId, "S-0001");
    assert.deepEqual(record.fields, {
      issn: "0045-7949",
      language: "English",
      comments: "Preprint, under review",
    });
    const view = describeSource([record], "S-0001");
    assert.equal(view.language, "English");
    assert.equal(view.issn, "0045-7949");
    assert.equal(view.comments, "Preprint, under review");
  });
});

describe("the identity ladder through admission", () => {
  const bib = (key: string, fields: readonly string[]) =>
    `@article{${key},\n  ${[...fields, "year = 2021"].join(",\n  ")}\n}\n`;
  const second = (text: string) => {
    const ingested = ingestBibtex(text);
    return admitImport({
      root,
      importId: "I-0002",
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: {
        sources: [{ source: readRecord("library", "sources", "S-0001.json") as never }],
      },
      actor: ACTOR,
      ts: TS,
    });
  };

  it("keeps the declared ISSN beside the DOI and reuses the work that serial and title confirm", async () => {
    await admit({
      text: bib("first", [
        "title = {Wave propagation on adaptive grids}",
        "doi = {10.1000/first}",
        "issn = {1234-5678}",
      ]),
    });
    const source = readRecord("library", "sources", "S-0001.json");
    assert.deepEqual(
      (source.externalIds as { scheme: string; value: string }[]).map((id) => [
        id.scheme,
        id.value,
      ]),
      [
        ["doi", "10.1000/first"],
        ["issn", "1234-5678"],
      ],
    );

    const outcome = await second(
      bib("second", ["title = {Wave Propagation on Adaptive Grids}", "issn = {1234-5678}"]),
    );

    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(
      outcome.entries.map((entry) => [entry.action, entry.sourceId]),
      [["reused", "S-0001"]],
    );
    assert.equal(outcome.counts.sources, 0);
    assert.deepEqual(filesIn("library", "sources"), ["S-0001.json"]);
  });

  it("does not merge a second work of the same journal into the one the library holds", async () => {
    await admit({
      text: bib("first", [
        "title = {Wave propagation on adaptive grids}",
        "doi = {10.1000/first}",
        "issn = {1234-5678}",
      ]),
    });
    const outcome = await second(
      bib("second", ["title = {Mesh quality metrics revisited}", "issn = {1234-5678}"]),
    );

    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(
      outcome.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "no-identifier-match"]],
    );
    assert.equal(outcome.counts.sources, 0);
    assert.deepEqual(filesIn("library", "sources"), ["S-0001.json"]);
    assert.deepEqual(filesIn("library", "pending"), ["Q-0001.json"]);
  });
});
