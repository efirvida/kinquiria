/**
 * Library record contracts (§22.2.1, ADR-0005).
 *
 * These tests pin the wire shapes the ingestion path must produce. They assert
 * the rules the contract names, not internal structure: an entity identity is
 * internal and stable, external identifiers are provenance-carrying assertions,
 * work/version/asset are distinct, and validation collects problems instead of
 * throwing.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ASSET_MEDIA_TYPE,
  AUTHOR_ROLE,
  BIBLIOGRAPHIC_ID_SCHEME,
  CITATION_RELATION,
  CONCEPT_EQUIVALENCE_KIND,
  IMPORT_FORMAT,
  LIBRARY_RECORD_VERSION,
  PENDING_REASON,
  VERSION_KIND,
  VERSION_RELATION_KIND,
  validateAssetRecord,
  validateAuthorRecord,
  validateAuthorshipRecord,
  validateCitationEdgeRecord,
  validateCitationMentionRecord,
  validateCollectionRecord,
  validateConceptRecord,
  validateImportRecord,
  validateKeywordLabelRecord,
  validatePendingRecord,
  validateSourceRecord,
  validateSourceVersionRecord,
} from "./records.js";

const ORIGIN = "import:I-0001@1";
const HASH = `sha256:${"a".repeat(64)}`;
const LOCATOR = {
  assetId: HASH,
  selectors: [
    {
      type: "FragmentSelector" as const,
      conformsTo: "http://tools.ietf.org/rfc/rfc3778" as const,
      value: "page=3&viewrect=10,20,300,40",
    },
  ],
};

function source(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "S-0001",
    title: "A hybrid finite element formulation",
    workKind: "article",
    externalIds: [{ scheme: BIBLIOGRAPHIC_ID_SCHEME.doi, value: "10.1000/abc", origin: ORIGIN }],
    keywordLabels: ["K-0001"],
    collectionIds: [],
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function version(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "V-0001",
    sourceId: "S-0001",
    versionKind: VERSION_KIND.publication,
    title: "A hybrid finite element formulation",
    relations: [],
    assetIds: ["A-0001"],
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function asset(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "A-0001",
    sourceVersionId: "V-0001",
    mediaType: ASSET_MEDIA_TYPE.pdf,
    byteHash: HASH,
    bytes: 1024,
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function author(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "P-0001",
    displayName: "Jane Q. Researcher",
    familyName: "Researcher",
    givenName: "Jane Q.",
    orcids: [],
    aliases: [],
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function authorship(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "H-0001",
    sourceVersionId: "V-0001",
    authorId: "P-0001",
    position: 1,
    role: AUTHOR_ROLE.author,
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function keywordLabel(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "K-0001",
    label: "finite elements",
    vocabulary: "author-keywords",
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function concept(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "N-0001",
    preferredLabel: "finite element method",
    equivalences: [
      { labelId: "K-0001", kind: CONCEPT_EQUIVALENCE_KIND.explicit, approvedBy: "human:owner" },
    ],
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function collection(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "L-0001",
    name: "Plate benchmarks",
    provenance: { importId: "I-0001", origin: ORIGIN },
    ...overrides,
  };
}

function mention(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "M-0001",
    rawText: "Jeon, Lee, Lee & Bathe (2015), Computers & Structures 151, 1-14.",
    citingVersionId: "V-0002",
    position: 3,
    locator: LOCATOR,
    importId: "I-0002",
    payloadHash: HASH,
    ...overrides,
  };
}

function edge(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "E-0001",
    citingVersionId: "V-0002",
    citedSourceId: "S-0001",
    relation: CITATION_RELATION.cites,
    mentionIds: ["M-0001"],
    provenance: { importId: "I-0002", origin: "import:I-0002@3" },
    ...overrides,
  };
}

function pending(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "Q-0001",
    reason: PENDING_REASON.unresolvedMention,
    rawText: "Some ambiguous reference",
    payloadHash: HASH,
    importId: "I-0002",
    position: 7,
    candidateIds: ["S-0009"],
    detail: "two candidate sources with close titles",
    ...overrides,
  };
}

function importRecord(overrides: Record<string, unknown> = {}) {
  return {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "I-0001",
    format: IMPORT_FORMAT.bibtex,
    adapterVersion: "adapter.bibtex.v1",
    inputName: "library.bib",
    payloadHash: HASH,
    entries: 3,
    admittedAt: "2026-10-17T12:00:00.000Z",
    ...overrides,
  };
}

describe("library record version", () => {
  it("pins the record contract version", () => {
    assert.equal(LIBRARY_RECORD_VERSION, "library-record.v1");
  });

  it("rejects an unknown major version", () => {
    const problems = validateSourceRecord(source({ recordVersion: "library-record.v2" }));
    assert.equal(problems.length, 1);
    assert.equal(problems[0]?.path, "recordVersion");
    assert.match(problems[0]?.message ?? "", /library-record\.v1/);
  });

  it("collects every problem instead of throwing on the first one", () => {
    const problems = validateSourceRecord(
      source({ id: "", title: "  ", externalIds: [{ scheme: "nope", value: "" }] }),
    );
    const paths = problems.map((problem) => problem.path);
    assert.ok(paths.includes("id"), JSON.stringify(problems));
    assert.ok(paths.includes("title"), JSON.stringify(problems));
    assert.ok(paths.includes("externalIds[0].scheme"), JSON.stringify(problems));
    assert.ok(paths.includes("externalIds[0].value"), JSON.stringify(problems));
    assert.ok(paths.includes("externalIds[0].origin"), JSON.stringify(problems));
  });

  it("rejects a non-object record", () => {
    assert.deepEqual(validateSourceRecord(null), [{ path: "", message: "must be an object" }]);
  });
});

describe("source record", () => {
  it("validates explicit identifier status and keeps legacy missing status unverified", () => {
    for (const validationStatus of ["declared", "normalized", "externally-verified"]) {
      assert.deepEqual(
        validateSourceRecord(
          source({
            externalIds: [
              {
                scheme: "doi",
                value: "10.1000/abc",
                origin: ORIGIN,
                validationStatus,
              },
            ],
          }),
        ),
        [],
      );
    }
    assert.deepEqual(
      validateSourceRecord(source()),
      [],
      "legacy records remain readable without inventing a status",
    );
    assert.deepEqual(
      validateSourceRecord(
        source({
          externalIds: [
            {
              scheme: "doi",
              value: "10.1000/abc",
              origin: ORIGIN,
              validationStatus: "trusted",
            },
          ],
        }),
      ),
      [
        {
          path: "externalIds[0].validationStatus",
          message: "unknown identifier validation status",
        },
      ],
    );
    assert.deepEqual(
      validateAuthorRecord(
        author({
          orcids: [
            {
              scheme: "orcid",
              value: "0000-0002-1825-0097",
              origin: ORIGIN,
              validationStatus: "trusted",
            },
          ],
        }),
      ),
      [{ path: "orcids[0].validationStatus", message: "unknown identifier validation status" }],
    );
  });

  it("accepts a minimal source with a normalized external identifier assertion", () => {
    assert.deepEqual(validateSourceRecord(source()), []);
  });

  it("requires an internal id, never an external identifier as the key", () => {
    const problems = validateSourceRecord(source({ id: "10.1000/abc" }));
    assert.equal(problems.length, 1);
    assert.equal(problems[0]?.path, "id");
    assert.match(problems[0]?.message ?? "", /stable internal id/);
  });

  it("keeps identifiers as assertions with origin, not bare strings", () => {
    const problems = validateSourceRecord(source({ externalIds: ["10.1000/abc"] }));
    assert.deepEqual(problems, [{ path: "externalIds[0]", message: "must be an object" }]);
  });

  it("accepts several external schemes and rejects an unknown one", () => {
    const ok = validateSourceRecord(
      source({
        externalIds: [
          { scheme: BIBLIOGRAPHIC_ID_SCHEME.doi, value: "10.1000/abc", origin: ORIGIN },
          { scheme: BIBLIOGRAPHIC_ID_SCHEME.arxiv, value: "2401.00001", origin: ORIGIN },
          { scheme: BIBLIOGRAPHIC_ID_SCHEME.isbn, value: "978-3-16-148410-0", origin: ORIGIN },
        ],
      }),
    );
    assert.deepEqual(ok, []);
    const bad = validateSourceRecord(
      source({ externalIds: [{ scheme: "pubmed", value: "1", origin: ORIGIN }] }),
    );
    assert.deepEqual(bad, [
      { path: "externalIds[0].scheme", message: "unknown identifier scheme" },
    ]);
  });

  it("requires keyword labels and collections to reference records, not inline values", () => {
    const problems = validateSourceRecord(
      source({ keywordLabels: [{ label: "finite elements" }], collectionIds: [""] }),
    );
    assert.deepEqual(problems, [
      { path: "keywordLabels[0]", message: "must be a record id string" },
      {
        path: "collectionIds[0]",
        message: "must be a stable internal id like C-0001 (uppercase, hyphen, 4+ digit suffix)",
      },
    ]);
  });

  it("rejects an unknown work kind", () => {
    assert.deepEqual(validateSourceRecord(source({ workKind: "tweet" })), [
      { path: "workKind", message: "unknown work kind" },
    ]);
  });
});

describe("source version and asset", () => {
  it("validates optional version bibliography without requiring a legacy migration", () => {
    assert.deepEqual(validateSourceVersionRecord(version()), []);
    for (const field of ["entryType", "container", "volume", "pages", "publisher"]) {
      assert.deepEqual(validateSourceVersionRecord(version({ [field]: "declared value" })), []);
      for (const invalid of [" ", 17, null]) {
        assert.deepEqual(validateSourceVersionRecord(version({ [field]: invalid })), [
          { path: field, message: "must be a non-empty string" },
        ]);
      }
    }
  });
  it("accepts a publication version of one source", () => {
    assert.deepEqual(validateSourceVersionRecord(version()), []);
  });

  it("accepts a declared issue date and rejects an empty one", () => {
    assert.deepEqual(validateSourceVersionRecord(version({ issued: "2015-03-01" })), []);
    assert.deepEqual(validateSourceVersionRecord(version({ issued: " " })), [
      { path: "issued", message: "must be a non-empty string" },
    ]);
  });

  it("requires a version relation to name another version, never itself", () => {
    const problems = validateSourceVersionRecord(
      version({
        relations: [
          { kind: VERSION_RELATION_KIND.preprintOf, targetVersionId: "V-0001" },
          { kind: "supersedes", targetVersionId: "V-0003" },
        ],
      }),
    );
    assert.deepEqual(problems, [
      {
        path: "relations[0].targetVersionId",
        message: "a version relation cannot target the version itself",
      },
      { path: "relations[1].kind", message: "unknown version relation kind" },
    ]);
  });

  it("requires a content-addressed byte hash for the consulted asset", () => {
    assert.deepEqual(validateAssetRecord(asset()), []);
    assert.deepEqual(validateAssetRecord(asset({ byteHash: "md5:abc" })), [
      { path: "byteHash", message: "must be a sha256 hash of the exact consulted bytes" },
    ]);
    assert.deepEqual(validateAssetRecord(asset({ mediaType: "application/x-unknown" })), [
      { path: "mediaType", message: "unknown media type" },
    ]);
  });
});

describe("authors and authorships", () => {
  it("accepts an author with no ORCID without inventing one", () => {
    assert.deepEqual(validateAuthorRecord(author()), []);
  });

  it("accepts a validated ORCID alias and rejects a non-ORCID entry in orcids", () => {
    assert.deepEqual(
      validateAuthorRecord(
        author({
          orcids: [
            {
              scheme: BIBLIOGRAPHIC_ID_SCHEME.orcid,
              value: "0000-0002-1825-0097",
              origin: "human:owner",
            },
          ],
        }),
      ),
      [],
    );
    assert.deepEqual(
      validateAuthorRecord(
        author({
          orcids: [{ scheme: BIBLIOGRAPHIC_ID_SCHEME.doi, value: "10.1/x", origin: ORIGIN }],
        }),
      ),
      [{ path: "orcids[0].scheme", message: "must be the orcid scheme" }],
    );
  });

  it("rejects an ORCID that is not in canonical form", () => {
    assert.deepEqual(
      validateAuthorRecord(
        author({
          orcids: [
            { scheme: BIBLIOGRAPHIC_ID_SCHEME.orcid, value: "0000000218250097", origin: ORIGIN },
          ],
        }),
      ),
      [{ path: "orcids[0].value", message: "must be a canonical ORCID identifier" }],
    );
  });

  it("requires a positive authorship position and a known role", () => {
    assert.deepEqual(validateAuthorshipRecord(authorship()), []);
    assert.deepEqual(validateAuthorshipRecord(authorship({ position: 0 })), [
      { path: "position", message: "must be a positive integer" },
    ]);
    assert.deepEqual(validateAuthorshipRecord(authorship({ role: "translator" })), [
      { path: "role", message: "unknown authorship role" },
    ]);
  });
});

describe("keyword labels and concepts", () => {
  it("keeps the raw label with its vocabulary", () => {
    assert.deepEqual(validateKeywordLabelRecord(keywordLabel()), []);
    assert.deepEqual(validateKeywordLabelRecord(keywordLabel({ label: "" })), [
      { path: "label", message: "must be a non-empty string" },
    ]);
  });

  it("requires concept equivalence to be explicit and attributed", () => {
    assert.deepEqual(validateConceptRecord(concept()), []);
    assert.deepEqual(
      validateConceptRecord(concept({ equivalences: [{ labelId: "K-0001", kind: "implicit" }] })),
      [
        { path: "equivalences[0].kind", message: "unknown equivalence kind" },
        { path: "equivalences[0].approvedBy", message: "must be a non-empty string" },
      ],
    );
  });

  it("accepts a collection with a name", () => {
    assert.deepEqual(validateCollectionRecord(collection()), []);
    assert.deepEqual(validateCollectionRecord(collection({ name: " " })), [
      { path: "name", message: "must be a non-empty string" },
    ]);
  });
});

describe("citations: mention and edge stay separate", () => {
  it("keeps an unresolved mention with raw text, position, locator and import origin", () => {
    assert.deepEqual(validateCitationMentionRecord(mention()), []);
    const problems = validateCitationMentionRecord(
      mention({ rawText: "", position: -1, payloadHash: "sha1:x" }),
    );
    assert.deepEqual(problems, [
      { path: "rawText", message: "must be a non-empty string" },
      { path: "position", message: "must be a non-negative integer" },
      { path: "payloadHash", message: "must be a sha256 hash" },
    ]);
  });

  it("allows an import mention without a document locator, but rejects a partial one", () => {
    const { locator: _omitted, ...importMention } = mention();
    assert.deepEqual(validateCitationMentionRecord(importMention), []);
    const problems = validateCitationMentionRecord(
      mention({ locator: { assetId: "", selectors: [] } }),
    );
    assert.deepEqual(
      problems.map((problem) => problem.path),
      ["locator.assetId", "locator.selectors"],
    );
  });

  it("records the resolved edge on a mention and rejects a malformed one", () => {
    assert.deepEqual(validateCitationMentionRecord(mention({ edgeId: "E-0001" })), []);
    assert.deepEqual(validateCitationMentionRecord(mention({ edgeId: "edge/1" })), [
      {
        path: "edgeId",
        message: "must be a stable internal id like C-0001 (uppercase, hyphen, 4+ digit suffix)",
      },
    ]);
  });

  it("requires an edge to name a cited source and to keep mentions as evidence", () => {
    assert.deepEqual(validateCitationEdgeRecord(edge()), []);
    assert.deepEqual(validateCitationEdgeRecord(edge({ citedSourceId: "", mentionIds: [1] })), [
      { path: "citedSourceId", message: "must be a non-empty string" },
      { path: "mentionIds[0]", message: "must be a record id string" },
    ]);
  });

  it("never guesses a cited version: absent version is valid, empty string is not", () => {
    assert.deepEqual(validateCitationEdgeRecord(edge({ citedVersionId: undefined })), []);
    assert.deepEqual(validateCitationEdgeRecord(edge({ citedVersionId: "" })), [
      { path: "citedVersionId", message: "must be a non-empty string when present" },
    ]);
  });

  it("rejects an unknown citation relation", () => {
    assert.deepEqual(validateCitationEdgeRecord(edge({ relation: "supports" })), [
      { path: "relation", message: "unknown citation relation" },
    ]);
  });
});

describe("pending and import records", () => {
  it("validates optional pending citing-version ids and preserves records without one", () => {
    assert.deepEqual(validatePendingRecord(pending()), []);
    assert.deepEqual(validatePendingRecord(pending({ citingVersionId: "V-0001" })), []);
    for (const citingVersionId of ["10.1000/external", "", null, 17]) {
      assert.deepEqual(validatePendingRecord(pending({ citingVersionId })), [
        {
          path: "citingVersionId",
          message: "must be a stable internal id like C-0001 (uppercase, hyphen, 4+ digit suffix)",
        },
      ]);
    }
  });

  it("PRESERVE legacy records coexist with additive identity and retained-input fields", () => {
    assert.deepEqual(validateSourceRecord(source()), []);
    assert.deepEqual(validateSourceRecord(source({ isbnScope: "container" })), []);
    assert.deepEqual(validateSourceRecord(source({ isbnScope: "unknown" })), [
      { path: "isbnScope", message: "unknown ISBN scope" },
    ]);
    assert.deepEqual(validatePendingRecord(pending()), []);
    assert.deepEqual(validatePendingRecord(pending({ identityKey: HASH, titleKey: "title" })), []);
    assert.deepEqual(validateImportRecord(importRecord()), []);
    const entry = {
      position: 0,
      rawText: "original entry",
      rawHash: HASH,
      assertions: [
        { scheme: "doi", value: "10.1000/abc", origin: ORIGIN, validationStatus: "normalized" },
      ],
    };
    assert.deepEqual(validateImportRecord(importRecord({ entryRecords: [entry] })), []);
    assert.deepEqual(
      validateImportRecord(importRecord({ entryRecords: [{ ...entry, position: -1 }] })),
      [{ path: "entryRecords[0].position", message: "must be a non-negative integer" }],
    );
    assert.deepEqual(
      validateImportRecord(importRecord({ entryRecords: [{ ...entry, rawHash: "bad" }] })),
      [{ path: "entryRecords[0].rawHash", message: "must be a sha256 hash" }],
    );
    assert.deepEqual(
      validateImportRecord(importRecord({ entryRecords: [{ ...entry, assertions: ["doi"] }] })),
      [{ path: "entryRecords[0].assertions[0]", message: "must be an object" }],
    );
  });
  it("keeps an unresolved reference pending with candidates and a reason", () => {
    assert.deepEqual(validatePendingRecord(pending()), []);
    assert.deepEqual(validatePendingRecord(pending({ reason: "guess", candidateIds: [null] })), [
      { path: "reason", message: "unknown pending reason" },
      { path: "candidateIds[0]", message: "must be a record id string" },
    ]);
  });

  it("records the provider and the coverage of a recorded provider response", () => {
    assert.deepEqual(
      validateImportRecord(importRecord({ provider: "crossref", coverage: { returned: 0 } })),
      [],
    );
    assert.deepEqual(
      validateImportRecord(importRecord({ provider: "", coverage: { returned: -2 } })),
      [
        { path: "provider", message: "must be a non-empty string" },
        { path: "coverage.returned", message: "must be a non-negative integer" },
      ],
    );
  });

  it("keeps import-scoped citation keys as aliases with the entry hash", () => {
    assert.deepEqual(
      validateImportRecord(
        importRecord({ aliases: [{ position: 0, key: "jeon2015", rawHash: HASH }] }),
      ),
      [],
    );
    assert.deepEqual(
      validateImportRecord(importRecord({ aliases: [{ position: -1, key: "", rawHash: "x" }] })),
      [
        { path: "aliases[0].position", message: "must be a non-negative integer" },
        { path: "aliases[0].key", message: "must be a non-empty string" },
        { path: "aliases[0].rawHash", message: "must be a sha256 hash" },
      ],
    );
  });

  it("records the import attempt with format, adapter version and payload hash", () => {
    assert.deepEqual(validateImportRecord(importRecord()), []);
    assert.deepEqual(
      validateImportRecord(importRecord({ format: "xml", payloadHash: "x", entries: -1 })),
      [
        { path: "format", message: "unknown import format" },
        { path: "payloadHash", message: "must be a sha256 hash" },
        { path: "entries", message: "must be a non-negative integer" },
      ],
    );
  });
});
