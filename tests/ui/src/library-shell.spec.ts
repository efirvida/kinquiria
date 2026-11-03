import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

test("Literature sidebar uses the canonical collection tree and keeps its functional route", async ({ page, app }) => {
  await openApp(page, app, "#/library/bibliometrics");
  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  const tree = side.getByRole("tree", { name: "Libraries and collections" });
  await expect(tree).toBeVisible();
  // library.html opens on "All libraries in the path"; the single libraries are the rows below it.
  await expect(tree.getByRole("treeitem", { name: /^All libraries in the path/ })).toHaveAttribute("aria-selected", "true");
  await tree.getByRole("treeitem", { name: /^Lab shared/ }).click();
  await expect(page).toHaveURL(/#\/library\/bibliometrics$/);
  await expect(tree.getByRole("treeitem", { name: /^Lab shared/ })).toHaveAttribute("aria-selected", "true");
  // library-bibliometrics.html draws the same heading for every context.
  await expect(page.locator(".dashboard-heading p")).toContainText("All libraries in this project");
  await expect(tree.getByRole("treeitem", { selected: true })).toHaveCount(1);
  await expect(side.getByRole("link", { name: "Manage libraries…" })).toHaveCount(0);
  await expect(side.getByRole("link", { name: "Import a folder of PDFs…" })).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Library views", exact: true }).getByRole("tab")).toHaveCount(4);
});

test("References retains canonical filters and columns without charts or fabricated claims", async ({ page, app }) => {
  await openApp(page, app);
  const toolbar = page.getByRole("toolbar", { name: "Library filters" });
  await expect(toolbar.getByRole("button", { name: "Has attachments", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Searchable: abstract only", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Has claims", exact: true })).toHaveAttribute("aria-disabled", "true");
  const grid = page.getByRole("grid", { name: "References in All libraries in the path" });
  // The Attachments header is a paperclip icon named by aria-label, so it has no text of its own.
  await expect(grid.getByRole("columnheader")).toHaveText(["Title", "Library", "First author", "Year", "Venue", "Cited by", "", "Searchable", "Claims"]);
  await expect(grid.getByRole("columnheader", { name: "Attachments", exact: true })).toHaveAttribute("title", "Attachments");
  await expect(page.locator(".analysis-block, .strip, .viz")).toHaveCount(0);
  await toolbar.getByRole("searchbox").fill("mesh");
  await expect(grid.getByRole("row")).toHaveCount(5); // header + 4 of the 18 references in the path
  await toolbar.getByRole("searchbox").fill("");
  await expect(grid.getByRole("row")).toHaveCount(19);
});

test("Literature dock retains Agent Reference Review Claim and honest unavailable panels", async ({ page, app }) => {
  await openApp(page, app);
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("tab")).toHaveText(["Agent", "Reference", "Review", "Claim"]);
  await dock.getByRole("tab", { name: "Review", exact: true }).click();
  await expect(dock.getByRole("tabpanel")).toContainText("not yet available");
  await dock.getByRole("tab", { name: "Reference", exact: true }).click();
  await expect(dock.getByRole("tabpanel")).toContainText("Select a reference");
});

test("Library manager retains file-manager action without inventing a backend operation", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  const table = page.getByRole("table", { name: "Registered libraries", exact: true });
  const reveal = table.getByRole("button", { name: "Show Thesis in the file manager", exact: true });
  await expect(reveal).toBeVisible();
  await expect(reveal).toHaveAttribute("aria-disabled", "true");
  await expect(reveal).toHaveAttribute("title", /not yet available/);
});

test("Libraries tab has no references table; the registered libraries table remains", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  await expect(page.getByRole("table", { name: "Registered libraries", exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "References from all libraries in the path" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "References in all libraries in the path" })).toHaveCount(0);
});

test("Libraries manager and Import show the same side panel as every Library view", async ({ page, app }) => {
  for (const route of ["manage", "import"] as const) {
    await openApp(page, app, `#/library/${route}`);
    const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
    const tree = side.getByRole("tree", { name: "Libraries and collections", exact: true });
    await expect(tree.getByRole("treeitem", { name: /^All libraries in the path/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^Thesis/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^Lab shared/ })).toBeVisible();
    await expect(side.getByText(/unavailable in this mockup|in path order|readable/)).toHaveCount(0);
    await expect(side.getByRole("button", { name: "Manage libraries…" })).toHaveCount(0);
    await expect(side.getByRole("navigation", { name: "Vocabulary" })).toBeVisible();
    await expect(side.getByRole("navigation", { name: "Discover" })).toBeVisible();
    await expect(side.getByRole("list", { name: "Saved searches" })).toBeAttached();
  }
});

test("Folder import is opened from the side panel's add menu", async ({ page, app }) => {
  await openApp(page, app, "#/library/import");
  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  const addButton = side.getByRole("button", { name: "Add to the library", exact: true });
  await expect(addButton).toHaveAttribute("aria-expanded", "false");
  await addButton.click();
  await expect(addButton).toHaveAttribute("aria-expanded", "true");
  const menu = side.getByRole("menu", { name: "Add to the library", exact: true });
  await expect(menu.getByRole("menuitem")).toHaveText(["Add a reference…", "Import a .bib file…", "Import a folder of PDFs…"]);
  await expect(menu.getByRole("menuitem", { name: "Add a reference…" })).toHaveAttribute("aria-disabled", "true");
  await expect(menu.getByRole("menuitem", { name: "Import a .bib file…" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(menu.getByRole("menuitem", { name: "Import a folder of PDFs…" })).toHaveAttribute("href", "#/library/import");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  const chooser = page.getByRole("button", { name: "Choose folder…", exact: true });
  await expect(chooser).toBeVisible();
  await expect(chooser).toHaveAttribute("aria-disabled", "true");
  await expect(chooser).toHaveAttribute("title", /not yet available/);
  await expect(page.locator("#dest").locator("xpath=following-sibling::span")).toHaveText("first writable library in the path");
  await expect(page.getByText(/^Read-only libraries are not offered:/)).toBeVisible();
});
