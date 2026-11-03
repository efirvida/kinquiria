import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { seedKeywordMapParity, seedPanelCounts } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";
import { startServer } from "./server.ts";

const side = (page: Page) => page.getByRole("complementary", { name: "Library side panel", exact: true });

test("Import a .bib file… is a live item of the side panel's add menu", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  await side.getByRole("button", { name: "Add to the library", exact: true }).click();
  const item = side.getByRole("menuitem", { name: "Import a .bib file…", exact: true });
  await expect(item).toBeEnabled();
  await expect(item).not.toHaveAttribute("aria-disabled", "true");
});

test("the add menu has the mockup's three items, and only the folder import is a link", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  const panel = side(page);
  const add = panel.getByRole("button", { name: "Add to the library", exact: true });
  await expect(add).toHaveAttribute("aria-haspopup", "menu");
  await expect(add).toHaveAttribute("aria-expanded", "false");
  await add.click();
  await expect(add).toHaveAttribute("aria-expanded", "true");
  const menu = panel.getByRole("menu", { name: "Add to the library", exact: true });
  await expect(menu.getByRole("menuitem")).toHaveText(["Add a reference…", "Import a .bib file…", "Import a folder of PDFs…"]);
  await expect(menu.getByRole("menuitem", { name: "Add a reference…", exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(menu.getByRole("menuitem", { name: "Import a folder of PDFs…", exact: true })).toHaveAttribute("href", "#/library/import");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
});

test("the Vocabulary section lists the mockup's four rows, and Vocabulary map is a live route", async ({ page, app }) => {
  await seedKeywordMapParity(app, { select: false });
  await seedPanelCounts(app);
  await openApp(page, app, "#/library/keywords");
  const vocabulary = side(page).getByRole("navigation", { name: "Vocabulary", exact: true });
  await expect(vocabulary.getByRole("link")).toHaveText([/^Keywords/, /^Review queue/, /^Taxonomy/, /^Vocabulary map$/]);
  const map = vocabulary.getByRole("link", { name: "Vocabulary map", exact: true });
  await expect(map).toHaveAttribute("href", "#/library/vocabulary-map");
  await expect(map).not.toHaveAttribute("aria-disabled", "true");
  await expect(map.locator(".badge-count, .chip")).toHaveCount(0);
  await map.click();
  await expect(page).toHaveURL(/#\/library\/vocabulary-map$/);
  await expect(page.getByRole("figure", { name: /^Vocabulary map:/ })).toBeVisible();
  await expect(side(page).getByRole("link", { name: "Vocabulary map", exact: true })).toHaveAttribute("aria-current", "page");
});

test("Taxonomy shows the theme count, never the version, and Keywords shows its count", async ({ page, app }) => {
  await seedPanelCounts(app);
  await openApp(page, app, "#/library/keywords");
  const vocabulary = side(page).getByRole("navigation", { name: "Vocabulary", exact: true });
  const taxonomy = vocabulary.getByRole("link", { name: /^Taxonomy/ });
  const count = taxonomy.locator(".badge-count");
  await expect(count).toHaveText(/^\d+$/);
  await expect(count).toHaveAttribute("title", /^\d+ themes?$/);
  await expect(taxonomy).not.toContainText(/\bv\d+\b/);
  await expect(vocabulary.getByRole("link", { name: /^Keywords/ }).locator(".badge-count")).toHaveAttribute("title", /^\d+ keywords?$/);
});

test("a library row opens References with that library, from another Library page", async ({ page, app }) => {
  await openApp(page, app, "#/library/keywords");
  const tree = side(page).getByRole("tree", { name: "Libraries and collections", exact: true });
  const row = tree.getByRole("treeitem", { level: 1 }).nth(1);
  const name = (await row.locator(".label").textContent())?.trim();
  await row.click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(page.getByRole("grid", { name: `References in ${name}`, exact: true })).toBeVisible();
  await expect(side(page).getByRole("tree", { name: "Libraries and collections", exact: true }).getByRole("treeitem", { name: new RegExp(name ?? "") })).toHaveAttribute("aria-selected", "true");
});

test("light and dark screenshots of the app's side panel and the mockup's, at 1440x900", async ({ page, app }, info) => {
  const theme = info.project.name;
  const out = join(root, "tests/ui/test-results/library-sidepanel");
  mkdirSync(out, { recursive: true });
  await seedKeywordMapParity(app, { select: false });
  await seedPanelCounts(app);
  const server = await startServer();
  try {
    await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
    await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
    await openApp(page, app, "#/library");
    await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
    await side(page).screenshot({ path: join(out, `app-${theme}.png`) });
    await page.goto(`${server.origin}/mockups/library.html?theme=${theme}`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.locator("aside.sidepanel").screenshot({ path: join(out, `mockup-${theme}.png`) });
  } finally {
    await server.close();
  }
});
