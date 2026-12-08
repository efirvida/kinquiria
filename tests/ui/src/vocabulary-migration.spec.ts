import { layoutPath } from "@kinquiria/workbench-server";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { guardNetwork } from "./network.ts";
import { openApp, test, watch } from "./library-app.ts";
import { seedLegacyVocabulary } from "./vocabulary-migration-seed.ts";
import { startServer } from "./server.ts";

/** The plan's shape the spec reads; the server's own report is the expected value, never a copy in the test. */
interface Plan {
  libraries: { library: string; concepts: number; proposals: number; assertions: number; taxonomy: boolean }[];
  conflicts: unknown[];
  skipped: unknown[];
}

const dialogName = "Move the project vocabulary into its libraries";

test("the Keywords screen shows the vocabulary migration, and the normal list returns once the old files are archived", async ({ page, app, browser }, info) => {
  const seen = await watch(page, app.origin);
  await seedLegacyVocabulary(app);
  const plan = (await app.call("vocabulary.migration.plan", {})) as Plan;
  const thesis = plan.libraries.find((row) => row.library === "thesis");
  const stayed = plan.conflicts.length + plan.skipped.length;
  // The journey below needs a real leftover, a real library to move into, and a read-only library in the path.
  expect(thesis?.concepts).toBe(1);
  expect(stayed).toBeGreaterThan(0);

  await page.addInitScript((theme) => localStorage.setItem("gs-theme", theme), info.project.name);
  await openApp(page, app, "#/library/keywords");

  // (a) The banner and the empty note replace the keyword toolbar and list.
  await expect(page.getByRole("heading", { name: "This project has its own vocabulary from before" })).toBeVisible();
  await expect(page.locator("#vm-empty")).toContainText("are not shown until they have moved into their libraries");
  await expect(page.getByRole("toolbar", { name: "Keyword filters" })).toHaveCount(0);
  await expect(page.getByRole("table", { name: /^Keywords in / })).toHaveCount(0);
  // The map is its own side-panel route (owner decision L78: the Keywords|Map tab strip is gone), so this state
  // draws no tab strip, exactly like keywords.html.
  await expect(page.getByRole("tablist", { name: "Keyword views" })).toHaveCount(0);
  // The Keywords row of the side panel carries no number while no keyword list is on screen.
  await expect(page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Keywords/ }).locator(".badge-count")).toHaveCount(0);

  // (b) The dock shows the Move panel only, not the keyword tabs.
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock.getByRole("heading", { name: "What moving does" })).toBeVisible();
  await expect(dock.getByRole("tab")).toHaveCount(1);
  await expect(dock.getByRole("tab", { name: "Move", exact: true })).toHaveAttribute("aria-selected", "true");

  // The app's state, before the person opens the dialog, next to the mockup's.
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath("app-migration.png") });
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: info.project.name === "dark" ? "dark" : "light" });
  await guardNetwork(context, server.origin, []);
  const mockup = await context.newPage();
  try {
    await mockup.goto(`${server.origin}/mockups/vocabulary-migration.html?theme=${info.project.name}`);
    await mockup.evaluate(() => document.fonts.ready);
    await mockup.screenshot({ path: info.outputPath("mockup-migration.png") });
    await mockup.locator("#vm-open").click();
    await mockup.evaluate(() => document.fonts.ready);
    await mockup.screenshot({ path: info.outputPath("mockup-migration-dialog.png") });
  } finally {
    await context.close();
    await server.close();
  }

  // (c) "Review the move…" opens the dialog on step 1; the By library table lists the library with real counts.
  await page.getByRole("button", { name: "Review the move…" }).click();
  const dialog = page.getByRole("dialog", { name: dialogName });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath("app-migration-dialog.png") });
  await expect(dialog.getByRole("list", { name: "Steps" }).locator('li[aria-current="step"]')).toHaveText(/Plan/);
  const table = dialog.getByRole("table", { name: "What moves into each library" });
  const row = table.getByRole("row").filter({ hasText: "thesis" });
  await expect(row.getByRole("cell").nth(1)).toHaveText(String(thesis?.concepts));
  await expect(row.getByRole("cell").nth(2)).toHaveText(String(thesis?.proposals));
  await expect(row.getByRole("cell").nth(3)).toHaveText(String(thesis?.assertions));
  await expect(row.getByRole("cell").nth(4)).toHaveText(thesis?.taxonomy ? "Tree" : "—");
  // The read-only library is in the path, so it has a row, and takes nothing.
  await expect(table.getByRole("row").filter({ hasText: "Read-only" })).toHaveCount(1);
  // Whatever stays in the project is listed under "Stay in the project", one item per record.
  const staySection = dialog.locator("h3", { hasText: "Stay in the project" });
  await expect(staySection.locator("xpath=following-sibling::ul[1]/li")).toHaveCount(stayed);

  // (d) "Move now" reaches step 2 and shows what moved.
  await dialog.getByRole("button", { name: "Move now", exact: true }).click();
  const moved = dialog.getByRole("list", { name: "What moved" });
  await expect(moved).toBeVisible();
  await expect(moved).toContainText("thesis");
  await expect(moved).toContainText(`${thesis?.concepts} preferred terms`);
  await expect(moved).toContainText("Stayed in the project");
  await expect(page.locator("#vm-banner h2")).toHaveText("Moved into 1 library");

  // (e) Archive stays disabled until the leftovers checkbox is ticked.
  await dialog.getByRole("button", { name: "Archive the old files…" }).click();
  const archive = dialog.getByRole("button", { name: "Archive", exact: true });
  await expect(archive).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await expect(archive).toBeEnabled();

  // (f) Archiving: the banner says the files were archived, the files are gone from the project, and the list returns.
  await archive.click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#vm-banner h2")).toHaveText("Old files archived");
  await expect(page.locator("#vm-banner-text")).toContainText("vocabulary-migrated-");
  await expect(page.locator("#vm-banner-text")).toContainText("Nothing was deleted.");
  expect(existsSync(layoutPath(app.fixture.projectDir, "vocabulary", "concepts.jsonl"))).toBe(false);
  await expect(page.getByRole("toolbar", { name: "Keyword filters" })).toBeVisible();
  await expect(page.getByRole("table", { name: /^Keywords in / })).toBeVisible();
  await expect(dock.getByRole("tab", { name: "Keyword", exact: true })).toBeVisible();
  // The list is back, so its count is too.
  await expect(page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Keywords/ }).locator(".badge-count")).toBeVisible();

  // (g) No console errors, no failed requests to the app, and nothing outside its origin.
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});

