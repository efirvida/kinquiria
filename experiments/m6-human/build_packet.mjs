// Builds the self-contained packet for the human semantic review (#60).
// Usage: node build_packet.mjs [outDir] [papersDir]
// Copies the frozen blind sheets and templates byte for byte, plus the two PDFs (hash-checked).
// It never copies keys, LLM answers or comparisons. Refuses to overwrite outDir.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const repo = join(here, "..", "..");
const out = resolve(process.argv[2] ?? join(here, "private/packet"));
const papers = resolve(process.argv[3] ?? "/home/efirvida/Desktop/dev/gentle-science/_tmp_/papers");
if (existsSync(out)) throw new Error(`refusing to overwrite ${out}`);

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const case1Hash = JSON.parse(readFileSync(join(repo, "experiments/m6/results.json"), "utf8")).pdfHash.replace(/^sha256:/, "");
const case2Hash = readFileSync(join(repo, "experiments/m6-case2/protocol.md"), "utf8").match(/PDF sha256 `([0-9a-f]{64})`/)?.[1];
if (!case2Hash) throw new Error("case 2 PDF hash not found in protocol.md");

const cases = [
  { dir: "case-1", review: "experiments/m6/review", pdf: "Wind Energy - 2019 - Dağ - A new tip correction for actuator line computations.pdf", hash: case1Hash },
  { dir: "case-2", review: "experiments/m6-case2/review", pdf: "Wind Energy - 2018 - Jost - Extracting the angle of attack on rotor blades from CFD simulations.pdf", hash: case2Hash },
];

// Verify everything before writing anything.
for (const c of cases) {
  const got = sha(readFileSync(join(papers, c.pdf)));
  if (got !== c.hash) throw new Error(`${c.dir}: PDF sha256 ${got} does not match recorded ${c.hash}`);
}

for (const c of cases) {
  mkdirSync(join(out, c.dir), { recursive: true });
  for (const f of ["blind-sheet.md", "responses.template.json"]) copyFileSync(join(repo, c.review, f), join(out, c.dir, f));
  copyFileSync(join(papers, c.pdf), join(out, c.dir, "paper.pdf"));
}
copyFileSync(join(here, "packet/README.md"), join(out, "README.md"));

const files = [];
const walk = (d) => {
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(out, p));
  }
};
walk(out);
files.sort();
writeFileSync(join(out, "packet.sha256"), files.map((f) => `${sha(readFileSync(join(out, f)))}  ${f}`).join("\n") + "\n");
console.log(JSON.stringify({ out, files: files.length + 1 }));
