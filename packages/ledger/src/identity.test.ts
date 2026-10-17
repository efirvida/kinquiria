import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EntityRef } from "@gentle-science/core";
import type { ValidationProblem } from "./transactions.js";

function firstProblem(problems: readonly ValidationProblem[]): ValidationProblem {
  assert.ok(problems.length > 0, "expected at least one problem");
  return problems[0] as ValidationProblem;
}

import {
  IDENTITY_EVENT_VERSION,
  type IdentityEvent,
  MERGE_SPLIT_KIND,
  type ReAdmissionReceipt,
  validateIdentityEvent,
  validateInternalId,
} from "./identity.js";

function entityRef(kind: string, id: string): EntityRef {
  return { kind: kind as EntityRef["kind"], id };
}

const validMerge: IdentityEvent = {
  schemaVersion: IDENTITY_EVENT_VERSION,
  id: "ide-0001",
  kind: MERGE_SPLIT_KIND.merge,
  ts: "2026-10-17T12:00:00Z",
  actor: { id: "agent-1", session: "ses-77" },
  subject: entityRef("source", "S-0001"),
  sources: [entityRef("source", "S-0002")],
  reason: "same work referenced under two citekeys",
  mapping: [{ from: "S-0002", to: ["S-0001"] }],
  baseRevisions: [
    { kind: "source", id: "S-0001", revision: "sha256:a" },
    { kind: "source", id: "S-0002", revision: "sha256:b" },
  ],
};

const validSplit: IdentityEvent = {
  schemaVersion: IDENTITY_EVENT_VERSION,
  id: "ide-0002",
  kind: MERGE_SPLIT_KIND.split,
  ts: "2026-10-17T12:05:00Z",
  actor: { id: "agent-1" },
  subject: entityRef("source", "S-0001"),
  sources: [entityRef("source", "S-0003"), entityRef("source", "S-0004")],
  reason: "the merged record covered two distinct works",
  mapping: [{ from: "S-0001", to: ["S-0003", "S-0004"] }],
  baseRevisions: [{ kind: "source", id: "S-0001", revision: "sha256:a" }],
  note: "reverse of ide-0001",
};

describe("validateIdentityEvent", () => {
  it("accepts a valid merge and a valid split", () => {
    assert.deepEqual(validateIdentityEvent(validMerge), []);
    assert.deepEqual(validateIdentityEvent(validSplit), []);
  });

  it("rejects an unknown kind", () => {
    const bad = { ...validMerge, kind: "fold" };
    const problems = validateIdentityEvent(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.kind/);
  });

  it("rejects an unparseable timestamp", () => {
    const bad = { ...validMerge, ts: "not-a-date" };
    const problems = validateIdentityEvent(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.ts/);
  });

  it("rejects an empty reason", () => {
    const bad = { ...validMerge, reason: "" };
    const problems = validateIdentityEvent(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.reason/);
  });

  it("rejects an empty mapping", () => {
    const bad = { ...validMerge, mapping: [] };
    const problems = validateIdentityEvent(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.mapping/);
  });

  it("rejects a mapping entry with an empty target list", () => {
    const bad = { ...validMerge, mapping: [{ from: "S-0002", to: [] }] };
    const problems = validateIdentityEvent(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.mapping\[0\]/);
  });

  it("rejects an unknown entity kind in sources", () => {
    const bad = { ...validMerge, sources: [entityRef("paper", "P-0001")] };
    const problems = validateIdentityEvent(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).path, /\.sources\[0\]/);
  });

  it("rejects a merge whose subject is also a source of the merge", () => {
    const bad = { ...validMerge, sources: [entityRef("source", "S-0001")] };
    const problems = validateIdentityEvent(bad);
    assert.equal(problems.length, 1);
    assert.match(firstProblem(problems).message, /its own sources/);
  });
});

describe("validateInternalId (identity is internal; external ids are assertions)", () => {
  it("accepts well-formed internal ids", () => {
    assert.deepEqual(validateInternalId("C-0001"), []);
    assert.deepEqual(validateInternalId("S-0123"), []);
    assert.deepEqual(validateInternalId("MEMORY-ENTRY-0042"), []);
  });

  it("rejects malformed ids", () => {
    for (const bad of ["c-1", "C1", "C-001", "", "1C-0001"]) {
      assert.equal(
        validateInternalId(bad).length,
        1,
        `expected rejection of ${JSON.stringify(bad)}`,
      );
    }
  });
});

describe("ReAdmissionReceipt (replay never inflates canonical counts)", () => {
  const receipt: ReAdmissionReceipt = {
    inputKey: "import:bib-2026-10:entry:17",
    admittedAt: "2026-10-17T12:10:00Z",
    entityRef: entityRef("source", "S-0001"),
    countsUnchanged: true,
  };
  it("is compile-time pinned with countsUnchanged true", () => {
    assert.equal(receipt.countsUnchanged, true);
  });
});
