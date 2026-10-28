// node run.mjs ENGINE [SOURCE_IDS...] [--force] [--live] [--pdfs DIR]
// Runs one adapter over the PDFs and caches cache/<engine>/<sourceId>.json (skipped when cached, unless --force).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pdfPages, validate } from "./schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const pdfsAt = args.indexOf("--pdfs");
const pdfDir = pdfsAt >= 0 ? args[pdfsAt + 1] : (process.env.PDF_DIR ?? "/tmp/oxide-pdfs");
const positional = args.filter((a, i) => !a.startsWith("--") && !(pdfsAt >= 0 && i === pdfsAt + 1));
const [engine, ...requested] = positional;
if (!engine) { console.error("usage: node run.mjs ENGINE [SOURCE_IDS...] [--force] [--live] [--pdfs DIR]"); process.exit(2); }

const adapter = (await import(`./adapters/${engine}.mjs`)).default;
const ids = requested.length ? requested : readdirSync(pdfDir).filter((f) => f.endsWith(".pdf")).map((f) => f.slice(0, -4)).sort();
const out = join(here, "cache", engine);
mkdirSync(out, { recursive: true });
let failed = 0;
for (const id of ids) {
  const file = join(out, `${id}.json`);
  if (existsSync(file) && !flag("--force")) { console.log(id, "cached"); continue; }
  const pdf = join(pdfDir, `${id}.pdf`);
  try {
    if (!existsSync(pdf)) throw new Error(`no PDF at ${pdf}`);
    if (adapter.has && !(await adapter.has(id))) { console.log(id, "skipped: the adapter has no output for it"); continue; }
    const result = await adapter.run(pdf, id, { live: flag("--live") });
    result.pageSizes = pdfPages(pdf).map(({ width, height }) => ({ width, height }));
    result.maxRssMb ??= Math.round(process.resourceUsage().maxRSS / 1024); // process peak so far, cumulative over this run (a derived adapter such as ensemble brings its members' peak)
    validate(result);
    writeFileSync(file, JSON.stringify(result));
    console.log(id, `${result.pages}p`, `${result.blocks.length} blocks`, `${result.tables.length} tables`, `${result.figures.length} figures`, `${result.headings.length} headings`, result.seconds === null ? "no timing" : `${result.seconds.toFixed(2)}s`);
  } catch (e) {
    failed += 1;
    console.error(id, "FAILED:", e.message);
  }
}
if (failed) { console.error(`${failed} of ${ids.length} failed`); process.exit(1); }
