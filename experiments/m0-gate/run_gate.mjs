// M0 gate (#27) + negative locator corpus (#31) on the real M6 record.
// Usage: node run_gate.mjs <dag-pdf> <other-pdf>   (needs experiments/m6/work built by build_case.mjs)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const pkg = (n) => import(pathToFileURL(resolve(here, `../../packages/${n}/dist/index.js`)).href);
const { decideLocatorValidity } = await pkg("core");
const { FileLedger } = await pkg("ledger");
const [dag, other] = process.argv.slice(2);
if (!dag || !other) throw new Error("usage: run_gate.mjs <dag-pdf> <other-pdf>");

const hash = (p) => `sha256:${createHash("sha256").update(readFileSync(p)).digest("hex")}`;
const pageCount = (p) => Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [p], { encoding: "utf8" }))[1]);
const norm = (s) => s.replace(/\s+/g, " ").trim();
const pageText = (p, n) => norm(execFileSync("pdftotext", ["-f", `${n}`, "-l", `${n}`, p, "-"], { encoding: "utf8" }));
// Mechanical observation: does the address resolve, and where is the quote? Same rule as the M6 case (pdftotext, whitespace-normalized).
function observe(pdf, page, quote) {
  const pages = pageCount(pdf);
  const structureResolves = Number.isInteger(page) && page >= 1 && page <= pages;
  let where = "nowhere";
  if (structureResolves && pageText(pdf, page).includes(norm(quote))) where = "in-region";
  else for (let i = 1; i <= pages; i++) if (pageText(pdf, i).includes(norm(quote))) { where = "elsewhere"; break; }
  const decision = decideLocatorValidity({ attempted: true, assetAvailable: true, structureResolves, quote: where });
  return { asset: hash(pdf), page, quoteFound: where, outcome: decision.outcome, reason: decision.reason };
}

const ledger = new FileLedger(join(here, "../m6/work"));
const lineage = await ledger.lineage("C-0001");
const evidence = lineage.filter((n) => n.entity.kind === "evidence-link").map((n) => ({ id: n.entity.id, relation: n.relation, page: n.locator?.page ?? null }));
const impact = await ledger.impact("S-0001");
const link = (id) => JSON.parse(readFileSync(join(here, `../m6/work/evidence-links/${id}.json`), "utf8"));
const quoteOf = (id) => link(id).locator.selectors.find((s) => s.type === "TextQuoteSelector").exact;

const obs = {
  G3_unresolvable_rejected: observe(dag, 99, quoteOf("L-0003")),
  N1_wrong_page: observe(dag, 5, quoteOf("L-0003")),
  N2_wrong_number: observe(dag, 4, "2.5 m is used for the actuator line forces"),
  N3_wrong_paper: observe(other, 1, quoteOf("L-0001")),
  P1_control: observe(dag, 4, quoteOf("L-0003")),
};
const verdict = {
  G1_lineage_reaches_page: JSON.stringify(evidence.map((e) => [e.id, e.page])) === JSON.stringify([["L-0001", "1"], ["L-0002", "11"]]),
  G2_impact: JSON.stringify(impact.affectedClaims) === JSON.stringify(["C-0001", "C-0002", "C-0003"]),
  G3_unresolvable_rejected: obs.G3_unresolvable_rejected.outcome === "fail",
  N1_wrong_page: obs.N1_wrong_page.outcome === "fail",
  N2_wrong_number: obs.N2_wrong_number.outcome === "fail" && obs.N2_wrong_number.quoteFound === "nowhere",
  N3_wrong_paper: obs.N3_wrong_paper.outcome === "fail" && obs.N3_wrong_paper.quoteFound === "nowhere",
  P1_control: obs.P1_control.outcome === "pass",
};
// The unaltered sentence must exist, otherwise N2 would pass trivially.
const n2Original = pageText(dag, 4).includes("1.5 m is used for the actuator line forces");
const out = { record: "experiments/m6/work", lineage: evidence, impact, observations: obs, n2OriginalSentencePresent: n2Original, verdict, gate: Object.values(verdict).every(Boolean) && n2Original ? "pass" : "fail" };
writeFileSync(join(here, "results.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ verdict, n2OriginalSentencePresent: n2Original, gate: out.gate }, null, 1));
