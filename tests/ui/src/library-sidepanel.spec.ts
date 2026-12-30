import { expect, type Page } from "@playwright/test";
import { seedKeywordMapParity, seedPanelCounts } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";

const side = (page: Page) => page.getByRole("complementary", { name: "Library side panel", exact: true });

test("the panel has its sections in one order on every Library page, and each says what waits in it", async ({ page, app }) => {
  await seedPanelCounts(app);
  for (const route of ["", "/bibliometrics", "/manage", "/import", "/imports", "/keywords"]) {
    await openApp(page, app, `#/library${route}`);
    await expect(side(page).locator(".panel-section:not([hidden]) > .section-label"), route).toHaveText([/^Libraries/, /^Vocabulary/, /^Imports/, /^Discover/, /^Saved searches/]);
    const tree = side(page).getByRole("tree", { name: "Libraries and collections", exact: true });
    for (const name of [/^All libraries/, /^Thesis/, /^Lab shared/]) await expect(tree.getByRole("treeitem", { name })).toBeVisible();
  }
});

test("the add menu brings a reference, a .bib file or a folder", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  const add = side(page).getByRole("button", { name: "Add to the library", exact: true });
  await expect(add).toHaveAttribute("aria-haspopup", "menu");
  await add.click();
  await expect(add).toHaveAttribute("aria-expanded", "true");
  const menu = page.getByRole("menu", { name: "Add to the library", exact: true });
  await expect(menu.getByRole("menuitem")).toHaveText(["Add a reference…", "Import references (.bib, .ris)…", "Import from Zotero…", "Import from EndNote…", "Import a folder of PDFs…", "Systematic review…", "Manage libraries…"]);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await add.click();
  await menu.getByRole("menuitem", { name: "Import a folder of PDFs…" }).click();
  await expect(page).toHaveURL(/#\/library\/import$/);
});

test("the Vocabulary section lists the rows of the mockup, and Vocabulary map is a live route", async ({ page, app }) => {
  await seedKeywordMapParity(app, { select: false });
  await seedPanelCounts(app);
  await openApp(page, app, "#/library/keywords");
  const vocabulary = side(page).getByRole("navigation", { name: "Vocabulary", exact: true });
  await expect(vocabulary.getByRole("link")).toHaveText([/^Keywords/, /^Suggested keywords/, /^Vocabulary map$/]);
  const map = vocabulary.getByRole("link", { name: "Vocabulary map", exact: true });
  await expect(map).toHaveAttribute("href", "#/library/vocabulary-map");
  await expect(map).not.toHaveAttribute("aria-disabled", "true");
  await expect(map.locator(".badge-count, .chip")).toHaveCount(0);
  await map.click();
  await expect(page).toHaveURL(/#\/library\/vocabulary-map$/);
  await expect(page.getByRole("figure", { name: /^Vocabulary map:/ })).toBeVisible();
  await expect(side(page).getByRole("link", { name: "Vocabulary map", exact: true })).toHaveAttribute("aria-current", "page");
});

test("Themes shows the theme count, never the version, and Keywords shows its count", async ({ page, app }) => {
  await seedPanelCounts(app);
  await openApp(page, app, "#/library/keywords");
  const vocabulary = side(page).getByRole("navigation", { name: "Vocabulary", exact: true });
  const taxonomy = page.getByRole("navigation", { name: "To read, and themes" }).getByRole("link", { name: /^Themes/ });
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
