// Round-2 checks for the affected X3 and X5 judgments (M0-lite report finding 3).
//
// Locator validity is decided by packages/core decideLocatorValidity:
//   - E-006: JSON Pointer /output/w_tip into results/x3-run.json, resolved by
//     execution here (not by pattern matching); quote absent -> structural only.
//   - E-012: locator copied from E-005 per cases/amendment-r2.json; round-1
//     observation carried over, recorded as such.
// Semantic support comes from the fresh blind reviewer under
// semantic-support.m0-r2 v1 (experiments/m0-lite/semantic-procedure.md).
//
// Inputs:  cases/amendment-r2.json, results/x3-run.json,
//          results/locator-observations.json, review/blind-output-r2.json,
//          results/blind-mapping-r2.json, references-r2.json
// Outputs: results/checks-r2.json, results/comparison-r2.json
//
// Run from the repository root after `pnpm typecheck`.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { decideLocatorValidity, validateCheck } from "../../../packages/core/dist/index.js";

const ROOT = new URL("..", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
const write = (path, value) =>
  writeFileSync(new URL(path, ROOT), `${JSON.stringify(value, null, 2)}\n`);
const sha256 = (path) =>
  "sha256:" + createHash("sha256").update(readFileSync(new URL(path, ROOT))).digest("hex");

const amendment = read("cases/amendment-r2.json");
const run = read("results/x3-run.json");
const observations = read("results/locator-observations.json");
const blind = read("review/blind-output-r2.json");
const mapping = read("results/blind-mapping-r2.json");
const references = read("references-r2.json");

const checks = [];
let counter = 0;
function record(fields) {
  const check = {
    id: `K2-${String(++counter).padStart(3, "0")}`,
    inputs: [],
    limitations: [],
    ...fields,
  };
  const problems = validateCheck(check);
  if (problems.length > 0)
    throw new Error(`${check.id} violates the contract: ${JSON.stringify(problems)}`);
  checks.push(check);
  return check;
}

const e006 = amendment.links.find((l) => l.id === "E-006").locator;
const actualHash = sha256("results/x3-run.json");
if (actualHash !== e006.assetId)
  throw new Error(`run output hash drifted: ${actualHash} != ${e006.assetId}`);

// Resolve the JSON Pointer by execution.
function resolvePointer(doc, pointer) {
  let cur = doc;
  for (const raw of pointer.split("/").slice(1)) {
    const tok = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (cur == null || typeof cur !== "object" || !(tok in cur)) return { resolved: false };
    cur = cur[tok];
  }
  return { resolved: true, value: cur };
}
const pointer = e006.selectors[0].value;
const resolved = resolvePointer(run, pointer);

// E-006 locator validity: structural JSON Pointer, no quote.
const e006Decision = decideLocatorValidity({
  attempted: true,
  assetAvailable: true,
  structureResolves: resolved.resolved,
  quote: "absent",
});
record({
  dimension: "locator-validity",
  subject: { kind: "evidence-link", id: "E-006", revision: e006.assetId },
  inputs: [{ kind: "artifact", id: "results/x3-run.json", revision: e006.assetId }],
  procedure: { id: "locator-validity.adr-0006", version: "2" },
  performedBy: { id: "scripts/decide-r2.mjs (JSON Pointer resolver)", exposure: "mechanical" },
  outcome: e006Decision.outcome,
  reason: `${e006Decision.reason} (${pointer} -> ${JSON.stringify(resolved.value)})`,
  limitations: [...e006Decision.limitations],
  evidence: "cases/amendment-r2.json",
  case: "X3",
  link: "E-006",
});

// E-012: same locator as E-005, carried over per the frozen amendment.
const e005Obs = observations.find((o) => o.link === "E-005");
if (!e005Obs) throw new Error("E-005 round-1 observation missing");
record({
  dimension: "locator-validity",
  subject: { kind: "evidence-link", id: "E-012", revision: e005Obs.assetId },
  inputs: [{ kind: "asset", id: e005Obs.assetId, revision: e005Obs.assetId }],
  procedure: { id: "locator-validity.adr-0006", version: "2" },
  performedBy: { id: "scripts/decide-r2.mjs", exposure: "mechanical" },
  outcome: "pass",
  reason:
    "locator copied from E-005 per cases/amendment-r2.json; E-005 passed locator validity in round 1 under procedure v1 and v2 (quote in-region)",
  limitations: ["carried over: no new observation was made for the copied locator"],
  evidence: "results/locator-observations.json",
  case: "X3",
  link: "E-012",
});

// Semantic support from the fresh blind reviewer under the round-2 procedure.
for (const judgment of blind) {
  const link = mapping[judgment.item];
  if (!link) throw new Error(`unmapped blind item ${judgment.item}`);
  record({
    dimension: "semantic-support",
    subject: { kind: "evidence-link", id: link, revision: "amendment-r2@eedd336" },
    procedure: { id: "semantic-support.m0-r2", version: "1" },
    performedBy: { id: "jd-judge-b subagent mvcehs4y-2-gyj4", exposure: "blind" },
    outcome: judgment.outcome,
    reason: judgment.reason,
    limitations: [
      ...judgment.limitations,
      "Blindness was instructed, not enforced; the reviewer self-reported the files it read.",
    ],
    evidence: "review/blind-output-r2.json",
    case: link === "E-008" || link === "E-009" ? "X5" : "X3",
    link,
  });
}

// Compare with the amended frozen references.
const rows = references.judgments.map((ref) => {
  const matches = checks.filter(
    (c) => c.link === ref.link && c.dimension === ref.dimension,
  );
  const observed = matches.length > 0 ? matches[matches.length - 1].outcome : "missing";
  return { ...ref, observed, agrees: observed === ref.expected };
});

const summary = {
  judgments: rows.length,
  agreements: rows.filter((r) => r.agrees).length,
  disagreements: rows
    .filter((r) => !r.agrees)
    .map((r) => ({ case: r.case, link: r.link, dimension: r.dimension, expected: r.expected, observed: r.observed })),
  checksRecorded: checks.length,
  allChecksValid: true,
  dimensionsStaySeparate: {
    e006: ["locator-validity", "semantic-support"].map(
      (d) => `${d}=${checks.find((c) => c.link === "E-006" && c.dimension === d)?.outcome}`,
    ),
  },
};

write("results/checks-r2.json", checks);
write("results/comparison-r2.json", { summary, rows });
console.log(JSON.stringify(summary, null, 2));
