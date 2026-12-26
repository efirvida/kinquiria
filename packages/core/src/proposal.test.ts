import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateProposal, validateProposalDecision } from "./proposal.js";

const REV = `sha256:${"a".repeat(64)}`;

function proposal(overrides: Record<string, unknown> = {}): unknown {
  return {
    schemaVersion: 1,
    kind: "proposal",
    id: "P-1",
    ts: "2026-10-25T12:00:00Z",
    author: { id: "agent:harness", kind: "agent" },
    target: { path: "notes/load.md" },
    change: {
      type: "replace",
      quote: "old text",
      prefix: "a ",
      suffix: " b",
      replacement: "new text",
    },
    reads: [{ path: "notes/load.md", revision: REV }],
    ...overrides,
  };
}

function decision(overrides: Record<string, unknown> = {}): unknown {
  return {
    schemaVersion: 1,
    kind: "proposal-decision",
    id: "D-1",
    proposalId: "P-1",
    ts: "2026-10-25T12:05:00Z",
    decidedBy: "person",
    decision: "accepted",
    agentWritten: true,
    resultRevision: REV,
    ...overrides,
  };
}

const paths = (value: unknown, check: (v: unknown) => readonly { path: string }[]) =>
  check(value).map((p) => p.path);

describe("validateProposal", () => {
  it("accepts a replace and a create proposal", () => {
    assert.deepEqual(validateProposal(proposal()), []);
    assert.deepEqual(
      validateProposal(
        proposal({
          change: { type: "create", content: "# New" },
          reads: [{ path: "notes/load.md", revision: "absent" }],
        }),
      ),
      [],
    );
  });

  it("says of what is repeated which words they are, how many, and of which source", () => {
    const source = { id: "S-0001", title: "", library: "main" };
    const words = "the crack grows from the edge of the bond line";
    assert.deepEqual(validateProposal(proposal({ repeats: [{ words, count: 10, source }] })), []);
    assert.deepEqual(paths(proposal({ repeats: [] }), validateProposal), ["$.repeats"]);
    assert.deepEqual(
      paths(
        proposal({ repeats: [{ words, count: 0, source: { ...source, id: "" } }] }),
        validateProposal,
      ),
      ["$.repeats[0].count", "$.repeats[0].source.id"],
    );
  });

  it("requires the target to be among the revisions read, so staleness is always checkable", () => {
    assert.ok(paths(proposal({ reads: [] }), validateProposal).includes("$.reads"));
    assert.ok(
      paths(
        proposal({ reads: [{ path: "notes/other.md", revision: REV }] }),
        validateProposal,
      ).includes("$.reads"),
    );
  });

  it("rejects unsafe paths, unknown change types and bad revisions", () => {
    assert.ok(
      paths(proposal({ target: { path: "../x.md" } }), validateProposal).includes("$.target.path"),
    );
    assert.ok(
      paths(proposal({ target: { path: "/etc/passwd" } }), validateProposal).includes(
        "$.target.path",
      ),
    );
    assert.ok(
      paths(proposal({ change: { type: "delete" } }), validateProposal).includes("$.change.type"),
    );
    assert.ok(
      paths(
        proposal({ reads: [{ path: "notes/load.md", revision: "v1" }] }),
        validateProposal,
      ).includes("$.reads[0].revision"),
    );
  });

  it("collects every problem instead of stopping at the first", () => {
    assert.ok(validateProposal({ kind: "proposal" }).length >= 5);
    assert.deepEqual(paths(null, validateProposal), ["$"]);
  });
});

describe("validateProposalDecision", () => {
  it("accepts accepted, rejected and stale decisions with their required fields", () => {
    assert.deepEqual(validateProposalDecision(decision()), []);
    assert.deepEqual(
      validateProposalDecision(
        decision({ decision: "rejected", resultRevision: undefined, agentWritten: undefined }),
      ),
      [],
    );
    assert.deepEqual(
      validateProposalDecision(
        decision({
          decision: "stale",
          decidedBy: "system",
          resultRevision: undefined,
          agentWritten: undefined,
          changed: [{ path: "notes/load.md", recorded: REV, current: `sha256:${"b".repeat(64)}` }],
        }),
      ),
      [],
    );
  });

  it("an accepted decision must be made by a person and carry the written revision", () => {
    assert.ok(
      paths(decision({ decidedBy: "agent:harness" }), validateProposalDecision).includes(
        "$.decidedBy",
      ),
    );
    assert.ok(
      paths(decision({ resultRevision: undefined }), validateProposalDecision).includes(
        "$.resultRevision",
      ),
    );
  });

  it("a stale decision must say what changed", () => {
    assert.ok(
      paths(
        decision({ decision: "stale", decidedBy: "system", resultRevision: undefined }),
        validateProposalDecision,
      ).includes("$.changed"),
    );
  });
});
