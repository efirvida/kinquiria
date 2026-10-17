// Render the round-2 blind reviewer input and its mapping from the frozen
// round-2 files. The reviewer sees claims, declared scopes, relations, quotes
// and the run output — never expectations, mappings or case-design notes.
//
// Inputs:  cases/cases.json, cases/amendment-r2.json, results/x3-run.json
// Outputs: review/blind-input-r2.json, results/blind-mapping-r2.json
//
// Run from the repository root.

import { readFileSync, writeFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
const write = (path, value) =>
  writeFileSync(new URL(path, ROOT), `${JSON.stringify(value, null, 2)}\n`);

const cases = read("cases/cases.json");
const amendment = read("cases/amendment-r2.json");
const run = read("results/x3-run.json");

const scopes = Object.fromEntries(amendment.scopes.map((s) => [s.claim, s.scope]));
const links = new Map();
for (const c of cases.cases) {
  for (const l of c.links) links.set(l.id, { case: c.id, claim: c.claim, link: l });
}
const claimText = new Map();
for (const c of cases.cases) claimText.set(c.claim.id, c.claim.text);
claimText.set("C-001", cases.cases.find((c) => c.id === "C1").claim.text);

// C-005 and C-006 are the only amended claims; both declare a scope.
const round2 = [
  { item: "J01", link: "E-005" },
  { item: "J02", link: "E-006" },
  { item: "J03", link: "E-008" },
  { item: "J04", link: "E-009" },
  { item: "J05", link: "E-012" },
];

const items = round2.map(({ item, link }) => {
  // E-012 is new (amendment): same claim and locator as E-005, relation refutes.
  const baseLink = link === "E-012" ? "E-005" : link;
  const entry = links.get(baseLink);
  const claimId = entry.claim.id;
  const base = {
    item,
    claim: claimText.get(claimId),
    declaredScope: scopes[claimId],
    relation: link === "E-012" ? "refutes" : entry.link.relation,
    judge: ["semantic-support"],
  };
  if (link === "E-006") {
    return {
      ...base,
      runOutput: {
        artifact: "review/run-output-r2.json",
        pointer: "/output/w_tip",
        note: "The claim's asserted result lives in this run output at the given JSON Pointer. The full output file is provided.",
      },
    };
  }
  const source = link === "E-012" ? links.get("E-005").link : entry.link;
  return {
    ...base,
    pages: [...new Set(
      source.locator.selectors
        .filter((s) => s.type === "FragmentSelector")
        .map((s) => Number(new URLSearchParams(s.value.split("&").join("&")).get("page"))),
    )],
    quote: source.locator.selectors.find((s) => s.type === "TextQuoteSelector").exact,
  };
});

write("review/blind-input-r2.json", { items });
write(
  "results/x3-run-copy-r2.json",
  run,
);
write(
  "results/blind-mapping-r2.json",
  Object.fromEntries(round2.map(({ item, link }) => [item, link])),
);
console.log(`rendered ${items.length} items; mapping kept out of the reviewer's view`);
