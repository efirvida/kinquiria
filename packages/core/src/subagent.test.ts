import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SUBAGENT_REPORT_LIMITS,
  validateScoutReport,
  validateSubagentReport,
  validateVerifierReport,
} from "./index.js";
import * as contracts from "./subagent.js";

// Deliberately small schema interpreter: only the keywords our report schemas emit.
function conforms(schema: unknown, value: unknown): boolean {
  const s = schema as contracts.ReportJsonSchema;
  if (!s) return false;
  if (s.enum && !s.enum.includes(value)) return false;
  if (s.const !== undefined && value !== s.const) return false;
  if (s.if && conforms(s.if, value) && !conforms(s.then, value)) return false;
  if (s.type === "boolean" && typeof value !== "boolean") return false;
  if (s.type === "string") {
    if (typeof value !== "string") return false;
    if (s.minLength && value.length < s.minLength) return false;
    if (s.maxLength && value.length > s.maxLength) return false;
    if (s.pattern && !new RegExp(s.pattern).test(value)) return false;
  }
  if (s.type === "array") {
    if (!Array.isArray(value) || (s.maxItems !== undefined && value.length > s.maxItems))
      return false;
    if (!value.every((v) => conforms(s.items, v))) return false;
  }
  if (s.type === "object" || s.required || s.properties) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const v = value as Record<string, unknown>;
    if (s.required?.some((k: string) => !Object.hasOwn(v, k))) return false;
    if (
      s.additionalProperties === false &&
      Object.keys(v).some((k) => !Object.hasOwn(s.properties ?? {}, k))
    )
      return false;
    for (const [k, child] of Object.entries(s.properties ?? {}))
      if (Object.hasOwn(v, k) && !conforms(child, v[k])) return false;
  }
  return true;
}

function structuralMutations(s: contracts.ReportJsonSchema, value: unknown): unknown[] {
  const bad: unknown[] = [];
  if (s.enum) bad.push("unknown-enum");
  if (s.const !== undefined) bad.push(false);
  if (s.type === "boolean") bad.push("true");
  if (s.type === "string") {
    bad.push("", " ");
    if (s.maxLength) bad.push("x".repeat(s.maxLength + 1));
    if (s.pattern === "^\\\\S+$") bad.push("not an id");
  }
  if (s.type === "array" && Array.isArray(value)) {
    bad.push({});
    if (s.maxItems !== undefined) bad.push(Array(s.maxItems + 1).fill(value[0] ?? "x"));
    if (value.length && s.items)
      for (const item of structuralMutations(s.items, value[0]))
        bad.push([item, ...value.slice(1)]);
  }
  if (s.type === "object" && value && typeof value === "object" && !Array.isArray(value)) {
    const v = value as Record<string, unknown>;
    bad.push({ ...v, unknown: true });
    for (const key of s.required ?? []) {
      const copy = { ...v };
      delete copy[key];
      bad.push(copy);
    }
    for (const [key, child] of Object.entries(s.properties ?? {})) {
      if (Object.hasOwn(v, key))
        for (const changed of structuralMutations(child, v[key]))
          bad.push({ ...v, [key]: changed });
    }
  }
  return bad;
}

