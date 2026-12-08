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
import { captureWindow, chooseNativeFolder, gatePreparation, launchStartup, releasePreparation, startupPage } from "./startup-electron.ts";

export const STARTUP_PARITY_STATES = ["selector", "welcome", "form", "loading", "failed", "start", "migrate", "migrating", "migrate-failed", "migrate-blocked"] as const;

// These are additional mapped states, not a weaker startup-specific comparator.
test("parity startup welcome selector form loading and start in real Electron", async ({ browser }, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-startup-parity-"));
  const server = await startServer();
  const app = await launchStartup(dir, join(dir, "global", "libraries.json"));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const output = join(root, "tests/ui/test-results/startup-visual");
  const differences: { state: string; differences: ReturnType<typeof compare>; honestUnavailable: HonestUnavailable[] }[] = [];
  try {
    await mkdir(output, { recursive: true });
    const page = await startupPage(app, info.project.name);
    const mockup = await context.newPage();
    const selected = await mockup.goto(`${server.origin}/mockups/startup.html`);
    expect(selected?.status(), "startup mockup must be served").toBe(200);
    await mockup.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
      // Only simulation controls are excluded. Product markup is left untouched.
      document.querySelectorAll(".prototype").forEach((el) => el.remove());
    }, info.project.name);
    const take = async (state: (typeof STARTUP_PARITY_STATES)[number]) => {
      await page.evaluate(() => document.fonts.ready);
      await mockup.evaluate(() => document.fonts.ready);
      await captureWindow(app, join(output, `${state}-app-${info.project.name}.png`));
      await mockup.screenshot({ path: join(output, `${state}-mockup-${info.project.name}.png`) });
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
    // Launch shows Welcome with no dialog and opens nothing (ADR-0037).
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // String evaluation intentionally executes in the mockup's own global scope; these are
    // source-defined prototype functions, not Node/test callback closures.
    expect(await mockup.evaluate("typeof show"), "mockup bootstrap").toBe("function");
    await mockup.goto(`${server.origin}/mockups/welcome.html?theme=${info.project.name}`);
    await take("welcome");
    await page.getByRole("link", { name: "New project…", exact: true }).click();
    await mockup.goto(`${server.origin}/mockups/startup.html`);
    await mockup.evaluate((theme) => { document.documentElement.dataset.theme = theme; document.querySelectorAll('.prototype').forEach((el) => el.remove()); }, info.project.name);
    await mockup.evaluate("show('new');");
    await take("form");
    await page.getByRole("textbox", { name: "Project name", exact: true }).fill("Untitled study");
    await chooseNativeFolder(app, dir);
    await page.getByRole("button", { name: "Choose folder…", exact: true }).click();
    await gatePreparation(app, dir);
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("progressbar", { name: /^Opening / })).toBeVisible();
    await mockup.evaluate("load(['Untitled study','/research/untitled-study']);");
    await take("loading");
    // A project that could not be opened: startup-failed.html, an agent draft of the owner's loading card.
    await releasePreparation(app, "The project descriptor needs schema: kinquiria.project/1.");
    await expect(page.getByRole("alert").filter({ hasText: "Could not open this project" })).toBeVisible();
    await mockup.goto(`${server.origin}/mockups/startup-failed.html#failed`);
    await mockup.evaluate((theme) => { document.documentElement.dataset.theme = theme; document.querySelectorAll('.prototype').forEach((el) => el.remove()); }, info.project.name);
    await take("failed");
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByRole("progressbar", { name: /^Opening / })).toBeVisible();
    await releasePreparation(app);
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    await mockup.goto(`${server.origin}/mockups/start.html?theme=${info.project.name}`);
    await take("start");
    // The project list is the dialog of switching: it opens over a running workspace.
    await page.getByTitle("Switch project", { exact: true }).click();
    await expect(page.getByRole("heading", { name: "Choose a project", exact: true })).toBeVisible();
    await mockup.goto(`${server.origin}/mockups/startup.html#selector`);
    await mockup.evaluate((theme) => { document.documentElement.dataset.theme = theme; document.querySelectorAll('.prototype').forEach((el) => el.remove()); }, info.project.name);
    await take("selector");
    // An earlier project (ADR-0067 d.8): startup-migrate.html, an agent draft of the confirmation and its cards.
    const earlier = async (name: string) => legacyTwin(join(dir, `earlier-${name}`), () => new Date("2026-12-08T12:00:00Z"), "Untitled study");
    const migrateMockup = async (call: string) => {
      if (!mockup.url().includes("startup-migrate.html")) await mockup.goto(`${server.origin}/mockups/startup-migrate.html`);
      await mockup.evaluate((theme) => { document.documentElement.dataset.theme = theme; document.querySelectorAll(".prototype").forEach((el) => el.remove()); }, info.project.name);
      await mockup.evaluate(call);
    };
    const switchTo = async (folder: string) => {
      await chooseNativeFolder(app, folder);
      await page.getByRole("dialog").getByRole("button", { name: "Open project…", exact: true }).click();
    };
    const migrateButton = page.getByRole("dialog", { name: "Migrate this project" }).getByRole("button", { name: "Migrate project", exact: true });
    // It cannot start: a name it would write exists.
    const blocked = await earlier("blocked");
    await mkdir(join(blocked, ".kinquiria", "notes"), { recursive: true });
    await writeFile(join(blocked, ".kinquiria", "notes", "theirs.md"), "already here\n");
    await switchTo(blocked);
    await expect(page.getByRole("alert").filter({ hasText: "This project cannot be migrated" })).toBeVisible();
    await migrateMockup("blocked()");
    await take("migrate-blocked");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    // It cannot finish: the folder cannot be written to.
    const failing = await earlier("failing");
    await page.getByTitle("Switch project", { exact: true }).click();
    await switchTo(failing);
    await expect(migrateButton).toBeVisible();
    await chmod(failing, 0o555);
    try {
      await migrateButton.click();
      await expect(page.getByRole("alert").filter({ hasText: "Could not migrate this project" })).toBeVisible();
      await migrateMockup("failed()");
      await take("migrate-failed");
    } finally {
      await chmod(failing, 0o755);
    }
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    // The confirmation, then the migration running (the open that follows is held, as in the loading state).
    const ok = await earlier("ok");
    await page.getByTitle("Switch project", { exact: true }).click();
    await switchTo(ok);
    await expect(migrateButton).toBeVisible();
    await migrateMockup("confirmView(false)");
    await take("migrate");
    await migrateButton.click();
    await expect(page.getByRole("progressbar", { name: /^Migrating / })).toBeVisible();
    await migrateMockup("migrating()");
    await take("migrating");
    await releasePreparation(app);
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
  } finally {
    await writeFile(join(output, `parity-${info.project.name}.json`), JSON.stringify(differences, null, 2));
    await context.close();
    await app.close();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
