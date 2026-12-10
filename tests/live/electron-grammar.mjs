// Live run of grammar and spelling in the real Electron app with the real LTeX+ installed on this computer (M8b, T2.4).
// It works on a throwaway copy of the demo project (~/gs-demo/project, or KINQUIRIA_LIVE_PROJECT) and a user-data folder whose
// `tools` is a link to the real application folder's `tools` (where LTeX+ is kept); nothing of the originals is written.
//
//   node tests/live/electron-grammar.mjs [dir]        dir defaults to /tmp/kq-ltex2/live
//
// It records, one JSON line per step: the time from opening a manuscript to the first findings (cold: LTeX+ starts), the time of
// later checks (warm), the memory of the process, whether it holds a network connection, a spelling and a grammar finding found,
// a citation and a kq macro left alone, a replacement applied from the menu, a word added to the dictionary (and no longer reported),
// Spanish checked as Spanish, and that no ltex/java process of this run is left after the app closes. Screenshots: <dir>/shots/.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "../ui/node_modules/@playwright/test/index.mjs";

const dir = process.argv[2] ?? "/tmp/kq-ltex2/live";
const appDir = fileURLToPath(new URL("../../packages/workbench-app", import.meta.url));
const executablePath = createRequire(`${appDir}/package.json`)("electron");
const real = join(homedir(), ".kinquiria");
const demo = process.env.KINQUIRIA_LIVE_PROJECT ?? join(homedir(), "gs-demo", "project");
const t0 = Date.now();
const record = [];
const note = (what, data = {}) => {
  const entry = { t: Math.round((Date.now() - t0) / 1000), what, ...data };
  record.push(entry);
  console.log(JSON.stringify(entry));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const expect = (ok, what, data = {}) => {
  note(ok ? `ok: ${what}` : `FAILED: ${what}`, data);
  if (!ok) failures.push(what);
};

// 1. The copy. The LTeX+ must be installed where the real application keeps it.
if (!existsSync(join(real, "tools", "ltex-plus"))) {
  console.error("LTeX+ is not installed at ~/.kinquiria/tools/ltex-plus: nothing to run");
  process.exit(2);
}
rmSync(dir, { recursive: true, force: true });
mkdirSync(`${dir}/shots`, { recursive: true });
mkdirSync(`${dir}/user-data`, { recursive: true });
cpSync(demo, `${dir}/project`, { recursive: true, verbatimSymlinks: true });
for (const entry of ["libraries", "libraries.json", "projects.json"])
  if (existsSync(join(real, entry))) cpSync(join(real, entry), `${dir}/user-data/${entry}`, { recursive: true });
symlinkSync(join(real, "tools"), `${dir}/user-data/tools`);
for (const f of ["project/project.yaml", "project/libraries.json", "user-data/libraries.json", "user-data/projects.json"]) {
  const p = join(dir, f);
  if (!existsSync(p)) continue;
  writeFileSync(p, readFileSync(p, "utf8").replaceAll(join(real, "libraries"), `${dir}/user-data/libraries`).replaceAll(demo, `${dir}/project`));
}
const registry = JSON.parse(readFileSync(`${dir}/user-data/libraries.json`, "utf8"));
if (registry.libraries.some((l) => !l.root.startsWith(`${dir}/`))) {
  console.error("refusing to run: a library of the copy points outside it");
  process.exit(2);
}

const ENGLISH = [
  "\\documentclass{article}",
  "\\begin{document}",
  "We ran a tset of the solver~\\cite{zqxwvortiz2019}. The results shows that it is stable.",
  "See Figure~\\ref{fig:zqxwv} and the value \\kqvalue{zqxwv/mean}.",
  "\\kqfigure{R-zqxwvabc}",
  "\\label{fig:zqxwv}",
  "\\end{document}",
  "",
].join("\n");
const SPANISH = "\\documentclass{article}\n\\begin{document}\nLos resultados muestran que el modelo es estable. Esto es una prueva de errores.\n\\end{document}\n";
mkdirSync(`${dir}/project/manuscript`, { recursive: true });
writeFileSync(`${dir}/project/manuscript/grammar-live.tex`, ENGLISH);
writeFileSync(`${dir}/project/manuscript/grammar-live-es.tex`, SPANISH);
const dictionaryFile = `${dir}/project/.kinquiria/grammar.json`;

const leftOver = () => {
  try {
    return execFileSync("pgrep", ["-f", "org.bsplines.ltexls.LtexLanguageServerLauncher"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
};
if (leftOver().length > 0) {
  console.error(`refusing to run: an LTeX+ process is already running (${leftOver().join(", ")})`);
  process.exit(2);
}

const app = await electron.launch({
  executablePath,
  args: [appDir, "--project", `${dir}/project`, ...(process.env.KINQUIRIA_LIVE_VISIBLE === "1" ? [] : ["--ozone-platform=headless"])],
  env: { ...process.env, WORKBENCH_TEST: "1", KINQUIRIA_HOME: `${dir}/user-data`, ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
  timeout: 60_000,
});
const page = await app.firstWindow();
await page.setViewportSize?.({ width: 1440, height: 900 }).catch(() => undefined);
await page.getByRole("status").filter({ hasText: /^Connected/ }).waitFor({ timeout: 60_000 });
note("connected");
const rpc = (method, params = {}) => page.evaluate(([m, p]) => window.workbench.request(m, p), [method, params]);
const shot = (name) => page.screenshot({ path: `${dir}/shots/${name}.png`, timeout: 15_000 }).catch(() => undefined);
const bar = page.getByRole("contentinfo", { name: "Status bar" });
const squiggles = page.locator(".monaco-editor .squiggly-warning");
const memory = () => {
  const [pid] = leftOver();
  if (!pid) return undefined;
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  return { pid: Number(pid), rssMB: Math.round(Number(/VmRSS:\s+(\d+)/.exec(status)?.[1]) / 1024) };
};

try {
  expect(leftOver().length === 0, "nothing of LTeX+ runs before a manuscript is opened (never started at project open)");
  const idle = await rpc("manuscript.ltex.status");
  expect(idle.installed === true, "the application sees the installed LTeX+", { version: idle.version, languages: idle.languages?.length });

  if (process.env.KINQUIRIA_LIVE_SETTLE) {
    await sleep(Number(process.env.KINQUIRIA_LIVE_SETTLE) * 1000);
    note("settled", { load: readFileSync("/proc/loadavg", "utf8").trim() });
  }
  if (process.env.KINQUIRIA_LIVE_RPC_FIRST === "1") {
    const started = Date.now();
    const r = await rpc("manuscript.grammar.check", { path: "manuscript/grammar-live.tex", text: ENGLISH, revision: "live-rpc-cold" });
    note("cold by the method, before any manuscript is opened", { ms: Date.now() - started, state: r.state });
  }
  // 2. Open the manuscript: the first check starts LTeX+ (cold).
  await page.goto(`${page.url().replace(/#.*$/, "")}#/files`);
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^manuscript\// }).click();
  const opened = Date.now();
  await tree.getByRole("treeitem", { name: /^grammar-live\.tex/ }).click();
  await page.getByRole("textbox", { name: "grammar-live.tex source" }).waitFor({ state: "attached", timeout: 30_000 });
  await bar.getByRole("button", { name: "grammar: checking" }).waitFor({ timeout: 10_000 }).catch(() => undefined);
  await shot("1-checking");
  const found = bar.getByRole("button", { name: /^\d+ grammar$/ });
  await found.waitFor({ timeout: 120_000 });
  const cold = Date.now() - opened;
  note("cold: from opening the manuscript to the findings in the status bar", { ms: cold, status: await found.innerText() });
  const process1 = memory();
  note("LTeX+ process", process1 ?? {});
  expect(process1 !== undefined, "LTeX+ is running after the first check");
  await squiggles.first().waitFor({ timeout: 10_000 });
  expect((await squiggles.count()) >= 2, "squiggles are drawn", { count: await squiggles.count() });
  await shot("2-findings");

  // The text of each squiggle, from the model: what is underlined is the mistake, not a citation or a macro.
  const underlined = await page.evaluate(() => [...document.querySelectorAll(".monaco-editor .squiggly-warning")].length);
  const words = (await rpc("manuscript.grammar.check", { path: "manuscript/grammar-live.tex", text: ENGLISH, revision: "live-warm-1" }));
  expect(words.state === "checked", "a check by the method answers", { state: words.state });
  const seen = words.findings.map((f) => ({ word: ENGLISH.slice(f.from, f.to), kind: f.kind, rule: f.rule, replacements: f.replacements.slice(0, 3) }));
  note("findings", { seen });
  expect(seen.some((s) => s.word === "tset" && s.kind === "spelling"), "the spelling mistake is found");
  expect(seen.some((s) => s.kind === "grammar" && /shows|This/.test(s.word)), "the grammar mistake is found");
  expect(!seen.some((s) => /zqxw|ortiz/.test(s.word)), "no finding inside \\cite, \\ref, \\label, \\kqvalue or \\kqfigure");
  expect(underlined === words.findings.length, "the editor underlines every finding and nothing else", { underlined, findings: words.findings.length });

  // 3. Warm checks, by the method (the text is the unsaved text the editor would send).
  const warm = [];
  for (let n = 0; n < 5; n++) {
    const started = Date.now();
    const r = await rpc("manuscript.grammar.check", { path: "manuscript/grammar-live.tex", text: `${ENGLISH}\nWarm check number ${n} has a new sentance.\n`, revision: `live-warm-${n + 2}` });
    warm.push(Date.now() - started);
    if (r.state !== "checked") failures.push(`warm check ${n} answered ${r.state}`);
  }
  note("warm checks (ms, a new sentence each)", { warm });
  note("memory of LTeX+ after the checks", memory() ?? {});

  // 4. The process holds no network connection (a connected TCP or UDP socket); loopback or listening sockets are not counted either.
  const pid = leftOver()[0];
  let sockets = "";
  try {
    sockets = execFileSync("ss", ["-tunap"], { encoding: "utf8" }).split("\n").filter((line) => line.includes(`pid=${pid},`)).join("\n");
  } catch (error) {
    sockets = `ss failed: ${error.message}`;
  }
  note("network sockets of the LTeX+ process", { sockets: sockets === "" ? "none" : sockets });
  expect(sockets === "", "LTeX+ holds no network socket");

  // 5. The menu on the spelling finding: a replacement applied, one undoable edit; then the dictionary.
  const spelling = page.locator(".monaco-editor .squiggly-warning").first();
  const box = await spelling.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 8, { button: "right" });
  const menu = page.getByRole("menu", { name: "Editor, grammar finding" });
  await menu.waitFor({ timeout: 10_000 });
  await shot("3-menu");
  const rows = await menu.getByRole("menuitem").allInnerTexts();
  note("the grammar menu", { rows: rows.slice(0, 8) });
  await menu.getByRole("menuitem", { name: "Add to dictionary" }).click();
  await sleep(300);
  const withoutSpelling = Date.now();
  await bar.getByRole("button", { name: /^\d+ grammar$/ }).waitFor();
  expect(await expect_poll(() => existsSync(dictionaryFile) && (JSON.parse(readFileSync(dictionaryFile, "utf8")).dictionary["en-US"] ?? []).includes("tset")), "the word reached the project's dictionary file");
  note("the word is in the project's dictionary file", { file: dictionaryFile, content: JSON.parse(readFileSync(dictionaryFile, "utf8")) });
  await sleep(3000);
  const after = await rpc("manuscript.grammar.check", { path: "manuscript/grammar-live.tex", text: ENGLISH, revision: "live-dict" });
  expect(!after.findings.some((f) => ENGLISH.slice(f.from, f.to) === "tset"), "the dictionary word is no longer reported", { ms: Date.now() - withoutSpelling });
  await shot("4-after-dictionary");

  // The replacement of the grammar finding, from Ctrl+. at the caret.
  const grammarBox = await page.locator(".monaco-editor .squiggly-warning").first().boundingBox();
  await page.mouse.click(grammarBox.x + 3, grammarBox.y + 8);
  await page.keyboard.press("Control+.");
  await page.getByRole("listbox").waitFor({ timeout: 10_000 });
  await shot("5-quick-fix");
  note("the quick fixes", { options: await page.getByRole("option").allInnerTexts() });
  await page.keyboard.press("Enter");
  await sleep(1500);
  await shot("6-after-fix");
  await page.keyboard.press("Control+z");

  // 6. Spanish, as Spanish.
  await rpc("settings.set", { scope: "project", key: "manuscript.language", value: "es" });
  const spanish = await rpc("manuscript.grammar.check", { path: "manuscript/grammar-live-es.tex", text: SPANISH, revision: "live-es" });
  const es = spanish.findings.map((f) => ({ word: SPANISH.slice(f.from, f.to), rule: f.rule, replacements: f.replacements.slice(0, 3) }));
  note("Spanish findings", { language: spanish.language, es });
  expect(spanish.language === "es" && es.some((f) => f.word === "prueva" && f.replacements.includes("prueba")), "Spanish text is checked as Spanish");
  await rpc("settings.set", { scope: "project", key: "manuscript.language", value: "en-US" });
  await tree.getByRole("treeitem", { name: /^grammar-live-es\.tex/ }).click();
  await page.getByRole("textbox", { name: "grammar-live-es.tex source" }).waitFor({ state: "attached", timeout: 30_000 });
  await sleep(4000);
  await shot("7-other-manuscript");
} catch (error) {
  failures.push(String(error?.stack ?? error));
  note("ERROR", { error: String(error?.message ?? error) });
  await shot("error");
}

async function expect_poll(test, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await test()) return true;
    } catch {}
    await sleep(200);
  }
  return false;
}

// 7. Close the app: no process of LTeX+ is left.
await app.close().catch(() => undefined);
for (let n = 0; n < 30 && leftOver().length > 0; n++) await sleep(500);
const remaining = leftOver();
expect(remaining.length === 0, "no LTeX+ process is left after the application closes", { remaining });
if (remaining.length > 0) for (const pid of remaining) process.kill(Number(pid), "SIGKILL");
writeFileSync(`${dir}/record.json`, JSON.stringify(record, null, 2));
console.log(failures.length === 0 ? "ALL STEPS OK" : `FAILED: ${failures.join("; ")}`);
process.exit(failures.length === 0 ? 0 : 1);
