// Writes a blind review sheet from the case ledger. Usage: node render_review.mjs <workdir>
// The sheet never shows relation, qualifier, contested flag or check outcomes.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const work = process.argv[2] ?? join(here, "work");
const read = (d) => readdirSync(join(work, d)).sort().map((f) => JSON.parse(readFileSync(join(work, d, f), "utf8")));
const claims = new Map(read("claims").map((c) => [c.id, c]));
const links = read("evidence-links");

// Deterministic shuffle (seeded by the link ids) so file order does not leak the relation.
const rank = (l) => createHash("sha256").update(`m6-review:${l.id}`).digest("hex");
const items = links.sort((a, b) => (rank(a) < rank(b) ? -1 : 1)).map((l, i) => ({ item: `R${i + 1}`, link: l }));

const key = Object.fromEntries(items.map(({ item, link }) => [item, { link: link.id, claim: link.claimId, relation: link.relation, qualifier: link.qualifier ?? null }]));
const keyText = `${JSON.stringify(key, null, 2)}\n`;
writeFileSync(join(work, "review-key.json"), keyText);
const keyHash = `sha256:${createHash("sha256").update(keyText).digest("hex")}`;

const md = [
  "# M6 blind review — Dağ & Sørensen (2019)",
  "",
  `Key (the agent's own labels) is held back and fixed by hash: \`${keyHash}\`. Do not open \`experiments/m6/work/review-key.json\` until you have answered.`,
  "",
  "**Question for each item:** reading the passage on the stated page of the paper, and judging **under the claim's stated scope**, does it",
  "- `supports` the claim,",
  "- `refutes` the claim (contradicts it under that scope),",
  "- `mentions` it (related, but neither supports nor refutes), or",
  "- `cannot_tell`?",
  "",
  "If `mentions`, also say whether the passage is a **limit** on how far the claim should be trusted (`limit: true`) or neutral context (`limit: false`).",
  "Also say whether the claim wording is faithful to the paper (`claim_faithful: true/false`).",
  "Copy `review/responses.template.json` to `review/responses.json` and fill it. The paper is `_tmp_/papers/Wind Energy - 2019 - Dağ - A new tip correction for actuator line computations.pdf`; the page is the PDF page, and the passage is only a pointer.",
  "",
  ...items.flatMap(({ item, link }) => {
    const c = claims.get(link.claimId);
    const q = link.locator.selectors.find((s) => s.type === "TextQuoteSelector").exact;
    const page = link.locator.selectors.find((s) => s.type === "FragmentSelector").value;
    return [`## ${item}`, "", `- **Claim:** ${c.text}`, `- **Scope:** ${c.scope.replace(/^scope:\s*/, "")}`, `- **Where:** ${page}`, `- **Passage:** "${q}"`, ""];
  }),
].join("\n");
writeFileSync(join(here, "review/blind-sheet.md"), md);
const template = Object.fromEntries(items.map(({ item }) => [item, { relation: "", limit: null, claim_faithful: null, note: "" }]));
writeFileSync(join(here, "review/responses.template.json"), `${JSON.stringify({ reviewer: "", date: "", items: template }, null, 2)}\n`);
console.log(`${items.length} items; key ${keyHash}`);
