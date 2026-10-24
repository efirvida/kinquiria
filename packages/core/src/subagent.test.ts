import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SUBAGENT_REPORT_LIMITS,
  validateScoutReport,
  validateSubagentReport,
  validateVerifierReport,
} from "./index.js";

const paths = (problems: readonly { path: string }[]) => problems.map((p) => p.path);

const report = () => ({
  ok: true,
  artifactIds: ["A-0001"],
  claimIds: ["C-0001"],
  derivationIds: [],
  checksRun: ["CHK-1"],
  checksFailed: [],
});

describe("validateSubagentReport (ARCHITECTURE.md 9.4)", () => {
  it("accepts a report of ids and a declaration of what happened", () => {
    assert.deepEqual(validateSubagentReport(report()), []);
    assert.deepEqual(validateSubagentReport({ ...report(), nextStep: "verify C-0001" }), []);
  });

  it("requires a reason when it did not succeed: a failure is recorded, never omitted", () => {
    const failed = { ...report(), ok: false };
    assert.deepEqual(paths(validateSubagentReport(failed)), ["$.blockedReason"]);
    assert.deepEqual(
      validateSubagentReport({ ...failed, blockedReason: "the PDF has no text layer" }),
      [],
    );
    assert.deepEqual(paths(validateSubagentReport({ ...failed, blockedReason: "  " })), [
      "$.blockedReason",
    ]);
  });

  it("reports every missing required field at once", () => {
    assert.deepEqual(paths(validateSubagentReport({})).sort(), [
      "$.artifactIds",
      "$.checksFailed",
      "$.checksRun",
      "$.claimIds",
      "$.derivationIds",
      "$.ok",
    ]);
  });

  it("refuses content in place of ids, and unknown keys, so a global verdict has nowhere to go", () => {
    assert.deepEqual(
      paths(validateSubagentReport({ ...report(), claimIds: [{ text: "the whole claim" }] })),
      ["$.claimIds[0]"],
    );
    assert.deepEqual(paths(validateSubagentReport({ ...report(), verified: true })), [
      "$.verified",
    ]);
    assert.deepEqual(paths(validateSubagentReport("done")), ["$"]);
  });

  it("is bounded: too many ids, or a report that would not fit the parent's budget, is refused", () => {
    const many = {
      ...report(),
      claimIds: Array.from(
        { length: SUBAGENT_REPORT_LIMITS.maxIds + 1 },
        (_, i) => `C-${String(i).padStart(4, "0")}`,
      ),
    };
    assert.ok(paths(validateSubagentReport(many)).includes("$.claimIds"));
    const long = { ...report(), nextStep: "x".repeat(SUBAGENT_REPORT_LIMITS.maxBytes) };
    assert.ok(paths(validateSubagentReport(long)).includes("$"));
  });
});

describe("validateScoutReport", () => {
  const scout = (findings: unknown) => ({ ...report(), findings });

  it("accepts findings that point at path:line", () => {
    assert.deepEqual(
      validateScoutReport(
        scout([
          { ref: "packages/core/src/checks.ts:52", note: "REVIEW_EXPOSURE" },
          { ref: "ARCHITECTURE.md:592-601", note: "section 10.4" },
        ]),
      ),
      [],
    );
  });

  it("refuses a finding without a path:line reference, and a note that is a document", () => {
    assert.deepEqual(paths(validateScoutReport(scout([{ ref: "somewhere in core", note: "x" }]))), [
      "$.findings[0].ref",
    ]);
    assert.deepEqual(
      paths(
        validateScoutReport(
          scout([{ ref: "a.ts:1", note: "x".repeat(SUBAGENT_REPORT_LIMITS.maxNoteChars + 1) }]),
        ),
      ),
      ["$.findings[0].note"],
    );
  });

  it("limits the number of findings and still applies the base report rules", () => {
    const findings = Array.from({ length: SUBAGENT_REPORT_LIMITS.maxFindings + 1 }, (_, i) => ({
      ref: `a.ts:${i + 1}`,
      note: "n",
    }));
    assert.ok(paths(validateScoutReport(scout(findings))).includes("$.findings"));
    assert.deepEqual(paths(validateScoutReport({ ok: true })).includes("$.findings"), true);
  });
});

