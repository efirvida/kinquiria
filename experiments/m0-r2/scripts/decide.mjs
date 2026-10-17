// Round-2 checks for one paper: locator validity decided by packages/core
// decideLocatorValidity (procedure v2), semantic support from the fresh blind
// reviewer under semantic-support.m0-r2 v1, compared with the frozen references.
//
// Inputs:  results/<slug>-observations.json, references/<slug>.json,
//          review/<slug>-blind-output.json, review/<slug>-mapping.json
// Outputs: results/<slug>-checks.json, results/<slug>-comparison.json
//
// Usage: node decide.mjs <slug>   (from the repository root, after `pnpm typecheck`)

import { readFileSync, writeFileSync } from "node:fs";
import { decideLocatorValidity, validateCheck } from "../../../../packages/core/dist/index.js";

const ROOT = new URL("..", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
const write = (path, value) =>
  writeFileSync(new URL(path, ROOT), `${JSON.stringify(value, null, 2)}\n`);

const slug = process.argv[2];
if (!slug) throw new Error("usage: node decide.mjs <slug>");

const observations = read(`results/${slug}-observations.json`);
const references = read(`references/${slug}.json`);
const blind = read(`review/${slug}-blind-output.json`);
const mapping = read(`review/${slug}-mapping.json`);
const cases = read(`cases/${slug}.cases.json`);

const checks = [];
let counter = 0;
function record(fields) {
  const check = { id: `R2-${slug}-${String(++counter).padStart(2, "0")}`, inputs: [], limitations: [], ...fields };
  const problems = validateCheck(check);
  if (problems.length > 0) throw new Error(`${check.id} violates the contract: ${JSON.stringify(problems)}`);
  checks.push(check);
  return check;
}

const byLink = new Map();
for (const c of cases.cases) for (const l of c.links) byLink.set(l.id, { case: c.id, claim: c.claim, link: l });

// Locator validity, mechanical (procedure locator-validity.adr-0006 v2).
for (const o of observations) {
  const decision = decideLocatorValidity({
    attempted: o.attempted,
    assetAvailable: o.assetAvailable,
    structureResolves: o.structureResolves,
    quote: o.quote.v2,
  });
  record({
    dimension: "locator-validity",
    subject: { kind: "evidence-link", id: o.link, revision: o.assetId },
    inputs: [{ kind: "asset", id: o.assetId, revision: o.assetId }],
    procedure: { id: "locator-validity.adr-0006", version: "2" },
    performedBy: { id: "experiments/m0-r2/scripts (GROBID 0.9.1 coordinates)", exposure: "mechanical" },
    outcome: decision.outcome,
    reason: decision.reason,
    limitations: [...decision.limitations, ...(o.similarity ? [`quote similarity ${o.similarity.v2}`] : [])],
    evidence: `results/${slug}-observations.json`,
    case: o.case,
    link: o.link,
  });
}

// Semantic support from the fresh blind reviewer (semantic-support.m0-r2 v1).
for (const judgment of blind) {
  const link = mapping[judgment.item];
  if (!link) throw new Error(`unmapped blind item ${judgment.item}`);
  const entry = byLink.get(link);
  record({
    dimension: "semantic-support",
    subject: { kind: "evidence-link", id: link, revision: `cases/${slug}.cases.json` },
    procedure: { id: "semantic-support.m0-r2", version: "1" },
    performedBy: { id: process.env.BLIND_REVIEWER_ID ?? "unrecorded-blind-reviewer", exposure: "blind" },
    outcome: judgment.outcome,
    reason: judgment.reason,
    limitations: [
      ...judgment.limitations,
      "Blindness was instructed, not enforced; the reviewer self-reported the files it read.",
    ],
    evidence: `review/${slug}-blind-output.json`,
    case: entry.case,
    link,
  });
}

// Compare with the frozen references.
const rows = references.judgments.map((ref) => {
  const matches = checks.filter((c) => c.link === ref.link && c.dimension === ref.dimension);
  const observed = matches.length > 0 ? matches[matches.length - 1].outcome : "missing";
  return { ...ref, observed, agrees: observed === ref.expected };
});

const summary = {
  slug,
  judgments: rows.length,
  agreements: rows.filter((r) => r.agrees).length,
  disagreements: rows
    .filter((r) => !r.agrees)
    .map((r) => ({ case: r.case, link: r.link, dimension: r.dimension, expected: r.expected, observed: r.observed })),
  checksRecorded: checks.length,
  allChecksValid: true,
};

write(`results/${slug}-checks.json`, checks);
write(`results/${slug}-comparison.json`, { summary, rows });
console.log(JSON.stringify(summary, null, 2));