test("while the migration plan is pending, the Keywords list is never drawn and the side panel shows no count", async ({ page, app }, info) => {
  await seedLegacyVocabulary(app);
  // From the first paint on, record whether a Keywords table or its toolbar was ever attached to the page.
  await page.addInitScript(() => {
    const state = { drawn: false };
    (window as unknown as { __keywords: typeof state }).__keywords = state;
    new MutationObserver(() => {
      if (document.querySelector('table[aria-label^="Keywords in "], [role="toolbar"][aria-label="Keyword filters"]')) state.drawn = true;
    }).observe(document, { childList: true, subtree: true });
  });
  const drawn = () => page.evaluate(() => (window as unknown as { __keywords: { drawn: boolean } }).__keywords.drawn);
  await page.addInitScript((theme) => localStorage.setItem("gs-theme", theme), info.project.name);
  // Hold every answer to vocabulary.migration.plan, so the screen is observed while the plan is pending.
  let release = (): void => undefined;
  const answer = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "vocabulary.migration.plan") return route.continue();
    asked++;
    await answer;
    await route.continue();
  });
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/keywords");
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(page.getByRole("status").filter({ hasText: /^Loading keywords…$/ })).toBeVisible();
  await expect(page.getByRole("table", { name: /^Keywords in / })).toHaveCount(0);
  await expect(page.getByRole("toolbar", { name: "Keyword filters" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Keywords/ }).locator(".badge-count")).toHaveCount(0);
  expect(await drawn()).toBe(false);
  // The plan answers: the migration state replaces the wait, and the list is still never drawn.
  release();
  await expect(page.getByRole("heading", { name: "This project has its own vocabulary from before" })).toBeVisible();
  await expect(page.getByRole("table", { name: /^Keywords in / })).toHaveCount(0);
  expect(await drawn()).toBe(false);
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});
