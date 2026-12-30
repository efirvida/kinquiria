import { readFileSync } from "node:fs";
import { chmod } from "node:fs/promises";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { root } from "./fixtures.ts";
import { legacyTwin } from "./legacy-twin.ts";
import { applyAllowlist, compare, inventory, validateAllowlist, type HonestUnavailable } from "./parity-lib.ts";
import { startServer } from "./server.ts";
import { captureWindow, chooseNativeFolder, connectModels, gatePreparation, launchStartup, linkIsolation, preparationHeld, releasePreparation, startupPage } from "./startup-electron.ts";

export const STARTUP_PARITY_STATES = ["guide-agent", "guide-pdf", "guide-notebooks", "guide-optional", "selector", "welcome", "form", "begin", "begin-empty", "loading", "failed", "start", "start-asks", "migrate", "migrating", "migrate-failed", "migrate-blocked"] as const;

// These are additional mapped states, not a weaker startup-specific comparator.
test("parity startup welcome selector form loading and start in real Electron @real", async ({ browser }, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-startup-parity-"));
  const theme = info.project.name;
  const server = await startServer();
  // The computer of the mockup's first run: nothing is installed but what isolates the agent's commands.
  const bin = join(dir, "bin");
  await mkdir(bin);
  await linkIsolation(bin);
  let app = await launchStartup(dir, join(dir, "global", "libraries.json"), undefined, { PATH: bin }, true);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const output = join(root, "tests/ui/test-results/startup-visual");
  const differences: { state: string; differences: ReturnType<typeof compare>; honestUnavailable: HonestUnavailable[] }[] = [];
  try {
    await mkdir(output, { recursive: true });
    let page = await startupPage(app, theme);
    const mockup = await context.newPage();
    const take = async (state: (typeof STARTUP_PARITY_STATES)[number], address: string) => {
      await mockup.goto("about:blank");
      const [file, hash = ""] = address.split("#");
      expect((await mockup.goto(`${server.origin}/mockups/${file}${file?.includes("?") ? "&" : "?"}theme=${theme}#${hash}`))?.status(), "the mockup must be served").toBe(200);
      // The sample project of the loading card has another name than the others.
      await mockup.evaluate(() => { const name = document.getElementById("load-name"); if (name) name.textContent = "Untitled study"; });
      await page.evaluate(() => document.fonts.ready);
      await mockup.evaluate(() => document.fonts.ready);
      await captureWindow(app, join(output, `${state}-app-${theme}.png`));
      await mockup.screenshot({ path: join(output, `${state}-mockup-${theme}.png`) });
      const expected = await inventory(mockup, "Untitled study");
      const actual = await inventory(page, "Untitled study", expected.symbols);
      const unavailable: HonestUnavailable[] = [];
      const allowlist = validateAllowlist(JSON.parse(readFileSync(join(root, "tests/ui/parity-allowlist.json"), "utf8")));
      const checked = applyAllowlist(state, compare(expected.items, actual.items, unavailable), allowlist);
      const delta = checked.remaining;
      expect.soft(checked.stale, `${state} stale allowances`).toEqual([]);
      differences.push({ state, differences: delta, honestUnavailable: unavailable });
      expect.soft(delta, `${state} structural parity`).toEqual([]);
    };
    // The first start opens the assistant, once (ADR-0090).
    const guide = page.getByRole("dialog", { name: "Set up this computer", exact: true });
    await expect(guide).toBeVisible();
    await take("guide-agent", "welcome.html#first&setup");
    for (const [name, step] of [["guide-pdf", "PDF of your manuscripts"], ["guide-notebooks", "Notebooks and scripts"], ["guide-optional", "Optional"]] as const) {
      await guide.getByRole("button", { name: step, exact: true }).click();
      await take(name, `welcome.html#first&setup-${name.slice(6)}`);
    }
    await guide.getByRole("button", { name: "Done", exact: true }).click();
    // Launch shows Welcome with no other dialog and opens nothing (ADR-0037).
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("#missing")).toBeVisible();
    await take("welcome", "welcome.html#first");
    await page.getByRole("button", { name: "New project…", exact: true }).click();
    await take("form", "welcome.html#first&new");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Untitled study");
    await chooseNativeFolder(app, dir);
    await page.getByRole("button", { name: "Change…", exact: true }).click();
    await gatePreparation(app, dir);
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("progressbar", { name: /^Opening / })).toBeVisible();
    await preparationHeld(app);
    await take("loading", "welcome.html#first&loading");
    await releasePreparation(app, "The disk is full.");
    await expect(page.getByRole("alert").filter({ hasText: "This project could not be opened" })).toBeVisible();
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(page.getByRole("progressbar", { name: /^Opening / })).toBeVisible();
    await releasePreparation(app);
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    await take("start", "start.html?model=none");
    const switcher = page.getByRole("dialog", { name: "Switch project" });
    const switchTo = async (folder: string) => {
      if ((await switcher.count()) === 0) await page.getByTitle("Switch project", { exact: true }).click();
      await chooseNativeFolder(app, folder);
      await switcher.getByRole("button", { name: "Open project…", exact: true }).click();
    };
    // A folder that has work and is not a project yet, and an empty one (ADR-0113).
    const work = join(dir, "work", "thesis");
    await mkdir(join(work, "pdf"), { recursive: true });
    await writeFile(join(work, "thesis.tex"), "\\documentclass{book}\\begin{document}\\bibliography{references}\\end{document}\n");
    await writeFile(join(work, "references.bib"), Array.from({ length: 282 }, (_, n) => `@book{b${n},\n  title = {Book ${n}}\n}\n`).join(""));
    for (let n = 0; n < 209; n++) await writeFile(join(work, "pdf", `${n}.pdf`), "");
    const begin = page.getByRole("dialog", { name: "Start a project in this folder?" });
    await switchTo(work);
    await expect(begin.getByText("209")).toBeVisible();
    await take("begin", "welcome.html#begin");
    await begin.getByRole("button", { name: "Cancel", exact: true }).click();
    await mkdir(join(dir, "empty", "thesis"), { recursive: true });
    await switchTo(join(dir, "empty", "thesis"));
    await expect(begin).toBeVisible();
    await take("begin-empty", "welcome.html#begin-empty");
    await begin.getByRole("button", { name: "Cancel", exact: true }).click();
    // An error in the description of a project, with the way to open that file.
    const broken = join(dir, "Untitled study broken", "Untitled study");
    await mkdir(join(broken, ".kinquiria"), { recursive: true });
    await writeFile(join(broken, ".kinquiria", "project.yaml"), "version: 999\n");
    await switchTo(broken);
    await expect(page.getByRole("button", { name: "Open the file" })).toBeVisible();
    await take("failed", "welcome.html#failed");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    // An earlier project (ADR-0067 d.8).
    const earlier = async (name: string) => legacyTwin(join(dir, `earlier-${name}`), () => new Date("2026-12-08T12:00:00Z"), "Untitled study");
    const update = page.getByRole("dialog", { name: "Update this project" }).getByRole("button", { name: "Update project", exact: true });
    // It cannot start: a name it would write exists.
    const blocked = await earlier("blocked");
    await mkdir(join(blocked, ".kinquiria", "notes"), { recursive: true });
    await writeFile(join(blocked, ".kinquiria", "notes", "theirs.md"), "already here\n");
    await switchTo(blocked);
    await expect(page.getByRole("alert").filter({ hasText: "This project cannot be updated" })).toBeVisible();
    await take("migrate-blocked", "welcome.html#migrate-blocked");
    await page.locator(".load-view").getByRole("button", { name: "Close", exact: true }).click();
    // It cannot finish: the folder cannot be written to.
    const failing = await earlier("failing");
    await switchTo(failing);
    await expect(update).toBeVisible();
    await chmod(failing, 0o555);
    try {
      await update.click();
      await expect(page.getByRole("alert").filter({ hasText: "The project could not be updated" })).toBeVisible();
      await take("migrate-failed", "welcome.html#migrate-failed");
    } finally {
      await chmod(failing, 0o755);
    }
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    // The question, then the update running (the open that follows is held, as in the loading state).
    await switchTo(await earlier("ok"));
    await expect(update).toBeVisible();
    await take("migrate", "welcome.html#migrate");
    await update.click();
    await expect(page.getByRole("progressbar", { name: /^Updating / })).toBeVisible();
    await take("migrating", "welcome.html#migrating");
    await releasePreparation(app);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Now there is another project to switch to.
    await page.getByTitle("Switch project", { exact: true }).click();
    await expect(switcher).toBeVisible();
    await take("selector", "welcome.html#selector");
    // Start with a provider connected: the box to ask, and the examples.
    await app.close();
    await connectModels(join(dir, "global"));
    const script = join(dir, "agent.json");
    await writeFile(script, JSON.stringify({ version: 1, steps: [] }));
    app = await launchStartup(dir, join(dir, "global", "libraries.json"), script, { PATH: bin });
    page = await startupPage(app, theme);
    await page.getByRole("button", { name: /^Untitled study/ }).last().click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Model", exact: true }).selectOption({ label: "Sonnet 5.5" });
    await page.getByRole("combobox", { name: "Thinking level" }).selectOption({ label: "Thinking: medium" });
    await take("start-asks", "start.html");
  } finally {
    await writeFile(join(output, `parity-${theme}.json`), JSON.stringify(differences, null, 2));
    await context.close();
    await app.close();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