it("six posture schemas agree with validators on structural samples and bounds", () => {
  const c = contracts as unknown as Record<string, unknown>;
  const subject = { kind: "claim", id: "C-0001", revision: "sha256:a" };
  const judgement = {
    subject,
    dimension: "semantic-support",
    outcome: "pass",
    reason: "source",
    limitations: ["abstract only"],
  };
  const extras: Record<string, object> = {
    Worker: {},
    Scout: { findings: [{ ref: "a.ts:1", note: "n", symbol: "name" }] },
    Writer: { usedClaimIds: ["C-0001"], introducedNoNewClaims: true, ungrounded: ["unavailable"] },
    Verifier: {
      judgements: [judgement],
      separation: { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" },
    },
    Critic: {
      judgements: [{ ...judgement, dimension: "methodological-assessment" }],
      separation: { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" },
    },
    Judge: {
      items: [
        {
          subject,
          dimension: "semantic-support",
          agreements: ["R1 and R2 agree"],
          disagreements: [{ reviewer: "R3", position: "fail" }],
          possibleCorrelatedError: ["shared evidence"],
          limitations: ["abstract only"],
        },
      ],
    },
  };
  for (const [posture, extra] of Object.entries(extras)) {
    const schema = c[`${posture.toUpperCase()}_REPORT_SCHEMA`];
    const validate = c[`validate${posture}Report`] as (v: unknown) => readonly unknown[];
    assert.ok(schema, posture);
    const valid = {
      ...report(),
      ...extra,
      nextStep: "read files",
      blockedReason: "not blocked",
      thinkingRaised: [{ from: "low", to: "medium", reason: "closer check" }],
    };
    const samples: unknown[] = [
      valid,
      { ...valid, ok: false, blockedReason: "blocked" },
      {},
      { ...valid, unknown: true },
      { ...valid, nextStep: "" },
      { ...valid, nextStep: " " },
      { ...valid, claimIds: ["not an id"] },
      { ...valid, artifactIds: Array(101).fill("A") },
    ];
    samples.push(...structuralMutations(schema as contracts.ReportJsonSchema, valid));
    for (const sample of samples)
      assert.equal(
        conforms(schema, sample),
        validate(sample).length === 0,
        `${posture}: ${JSON.stringify(sample)}`,
      );
  }
  const nested = { ...report(), findings: [{ ref: "a:1", note: "n", extra: true }] };
  assert.equal(
    conforms(c.SCOUT_REPORT_SCHEMA, nested),
    contracts.validateScoutReport(nested).length === 0,
  );
  // Validator-only semantics: UTF-8 serialized maxBytes, writer claim-id inclusion,
  // and strictly increasing thinking levels (cross-field comparisons).
  assert.ok(contracts.validateWorkerReport({ ...report(), nextStep: "é".repeat(8000) }).length);
  assert.ok(
    contracts.validateWriterReport({ ...report(), ...extras.Writer, usedClaimIds: [] }).length,
  );
});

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

describe("new posture contracts and thinking audit", () => {
  const validators = contracts;
  it("accepts bounded worker and writer reports, requiring grounded claims and no new claims", () => {
    assert.deepEqual(validators.validateWorkerReport?.(report()), []);
    const writer = {
      ...report(),
      usedClaimIds: ["C-0001"],
      introducedNoNewClaims: true,
      ungrounded: [],
    };
    assert.deepEqual(validators.validateWriterReport?.(writer), []);
    assert.ok(
      validators.validateWriterReport?.({ ...writer, introducedNoNewClaims: false }).length,
    );
    assert.ok(validators.validateWriterReport?.({ ...writer, usedClaimIds: [] }).length);
  });
  it("accepts a critic bound to method dimension/revision and a judge map without a verdict", () => {
    const critic = {
      ...report(),
      judgements: [
        {
          subject: { kind: "claim", id: "C-0001", revision: "sha256:a" },
          dimension: "methodological-assessment",
          outcome: "inconclusive",
          reason: "small sample",
          limitations: [],
        },
      ],
      separation: { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" },
    };
    assert.deepEqual(validators.validateCriticReport?.(critic), []);
    assert.ok(
      validators.validateCriticReport?.({
        ...critic,
        judgements: [{ ...critic.judgements[0], dimension: "semantic-support" }],
      }).length,
    );
    const judge = {
      ...report(),
      items: [
        {
          subject: critic.judgements[0]?.subject,
          dimension: "methodological-assessment",
          agreements: ["R1 and R2: inconclusive"],
          disagreements: [{ reviewer: "R3", position: "fail" }],
          possibleCorrelatedError: ["same dataset"],
          limitations: [],
        },
      ],
    };
    assert.deepEqual(validators.validateJudgeReport?.(judge), []);
    assert.ok(validators.validateJudgeReport?.({ ...judge, verdict: "pass" }).length);
    assert.ok(
      validators.validateJudgeReport?.({
        ...judge,
        items: [{ ...judge.items[0], verdict: "pass" }],
      }).length,
    );
  });
  it("validates optional thinking changes for every report; never accepts lowering or a blank reason", () => {
    const audit = [{ from: "low", to: "medium", reason: "closer check" }];
    assert.deepEqual(validateSubagentReport({ ...report(), thinkingRaised: audit }), []);
    for (const thinkingRaised of [
      [{ from: "high", to: "low", reason: "x" }],
      [{ from: "low", to: "medium", reason: " " }],
    ])
      assert.ok(validateSubagentReport({ ...report(), thinkingRaised }).length);
    assert.deepEqual(validateScoutReport({ ...report(), findings: [], thinkingRaised: audit }), []);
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
