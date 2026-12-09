/**
 * Resolution — ARCHITECTURE.md §22.2.2 step 3, ADR-0005.
 *
 * The resolver is a decision function: it never writes, never merges and never
 * creates a canonical source. It says "this entry is this existing source",
 * "this entry conflicts with one", "these are candidates" or "this needs an
 * explicit admission decision". An exact identifier is strong evidence only
 * when the metadata does not contradict it; a similar title only proposes a
 * candidate.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashText, type IngestedEntry } from "./ingest.js";
import {
  BIBLIOGRAPHIC_ID_SCHEME,
  type BibliographicIdAssertion,
  LIBRARY_RECORD_VERSION,
  type SourceRecord,
} from "./records.js";
import { type ExistingSource, resolveEntry } from "./resolve.js";

const ORIGIN = "import:I-0001@1";

function existing(
  id: string,
  options: {
    readonly doi?: string;
    readonly isbn?: string;
    readonly issn?: string;
    readonly arxiv?: string;
    readonly title?: string;
    readonly authorNames?: readonly string[];
    readonly rawDoi?: string;
    readonly year?: string;
  } = {},
): ExistingSource {
  const externalIds: BibliographicIdAssertion[] = [];
  if (options.doi !== undefined || options.rawDoi !== undefined) {
    externalIds.push({
      scheme: BIBLIOGRAPHIC_ID_SCHEME.doi,
      value: options.doi ?? (options.rawDoi as string),
      origin: ORIGIN,
    });
  }
  if (options.isbn !== undefined) {
    externalIds.push({ scheme: BIBLIOGRAPHIC_ID_SCHEME.isbn, value: options.isbn, origin: ORIGIN });
  }
  if (options.issn !== undefined) {
    externalIds.push({ scheme: BIBLIOGRAPHIC_ID_SCHEME.issn, value: options.issn, origin: ORIGIN });
  }
  if (options.arxiv !== undefined) {
    externalIds.push({
      scheme: BIBLIOGRAPHIC_ID_SCHEME.arxiv,
      value: options.arxiv,
      origin: ORIGIN,
    });
  }
  const versions =
    options.year === undefined
      ? undefined
      : [
          {
            recordVersion: LIBRARY_RECORD_VERSION as typeof LIBRARY_RECORD_VERSION,
            id: "V-0001",
            sourceId: id,
            versionKind: "publication" as const,
            issued: options.year,
            relations: [],
            assetIds: [],
            provenance: { importId: "I-0001", origin: ORIGIN },
          },
        ];
  const source: SourceRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id,
    title: options.title ?? "A Hybrid Finite Element Formulation",
    workKind: "article",
    externalIds,
    keywordLabels: [],
    collectionIds: [],
    provenance: { importId: "I-0001", origin: ORIGIN },
  };
  return {
    source,
    ...(options.authorNames === undefined ? {} : { authorNames: options.authorNames }),
    ...(versions === undefined ? {} : { versions }),
  };
}

function entry(fields: {
  readonly title?: string;
  readonly authors?: readonly string[];
  readonly year?: string;
  readonly doi?: string;
  readonly isbn?: string;
  readonly issn?: string;
  readonly arxiv?: string;
  readonly providerId?: string;
}): IngestedEntry {
  const raw = JSON.stringify(fields);
  return {
    position: 0,
    raw,
    rawHash: hashText(raw),
    fields,
    problems: [],
  };
}

describe("resolution by exact identifier", () => {
  it("reuses the source whose normalized DOI matches with compatible metadata", () => {
    const decision = resolveEntry({
      entry: entry({
        title: "A hybrid  finite-element formulation.",
        doi: "https://doi.org/10.1000/ABC",
      }),
      existing: [existing("S-0001", { doi: "10.1000/abc" })],
    });
    assert.deepEqual(decision, {
      kind: "reuse",
      sourceId: "S-0001",
      evidence: ["doi:10.1000/abc"],
    });
  });

  it("reuses by a normalized ISBN and by a normalized arXiv identifier", () => {
    assert.equal(
      resolveEntry({
        entry: entry({ title: "A Hybrid Finite Element Formulation", isbn: "978-3-16-148410-0" }),
        existing: [existing("S-0001", { isbn: "9783161484100" })],
      }).kind,
      "reuse",
    );
    assert.equal(
      resolveEntry({
        entry: entry({ title: "A Hybrid Finite Element Formulation", arxiv: "arXiv:2401.00001v2" }),
        existing: [existing("S-0001", { arxiv: "2401.00001" })],
      }).kind,
      "reuse",
    );
  });

  it("keeps a DOI match with a materially different title pending, never reused", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A completely different study", doi: "10.1000/abc" }),
      existing: [existing("S-0001", { doi: "10.1000/abc", title: "A Hybrid Formulation" })],
    });
    assert.equal(decision.kind, "pending");
    if (decision.kind !== "pending") return;
    assert.equal(decision.reason, "metadata-conflict");
    assert.deepEqual(
      decision.candidates.map((candidate) => candidate.sourceId),
      ["S-0001"],
    );
    assert.match(decision.detail ?? "", /title/);
  });

  it("keeps one identifier that matches two sources pending as ambiguous", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A Hybrid Finite Element Formulation", doi: "10.1000/abc" }),
      existing: [
        existing("S-0002", { doi: "10.1000/ABC" }),
        existing("S-0001", { doi: "10.1000/abc" }),
      ],
    });
    assert.equal(decision.kind, "pending");
    if (decision.kind !== "pending") return;
    assert.equal(decision.reason, "ambiguous-identifier");
    assert.deepEqual(
      decision.candidates.map((candidate) => candidate.sourceId),
      ["S-0001", "S-0002"],
    );
  });

  it("compares a value that cannot be normalized only as a raw exact string", () => {
    const decision = resolveEntry({
      entry: entry({ doi: "not-a-doi" }),
      existing: [existing("S-0001", { rawDoi: "not-a-doi", title: "Something else" })],
    });
    assert.equal(decision.kind, "reuse");
    if (decision.kind !== "reuse") return;
    assert.deepEqual(decision.evidence, ["doi:not-a-doi (raw)"]);
  });

  it("admits a declared identifier that matches no existing source", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A brand new study", doi: "10.1000/brand-new" }),
      existing: [existing("S-0001", { doi: "10.1000/abc" })],
    });
    assert.deepEqual(decision, {
      kind: "admit-new",
      evidence: ["no-canonical-match:doi:10.1000/brand-new"],
    });
  });

  for (const title of [undefined, "", "   "]) {
    it(`#62 keeps a new entry with missing title ${JSON.stringify(title)} pending even under explicit policy`, () => {
      const incoming = entry({
        ...(title === undefined ? {} : { title }),
        doi: "10.1000/brand-new",
      });
      const decision = resolveEntry({
        entry: { ...incoming, key: "missingTitle" },
        existing: [existing("S-0001", { doi: "10.1000/abc" })],
        policy: { admitWithoutIdentifier: true },
      });
      assert.deepEqual(decision, {
        kind: "pending",
        reason: "metadata-conflict",
        candidates: [],
        detail: 'entry "missingTitle" has no title; cannot create a canonical source',
      });
    });
  }

  it("PRESERVE missing title alone does not change existing exact DOI reuse", () => {
    assert.deepEqual(
      resolveEntry({
        entry: entry({ doi: "10.1000/abc" }),
        existing: [existing("S-0001", { doi: "10.1000/abc" })],
      }),
      { kind: "reuse", sourceId: "S-0001", evidence: ["doi:10.1000/abc"] },
    );
  });

  it("does not reuse when the unnormalizable values differ", () => {
    const decision = resolveEntry({
      entry: entry({ doi: "not-a-doi" }),
      existing: [existing("S-0001", { rawDoi: "also-not-a-doi", title: "Something else" })],
    });
    assert.equal(decision.kind, "pending");
  });
});

describe("candidates without an identifier", () => {
  it("proposes a candidate on an equal title key and never reuses", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A Hybrid Finite-Element Formulation." }),
      existing: [existing("S-0001", { title: "A hybrid finite element formulation" })],
    });
    assert.equal(decision.kind, "pending");
    if (decision.kind !== "pending") return;
    assert.equal(decision.reason, "no-identifier-match");
    assert.deepEqual(
      decision.candidates.map((candidate) => [candidate.sourceId, candidate.evidence]),
      [["S-0001", ["title-key-equal"]]],
    );
  });

  it("proposes a candidate on two shared author keys plus the same year", () => {
    const decision = resolveEntry({
      entry: entry({
        title: "A different but related title",
        authors: ["Jeon, H. M.", "Lee, Y."],
        year: "2015",
      }),
      existing: [
        existing("S-0001", {
          title: "A hybrid finite element formulation",
          authorNames: ["H. M. Jeon", "Y. Lee"],
          year: "2015-05-01",
        }),
      ],
    });
    assert.equal(decision.kind, "pending");
    if (decision.kind !== "pending") return;
    assert.deepEqual(
      decision.candidates.map((candidate) => [candidate.sourceId, candidate.evidence]),
      [["S-0001", ["shared-author-keys:2", "year-equal:2015"]]],
    );
  });

  it("PRESERVE two works that declare different DOIs are two works, whatever authors and year they share", () => {
    const decision = resolveEntry({
      entry: entry({
        title: "Part two of a series",
        authors: ["Jeon, H. M.", "Lee, Y."],
        year: "2015",
        doi: "10.1000/part-two",
      }),
      existing: [
        existing("S-0001", {
          title: "Part one of a series",
          authorNames: ["H. M. Jeon", "Y. Lee"],
          year: "2015",
          doi: "10.1000/part-one",
        }),
      ],
    });
    assert.deepEqual(decision, {
      kind: "admit-new",
      evidence: ["no-canonical-match:doi:10.1000/part-two"],
    });
  });

  it("still proposes the candidate when only one side declares a DOI", () => {
    const authors = { authors: ["Jeon, H. M.", "Lee, Y."], year: "2015" };
    const held = existing("S-0001", {
      title: "Part one of a series",
      authorNames: ["H. M. Jeon", "Y. Lee"],
      year: "2015",
    });
    const onlyEntry = resolveEntry({
      entry: entry({ title: "Part two", doi: "10.1000/part-two", ...authors }),
      existing: [held],
    });
    assert.equal(onlyEntry.kind, "pending");
  });

  it("does not propose a candidate when the declared years contradict", () => {
    const decision = resolveEntry({
      entry: entry({ title: "Unrelated", authors: ["Jeon, H. M.", "Lee, Y."], year: "1999" }),
      existing: [
        existing("S-0001", {
          title: "A hybrid finite element formulation",
          authorNames: ["H. M. Jeon", "Y. Lee"],
          year: "2015",
        }),
      ],
    });
    assert.equal(decision.kind, "pending");
    if (decision.kind !== "pending") return;
    assert.deepEqual(decision.candidates, []);
  });

  it("keeps an entry with no identifier and no candidate pending by default", () => {
    assert.deepEqual(
      resolveEntry({
        entry: entry({ title: "Nothing like the others" }),
        existing: [existing("S-0001")],
      }),
      { kind: "pending", reason: "no-identifier-match", candidates: [] },
    );
  });

  it("admits without an identifier only under an explicit policy", () => {
    assert.deepEqual(
      resolveEntry({
        entry: entry({ title: "Nothing like the others" }),
        existing: [existing("S-0001")],
        policy: { admitWithoutIdentifier: true },
      }),
      { kind: "admit-new", evidence: ["explicit admission policy"] },
    );
  });

  it("orders candidates by source id regardless of input order", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A hybrid finite element formulation" }),
      existing: [
        existing("S-0003", { title: "A Hybrid Finite Element Formulation" }),
        existing("S-0002", { title: "a hybrid finite-element formulation." }),
      ],
    });
    assert.equal(decision.kind, "pending");
    if (decision.kind !== "pending") return;
    assert.deepEqual(
      decision.candidates.map((candidate) => candidate.sourceId),
      ["S-0002", "S-0003"],
    );
  });

  it("is deterministic and does not mutate a frozen input", () => {
    const input = Object.freeze({
      entry: Object.freeze(
        entry({ title: "A hybrid finite element formulation", doi: "10.1000/abc" }),
      ),
      existing: Object.freeze([Object.freeze(existing("S-0001", { doi: "10.1000/abc" }))]),
    });
    const first = resolveEntry(input);
    const second = resolveEntry(input);
    assert.deepEqual(first, second);
    assert.equal(first.kind, "reuse");
  });
});

describe("the owner's identity ladder: DOI, ISSN, ISBN, URL, finally title", () => {
  it("uses the ISSN only together with the title: a journal is a container, not a work", () => {
    // ADR-0005 and the container-ISBN rule: a container identifier never merges two
    // different works. An ISSN names the journal that holds many works, so the serial
    // rung confirms a work only when the title agrees; a materially different title is
    // another work of the same journal and must abstain, never merge.
    const differing = resolveEntry({
      entry: entry({ title: "Some other title", issn: "1234-5678", year: "2020" }),
      existing: [
        existing("S-0001", { issn: "12345678", title: "A different title", year: "2021" }),
      ],
    });
    assert.deepEqual(differing, {
      kind: "pending",
      reason: "no-identifier-match",
      candidates: [],
    });

    const agreeing = resolveEntry({
      entry: entry({ title: "A different title", issn: "1234-5678" }),
      existing: [
        existing("S-0001", { issn: "12345678", title: "A different title", year: "2021" }),
      ],
    });
    assert.deepEqual(agreeing, {
      kind: "reuse",
      sourceId: "S-0001",
      evidence: ["issn:1234-5678", "title-key-equal"],
    });
  });

  it("reuses on the final rung when the title and the year agree and nothing else identifies it", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A hybrid finite-element formulation", year: "2020" }),
      existing: [
        existing("S-0001", { title: "A Hybrid Finite Element Formulation", year: "2020" }),
      ],
    });
    assert.equal(decision.kind, "reuse");
  });

  it("does not merge on the title rung when the years disagree", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A Hybrid Finite Element Formulation", year: "1999" }),
      existing: [
        existing("S-0001", { title: "A Hybrid Finite Element Formulation", year: "2020" }),
      ],
    });
    assert.notEqual(decision.kind, "reuse");
  });

  it("admits a work whose ISSN no source carries", () => {
    const decision = resolveEntry({
      entry: entry({ title: "Brand new", issn: "9999-9999" }),
      existing: [existing("S-0001", { issn: "1234-5678" })],
    });
    assert.equal(decision.kind, "admit-new");
  });
});

describe("the identity ladder's boundaries", () => {
  it("reuses the one work in that journal whose title agrees, not merely the first with the ISSN", () => {
    const decision = resolveEntry({
      entry: entry({ title: "Wave propagation on adaptive grids", issn: "1234-5678" }),
      existing: [
        existing("S-0001", { issn: "1234-5678", title: "Mesh quality metrics revisited" }),
        existing("S-0002", { issn: "1234-5678", title: "Wave Propagation on Adaptive Grids" }),
      ],
    });
    assert.deepEqual(decision, {
      kind: "reuse",
      sourceId: "S-0002",
      evidence: ["issn:1234-5678", "title-key-equal"],
    });
  });

  it("PRESERVE a shared ISSN with a different title is another work of that journal, never a merge", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A later study", issn: "1234-5678", doi: "10.1000/later" }),
      existing: [existing("S-0001", { issn: "1234-5678", title: "An earlier study" })],
    });
    assert.deepEqual(decision, {
      kind: "admit-new",
      evidence: ["no-canonical-match:doi:10.1000/later"],
    });
  });

  it("keeps a second work of a journal we already hold pending when it declares no work identifier", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A later study", issn: "1234-5678" }),
      existing: [existing("S-0001", { issn: "1234-5678", title: "An earlier study" })],
    });
    assert.deepEqual(decision, {
      kind: "pending",
      reason: "no-identifier-match",
      candidates: [],
    });
  });

  it("does not reuse on the title rung when the years disagree, and keeps the title as a candidate", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A Hybrid Finite Element Formulation", year: "1999" }),
      existing: [
        existing("S-0001", { title: "A hybrid finite-element formulation", year: "2020" }),
      ],
    });
    assert.deepEqual(decision, {
      kind: "pending",
      reason: "no-identifier-match",
      candidates: [{ sourceId: "S-0001", score: 60, evidence: ["title-key-equal"] }],
      detail: "1 candidate(s) without a matching identifier",
    });
  });

  it("confirms the title rung when only one of the two declares a year", () => {
    const sourceYear = resolveEntry({
      entry: entry({ title: "A Hybrid Finite Element Formulation" }),
      existing: [
        existing("S-0001", { title: "A hybrid finite-element formulation", year: "2020" }),
      ],
    });
    assert.deepEqual(sourceYear, {
      kind: "reuse",
      sourceId: "S-0001",
      evidence: ["title-key-equal", "year-absent"],
    });
    const entryYear = resolveEntry({
      entry: entry({ title: "A Hybrid Finite Element Formulation", year: "2020" }),
      existing: [existing("S-0001", { title: "A hybrid finite-element formulation" })],
    });
    assert.deepEqual(entryYear, {
      kind: "reuse",
      sourceId: "S-0001",
      evidence: ["title-key-equal", "year-absent"],
    });
  });

  it("PRESERVE an equal title with no declared year on either side stays a candidate", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A Hybrid Finite-Element Formulation." }),
      existing: [existing("S-0001", { title: "A hybrid finite element formulation" })],
    });
    assert.deepEqual(decision, {
      kind: "pending",
      reason: "no-identifier-match",
      candidates: [{ sourceId: "S-0001", score: 60, evidence: ["title-key-equal"] }],
      detail: "1 candidate(s) without a matching identifier",
    });
  });

  it("keeps a title-only entry that matches no title pending with the candidates it does have", () => {
    const decision = resolveEntry({
      entry: entry({
        title: "A hybrid finite element formulation for plates",
        authors: ["Jeon, H. M.", "Lee, Y."],
        year: "2015",
      }),
      existing: [
        existing("S-0001", {
          title: "A hybrid finite element formulation",
          authorNames: ["H. M. Jeon", "Y. Lee"],
          year: "2015",
        }),
      ],
    });
    assert.deepEqual(decision, {
      kind: "pending",
      reason: "no-identifier-match",
      candidates: [
        { sourceId: "S-0001", score: 40, evidence: ["shared-author-keys:2", "year-equal:2015"] },
      ],
      detail: "1 candidate(s) without a matching identifier",
    });
  });

  it("refuses to choose between two sources whose title and year both agree", () => {
    const decision = resolveEntry({
      entry: entry({ title: "A Hybrid Finite Element Formulation", year: "2020" }),
      existing: [
        existing("S-0001", { title: "A hybrid finite-element formulation", year: "2020" }),
        existing("S-0002", { title: "A Hybrid Finite-Element Formulation", year: "2020" }),
      ],
    });
    assert.equal(decision.kind, "pending");
    if (decision.kind !== "pending") return;
    assert.deepEqual(
      decision.candidates.map((candidate) => candidate.sourceId),
      ["S-0001", "S-0002"],
    );
  });
});
