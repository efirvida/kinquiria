/**
 * Notebook journey over project p1, driven through the real UI with Playwright, recorded for the owner.
 *
 *   node tests/live/notebook-p1-journey.mjs --pass both [--out <folder>] [--keep-copy]
 *   node tests/live/notebook-p1-journey.mjs --pass p1      # only the owner's project
 *   node tests/live/notebook-p1-journey.mjs --pass copy    # only the throwaway copy (kernel + seeded notebooks)
 *
 * Needs the built renderer (cd packages/workbench-app && npx vite build) and the built server dist
 * (pnpm --filter @kinquiria/workbench-server typecheck).
 *
 * RULE: p1 (/home/efirvida/Documents/proyectos de prueba/p1) is reached ONLY through the UI. This script never
 * writes in p1: it starts the real http-entry.js over it (the app's own registry and folders, as the owner's
 * sessions do) and clicks. Take a backup tarball of p1 before running (the owner's rule) and compare file listings
 * before/after. The "copy" pass works on `cp -a` of p1 in /tmp/gs-p1-copy (isolated KINQUIRIA_HOME, seeded
 * notebooks written BY FILE there, opt-in Python kernel through tests/live/serve-notebook-kernel.mjs) and deletes
 * the copy at the end. Its result proves what the UI can do once a kernel and a notebook exist; it is NOT p1's.
 *
 * Each step is recorded PASS | MISSING (absent or drawn unavailable; the on-screen reason is the evidence) |
 * FAIL (exists and misbehaves) | BLOCKED-BY-n. A failing step never aborts the run.
 * Output (in --out): screenshots/, video/<pass>/*.webm, trace/<pass>.zip, results-<pass>.json, table-<pass>.md.
 * The Spanish REPORT.md is written by hand from those files.
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "../ui/node_modules/@playwright/test/index.mjs";

const repo = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const arg = (name, dflt) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : dflt;
};
const P1 = "/home/efirvida/Documents/proyectos de prueba/p1";
const COPY = "/tmp/gs-p1-copy";
const COPY_HOME = "/tmp/gs-p1-copy-home";
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12).replace(/^(\d{8})/, "$1-");
const OUT = arg("out", `/home/efirvida/Documents/proyectos de prueba/e2e-reports/notebook-p1-${stamp}`);
const which = arg("pass", "both");
// --reuse: in the p1 pass do NOT click + again (p1 already got untitled.ipynb and untitled-2.ipynb from an earlier run
// and the owner authorized exactly those); open the existing ones instead.
const reuse = process.argv.includes("--reuse");
const T = 12_000; // per-locator timeout, under the 15 s cap
mkdirSync(join(OUT, "screenshots"), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function seedCopy() {
  rmSync(COPY, { recursive: true, force: true });
  rmSync(COPY_HOME, { recursive: true, force: true });
  execFileSync("cp", ["-a", P1, COPY]);
  mkdirSync(COPY_HOME, { recursive: true });
  mkdirSync(join(COPY, "analysis"), { recursive: true });
  const md = (s) => ({ cell_type: "markdown", metadata: {}, source: s });
  const code = (s) => ({ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: s });
  const nb = (cells) =>
    JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells }, null, 1);
  writeFileSync(
    join(COPY, "analysis/e2e-seed.ipynb"),
    nb([
      md("# e2e seed\nA markdown cell."),
      code("print('hello from cell 1')\nx = 21 * 2\nprint(x)"),
      code("import matplotlib\nmatplotlib.use('Agg')\nimport matplotlib.pyplot as plt\nplt.plot([1, 2, 3], [1, 4, 9])\nplt.show()"),
    ]),
  );
  writeFileSync(join(COPY, "analysis/e2e-second.ipynb"), nb([md("# second notebook"), code("print('second')")]));
}

async function serve(pass) {
  const entry =
    pass === "copy" ? [`${repo}/tests/live/serve-notebook-kernel.mjs`] : [`${repo}/packages/workbench-server/dist/http-entry.js`];
  const project = pass === "copy" ? COPY : P1;
  const env = { ...process.env };
  if (pass === "copy") env.KINQUIRIA_HOME = COPY_HOME; // p1 pass: the app's real folders, no override
  const child = spawn("node", [...entry, "--project", project, "--static", `${repo}/packages/workbench-app/dist/renderer`], {
    cwd: project,
    stdio: ["ignore", "pipe", "pipe"],
    env,
  });
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr += String(d);
  });
  const line = await new Promise((res, rej) => {
    child.stdout.once("data", (d) => res(JSON.parse(String(d).split("\n")[0])));
    child.once("exit", (c) => rej(new Error(`server exited ${c}: ${stderr.slice(-500)}`)));
    setTimeout(() => rej(new Error("server did not start in 60s")), 60_000);
  });
  return { ...line, child, stderr: () => stderr };
}

async function runPass(pass) {
  const label = pass === "copy" ? "copy" : "p1";
  const srv = await serve(pass);
  const browser = await chromium.launch();
  const videoDir = join(OUT, "video", label);
  mkdirSync(videoDir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } });
  await ctx.tracing.start({ screenshots: true, snapshots: true });
  await ctx.addInitScript((v) => sessionStorage.setItem("workbench.token", v), srv.token);
  const page = await ctx.newPage();
  page.setDefaultTimeout(T);
  const issues = []; // console / page errors / http problems, tagged with the current step
  let current = "0";
  const note = (kind, text) => issues.push({ step: current, kind, text: text.slice(0, 300) });
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) note(`console.${m.type()}`, m.text());
  });
  page.on("pageerror", (e) => note("pageerror", e.message));
  page.on("requestfailed", (r) => note("requestfailed", `${r.method()} ${r.url()} ${r.failure()?.errorText}`));
  page.on("response", async (r) => {
    if (r.status() >= 400) note(`http${r.status()}`, `${r.request().method()} ${r.url()}`);
    else if (r.url().includes("/rpc")) {
      try {
        const t = await r.text();
        if (t.includes('"error"')) note("rpc-error", t.slice(0, 250));
      } catch {}
    }
  });

  const rows = []; // { id, step, what, status, evidence, shot }
  const status = {}; // id -> status, for BLOCKED-BY
  let n = 0;
  const shot = async (name, dark = false) => {
    n += 1;
    const base = `${label}-${String(n).padStart(2, "0")}-${name}`;
    await page.screenshot({ path: join(OUT, "screenshots", `${base}-light.png`) }).catch(() => {});
    if (dark) {
      await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark")).catch(() => {});
      await sleep(150);
      await page.screenshot({ path: join(OUT, "screenshots", `${base}-dark.png`) }).catch(() => {});
      await page.evaluate(() => document.documentElement.removeAttribute("data-theme")).catch(() => {});
    }
    return `screenshots/${base}-light.png`;
  };
  const rec = async (id, what, st, evidence, shotName, dark = false) => {
    status[id] = st;
    const file = shotName ? await shot(shotName, dark) : "";
    rows.push({ id, what, status: st, evidence: String(evidence).replace(/\s+/g, " ").slice(0, 600), shot: file });
    console.log(`[${label}] ${id} ${st} — ${what}`);
  };
  const guard = async (id, what, fn) => {
    current = id;
    try {
      await fn();
    } catch (e) {
      await rec(id, what, "FAIL", `exception: ${String(e.message).split("\n")[0]}`, `${id}-exception`);
    }
  };
  const text = async (loc) => (await loc.first().innerText({ timeout: 3000 }).catch(() => "")).replace(/\s+/g, " ").trim();
  const info = async (loc) => {
    const c = await loc.count();
    if (c === 0) return { present: false };
    const el = loc.first();
    return {
      present: true,
      disabled: (await el.isDisabled().catch(() => false)) || (await el.getAttribute("aria-disabled").catch(() => null)) === "true",
      title: (await el.getAttribute("title").catch(() => "")) ?? "",
      text: await text(el),
    };
  };
  const connect = async (hash) => {
    await page.goto(`${srv.origin}/index.html${hash}`, { waitUntil: "load" });
    await page.getByRole("status").filter({ hasText: /^Connected/ }).first().waitFor({ timeout: 30_000 });
    await sleep(600);
  };
  const side = () => page.getByRole("complementary", { name: "Notebooks side panel" });
  const tb = () => page.getByRole("toolbar", { name: "Notebook actions" });
  const statusBar = async () => (await page.getByRole("status").allInnerTexts().catch(() => [])).join(" | ");
  const treeItems = () => side().getByRole("treeitem");
  const cells = () => page.locator("section.cell");
  const wait = async (fn, ms = 10_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn().catch(() => false)) return true;
      await sleep(250);
    }
    return false;
  };

  // A new cell is inserted after the selected one and becomes the selected one, with the focus in its editor.
  const addCell = async (kind, source) => {
    await tb().getByRole("button", { name: kind === "code" ? "Code" : "Markdown" }).click();
    await sleep(350);
    const sel = page.locator("section.cell.is-selected").first();
    if (kind === "markdown") await sel.getByRole("textbox", { name: "Markdown source" }).fill(source);
    else {
      await sel.getByRole("textbox", { name: /Python source/ }).click();
      await page.keyboard.type(source);
    }
    return sel;
  };
  const statusFooter = async () => (await page.locator(".sb-item").allInnerTexts().catch(() => [])).join(" | ").replace(/\s+/g, " ");

  // ---------------------------------------------------------------- 1
  let existing = [];
  await guard("1", "Open Notebooks on a project", async () => {
    await connect("#/notebook");
    existing = await treeItems().allInnerTexts();
    const kernel = await text(page.locator(".kernel-card"));
    const sideT = await text(side());
    const mainT = await text(page.locator("main.main"));
    await rec(
      "1",
      "Notebooks screen: list, kernel card, status bar",
      "PASS",
      `notebooks listed: ${existing.length} [${existing.join(", ")}]. Side panel: «${sideT}». Main: «${mainT.slice(0, 200)}». Kernel card: «${kernel}». Status bar: «${await statusFooter()}»`,
      "notebooks-screen",
      true,
    );
  });

  // ---------------------------------------------------------------- 2
  await guard("2", "Environment", async () => {
    const act = await page.getByRole("navigation").first().innerText().catch(() => "");
    const envBtn = page.getByRole("button", { name: /(create|new) environment/i });
    const envHere = await info(envBtn);
    await rec(
      "2a",
      "Notebooks screen / activity bar: any way to see or create an environment",
      envHere.present ? (envHere.disabled ? "MISSING" : "PASS") : "MISSING",
      envHere.present ? `${envHere.text} / ${envHere.title}` : `No environment control on the Notebooks screen. Kernel card: «${await text(page.locator(".kernel-card"))}». Activity bar: «${act.replace(/\s+/g, " ")}»`,
      "env-notebooks",
    );
    await connect("#/settings/tools");
    const link = page.getByRole("link", { name: "Environments" });
    const li = await info(link);
    if (li.present) await link.first().click({ timeout: 3000 }).catch(() => {});
    await sleep(500);
    const afterHash = await page.evaluate(() => location.hash);
    const createBtn = await info(page.getByRole("button", { name: /(create|new|add) environment/i }));
    await rec(
      "2b",
      "Settings > Environments entry",
      li.present && !li.disabled && createBtn.present ? "PASS" : "MISSING",
      `link present=${li.present}, disabled=${li.disabled}, reason title «${li.title}». After click the route is ${afterHash}. 'Create environment' button: ${createBtn.present ? "present" : "absent"}.`,
      "env-settings",
      true,
    );
    await rec(
      "2c",
      'Create the environment "e2e-env" through the UI',
      createBtn.present && !createBtn.disabled ? "FAIL" : "MISSING",
      createBtn.present ? "Create button present but this script has no flow for it yet" : "No UI to create an environment exists (see 2a/2b); the mockups environments.html and notebook-first-use.html draw it",
    );
  });

  // ---------------------------------------------------------------- 3
  await guard("3", "Configuration", async () => {
    await connect("#/settings/tools");
    const body = await text(page.locator("main.main"));
    for (const [id, re, what] of [
      ["3a", /notebook kernel/i, "Settings > Tools and packages: 'Notebook kernel' section (idle limit, cell limit, job deadline)"],
      ["3b", /remembered notebook permissions/i, "Settings > Tools and packages: 'Remembered notebook permissions'"],
    ]) {
      const found = re.test(body);
      const idx = body.search(re);
      await rec(id, what, found ? "PASS" : "MISSING", found ? `present: «${body.slice(idx, idx + 400)}»` : "The text is not on the page", `settings-${id}`, id === "3a");
    }
    const inputs = await page.locator("main.main input:not([type=search]), main.main select").count();
    await rec("3c", "Any live control to change a kernel limit", "MISSING", `inputs/selects on the Tools page: ${inputs}; none is a notebook-kernel limit unless listed in 3a`);
    // Permissions and sandbox / Environments entries in the Settings tree
    const out = [];
    for (const name of ["Environments", "Permissions and sandbox"]) {
      const li = await info(page.getByRole("link", { name }));
      out.push(`${name}: present=${li.present} disabled=${li.disabled} «${li.title}»`);
    }
    await rec("3d", "Settings > Environments and Permissions and sandbox", /disabled=false/.test(out.join()) ? "PASS" : "MISSING", out.join("; "), "settings-tree");
  });

  // ---------------------------------------------------------------- 4
  let target; // the notebook the next steps work on
  let created = false;
  const canSave = true; // New notebook exists now: p1 gets untitled.ipynb through the UI (authorized by the owner)
  const newNotebook = async (existingName) => {
    if (existingName) {
      const have = await treeItems().allInnerTexts();
      const hit = have.map((t) => t.replace(/\s+/g, " ").trim()).find((t) => t === existingName);
      if (!hit) return { p: { present: true, disabled: false, title: "" }, ok: false, fresh: [], names: have };
      await treeItems().filter({ hasText: new RegExp(`^\\s*${existingName}\\s*$`) }).first().click();
      await sleep(900);
      return { p: { present: true, disabled: false, title: "reused, not created" }, ok: true, fresh: [existingName], names: have, reused: true };
    }
    const plus = page.getByRole("button", { name: "New notebook" }).first();
    const p = await info(plus);
    if (!p.present || p.disabled) return { p, ok: false };
    const beforeNames = await treeItems().allInnerTexts();
    await plus.click();
    await sleep(1200);
    const names = (await treeItems().allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    const fresh = names.filter((n) => !beforeNames.map((b) => b.replace(/\s+/g, " ").trim()).includes(n));
    return { p, ok: fresh.length > 0, fresh, names, beforeNames };
  };
  await guard("4", "Create notebook", async () => {
    await connect("#/notebook");
    const r = await newNotebook(pass === "p1" && reuse ? "untitled" : undefined);
    let evidence = `button present=${r.p.present}, disabled=${r.p.disabled}, reason «${r.p.title}»`;
    let ok = false;
    if (r.ok) {
      const tab = page.getByRole("tab", { name: new RegExp(`${r.fresh[0]}\\.ipynb`) }).first();
      const sel = (await tab.getAttribute("aria-selected").catch(() => null)) === "true";
      const nCells = await cells().count();
      const src = await cells().first().innerText().catch(() => "");
      const runBtns = await cells().first().getByRole("button", { name: "Run cell" }).count();
      ok = sel && nCells === 1;
      created = ok;
      evidence += `; new in list: [${r.fresh.join(", ")}]; list now [${r.names.join(", ")}]; tab ${r.fresh[0]}.ipynb selected=${sel}; tabs: [${(await page.getByRole("tab").allInnerTexts()).join(" / ").replace(/\s+/g, " ")}]; cells on screen=${nCells} (code cells ${await page.locator("section.cell-code").count()}); first cell text «${src.replace(/\s+/g, " ").slice(0, 120)}»; Run buttons in it=${runBtns}; status bar «${await statusFooter()}»`;
    } else evidence += `; clicking produced no new notebook in the list`;
    await rec("4", "Create a notebook with the + button (New notebook)", ok ? "PASS" : r.p.present && !r.p.disabled ? "FAIL" : "MISSING", evidence, "new-notebook", true);
  });

  // choose the notebook to work on
  const openFirst = async (nameRe) => {
    const items = treeItems();
    const c = await items.count();
    for (let i = 0; i < c; i++) {
      const t = await items.nth(i).innerText();
      if (!nameRe || nameRe.test(t)) {
        await items.nth(i).click();
        await sleep(800);
        return t.replace(/\s+/g, " ").trim();
      }
    }
    return undefined;
  };
  let opened;
  await guard("4b", "Open a notebook", async () => {
    opened = await openFirst(pass === "copy" ? /e2e-seed/ : /^\s*untitled\s*$/);
    if (opened) target = opened;
    await rec("4b", "Open a notebook from the list", opened ? "PASS" : "MISSING", opened ? `opened ${opened}` : "The list has no notebook to open", "open-notebook");
  });
  const have = opened !== undefined;
  const probeOnly = have && !canSave;
  const blocked = (id, what, by) => rec(id, what, `BLOCKED-BY-${by}`, "no notebook is open");

  // ---------------------------------------------------------------- 5
  await guard("5", "Add cells", async () => {
    if (!have) return void (await blocked("5", "Add Markdown + 2 Code cells, type, Save", "4"));
    const before = await cells().count();
    const bar = tb();
    await addCell("markdown", "# e2e journey\nA markdown cell typed by the journey.");
    await addCell("code", "print('e2e one')\nvalue = 6 * 7\nprint(value)");
    await addCell("code", "import matplotlib\nmatplotlib.use('Agg')\nimport matplotlib.pyplot as plt\nplt.plot([1, 2, 3], [3, 1, 2])\nplt.show()");
    const after = await cells().count();
    await rec("5a", "Add a Markdown and two Code cells with the toolbar and type their text", after - before >= 3 ? "PASS" : "FAIL", `cells before ${before}, after ${after}`, "cells-added", true);
    if (probeOnly) {
      await rec("5b", "Save", "MISSING", "Not attempted: only an existing notebook is open and nothing may be saved into it (p1 rule)");
      return;
    }
    const save = bar.getByRole("button", { name: "Save" });
    const s = await info(save);
    if (s.present && !s.disabled) await save.click();
    await sleep(900);
    const dirty = await page.locator(".mod-dot").count();
    const alert = await text(page.getByRole("alert"));
    await rec("5b", "Save (button)", s.present && !s.disabled && dirty === 0 && !alert ? "PASS" : "FAIL", `Save enabled=${s.present && !s.disabled}; unsaved dot after=${dirty}; alert «${alert}»`, "saved", true);
  });

  // ---------------------------------------------------------------- 6
  let kernelWorks = false;
  await guard("6", "Execute", async () => {
    if (!have) return void (await blocked("6", "Run / Run all / Interrupt / Restart", "4"));
    const code = page.locator("section.cell-code");
    const firstCode = code.filter({ hasText: /e2e one|hello from cell 1/ }).first();
    const run = firstCode.getByRole("button", { name: "Run cell" }).first();
    const r = await info(run);
    if (!r.present) {
      await rec("6a", "Run cell", "MISSING", "No 'Run cell' button on the first code cell", "run-cell");
    } else {
      await run.click();
      await wait(async () => !/running/i.test(await text(page.locator(".kernel-card .kernel-state"))), 12_000);
      await sleep(1200);
      const cellText = await text(firstCode);
      const kc = await text(page.locator(".kernel-card"));
      kernelWorks = /e2e one|hello from cell 1|42/.test(cellText) && !/no kernel/i.test(cellText);
      await rec("6a", "Run the first code cell", kernelWorks ? "PASS" : /no kernel|not available|unavailable/i.test(cellText + kc) ? "MISSING" : "FAIL", `cell: «${cellText.slice(0, 350)}». Kernel card: «${kc}». Alert: «${await text(page.getByRole("alert"))}». Status bar: «${await statusFooter()}». Chip: «${await text(page.locator(".nb-toolbar .chip"))}»`, "run-cell", true);
    }
    if (kernelWorks) {
      // the other code cells one by one (Run all is drawn unavailable), so that the plot has run
      const n = await code.count();
      for (let i = 1; i < n; i++) {
        await code.nth(i).getByRole("button", { name: "Run cell" }).first().click({ timeout: 5000 }).catch(() => {});
        await sleep(2500);
      }
    }
    const ra = await info(tb().getByRole("button", { name: "Run all" }));
    let raEv = `present=${ra.present}, disabled=${ra.disabled}, reason «${ra.title}»`;
    let raSt = ra.present && !ra.disabled ? "PASS" : "MISSING";
    if (ra.present && !ra.disabled) {
      await tb().getByRole("button", { name: "Run all" }).click();
      await sleep(4000);
      raEv += `; counter «${await text(page.locator(".nb-toolbar .meta"))}»`;
    } else if (ra.present) await tb().getByRole("button", { name: "Run all" }).click({ force: true, timeout: 3000 }).catch(() => {});
    await rec("6b", "Run all", raSt, raEv, "run-all");
    // Interrupt while a long cell runs (only meaningful with a kernel)
    const it = await info(tb().getByRole("button", { name: "Interrupt kernel" }));
    let itEv = `toolbar Interrupt present=${it.present}, disabled while idle=${it.disabled}, title «${it.title}»`;
    let itSt = "MISSING";
    if (kernelWorks && !probeOnly) {
      const lastCell = await addCell("code", "import time\nprint('sleeping', flush=True)\ntime.sleep(60)");
      await lastCell.getByRole("button", { name: "Run cell" }).first().click();
      const enabled = await wait(async () => !(await tb().getByRole("button", { name: "Interrupt kernel" }).isDisabled()), 8000);
      itEv += `; enabled while running=${enabled}`;
      if (enabled) {
        await tb().getByRole("button", { name: "Interrupt kernel" }).click();
        await sleep(2500);
        const t2 = await text(lastCell);
        itEv += `; after interrupt cell says «${t2.slice(0, 250)}»`;
        itSt = /KeyboardInterrupt|interrupt|cancel/i.test(t2) ? "PASS" : "FAIL";
      } else itSt = "FAIL";
    } else itEv += kernelWorks ? "; not exercised (probe-only)" : "; not exercised: no running kernel";
    await rec("6c", "Interrupt", itSt, itEv, "interrupt");
    const rs = await info(tb().getByRole("button", { name: "Restart kernel" }));
    if (rs.present && !rs.disabled) {
      await tb().getByRole("button", { name: "Restart kernel" }).click();
      await sleep(2500);
    } else if (rs.present) await tb().getByRole("button", { name: "Restart kernel" }).click({ force: true, timeout: 3000 }).catch(() => {});
    await rec("6d", "Restart kernel", rs.present && !rs.disabled ? "PASS" : "MISSING", `present=${rs.present}, disabled=${rs.disabled}, reason «${rs.title}». Kernel card after: «${await text(page.locator(".kernel-card"))}»`, "restart");
    const imgs = await page.locator("main img").count();
    await rec("6e", "Figure (matplotlib) shown under its cell", imgs > 0 ? "PASS" : kernelWorks ? "FAIL" : "BLOCKED-BY-6a", `images in the notebook: ${imgs}`, "figure", true);
  });

  // ---------------------------------------------------------------- 7
  await guard("7", "Output handling", async () => {
    if (!have) return void (await blocked("7", "Keep as artifact / note / reference / Duplicate / Go to line", "4"));
    // an error cell, to get 'Go to line' (copy only: it needs a kernel and a save)
    if (kernelWorks && !probeOnly) {
      const bad = await addCell("code", "1 / 0");
      await bad.getByRole("button", { name: "Run cell" }).first().click();
      await sleep(2500);
    }
    for (const [id, name] of [
      ["7a", /keep as artifact/i],
      ["7b", /make a note from this (figure|table|output)/i],
      ["7c", /make a reference/i],
      ["7d", /go to line/i],
      ["7f", /make a note from this cell/i],
    ]) {
      const i = await info(page.getByRole("button", { name }));
      const asText = await page.getByText(name).count(); // e.g. 'Kept as artifact' is drawn as a label, not a button
      const figs = await page.locator("main img").count();
      await rec(id, `Control «${name.source}»`, i.present ? (i.disabled ? "MISSING" : "PASS") : "MISSING", i.present ? `present, ${i.disabled ? "drawn unavailable" : "live"}: «${i.title}»` : `no such button on screen (images on screen: ${figs}; the same words as plain text: ${asText}; output action groups: ${await page.locator(".out-actions").count()})`);
    }
    const before = await cells().count();
    const dup = page.getByRole("button", { name: "Duplicate cell" }).first();
    const di = await info(dup);
    if (di.present && !di.disabled) {
      await dup.click({ force: true });
      await sleep(500);
    }
    const after = await cells().count();
    await rec("7e", "Duplicate cell", di.present && after === before + 1 ? "PASS" : di.present ? "FAIL" : "MISSING", `cells ${before} -> ${after}`, "outputs-and-duplicate", true);
  });

  // ---------------------------------------------------------------- 8
  await guard("8", "Persistence", async () => {
    if (!have) return void (await blocked("8", "Reload and reopen", "4"));
    if (probeOnly) return void (await rec("8", "Reload and reopen", "BLOCKED-BY-5", "nothing was saved (probe-only), so there is nothing to persist"));
    const save = tb().getByRole("button", { name: "Save" });
    if (!(await save.isDisabled())) await save.click();
    await sleep(900);
    const nowCells = await cells().count();
    const nowText = await text(page.locator("main.main"));
    await connect("#/notebook");
    const reopened = await openFirst(new RegExp(`^\\s*${String(target).replace(/\.ipynb$/, "").replace(/[^\w-]/g, ".")}\\s*$`, "i"));
    await sleep(800);
    const c2 = await cells().count();
    const t2 = await text(page.locator("main.main"));
    const hasOut = /e2e one|hello from cell 1|42/.test(t2);
    const hasText = /e2e journey/.test(t2) || /e2e one/.test(t2);
    await rec("8", "Reload the page and reopen the notebook", reopened && c2 === nowCells && (hasText || pass === "copy") ? "PASS" : "FAIL", `before reload ${nowCells} cells, after ${c2}; typed text visible after reload=${hasText}; outputs visible after reload=${hasOut}; tabs after reload: [${(await page.getByRole("tab").allInnerTexts()).join(" / ").replace(/\s+/g, " ")}]; images=${await page.locator("main img").count()}; text starts «${t2.slice(0, 200)}»`, "after-reload", true);
  });

  // ---------------------------------------------------------------- 9
  await guard("9", "Tabs / multi-notebook", async () => {
    const tabs0 = await page.getByRole("tab").count();
     
    const r2 = await newNotebook(pass === "p1" && reuse ? "untitled-2" : undefined);
    const tabs = await page.getByRole("tab").count();
    const list = await treeItems().allInnerTexts();
    await rec("9a", "Second notebook with + (untitled-2.ipynb) gives two tabs", r2.ok && tabs >= 2 ? "PASS" : r2.p.present && !r2.p.disabled ? "FAIL" : "MISSING", `new in list: [${(r2.fresh ?? []).join(", ")}]; tabs ${tabs0} -> ${tabs}: [${(await page.getByRole("tab").allInnerTexts()).join(" / ").replace(/\s+/g, " ")}]; list [${list.join(", ").replace(/\s+/g, " ")}]`, "tabs", true);
    // Leave without saving?: dirty the active notebook (probe-only still allowed: it is never saved) and close it
    const ed = page.getByRole("textbox", { name: /Python source/ }).first();
    if (await ed.count()) {
      await addCell("code", "# unsaved on purpose");
      const selTab = page.getByRole("tab", { selected: true }).first();
      await (await selTab.getByRole("img", { name: /^Close / }).count() ? selTab.getByRole("img", { name: /^Close / }) : page.getByRole("img", { name: /^Close / })).first().click();
      await sleep(500);
      const modal = page.getByRole("alertdialog").or(page.getByRole("dialog"));
      const shown = await modal.filter({ hasText: /Leave without saving/ }).count();
      await rec("9b", "'Leave without saving?' on closing a notebook with unsaved changes", shown ? "PASS" : "FAIL", shown ? `modal: «${await text(modal)}»` : "closing a dirty notebook showed no confirmation", "leave-unsaved", true);
      if (shown) {
        await modal.getByRole("button", { name: "Keep editing" }).click();
        await sleep(300);
        const stillOpen = await page.getByRole("tab").count();
        await rec("9c", "Keep editing keeps the tab", stillOpen >= 1 ? "PASS" : "FAIL", `tabs after Keep editing: ${stillOpen}`);
      }
    } else await rec("9b", "'Leave without saving?'", "BLOCKED-BY-4", "no editable cell on screen");
  });

  // ---------------------------------------------------------------- end
  const trace = join(OUT, "trace");
  mkdirSync(trace, { recursive: true });
  await ctx.tracing.stop({ path: join(trace, `${label}.zip`) });
  await ctx.close(); // flushes the video
  await browser.close();
  for (const f of readdirSync(videoDir)) if (f.endsWith(".webm")) renameSync(join(videoDir, f), join(videoDir, `${label}-journey.webm`));
  srv.child.kill("SIGINT");
  await sleep(1200);
  const grouped = [...new Set(issues.map((i) => `${i.step}|${i.kind}|${i.text}`))].map((s) => {
    const [step, kind, ...t] = s.split("|");
    return { step, kind, text: t.join("|") };
  });
  writeFileSync(join(OUT, `results-${label}.json`), JSON.stringify({ pass: label, rows, issues: grouped, serverStderr: srv.stderr().slice(-1500) }, null, 2));
  const md = ["| # | qué | resultado | evidencia | captura |", "|---|---|---|---|---|", ...rows.map((r) => `| ${r.id} | ${r.what} | ${r.status} | ${r.evidence.replace(/\|/g, "/")} | ${r.shot} |`), "", "Problemas de consola/red:", ...grouped.map((i) => `- paso ${i.step} ${i.kind}: ${i.text}`)];
  writeFileSync(join(OUT, `table-${label}.md`), md.join("\n"));
  return rows;
}

const passes = which === "both" ? ["p1", "copy"] : [which];
try {
  for (const p of passes) {
    if (p === "copy") seedCopy();
    await runPass(p);
  }
} finally {
  if (passes.includes("copy") && !process.argv.includes("--keep-copy")) {
    rmSync(COPY, { recursive: true, force: true });
    rmSync(COPY_HOME, { recursive: true, force: true });
    console.log("copy deleted:", !existsSync(COPY) && !existsSync(COPY_HOME));
  }
}
console.log("output:", OUT);
