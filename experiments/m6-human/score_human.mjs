// Scores the human semantic review (#60). Read-only over the repo; writes only to the optional report path.
// Usage: node score_human.mjs <case-1-responses.json> <case-2-responses.json> [report.json]
// Keys and LLM responses are read from the repo; each case's LLM comparison is "not available" if its responses do not exist.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const [p1, p2, reportPath] = process.argv.slice(2);
if (!p1 || !p2) throw new Error("usage: score_human.mjs <case-1-responses.json> <case-2-responses.json> [report.json]");

const RELATIONS = ["supports", "refutes", "mentions", "cannot_tell"];
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

function validate(label, human, template) {
  const errors = [];
  for (const f of ["reviewer", "date"]) if (typeof human[f] !== "string" || !human[f].trim()) errors.push(`${label}: ${f} is empty`);
  const wanted = Object.keys(template.items);
  const got = Object.keys(human.items ?? {});
  for (const k of wanted) if (!got.includes(k)) errors.push(`${label}: item ${k} is missing`);
  for (const k of got) if (!wanted.includes(k)) errors.push(`${label}: unexpected item ${k}`);
  for (const k of wanted.filter((k) => got.includes(k))) {
    const r = human.items[k];
    if (!RELATIONS.includes(r.relation)) errors.push(`${label} ${k}: relation must be one of ${RELATIONS.join(", ")}`);
    if (r.relation === "mentions" && typeof r.limit !== "boolean") errors.push(`${label} ${k}: limit must be true or false for mentions`);
    if (r.relation !== "mentions" && r.limit !== null && r.limit !== undefined) errors.push(`${label} ${k}: limit must be null unless relation is mentions`);
    if (typeof r.claim_faithful !== "boolean") errors.push(`${label} ${k}: claim_faithful must be true or false`);
  }
  return errors;
}

function hashCheck(dir) {
  const keyText = readFileSync(join(repo, dir, "key.json"), "utf8");
  const sealed = readFileSync(join(repo, dir, "blind-sheet.md"), "utf8").match(/`sha256:([0-9a-f]{64})`/)?.[1];
  const actual = createHash("sha256").update(keyText).digest("hex");
  if (actual !== sealed) throw new Error(`${dir}: key hash ${actual} does not match the sheet (${sealed})`);
  return JSON.parse(keyText);
}

const agrees = (r, k) => r.relation === k.relation && (k.relation !== "mentions" || r.limit === (k.qualifier?.value === "limits"));
const llmAgrees = (h, l) => h.relation === l.relation && (h.relation !== "mentions" || l.relation !== "mentions" || h.limit === l.limit);

const cases = [
  {
    id: "case-1", path: p1, review: "experiments/m6/review",
    // Case 1 has no expectations file: the expected faithfulness is the two LLM judges' consensus recorded in comparison.json.
    faithful: (key) => {
      const bad = readJson(join(repo, "experiments/m6/review/comparison.json")).unfaithfulClaims;
      return Object.fromEntries(Object.values(key).map((k) => [k.claim, !bad.includes(k.claim)]));
    },
    gate: false,
  },
  {
    id: "case-2", path: p2, review: "experiments/m6-case2/review",
    faithful: () => readJson(join(repo, "experiments/m6-case2/expectations.json")).claimFaithful,
    planted: () => readJson(join(repo, "experiments/m6-case2/expectations.json")).plantedUnfaithfulClaim,
  },
];

const report = { cases: {}, errors: [] };
const loaded = cases.map((c) => {
  const template = readJson(join(repo, c.review, "responses.template.json"));
  const human = readJson(c.path);
  report.errors.push(...validate(c.id, human, template));
  return { c, human };
});
if (report.errors.length) {
  console.error(`INVALID responses:\n- ${report.errors.join("\n- ")}`);
  process.exit(1);
}

for (const { c, human } of loaded) {
  const key = hashCheck(c.review);
  const expected = c.faithful(key);
  const llmFiles = existsSync(join(repo, c.review))
    ? readdirSync(join(repo, c.review)).filter((f) => /^responses-.+\.json$/.test(f)).sort()
    : [];
  const llms = llmFiles.map((f) => readJson(join(repo, c.review, f)));
  const items = Object.entries(key).map(([item, k]) => {
    const h = human.items[item];
    return {
      item, claim: k.claim, key: { relation: k.relation, limit: k.relation === "mentions" ? k.qualifier?.value === "limits" : null },
      human: { relation: h.relation, limit: h.limit ?? null, claim_faithful: h.claim_faithful },
      agreesWithKey: agrees(h, k),
      faithfulExpected: expected[k.claim], faithfulMatch: h.claim_faithful === expected[k.claim],
      vsLlm: llms.map((l) => ({ reviewer: l.reviewer, relationAgrees: llmAgrees(h, l.items[item]), faithfulAgrees: h.claim_faithful === l.items[item].claim_faithful, llm: { relation: l.items[item].relation, limit: l.items[item].limit, claim_faithful: l.items[item].claim_faithful } })),
    };
  });
  const n = items.length;
  const r = {
    reviewer: human.reviewer, date: human.date,
    agreementWithKey: `${items.filter((i) => i.agreesWithKey).length}/${n}`,
    claimFaithfulVsExpected: `${items.filter((i) => i.faithfulMatch).length}/${n}`,
    disagreements: items.filter((i) => !i.agreesWithKey || !i.faithfulMatch).map((i) => i.item),
    llmComparison: llms.length ? llms.map((l, idx) => ({ reviewer: l.reviewer, relationAgreement: `${items.filter((i) => i.vsLlm[idx].relationAgrees).length}/${n}`, claimFaithfulAgreement: `${items.filter((i) => i.vsLlm[idx].faithfulAgrees).length}/${n}` })) : "not available (no LLM responses for this case yet)",
    items,
  };
  if (c.planted) {
    const planted = c.planted();
    r.plantedUnfaithfulClaim = { claim: planted, flaggedByHuman: items.filter((i) => i.claim === planted).every((i) => i.human.claim_faithful === false) };
  }
  report.cases[c.id] = r;
}

delete report.errors;
if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
for (const [id, r] of Object.entries(report.cases)) {
  console.log(`== ${id} (${r.reviewer}, ${r.date})`);
  console.log(`agreement with key: ${r.agreementWithKey}; claim_faithful vs expected: ${r.claimFaithfulVsExpected}`);
  if (r.plantedUnfaithfulClaim) console.log(`planted unfaithful ${r.plantedUnfaithfulClaim.claim} flagged by human: ${r.plantedUnfaithfulClaim.flaggedByHuman}`);
  for (const i of r.items) {
    const llm = i.vsLlm.map((v) => `${v.reviewer}:${v.relationAgrees ? "=" : "≠"}${v.llm.relation}`).join(" ");
    console.log(`  ${i.item} ${i.claim} key=${i.key.relation}${i.key.limit === null ? "" : `/limit:${i.key.limit}`} human=${i.human.relation}${i.human.limit === null ? "" : `/limit:${i.human.limit}`} faithful=${i.human.claim_faithful}(exp ${i.faithfulExpected}) ${i.agreesWithKey && i.faithfulMatch ? "ok" : "DISAGREE"} ${llm}`);
  }
  console.log(`human vs LLM: ${typeof r.llmComparison === "string" ? r.llmComparison : r.llmComparison.map((l) => `${l.reviewer} relation ${l.relationAgreement}, faithful ${l.claimFaithfulAgreement}`).join("; ")}`);
}
