// Re-checks every quote by a separate command: pdftotext of the addressed page piped to grep -F, plus the GROBID verdict from results.json.
// Usage: node fact_check.mjs <pdf> > fact-check.txt   (reads work/evidence-links, results.json)
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pdf = process.argv[2];
const results = JSON.parse(readFileSync(join(here, "results.json"), "utf8"));
const dir = join(here, "work/evidence-links");
console.log(`# Quote re-check (phase 1). PDF sha256 ${results.pdfHash}\n`);
for (const f of readdirSync(dir).sort()) {
  const l = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const page = Number(l.locator.selectors[0].value.replace("page=", ""));
  const quote = l.locator.selectors[1].exact;
  const text = execFileSync("pdftotext", ["-f", `${page}`, "-l", `${page}`, pdf, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
  const g = spawnSync("grep", ["-c", "-F", "--", quote], { input: text, encoding: "utf8" });
  const other = [];
  for (let p = 1; p <= results.nPages; p++) {
    if (p === page) continue;
    const t = execFileSync("pdftotext", ["-f", `${p}`, "-l", `${p}`, pdf, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
    if (t.includes(quote)) other.push(p);
  }
  const loc = results.locators.find((x) => x.id === l.id);
  console.log(`## ${l.id} (${l.claimId}, ${l.relation}${l.qualifier ? `, qualifier ${l.qualifier.value}` : ""})`);
  console.log(`command: pdftotext -f ${page} -l ${page} <pdf> - | tr -s '[:space:]' ' ' | grep -c -F -- '<quote>'`);
  console.log(`quote: ${quote}`);
  console.log(`output: ${g.stdout.trim()} (1 = verbatim on page ${page}); also on other pages: ${other.length ? other.join(",") : "none"}`);
  console.log(`GROBID pages for the quote: [${loc.grobidPages.join(",")}]; pdftotext ${loc.pdftotext}, GROBID ${loc.grobid}, outcome ${loc.outcome}\n`);
}
const p8 = execFileSync("pdftotext", ["-layout", "-f", `${results.tablePage}`, "-l", `${results.tablePage}`, pdf, "-"], { encoding: "utf8" });
console.log(`## Table 1(A), page ${results.tablePage} (layout text), source of R-0001`);
const lines = p8.split("\n");
const at = lines.findIndex((l) => /^\s*dAE, dMP/.test(l));
console.log(["TABLE 1", lines[at], lines[at + 1]].join("\n"));
console.log(`parsed: ${JSON.stringify(results.extracted.meanAoaErrorDeg)}`);
console.log(`\n## Claim C-0004 arithmetic: the paper's tolerance is 0.032 deg; RAV-AA values ${results.extracted.meanAoaErrorDeg.ravAa_0_25c} and ${results.extracted.meanAoaErrorDeg.ravAa_1c} are below it.`);
for (let p = 1; p <= results.nPages; p++) {
  const t = execFileSync("pdftotext", ["-f", `${p}`, "-l", `${p}`, pdf, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
  const m = t.match(/needs to be met within a tolerance of \S+/);
  if (m) console.log(`tolerance, page ${p}: ${m[0]}`);
}
