import assert from "node:assert/strict";

function firstProblem(problems: readonly ValidationProblem[]): ValidationProblem {
  assert.ok(problems.length > 0, "expected at least one problem");
  return problems[0] as ValidationProblem;
}

import { describe, it } from "node:test";
import type { EntityRef } from "@gentle-science/core";
import {
  CANONICALIZATION_VERSION,
  canonicalJson,
  type FileChange,
  type RevisionRecord,
  revisionHash,
  TRANSACTION_PHASE,
  type TransactionRecord,
  type ValidationProblem,
  validateExternalIdAssertion,
  validateRevisionRecord,
  validateTransactionRecord,
} from "./transactions.js";

const claimRef: EntityRef = { kind: "claim", id: "C-0001" };

const validRevision: RevisionRecord = {
  entity: claimRef,
  revision: "C-0001@1",
  canonicalHash: `sha256:${"a".repeat(64)}`,
  byteHash: `sha256:${"b".repeat(64)}`,
  canonicalization: CANONICALIZATION_VERSION,
};

const replaceChange: FileChange = {
  path: "claims/C-0001.json",
  operation: "replace",
  baseByteHash: `sha256:${"b".repeat(64)}`,
  newByteHash: `sha256:${"c".repeat(64)}`,
  newCanonicalHash: `sha256:${"d".repeat(64)}`,
  snapshotRef: "snapshots/tx-0001/C-0001.json",
};

const validTransaction: TransactionRecord = {
  schemaVersion: 1,
  transactionId: "tx-0001",
  phase: TRANSACTION_PHASE.prepare,
  ts: "2026-10-17T12:00:00Z",
  author: { id: "agent-1", session: "ses-77" },
  baseRevisions: [validRevision],
  changes: [replaceChange],
  canonicalization: CANONICALIZATION_VERSION,
};

describe("canonical JSON and revision hashing", () => {
  it("is key-order independent", () => {
    assert.equal(canonicalJson({ b: 1, a: 2 }), canonicalJson({ a: 2, b: 1 }));
  });

  it("is whitespace independent", () => {
    assert.equal(canonicalJson({ a: 1 }), canonicalJson({ a: 1 }).trim());
  });

  it("excludes the revision's own hash fields from the hash input", () => {
    const content = { id: "C-0001", text: "x", canonicalHash: "sha256:to-be-overwritten" };
    const withoutField = { id: "C-0001", text: "x" };
    assert.equal(revisionHash(content), revisionHash(withoutField));
  });

  it("produces a sha256-prefixed digest", () => {
    assert.match(revisionHash({ id: "C-0001" }), /^sha256:[0-9a-f]{64}$/);
  });
});

describe("validateRevisionRecord", () => {
  it("accepts a well-formed revision record", () => {
    assert.deepEqual(validateRevisionRecord(validRevision), []);
  });

  it("rejects a non-sha256 canonical hash", () => {
    const bad = { ...validRevision, canonicalHash: "md5:abc" };
    const problems = validateRevisionRecord(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /canonicalHash/);
  });

  it("rejects an unknown canonicalization rule", () => {
    const bad = { ...validRevision, canonicalization: "canonical-json.v0" };
    const problems = validateRevisionRecord(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /canonicalization/);
  });

  it("rejects an unknown entity kind", () => {
    const bad = { ...validRevision, entity: { kind: "paper", id: "P-1" } };
    const problems = validateRevisionRecord(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /entity\.kind/);
  });
});

describe("validateTransactionRecord", () => {
  it("accepts a well-formed prepare record", () => {
    assert.deepEqual(validateTransactionRecord(validTransaction), []);
  });

  it("rejects an unknown phase", () => {
    const bad = { ...validTransaction, phase: "commit-but-different" };
    const problems = validateTransactionRecord(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.phase/);
  });

  it("rejects absolute or escaping paths", () => {
    const escaped = {
      ...validTransaction,
      changes: [{ ...replaceChange, path: "../outside.json" }],
    };
    const absolute = {
      ...validTransaction,
      changes: [{ ...replaceChange, path: "/etc/passwd" }],
    };
    assert.equal(validateTransactionRecord(escaped).length, 1);
    assert.equal(validateTransactionRecord(absolute).length, 1);
  });

  it("rejects a transaction with no changes", () => {
    const bad = { ...validTransaction, changes: [] };
    const problems = validateTransactionRecord(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.changes/);
  });

  it("rejects a replace with no new content hashes", () => {
    const bad = {
      ...validTransaction,
      changes: [{ ...replaceChange, newByteHash: undefined }],
    };
    const problems = validateTransactionRecord(bad);
    assert.ok(problems.length >= 1);
    assert.match(firstProblem(problems).path, /newByteHash/);
  });

  it("rejects a commit that reuses no recorded transaction identity", () => {
    const bad = { ...validTransaction, transactionId: "" };
    const problems = validateTransactionRecord(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /transactionId/);
  });
});

describe("validateExternalIdAssertion", () => {
  it("accepts a DOI assertion with provenance", () => {
    const ok = {
      scheme: "doi",
      value: "10.1016/j.compstruc.2014.09.004",
      provenance: "import:bib-2026-10",
    };
    assert.deepEqual(validateExternalIdAssertion(ok), []);
  });

  it("rejects an unknown scheme", () => {
    const bad = { scheme: "issn", value: "0044-2275", provenance: "import:bib-2026-10" };
    const problems = validateExternalIdAssertion(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /scheme/);
  });

  it("rejects an assertion without provenance", () => {
    const bad = { scheme: "doi", value: "10.1016/j.compstruc.2014.09.004" };
    const problems = validateExternalIdAssertion(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /provenance/);
  });

  it("rejects a DOI value that is not a DOI", () => {
    const bad = { scheme: "doi", value: "not-a-doi", provenance: "import:bib-2026-10" };
    const problems = validateExternalIdAssertion(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /value/);
  });
});
