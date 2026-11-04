import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { IEA_TURBINE, IEA_WIND_TURBINE, seedIeaGroups, seedKeywordParity } from "./keyword-parity.ts";

test("Keywords use the selected library scope and open their detail in the dock", async ({ page, app }) => {
  await openApp(page, app, "#/library/keywords");

  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  // The side panel order of every Library screen (library-sidepanel.js): Libraries, Vocabulary, Imports, Discover, Saved searches.
  await expect(side.locator(".panel-section:not([hidden]) > .section-label")).toHaveText(["Libraries", "Vocabulary", "Imports", "Discover", "Saved searches"]);
  const vocabulary = side.getByRole("navigation", { name: "Vocabulary", exact: true });
  await expect(vocabulary.getByRole("link")).toHaveText([/^Keywords/, /^Review queue/, /^Taxonomy/, /^Vocabulary map$/]);
  const keywordsLink = vocabulary.getByRole("link", { name: /Keywords/ });
  await expect(keywordsLink).toHaveAttribute("aria-current", "page");
  await expect(keywordsLink.locator(".badge-count")).not.toHaveText("—");
  await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");

  const main = page.getByRole("main", { name: "Keywords", exact: true });
  // The keyword map is its own entry of the side panel (vocabulary-map.html), no longer a tab of Keywords.
  await expect(main.getByRole("tablist")).toHaveCount(0);
  await expect(vocabulary.getByRole("link", { name: "Vocabulary map", exact: true })).toHaveAttribute("href", "#/library/vocabulary-map");

  const tree = side.getByRole("tree", { name: "Libraries and collections", exact: true });
  const allLibraries = tree.getByRole("treeitem", { name: /All libraries in the path/ });
  // Keywords does not mark a scope: a library row opens References with that scope.
  await expect(allLibraries).toHaveAttribute("aria-selected", "false");
  const table = main.getByRole("table", { name: "Keywords in All libraries in the path", exact: true });
  await expect(table.getByRole("columnheader")).toHaveText(["Keyword", "Documents", "Provenance", "Project"]);
  const rows = table.locator("tbody tr");
  await expect(rows.first().locator("td").first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(1);

  // From Keywords a library row opens References with that scope; the Keywords row then lists that library only.
  const thesis = tree.getByRole("treeitem", { name: /^Thesis/ });
  await thesis.click();
  await expect(page.getByRole("grid", { name: /^References in Thesis/ })).toBeVisible();
  await side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /^Keywords/ }).click();
  await expect(page.getByRole("table", { name: "Keywords in Thesis", exact: true })).toBeVisible();
  await allLibraries.click();
  await side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /^Keywords/ }).click();
  await expect(table).toBeVisible();

  const secondRow = rows.nth(1);
  const selected = (await secondRow.locator(".cell-title").innerText()).trim();
  await secondRow.click();
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("tab")).toHaveText(["Agent", "Keyword", "Review", "Claim"]);
  await expect(dock.getByRole("heading", { level: 2, name: selected, exact: true })).toBeVisible();
  const summary = dock.getByRole("region", { name: "Summary", exact: true });
  await expect(summary).toContainText("Documents");
  await expect(summary).toContainText("Provenance");
  await expect(summary).toContainText("extracted");
  await expect(dock.getByRole("region", { name: /^(Variants|Printed as)/ })).toBeVisible();
  await expect(dock.getByRole("region", { name: /^Documents/ })).toBeVisible();
  const history = dock.getByRole("region", { name: /^History/ });
  await expect(history.locator("ul.hist")).toBeAttached();
  await expect(dock.getByRole("link", { name: "proposals in the queue", exact: true })).toHaveAttribute("href", "#/library/review-queue");
  // With no model connected the server refuses; the dock says why in words and stays unavailable.
  const ask = dock.getByRole("button", { name: "Ask the agent for variants", exact: true });
  await expect(ask).toBeEnabled();
  await ask.click();
  await expect(dock.getByRole("alert")).not.toBeEmpty();
  await expect(ask).toHaveAttribute("aria-disabled", "true");
  await expect(ask).toHaveAttribute("title", await dock.getByRole("alert").innerText());

  const toolbar = main.getByRole("toolbar", { name: "Keyword filters", exact: true });
  await expect(toolbar.getByRole("button", { name: "Sort: documents", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("switch", { name: "Show variants", exact: true })).toHaveAttribute("aria-checked", "false");
  // One primary "New" with a menu of the two things to make.
  await toolbar.getByRole("button", { name: "New", exact: true }).click();
  await expect(page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem")).toHaveText(["New preferred term…", "New keyword…"]);
  await page.keyboard.press("Escape");
  // The project's selection (ADR-0038) is live: the scope control counts it and the Project cell adds a row.
  const scope = toolbar.getByRole("group", { name: "Show keywords from", exact: true });
  await expect(scope.getByRole("button")).toHaveText([/^All in .* \d+$/, /^In project \d+$/]);
  // The project holds no keyword yet: the view opens on the library.
  await expect(scope.getByRole("button", { name: /^All in/ })).toHaveAttribute("aria-pressed", "true");
  await expect(scope.getByRole("button", { name: /^In project/ })).not.toHaveAttribute("aria-disabled", "true");
  await expect(table.getByRole("columnheader")).toHaveText(["Keyword", "Documents", "Provenance", "Project"]);
  await rows.nth(1).getByRole("button", { name: /^Add .* to the project$/ }).click();
  await expect(rows.nth(1).getByRole("button", { name: /is in the project\. Remove it$/ })).toBeVisible();
  await expect(scope.getByRole("button", { name: /^In project/ })).toContainText("1");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  // Every entry works: the server records the origin of each keyword (keywords.provenance) and the proposals that wait.
  await toolbar.getByRole("button", { name: "Filter", exact: true }).click();
  const menu = page.getByRole("menu", { name: "Filter keywords by", exact: true });
  await expect(menu.getByRole("menuitemcheckbox")).toHaveText(["Extracted from sources", "Inferred by the agent", "Written by you", "Not in a preferred term", "Has a pending proposal", "Selected by you", "Cited in the project"]);
  for (const name of ["Extracted from sources", "Inferred by the agent", "Written by you", "Has a pending proposal"])
    await expect(menu.getByRole("menuitemcheckbox", { name })).toBeEnabled();
  await menu.getByRole("menuitemcheckbox", { name: "Not in a preferred term" }).click();
  await expect(menu.getByRole("menuitemcheckbox", { name: "Not in a preferred term" })).toHaveAttribute("aria-checked", "true");
  await expect(toolbar.getByRole("button", { name: "Filter · 1", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  const statusItems = page.locator(".statusbar > div:first-child .sb-group button");
  await expect(statusItems).toHaveCount(2);
  await expect(statusItems.nth(0)).toContainText("keywords");
  await expect(statusItems.nth(1)).toContainText("pending");
  const filter = toolbar.getByRole("searchbox", { name: "Filter keywords", exact: true });
  await filter.fill("__no_matching_keyword__");
  await expect(rows).toHaveCount(0);
  await filter.fill(selected);
  await expect(rows).toHaveCount(1);

  await dock.getByRole("tab", { name: "Review", exact: true }).click();
  await expect(dock.getByText("The mockup draws this tab without a panel. Proposals are reviewed in the review queue.", { exact: true })).toBeVisible();
});

test("Keywords status support does not change the References library status", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  const statusItems = page.locator(".statusbar > div:first-child .sb-group button");
  await expect(statusItems).toHaveCount(2);
  await expect(statusItems.first()).toContainText("records");
  await expect(statusItems.last()).toContainText("without year");
  await expect(statusItems.first()).not.toHaveAttribute("aria-disabled", "true");
});

test("Keywords rows select like a desktop list and make several keywords one preferred term", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, "#/library/keywords");
  const main = page.getByRole("main", { name: "Keywords", exact: true });
  const table = main.getByRole("table", { name: "Keywords in All libraries in the path", exact: true });
  await expect(table).not.toHaveAttribute("aria-multiselectable", /.*/);
  const rows = table.locator("tbody tr");
  const row = (form: string) => rows.filter({ has: page.locator(".cell-title", { hasText: new RegExp(`^${form}$`, "i") }) });
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const selection = () => page.evaluate(() => window.getSelection()?.toString() ?? "");
  const turbine = row(IEA_TURBINE);
  const wind = row(IEA_WIND_TURBINE);

  // Shift+click selects a range and selects no text.
  await rows.first().click();
  await rows.nth(2).click({ modifiers: ["Shift"] });
  await expect(rows.locator("xpath=self::*[@aria-selected='true']")).toHaveCount(3);
  await expect(dock.getByRole("heading", { level: 2, name: "3 keywords selected", exact: true })).toBeVisible();
  expect(await selection()).toBe("");

  // Ctrl+click picks the two spellings of the owner's case.
  await turbine.click();
  await wind.click({ modifiers: ["Control"] });
  await expect(turbine).toHaveAttribute("aria-selected", "true");
  await expect(wind).toHaveAttribute("aria-selected", "true");
  await expect(dock.getByRole("heading", { level: 2, name: "2 keywords selected", exact: true })).toBeVisible();
  const selected = dock.getByRole("region", { name: /^Selected/ });
  await expect(selected).toContainText(IEA_TURBINE, { ignoreCase: true });
  await expect(selected).toContainText(IEA_WIND_TURBINE, { ignoreCase: true });
  expect(await selection()).toBe("");

  await dock.getByRole("button", { name: "Make a preferred term…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New preferred term", exact: true });
  await dialog.getByRole("textbox", { name: "Preferred term", exact: true }).fill("IEA 15 MW reference turbine (term)");
  await dialog.getByRole("button", { name: "Save preferred term", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // The two spellings are now one keyword: they never show separately again.
  await expect(turbine).toHaveCount(0);
  await expect(wind).toHaveCount(0);
  const term = row("IEA 15 MW reference turbine \\(term\\)");
  await expect(term).toHaveCount(1);
  await expect(term.locator(".cell-meta")).toHaveText("2 variants");
  await expect(term.locator("td").nth(1)).toHaveText("5");
  await term.click();
  await expect(dock.getByRole("region", { name: "Summary", exact: true })).toContainText("Preferred term · 2 variants");
  const variants = dock.getByRole("region", { name: /^Variants/ });
  await expect(variants).toContainText(IEA_TURBINE, { ignoreCase: true });
  await expect(variants).toContainText(IEA_WIND_TURBINE, { ignoreCase: true });
  await expect(dock.getByRole("region", { name: /^History/ })).toContainText("Bound 2 forms as \"IEA 15 MW reference turbine (term)\"");

  const toolbar = main.getByRole("toolbar", { name: "Keyword filters", exact: true });
  await toolbar.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Not in a preferred term" }).click();
  await expect(term).toHaveCount(0);
  await expect(row("floating platform")).toHaveCount(1);
});

test("Keywords arrow keys move and extend the selection", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, "#/library/keywords");
  const rows = page.getByRole("table", { name: /^Keywords in/ }).locator("tbody tr");
  await rows.nth(0).click();
  await rows.nth(0).press("ArrowDown");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(rows.nth(1)).toBeFocused();
  await rows.nth(1).press("Shift+ArrowDown");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("heading", { level: 2, name: "2 keywords selected" })).toBeVisible();
});

test("Keywords dock shows five documents and Show all expands them in place, collapsing when the selection changes", async ({ page, app }) => {
  await seedKeywordParity(app);
  await openApp(page, app, "#/library/keywords");
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const list = dock.getByRole("list").filter({ has: page.locator(".kt-doc") });
  const more = dock.getByRole("button", { name: /^Show all \d+$/ });
  await expect(list.locator(".kt-doc")).toHaveCount(5);
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveAttribute("aria-controls", "group-documents");
  await more.click();
  const total = Number((await dock.getByRole("button", { name: "Show fewer" }).getAttribute("aria-expanded")) === "true" ? await list.locator(".kt-doc").count() : 0);
  expect(total).toBeGreaterThan(5);
  await dock.getByRole("button", { name: "Show fewer" }).click();
  await expect(list.locator(".kt-doc")).toHaveCount(5);
  await more.click();
  await page.getByRole("table", { name: /^Keywords in/ }).locator("tbody tr").nth(1).click();
  await expect(list.locator(".kt-doc")).toHaveCount(5);
  await expect(dock.getByRole("button", { name: /^Show all \d+$/ })).toHaveAttribute("aria-expanded", "false");
});
