// node run.mjs            : the fixtures, all five renderings, pixels + timings, screenshots to out/
// node run.mjs --papers   : timing on the PDFs tracked in the repository (tests/ui/fixtures/reader)
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { serve } from "./serve.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const require = createRequire(join(here, "../../tests/ui/package.json"));
const { chromium } = require("@playwright/test");
const th = { fg: "#e5e7e9", bg: "#1b1f22" }; // --ink and --surface of the dark theme (docs/design/tokens.css)
const out = join(here, "out"); mkdirSync(out, { recursive: true });
const papers = process.argv.includes("--papers");

const srv = await serve();
const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: 900, height: 700 } });
pg.on("console", (m) => console.error("[page]", m.text()));
pg.on("pageerror", (e) => console.error("[pageerror]", e.message));
await pg.goto(`http://127.0.0.1:${srv.port}/harness.html`);
await pg.waitForFunction(() => window.ready === true);

const save = (name, o) => { for (const [mode, url] of Object.entries(o.images ?? {})) writeFileSync(join(out, `${name}.${mode}.png`), Buffer.from(url.split(",")[1], "base64")); delete o.images; };
const results = {};
if (!papers) {
  for (const name of ["text", "coloured-text", "links", "links-boxed", "table", "math", "photo", "plot", "plot-transparent", "tikz", "tikz-shading", "box", "paper"]) {
    const r = await pg.evaluate((a) => window.run(a), { url: `/fixtures/${name}.pdf`, scale: 3, th, reps: 5, inner: ["photo", "plot", "plot-transparent"].includes(name) ? "auto" : null });
    save(name, r); results[name] = r; console.error("done", name);
  }
  results._colours = await pg.evaluate((a) => window.colourTable(a.th, a.c), { th, c: ["#000000", "#ff0000", "#007f00", "#0000ff", "#ff7f00", "#7f00ff", "#990000", "#808080", "#ffff00", "#1f77b4", "#d62728", "#2ca02c", "#ff7f0e", "#9467bd"] });
  writeFileSync(join(out, "fixtures.json"), JSON.stringify(results, null, 1));
} else {
  const docs = [["okonkwo", "/repo/tests/ui/fixtures/reader/okonkwo-2019.pdf", [1]], ["dense", "/fixtures/dense.pdf", [2, 3, 4]]];
  for (const [label, url, shotPages] of docs) {
    const n = await pg.evaluate(async (u) => { const t = (await import("/pdfjs/build/pdf.mjs")).getDocument({ url: u, standardFontDataUrl: "/pdfjs/standard_fonts/" }); const d = await t.promise; const k = d.numPages; await t.destroy(); return k; }, url);
    results[label] = {};
    for (let p = 1; p <= n; p++) {
      const r = await pg.evaluate((a) => window.run(a), { url, pageNo: p, scale: 1.5, th, reps: 7, shots: shotPages.includes(p) });
      save(`${label}-p${p}`, r); results[label][`p${p}`] = r; console.error("done", label, p);
    }
  }
  writeFileSync(join(out, "papers.json"), JSON.stringify(results, null, 1));
}
await browser.close(); srv.close();
