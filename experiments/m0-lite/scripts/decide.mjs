// Turn M0-lite observations into CheckRecords with the packages/core contract,
// then compare them with the frozen references.
//
// Inputs:  results/locator-observations.json, results/x3-run.json, results/x3-rerun.json,
//          review/blind-output.json, results/blind-mapping.json, references.json
// Outputs: results/checks.json, results/comparison.json
//
// Run from the repository root after `pnpm typecheck` has built packages/core.

import { readFileSync, writeFileSync } from "node:fs";
import { decideLocatorValidity, validateCheck } from "../../../packages/core/dist/index.js";

const ROOT = new URL("..", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
const write = (path, value) => writeFileSync(new URL(path, ROOT), `${JSON.stringify(value, null, 2)}\n`);

const observations = read("results/locator-observations.json");
const references = read("references.json");
const blind = read("review/blind-output.json");
const mapping = read("results/blind-mapping.json");
const run = read("results/x3-run.json");
const rerun = read("results/x3-rerun.json");

const checks = [];
let counter = 0;
function record(fields) {
  const check = { id: `K-${String(++counter).padStart(3, "0")}`, inputs: [], limitations: [], ...fields };
  const problems = validateCheck(check);
  if (problems.length > 0) throw new Error(`${check.id} violates the contract: ${JSON.stringify(problems)}`);
  checks.push(check);
  return check;
}

// Locator validity, procedure v1 (as frozen) and v2 (amended before any output).
for (const o of observations) {
  for (const version of ["1", "2"]) {
    const decision = decideLocatorValidity({
      attempted: o.attempted,
      assetAvailable: o.assetAvailable,
      structureResolves: o.structureResolves,
      quote: o.quote[`v${version}`],
    });
    record({
      dimension: "locator-validity",
      subject: { kind: "evidence-link", id: o.link, revision: o.assetId },
      inputs: [{ kind: "asset", id: o.assetId, revision: o.assetId }],
      procedure: { id: "locator-validity.adr-0006", version },
      performedBy: { id: "scripts/check_locators.py + GROBID 0.9.1", exposure: "mechanical" },
      outcome: decision.outcome,
      reason: decision.reason,
      limitations: [...decision.limitations],
      evidence: "results/locator-observations.json",
      case: o.case,
      link: o.link,
    });
  }
}

// X4: before re-running on revision v2, which recorded checks apply to it?
// A check applies only to the exact revision it examined (ADR-0001).
const v2 = observations.find((o) => o.case === "X4");
const v1Checks = checks.filter((c) => c.link === "E-001" && c.procedure.version === "2");
const applicable = v1Checks.filter((c) => c.subject.revision === v2.assetId);
const beforeRerun = {
  case: "X4",
  link: "E-007",
  phase: "before-rerun",
  carriedOver: applicable.length,
  outcome: applicable.length === 0 ? "not_run" : applicable[0].outcome,
  reason: `${v1Checks.length} locator check(s) exist for revision ${v1Checks[0]?.subject.revision}; ${applicable.length} apply to ${v2.assetId}`,
};

// X3: execution reproduction, exact comparison of a deterministic script.
const same = JSON.stringify(run.output) === JSON.stringify(rerun.output) && run.script.hash === rerun.script.hash;
record({
  dimension: "execution-reproduction",
  subject: { kind: "run", id: "R-X3", revision: run.script.hash },
  inputs: [{ kind: "artifact", id: "results/x3-run.json", revision: run.script.hash }],
  procedure: { id: "exact-output-compare", version: "1" },
  performedBy: { id: "scripts/decide.mjs", exposure: "mechanical" },
  outcome: same ? "pass" : "fail",
  reason: same ? `re-run reproduced ${JSON.stringify(run.output)} exactly with the same script hash` : "outputs differ",
  limitations: ["Same machine and Python version; reproduction across environments was not attempted."],
  evidence: "results/x3-rerun.json",
  case: "X3",
  link: "E-006",
});

// Semantic support and methodological assessment from the blind reviewer.
for (const judgment of blind) {
  const { case: caseId, link } = mapping[judgment.item];
  record({
    dimension: judgment.dimension,
    subject: { kind: "evidence-link", id: link, revision: "cases.json@949a6fb" },
    procedure: { id: `${judgment.dimension}.blind-review`, version: "1" },
    performedBy: { id: "gentle-ai-verify subagent mv9zvrif-1-5gzu", exposure: "blind" },
    outcome: judgment.outcome,
    reason: judgment.reason,
    limitations: [...judgment.limitations, "Blindness was instructed, not enforced; the reviewer self-reported the files it read."],
    evidence: "review/blind-output.json",
    case: caseId,
    link,
  });
}

// Compare with the frozen references.
const rows = references.judgments.map((ref) => {
  let observed;
  if (ref.case === "X4" && ref.phase === "before-rerun") {
    observed = { v2: beforeRerun.outcome };
  } else {
    const matches = checks.filter((c) => c.link === ref.link && c.dimension === ref.dimension);
    observed = Object.fromEntries(matches.map((c) => [c.dimension === "locator-validity" ? `v${c.procedure.version}` : "observed", c.outcome]));
  }
  const ofRecord = observed.v2 ?? observed.observed;
  return { ...ref, observed, agrees: ofRecord === ref.expected };
});

const locatorRows = rows.filter((r) => r.dimension === "locator-validity" && r.observed.v1);
const falseRejections = (version) =>
  locatorRows.filter((r) => r.expected === "pass" && r.observed[version] === "fail").map((r) => r.link);
const baselineValid = observations.filter((o) => o.baselineVerbatimGate && o.case !== "X1");
const summary = {
  judgments: rows.length,
  agreements: rows.filter((r) => r.agrees).length,
  disagreements: rows.filter((r) => !r.agrees).map((r) => ({ case: r.case, link: r.link, dimension: r.dimension, expected: r.expected, observed: r.observed })),
  locator: {
    falseRejectionsV1: falseRejections("v1"),
    falseRejectionsV2: falseRejections("v2"),
    misplacementDetected: rows.find((r) => r.case === "X1" && r.dimension === "locator-validity").observed.v2 === "fail",
    x4BeforeRerun: beforeRerun,
  },
  baselineVerbatimGate: {
    validQuotedLocators: baselineValid.length,
    falseRejections: baselineValid.filter((o) => o.baselineVerbatimGate === "fail").map((o) => o.link),
    misplacedRejected: observations.find((o) => o.case === "X1").baselineVerbatimGate === "fail",
  },
  checksRecorded: checks.length,
  allChecksValid: true,
};

write("results/checks.json", checks);
write("results/comparison.json", { summary, rows });
console.log(JSON.stringify(summary, null, 2));
