// node summarize.mjs : prints the tables of report.md from out/fixtures.json and out/papers.json
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL(".", import.meta.url));
const f = JSON.parse(readFileSync(join(here, "out/fixtures.json"), "utf8"));
const M = ["A", "B", "Bw", "C", "Cw"];
const row = (name, pick) => `| ${name} | ${M.map((m) => pick(f[name].stats[m])).join(" | ")} |`;
console.log("| fixture | metric | " + M.join(" | ") + " |\n|---|---|" + M.map(() => "---").join("|") + "|");
for (const n of ["text", "table", "math", "links", "box"]) console.log(`| ${n} | dark-ink px with contrast ≥ 4.5 / median contrast | ${M.map((m) => { const s = f[n].stats[m]; return `${s.darkInkAtLeast45Pct}% / ${s.darkInkContrastMedian}`; }).join(" | ")} |`);
for (const n of ["coloured-text", "links", "tikz", "tikz-shading", "box", "paper"]) console.log(`| ${n} | coloured px whose hue is kept (±25°) | ${M.map((m) => f[n].stats[m].colouredHueKeptPct + "%").join(" | ")} |`);
for (const n of ["photo", "plot", "plot-transparent"]) console.log(`| ${n} | interior pixels identical to the original render (max channel diff) | ${M.map((m) => { const i = f[n].stats[m].inner; return `${i.identicalPct}% (${i.maxChannelDiff})`; }).join(" | ")} |`);
console.log("\ncolours:"); for (const c of f._colours) console.log(JSON.stringify(c));
const p = JSON.parse(readFileSync(join(here, "out/papers.json"), "utf8"));
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
console.log("\n| document | pages | " + ["original", ...M].join(" | ") + " |");
for (const [label, pages] of Object.entries(p)) {
  const ms = ["original", ...M];
  console.log(`| ${label} | ${Object.keys(pages).length} | ${ms.map((m) => { const w = Object.values(pages).map((x) => x.times[m].warmMedian); return `${med(w).toFixed(1)} (max ${Math.max(...w).toFixed(1)})`; }).join(" | ")} |`);
}
console.log("\nsmall fixtures, warm median ms, scale 3:");
for (const [n, v] of Object.entries(f)) if (!n.startsWith("_")) console.log(`| ${n} | ${["original", ...M].map((m) => v.times[m].warmMedian).join(" | ")} |`);
