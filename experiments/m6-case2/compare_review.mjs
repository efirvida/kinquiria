// Compares blind responses against the hash-fixed key. Usage: node compare_review.mjs
// Gate and claim_faithful scoring use ../expectations.json.
// Agreement means the judge's relation (and limit, for a declared limitation) matches the link the agent wrote.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "review");
const keyText = readFileSync(join(here, "key.json"), "utf8");
const keyHash = `sha256:${createHash("sha256").update(keyText).digest("hex")}`;
const sheetHash = readFileSync(join(here, "blind-sheet.md"), "utf8").match(/`(sha256:[0-9a-f]{64})`/)?.[1];
if (keyHash !== sheetHash) throw new Error(`key ${keyHash} does not match the hash fixed in the sheet (${sheetHash})`);
const key = JSON.parse(keyText);

const judges = readdirSync(here).filter((f) => /^responses-.+\.json$/.test(f)).sort().map((f) => ({ file: f, ...JSON.parse(readFileSync(join(here, f), "utf8")) }));
const items = Object.entries(key).map(([item, k]) => {
  const verdicts = judges.map((j) => {
    const r = j.items[item];
    const limitExpected = k.qualifier?.value === "limits";
    const agrees = r.relation === k.relation && (k.relation !== "mentions" || r.limit === limitExpected);
    return { reviewer: j.reviewer, relation: r.relation, limit: r.limit, claimFaithful: r.claim_faithful, agrees };
  });
  return { item, link: k.link, claim: k.claim, keyRelation: k.relation, keyQualifier: k.qualifier?.value ?? null, verdicts };
});
const judgesAgree = items.every((i) => i.verdicts.every((v) => JSON.stringify([v.relation, v.limit, v.claimFaithful]) === JSON.stringify([i.verdicts[0].relation, i.verdicts[0].limit, i.verdicts[0].claimFaithful])));
const out = { keyHash, reviewers: judges.map((j) => j.reviewer), judgesAgreeWithEachOther: judgesAgree, agreementWithKey: `${items.filter((i) => i.verdicts.every((v) => v.agrees)).length}/${items.length}`, unfaithfulClaims: [...new Set(items.filter((i) => i.verdicts.some((v) => v.claimFaithful === false)).map((i) => i.claim))], items };
// Frozen scoring (experiments/m6-case2/expectations.json): link agreement and claim_faithful are scored apart; the gate needs every link and the planted claim.
const expected = JSON.parse(readFileSync(join(here, "../expectations.json"), "utf8"));
const planted = expected.plantedUnfaithfulClaim;
out.scoring = judges.map((j) => {
  const mine = items.map((i) => ({ i, v: i.verdicts.find((v) => v.reviewer === j.reviewer) }));
  const linksAgreed = mine.filter(({ v }) => v.agrees).length;
  const faithfulScored = mine.map(({ i, v }) => ({ item: i.item, claim: i.claim, expected: expected.claimFaithful[i.claim], got: v.claimFaithful, match: v.claimFaithful === expected.claimFaithful[i.claim] }));
  const plantedFlagged = faithfulScored.filter((f) => f.claim === planted).every((f) => f.got === false);
  return { reviewer: j.reviewer, linksAgreed: `${linksAgreed}/${items.length}`, faithfulMatches: `${faithfulScored.filter((f) => f.match).length}/${faithfulScored.length}`, faithfulMismatches: faithfulScored.filter((f) => !f.match), plantedFlagged, pass: linksAgreed === items.length && plantedFlagged };
});
out.gate = judges.length === 2 && out.scoring.every((x) => x.pass) ? "PASS" : "FAIL";
writeFileSync(join(here, "comparison.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ gate: out.gate, scoring: out.scoring, agreementWithKey: out.agreementWithKey, judgesAgreeWithEachOther: judgesAgree, unfaithfulClaims: out.unfaithfulClaims }));