describe("validateVerifierReport", () => {
  const judgement = (extra: Record<string, unknown> = {}) => ({
    subject: { kind: "claim", id: "C-0001", revision: "sha256:abc" },
    dimension: "semantic-support",
    outcome: "inconclusive",
    reason: "the quote supports a weaker statement",
    limitations: ["abstract only"],
    ...extra,
  });
  const verifier = (
    judgements: unknown,
    separation: unknown = { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" },
  ) => ({ ...report(), judgements, separation });

  it("accepts judgements per dimension and version, with the separation that was actually in place", () => {
    assert.deepEqual(validateVerifierReport(verifier([judgement()])), []);
  });

  it("uses the check vocabulary and nothing else: no global verdict, no unknown dimension or outcome", () => {
    assert.deepEqual(
      paths(validateVerifierReport(verifier([judgement({ outcome: "verified" })]))),
      ["$.judgements[0].outcome"],
    );
    assert.deepEqual(paths(validateVerifierReport(verifier([judgement({ dimension: "truth" })]))), [
      "$.judgements[0].dimension",
    ]);
    assert.deepEqual(
      paths(validateVerifierReport({ ...verifier([judgement()]), verified: true })),
      ["$.verified"],
    );
  });

  it("binds each judgement to a revision and requires a reason and limitations", () => {
    assert.deepEqual(
      paths(
        validateVerifierReport(verifier([judgement({ subject: { kind: "claim", id: "C-0001" } })])),
      ),
      ["$.judgements[0].subject.revision"],
    );
    assert.deepEqual(paths(validateVerifierReport(verifier([judgement({ reason: "" })]))), [
      "$.judgements[0].reason",
    ]);
    assert.deepEqual(
      paths(validateVerifierReport(verifier([judgement({ limitations: "none" })]))),
      ["$.judgements[0].limitations"],
    );
  });

  it("requires the separation to be declared honestly: unknown is allowed, absent is not", () => {
    assert.deepEqual(paths(validateVerifierReport(verifier([judgement()], null))), [
      "$.separation",
    ]);
    assert.deepEqual(
      paths(
        validateVerifierReport(
          verifier([judgement()], { exposure: "blind", contextSeparated: true }),
        ),
      ),
      ["$.separation.sameModelFamily"],
    );
    assert.deepEqual(
      paths(
        validateVerifierReport(
          verifier([judgement()], {
            exposure: "psychic",
            contextSeparated: true,
            sameModelFamily: true,
          }),
        ),
      ),
      ["$.separation.exposure"],
    );
    assert.deepEqual(
      validateVerifierReport(
        verifier([judgement()], {
          exposure: "exposed",
          contextSeparated: false,
          sameModelFamily: true,
        }),
      ),
      [],
    );
  });
});

describe("scout finding symbol", () => {
  const withSymbol = (symbol: unknown) => ({
    ok: true,
    artifactIds: [],
    claimIds: [],
    derivationIds: [],
    checksRun: [],
    checksFailed: [],
    findings: [{ ref: "a.ts:1", note: "n", symbol }],
  });
  it("accepts an optional literal to check against the cited lines, and refuses an empty or oversized one", () => {
    assert.deepEqual(validateScoutReport(withSymbol("REVIEW_EXPOSURE")), []);
    assert.deepEqual(paths(validateScoutReport(withSymbol(""))), ["$.findings[0].symbol"]);
    assert.deepEqual(paths(validateScoutReport(withSymbol("x".repeat(200)))), [
      "$.findings[0].symbol",
    ]);
  });
});
