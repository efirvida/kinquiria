import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CheckRecord } from "./checks.js";
import { ALL_CHECK_DIMENSIONS, ALL_CHECK_OUTCOMES, validateCheck } from "./checks.js";

function validCheck(overrides: Partial<CheckRecord> = {}): unknown {
  return {
    id: "K-0001",
    dimension: "locator-validity",
    subject: { kind: "evidence-link", id: "E-004", revision: "sha256:aa11" },
    inputs: [{ kind: "asset", id: "sha256:9f2c", revision: "sha256:9f2c" }],
    procedure: { id: "locator-validity.adr-0006", version: "1" },
    performedBy: { id: "worker-3", exposure: "blind" },
    outcome: "pass",
    reason: "Quote found inside page 12 region.",
    limitations: [],
    ...overrides,
  };
}

describe("check vocabulary (ADR-0001)", () => {
  it("has exactly the four scoped dimensions", () => {
    assert.deepEqual([...ALL_CHECK_DIMENSIONS].sort(), [
      "execution-reproduction",
      "locator-validity",
      "methodological-assessment",
      "semantic-support",
    ]);
  });

  it("has exactly four outcomes and no global verified", () => {
    assert.deepEqual([...ALL_CHECK_OUTCOMES].sort(), ["fail", "inconclusive", "not_run", "pass"]);
    assert.equal(ALL_CHECK_OUTCOMES.includes("verified" as never), false);
  });
});

describe("validateCheck", () => {
  it("accepts a well-formed check", () => {
    assert.deepEqual(validateCheck(validCheck()), []);
  });

  it("rejects a non-object", () => {
    assert.deepEqual(
      validateCheck(null).map((p) => p.path),
      ["$"],
    );
  });

  it("rejects verified as an outcome", () => {
    const problems = validateCheck(validCheck({ outcome: "verified" as never }));
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.outcome"],
    );
  });

  it("rejects an unknown dimension", () => {
    const problems = validateCheck(validCheck({ dimension: "truth" as never }));
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.dimension"],
    );
  });

  it("rejects a check not bound to a subject revision", () => {
    const problems = validateCheck(validCheck({ subject: { kind: "claim", id: "C-1" } as never }));
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.subject.revision"],
    );
  });

  it("rejects an input without a revision", () => {
    const problems = validateCheck(
      validCheck({ inputs: [{ kind: "asset", id: "sha256:9f2c" } as never] }),
    );
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.inputs[0].revision"],
    );
  });

  it("requires a reason for every outcome, including not_run", () => {
    const problems = validateCheck(validCheck({ outcome: "not_run", reason: "" }));
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.reason"],
    );
  });

  it("rejects an unknown reviewer exposure and reports every problem", () => {
    const problems = validateCheck(
      validCheck({
        procedure: { id: "", version: "" },
        performedBy: { id: "", exposure: "omniscient" as never },
        limitations: "none" as never,
      }),
    );
    assert.deepEqual(problems.map((p) => p.path).sort(), [
      "$.limitations",
      "$.performedBy.exposure",
      "$.performedBy.id",
      "$.procedure.id",
      "$.procedure.version",
    ]);
  });

  it("accepts an evidence item next to the evidence pointer and rejects an empty one", () => {
    assert.deepEqual(validateCheck(validCheck({ evidence: "r.json", evidenceItem: "R1" })), []);
    assert.deepEqual(
      validateCheck(validCheck({ evidence: "r.json", evidenceItem: " " })).map((p) => p.path),
      ["$.evidenceItem"],
    );
  });
});
