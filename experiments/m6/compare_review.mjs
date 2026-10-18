// Compares blind responses against the hash-fixed key. Usage: node compare_review.mjs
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
writeFileSync(join(here, "comparison.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ agreementWithKey: out.agreementWithKey, judgesAgreeWithEachOther: judgesAgree, unfaithfulClaims: out.unfaithfulClaims }));
