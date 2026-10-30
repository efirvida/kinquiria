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
  await expect(page.getByRole("tablist", { name: "Library views", exact: true }).getByRole("tab")).toHaveCount(5);
});

test("References retains canonical filters and columns without charts or fabricated claims", async ({ page, app }) => {
  await openApp(page, app);
  const toolbar = page.getByRole("toolbar", { name: "Library filters" });
  await expect(toolbar.getByRole("button", { name: "Has PDF", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Searchable: abstract only", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Has claims", exact: true })).toHaveAttribute("aria-disabled", "true");
  const grid = page.getByRole("grid", { name: "References in All libraries in the path" });
  await expect(grid.getByRole("columnheader")).toHaveText(["Title", "Library", "First author", "Year", "Venue", "Cited by", "PDF", "Searchable", "Claims"]);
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
  await expect(dock.getByRole("region", { name: "Selected reference" })).toContainText("Select a reference");
});

test("Library manager retains file-manager action without inventing a backend operation", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  const table = page.getByRole("table", { name: "Registered libraries", exact: true });
  const reveal = table.getByRole("button", { name: "Show Thesis in the file manager", exact: true });
  await expect(reveal).toBeVisible();
  await expect(reveal).toHaveAttribute("aria-disabled", "true");
  await expect(reveal).toHaveAttribute("title", /not yet available/);
});

test("Library manager previews four references from the project path", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  const table = page.getByRole("table", { name: "References from all libraries in the path", exact: true });
  await expect(table.getByRole("columnheader")).toHaveText(["Title", "Library", "Year", "Searchable"]);
  await expect(table.getByRole("row")).toHaveCount(5);
  await expect(table.getByRole("row").nth(1)).toContainText("Thesis");
});

test("Same work presents all canonical comparison fields and keeps copying unavailable", async ({ page, app }) => {
  await openApp(page, app, "#/library/same-work");
  const table = page.getByRole("table").first();
  await expect(table.getByRole("rowheader")).toHaveText(["Title", "Authors", "Venue", "Year", "Pages", "Full text", "Actions"]);
  await expect(table.getByRole("button", { name: "Copy into another library…" }).first()).toHaveAttribute("aria-disabled", "true");
  await expect(table.getByRole("button", { name: /^Open thesis:/ }).first()).toBeEnabled();
});

test("opening a comparison keeps Same work visible and selects the Reference dock", async ({ page, app }) => {
  await openApp(page, app, "#/library/same-work");
  await expect(page.getByRole("heading", { name: "Same work in several libraries" })).toBeVisible();
  await page.getByRole("button", { name: /^Open thesis:/ }).first().click();
  await expect(page).toHaveURL(/#\/library\/same-work$/);
  await expect(page.getByRole("heading", { name: "Same work in several libraries" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Selected reference" }).getByRole("heading", { level: 2 })).toBeVisible();
});

test("Libraries manager and Same work show the project-wide context sidebar", async ({ page, app }) => {
  for (const route of ["manage", "same-work"] as const) {
    await openApp(page, app, `#/library/${route}`);
    const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
    const region = side.getByRole("region", { name: "Libraries in this project", exact: true });
    const libraries = region.getByRole("list", { name: "Libraries", exact: true });
    await expect(libraries.getByRole("button", { name: /All libraries in the path/ })).toHaveAttribute("aria-disabled", "true");
    await expect(libraries.getByRole("button", { name: /Thesis/ })).toHaveAttribute("aria-current", "true");
    await expect(libraries.getByRole("button", { name: /Lab shared/ })).toHaveAttribute("aria-disabled", "true");
    await expect(region.getByText("Other library contexts are unavailable in this mockup. Switching context keeps the active functional view; it never opens another tab. Registry and Same work show project-wide library metadata.", { exact: true })).toBeVisible();
    const manage = side.getByRole("button", { name: "Manage libraries…", exact: true });
    await expect(manage).toBeVisible();
    if (route === "same-work") {
      await manage.click();
      await expect(page).toHaveURL(/#\/library\/manage$/);
      await expect(page.getByRole("heading", { name: "Registered libraries" })).toBeVisible();
    }
    await expect(side.getByRole("navigation", { name: "Discover" })).toHaveCount(0);
    await expect(side.getByRole("navigation", { name: "Vocabulary" })).toHaveCount(0);
    await expect(side.getByRole("list", { name: "Saved searches" })).toHaveCount(0);
  }
});

test("Folder import shows the canonical add menu and destination context", async ({ page, app }) => {
  await openApp(page, app, "#/library/import");
  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  const region = side.getByRole("region", { name: "Libraries and add menu", exact: true });
  const addButton = side.getByRole("button", { name: "Add to the library", exact: true });
  await expect(addButton).toHaveAttribute("aria-expanded", "true");
  const add = region.getByRole("group", { name: "Add to the library", exact: true });
  await expect(add.getByRole("button")).toHaveText([
    "Add a reference…",
    "Import a .bib file…",
    "Import a folder of PDFs…",
  ]);
  await expect(region.locator("#add-menu")).toHaveCount(1);
  await addButton.click();
  await expect(addButton).toHaveAttribute("aria-expanded", "false");
  await expect(region.locator("#add-menu")).toHaveCount(1);
  await expect(region.locator("#add-menu")).toBeHidden();
  await addButton.click();
  await expect(addButton).toHaveAttribute("aria-expanded", "true");
  await expect(region.locator("#add-menu")).toBeVisible();
  await expect(add.getByRole("button", { name: "Add a reference…" })).toHaveAttribute("aria-disabled", "true");
  await expect(add.getByRole("button", { name: "Import a .bib file…" })).toHaveAttribute("aria-disabled", "true");
  await expect(add.getByRole("button", { name: "Import a folder of PDFs…" })).toHaveAttribute("aria-current", "true");
  const libraries = region.getByRole("list", { name: "Libraries", exact: true });
  await expect(libraries.getByRole("button", { name: /All libraries in the path/ })).toHaveAttribute("aria-disabled", "true");
  await expect(libraries.getByRole("button", { name: /Thesis/ })).toContainText("Import destination");
  await expect(libraries.getByRole("button", { name: /Lab shared/ })).toHaveAttribute("aria-disabled", "true");
  await expect(region.getByText("Other library contexts are unavailable in this mockup. Switching context keeps the active functional view; it never opens another tab.", { exact: true })).toBeVisible();
  await expect(side.getByRole("link", { name: "Manage libraries…", exact: true })).toHaveCount(0);
  await expect(side.getByRole("navigation", { name: "Vocabulary" })).toHaveCount(0);
  await expect(side.getByRole("navigation", { name: "Discover" })).toHaveCount(0);
  const chooser = page.getByRole("button", { name: "Choose folder…", exact: true });
  await expect(chooser).toBeVisible();
  await expect(chooser).toHaveAttribute("aria-disabled", "true");
  await expect(chooser).toHaveAttribute("title", /not yet available/);
  await expect(page.locator("#dest").locator("xpath=following-sibling::span")).toHaveText("first writable library in the path");
  await expect(page.getByText(/^Read-only libraries are not offered:/)).toBeVisible();
});

test("Same work count appears in the view tab, not the page heading", async ({ page, app }) => {
  await openApp(page, app, "#/library/same-work");
  const tab = page.getByRole("tab", { name: "Same work", exact: true });
  await expect(tab.locator(".tab-count")).toHaveText("2");
  await expect(tab.locator(".tab-count")).toHaveAttribute("title", "2 groups share an identifier");
  await expect(page.getByText("2 groups", { exact: true })).toHaveCount(0);
});
