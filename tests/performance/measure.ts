/**
 * How fast the application is over a large project: `node tests/performance/measure.ts [sources]`, after `pnpm build`.
 *
 * It makes a project in a temporary folder (a library of 3,000 references by default, a table of 200,000 rows, a manuscript
 * of 3,000 lines and 400 notes), opens it in the real application and prints one line of JSON: the time to start and to
 * open the project, what each page takes, the slowest answers of the server, typing in the manuscript and the memory at
 * rest. Numbers of one computer are only compared with those of the same one, with nothing else running.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";
import { admitImport, ingestBibtex, loadLibraryState } from "../../packages/library/dist/index.js";
import { createFixtureProject } from "../../packages/workbench-server/dist/fixture.js";
import { layoutPath } from "../../packages/workbench-server/dist/index.js";
import { chooseNativeFolder, launchStartup } from "../ui/src/startup-electron.ts";

const SOURCES = Number(process.argv[2] ?? 3_000);
const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "kinquiria-measure-"));
const ts = "2026-01-01T00:00:00.000Z";
const since = (start: number) => Math.round(performance.now() - start);
const out: Record<string, unknown> = { sources: SOURCES };

// ---- the size of what a window loads ----
const assets = join(root, "packages/workbench-app/dist/renderer/assets");
const html = readFileSync(join(assets, "../index.html"), "utf8");
const kilobytes = (names: readonly string[]) =>
  Math.round(names.reduce((sum, name) => sum + gzipSync(readFileSync(join(assets, name))).length, 0) / 1024);
const scripts = readdirSync(assets).filter((name) => /\.(js|css)$/.test(name));
out["renderer, KB compressed"] = { all: kilobytes(scripts), first: kilobytes(scripts.filter((name) => html.includes(name))) };

// ---- the project ----
const fixture = await createFixtureProject(dir, { now: () => new Date(ts) });
const words = "fatigue bonded joint adhesive crack load spectrum laminate stiffness temperature moisture shear blade turbine epoxy".split(" ");
const pick = (seed: number, count: number) => Array.from({ length: count }, (_, at) => words[(seed * 7 + at * at * 3 + at) % words.length]).join(" ");
const bib = Array.from({ length: SOURCES }, (_, i) =>
  `@article{big${i},\n  title = {${pick(i, 9)} ${i}},\n  author = {Author${i % 900}, Ada and Writer${i % 700}, Ben},\n  year = {${1980 + (i % 45)}},\n  journal = {Journal of ${pick(i % 60, 3)}},\n  doi = {10.5555/big.${i}},\n  abstract = {${pick(i, 120)}},\n  keywords = {${pick(i, 2)}, ${pick(i + 1, 1)}}\n}`).join("\n");
const thesis = join(fixture.projectDir, "libs", "thesis");
let start = performance.now();
const imported = ingestBibtex(bib);
const admitted = await admitImport({
  root: thesis, importId: "I-9000", format: "bibtex", adapterVersion: imported.adapterVersion, payloadHash: imported.payloadHash,
  inputName: "big.bib", entries: imported.entries, state: loadLibraryState(thesis), policy: { admitWithoutIdentifier: true }, actor: { id: "measure" }, ts,
});
if (!admitted.accepted) throw new Error(admitted.problems.join("; "));
out["import of the references, ms"] = since(start);
mkdirSync(join(fixture.projectDir, "data"), { recursive: true });
writeFileSync(join(fixture.projectDir, "data/big.csv"),
  `time_s,load_N,strain,temp_C,batch,cycle,ok,note\n${Array.from({ length: 200_000 }, (_, i) => `${i * 0.01},${(Math.sin(i) * 1000).toFixed(3)},${(i % 977) / 1e5},${20 + (i % 13)},B${i % 9},${i},${i % 2 === 0},run ${i % 40}`).join("\n")}\n`);
writeFileSync(join(fixture.projectDir, "manuscript/big.tex"),
  `\\documentclass{article}\n\\begin{document}\n${Array.from({ length: 3_000 }, (_, i) => (i % 40 === 0 ? `\\section{Part ${i / 40}}\\label{sec:${i}}` : `The ${pick(i, 14)} was measured, see Section~\\ref{sec:${i - (i % 40)}}.`)).join("\n")}\n\\end{document}\n`);
const notes = layoutPath(fixture.projectDir, "notes");
mkdirSync(notes, { recursive: true });
for (let i = 0; i < 400; i++) writeFileSync(join(notes, `big-${i}.md`), `# Note ${i}\n\nAbout ${pick(i, 60)}\n`);

// ---- the application ----
start = performance.now();
const app = await launchStartup(dir, fixture.registry);
const page = await app.firstWindow();
await page.waitForLoadState("load");
await app.evaluate(({ BrowserWindow }) => {
  const [window] = BrowserWindow.getAllWindows();
  window?.setContentSize(1440, 900);
  window?.showInactive();
});
try {
  await page.getByRole("main", { name: "Welcome", exact: true }).waitFor();
  out["start, ms"] = since(start);
  await chooseNativeFolder(app, fixture.projectDir);
  start = performance.now();
  await page.getByRole("button", { name: "Open project…", exact: true }).first().click();
  await page.getByTitle("Switch project", { exact: true }).waitFor({ timeout: 120_000 });
  await page.locator("#startup").waitFor({ state: "hidden", timeout: 120_000 });
  out["open the project, ms"] = since(start);
  await page.waitForTimeout(3_000);

  const ask = (method: string, params: object = {}) =>
    page.evaluate(async ([name, given]) => {
      const begun = performance.now();
      const answer = await (window as never as { workbench: { request(m: unknown, p: unknown): Promise<unknown> } }).workbench
        .request(name, given).then((value) => value, (error: Error) => ({ failed: error.message }));
      return { ms: Math.round(performance.now() - begun), kb: Math.round(JSON.stringify(answer ?? null).length / 1024), failed: (answer as { failed?: string })?.failed };
    }, [method, params] as const);

  // Each page: from its address to the last change on screen, and the longest time that the window did not answer.
  // A page has ended when nothing changes for this long: the first answer of the record of a large library takes over a second.
  const quiet = 3_000;
  const pages: Record<string, object> = {};
  const routes = ["agent", "files", "library", "library/bibliometrics", "library/taxonomy", "library/keywords", "discover", "notes", "kept-results", "ledger", "deposit", "settings/project", "settings/models", "library"];
  for (const [at, route] of routes.entries())
    pages[at === routes.length - 1 ? `${route} again` : route] = await page.evaluate(async ([to, quiet]) => {
      let last = performance.now(), blocked = 0;
      const begun = last;
      const long = new PerformanceObserver((list) => { for (const entry of list.getEntries()) blocked = Math.max(blocked, entry.duration); });
      long.observe({ entryTypes: ["longtask"] });
      const seen = new MutationObserver(() => { last = performance.now(); });
      seen.observe(document.body, { childList: true, subtree: true, characterData: true });
      location.hash = `#/${to}`;
      do await new Promise((done) => setTimeout(done, 50)); while (performance.now() - last < quiet && performance.now() - begun < 30_000);
      seen.disconnect(); long.disconnect();
      return { ms: Math.round(last - begun), blocked: Math.round(blocked), nodes: document.querySelectorAll("*").length };
    }, [route, quiet] as const);
  out["pages"] = pages;

  const reads: [string, object?][] = [
    ["library.sources"], ["library.libraries"], ["library.people.list"], ["library.dois.preview"], ["library.enrichments.preview"], ["library.fullTexts.preview"],
    ["library.retractions.preview"], ["project.bibliometrics"], ["taxonomy.get"], ["vocabulary.concepts.list"], ["notes.list"], ["ledger.claims"],
    ["manuscript.list"], ["manuscript.references", { type: "value" }], ["files.tree"], ["files.find", { query: "big" }], ["files.read", { path: "data/big.csv" }], ["files.search", { query: "stiffness" }],
    ["map.list"], ["notebook.list"], ["scripts.list"], ["agent.status"], ["settings.get", { scope: "user" }], ["tasks.list"], ["deposit.read"], ["problems.list"],
  ];
  const times: Record<string, object> = {};
  for (const [method, params] of reads) {
    const first = await ask(method, params), second = await ask(method, params);
    times[method] = first.failed === undefined ? { first: first.ms, second: second.ms, kb: first.kb } : { failed: first.failed.slice(0, 90) };
  }
  out["server, ms"] = Object.fromEntries(Object.entries(times).sort((a, b) => ((b[1] as { first?: number }).first ?? 0) - ((a[1] as { first?: number }).first ?? 0)));

  // A large file, from the double click to its first line.
  await page.evaluate(() => { location.hash = "#/files"; });
  const open = async (folder: string, name: string, shown: string) => {
    await page.getByRole("treeitem", { name: folder, exact: true }).click();
    const file = page.getByRole("treeitem", { name, exact: true });
    await file.waitFor();
    start = performance.now();
    await file.dblclick();
    await page.locator(shown).first().waitFor({ timeout: 60_000 });
    return since(start);
  };
  out["open a table of 200,000 rows, ms"] = await open("data", "big.csv", "main [role=gridcell], main td");
  out["open the manuscript, ms"] = await open("manuscript", "big.tex", "main .monaco-editor .view-line");

  // Typing in the long manuscript: from the key to the next frame.
  {
    await page.waitForTimeout(3_000);
    await page.locator(".monaco-editor .view-line").nth(5).click();
    await page.evaluate(() => {
      const took: number[] = [];
      (window as never as { took: number[] }).took = took;
      addEventListener("keydown", () => { const begun = performance.now(); requestAnimationFrame(() => setTimeout(() => took.push(performance.now() - begun))); }, true);
    });
    await page.keyboard.type("The words of a person who writes at an even pace.", { delay: 60 });
    await page.waitForTimeout(500);
    const took = (await page.evaluate(() => (window as never as { took: number[] }).took)).sort((a, b) => a - b);
    out["typing, ms"] = { middle: Math.round(took[Math.floor(took.length / 2)]!), worst: Math.round(took.at(-1)!) };
  }

  await page.evaluate(() => { location.hash = "#/library"; });
  await page.waitForTimeout(20_000);
  out["memory at rest"] = execFileSync("node", [join(root, "scripts/idle-memory.mjs"), String(app.process().pid), "5"], { encoding: "utf8" })
    .trim().split("\n").map((line) => line.trim().replace(/\s+/g, " "));
} finally {
  console.log(JSON.stringify(out, null, 1));
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
