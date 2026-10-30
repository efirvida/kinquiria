import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { IEA_TURBINE, IEA_WIND_TURBINE, seedIeaGroups } from "./keyword-parity.ts";

test("Keywords groups use the selected library scope and open their detail in the dock", async ({ page, app }) => {
  await openApp(page, app, "#/library/keywords");

  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  const vocabulary = side.getByRole("navigation", { name: "Vocabulary", exact: true });
  const keywordsLink = vocabulary.getByRole("link", { name: /Keywords/ });
  await expect(keywordsLink).toHaveAttribute("aria-current", "page");
  await expect(keywordsLink.locator(".badge-count")).not.toHaveText("—");

  const main = page.getByRole("main", { name: "Keywords", exact: true });
  const openViews = main.getByRole("tablist", { name: "Open views", exact: true });
  await expect(openViews.getByRole("tab")).toHaveCount(1);
  await expect(openViews.getByRole("tab")).toHaveAttribute("aria-selected", "true");

  const tree = side.getByRole("tree", { name: "Libraries and collections", exact: true });
  const allLibraries = tree.getByRole("treeitem", { name: /All libraries in the path/ });
  await expect(allLibraries).toHaveAttribute("aria-selected", "true");
  const table = main.getByRole("table", { name: "Keyword groups in All libraries in the path", exact: true });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Normal form",
    "Labels as printed",
    "Sources",
    "Declared / inferred",
    "Bound concept",
    "Origin",
    "Status",
  ]);
  const rows = table.locator("tbody tr");
  await expect(rows.first().locator("td").first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(1);

  const thesis = tree.getByRole("treeitem", { name: /^Thesis/ });
  await thesis.click();
  await expect(page.getByRole("table", { name: "Keyword groups in Thesis", exact: true })).toBeVisible();
  await allLibraries.click();
  await expect(table).toBeVisible();

  const secondRow = rows.nth(1);
  const selectedGroup = (await secondRow.locator("td").first().innerText()).trim();
  await secondRow.click();
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("tab")).toHaveText(["Agent", "Keyword", "Review", "Claim"]);
  await expect(dock.getByRole("heading", { level: 2, name: selectedGroup, exact: true })).toBeVisible();
  const concept = dock.getByRole("region", { name: "Bound concept", exact: true });
  await expect(concept.getByText("No concept holds this group.", { exact: true })).toBeVisible();
  await expect(concept.getByRole("button", { name: "Split binding…", exact: true })).toBeDisabled();
  const history = dock.getByRole("region", { name: /^History/ });
  await expect(history.locator("ul.hist")).toBeAttached();
  await expect(dock.getByRole("link", { name: "proposals in the queue", exact: true })).toHaveAttribute("aria-disabled", "true");

  const toolbar = main.getByRole("toolbar", { name: "Keyword filters", exact: true });
  await expect(toolbar.getByRole("button", { name: "Sort: sources", exact: true })).toBeVisible();
  const expansion = main.getByRole("group", { name: "Query expansion", exact: true });
  await expect(expansion.getByRole("button")).toHaveCount(3);
  for (const button of await expansion.getByRole("button").all()) {
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("title", /not yet available/i);
  }
  const statusItems = page.locator(".statusbar > div:first-child .sb-group button");
  await expect(statusItems).toHaveCount(2);
  await expect(statusItems.nth(0)).toContainText("groups");
  await expect(statusItems.nth(1)).toContainText("pending");
  await expect(toolbar.getByRole("button", { name: "Declared", exact: true })).toBeDisabled();
  await expect(toolbar.getByRole("button", { name: "Declared", exact: true })).toHaveAttribute("title", /not yet available/i);
  const filter = toolbar.getByRole("searchbox", { name: "Filter keyword groups", exact: true });
  await filter.fill("__no_matching_keyword_group__");
  await expect(rows).toHaveCount(0);
  await filter.fill(selectedGroup);
  await expect(rows).toHaveCount(1);

  await dock.getByRole("tab", { name: "Review", exact: true }).click();
  await expect(dock.getByText("Keyword proposals and review decisions have no server method.", { exact: true })).toBeVisible();
});

test("Keywords status support does not change the References library status", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  const statusItems = page.locator(".statusbar > div:first-child .sb-group button");
  await expect(statusItems).toHaveCount(1);
  await expect(statusItems.first()).toContainText("libraries in this path");
  await expect(statusItems.first()).not.toHaveAttribute("aria-disabled", "true");
});

test("Keywords rows select like a desktop list and bind several groups into one concept", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, "#/library/keywords");
  const main = page.getByRole("main", { name: "Keywords", exact: true });
  const table = main.getByRole("table", { name: "Keyword groups in All libraries in the path", exact: true });
  await expect(table).toHaveAttribute("aria-multiselectable", "true");
  const rows = table.locator("tbody tr");
  const row = (form: string) => rows.filter({ has: page.locator("td.nf", { hasText: new RegExp(`^${form}$`) }) });
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const selection = () => page.evaluate(() => window.getSelection()?.toString() ?? "");
  const turbine = row(IEA_TURBINE);
  const wind = row(IEA_WIND_TURBINE);

  // Shift+click selects a range and selects no text.
  await rows.first().click();
  await rows.nth(2).click({ modifiers: ["Shift"] });
  await expect(rows.locator("xpath=self::*[@aria-selected='true']")).toHaveCount(3);
  await expect(dock.getByRole("heading", { level: 2, name: "3 groups selected", exact: true })).toBeVisible();
  expect(await selection()).toBe("");

  // Ctrl+click picks the two spellings of the owner's case.
  await turbine.click();
  await wind.click({ modifiers: ["Control"] });
  await expect(turbine).toHaveAttribute("aria-selected", "true");
  await expect(wind).toHaveAttribute("aria-selected", "true");
  await expect(dock.getByRole("heading", { level: 2, name: "2 groups selected", exact: true })).toBeVisible();
  const groups = dock.getByRole("region", { name: "Groups", exact: false }).first();
  await expect(groups).toContainText(IEA_TURBINE);
  await expect(groups).toContainText(IEA_WIND_TURBINE);
  expect(await selection()).toBe("");

  const name = dock.getByRole("textbox", { name: "Concept name", exact: true });
  await expect(name).toHaveValue("IEA 15 MW reference turbine");
  await name.fill("IEA 15 MW reference turbine (concept)");
  await dock.getByRole("button", { name: "Bind as one concept", exact: true }).click();
  await expect(dock.getByRole("status")).toContainText("2 groups are bound as one concept.");
  for (const bound of [turbine, wind]) {
    await expect(bound.getByRole("link", { name: "IEA 15 MW reference turbine (concept)" })).toBeVisible();
    await expect(bound.locator(".st")).toHaveText("Bound");
  }
  await expect(row("floating platform").locator(".st")).toHaveText("Unbound");

  await turbine.click();
  const concept = dock.getByRole("region", { name: "Bound concept", exact: true });
  await expect(concept.getByRole("link", { name: "IEA 15 MW reference turbine (concept)", exact: true })).toBeVisible();
  await expect(concept).toContainText(`The concept also holds ${IEA_WIND_TURBINE}`);
  await expect(concept).toContainText(/2 groups, \d+ labels, 5 sources\./);
  await expect(dock.getByRole("region", { name: /^History/ })).toContainText("Bound 2 forms as \"IEA 15 MW reference turbine (concept)\"");

  const unbound = main.getByRole("toolbar", { name: "Keyword filters", exact: true }).getByRole("button", { name: "Unbound", exact: true });
  await unbound.click();
  await expect(unbound).toHaveAttribute("aria-pressed", "true");
  await expect(turbine).toHaveCount(0);
  await expect(row("floating platform")).toHaveCount(1);
  await unbound.click();

  await turbine.click();
  await concept.getByRole("button", { name: "Split binding…", exact: true }).click();
  await expect(turbine.locator(".st")).toHaveText("Unbound");
  // A concept holds at least two groups: taking one out dissolves it.
  await expect(wind.locator(".st")).toHaveText("Unbound");
});

test("Keywords arrow keys move and extend the selection", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, "#/library/keywords");
  const rows = page.getByRole("table", { name: /Keyword groups in/ }).locator("tbody tr");
  await rows.nth(0).click();
  await rows.nth(0).press("ArrowDown");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(rows.nth(1)).toBeFocused();
  await rows.nth(1).press("Shift+ArrowDown");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("heading", { level: 2, name: "2 groups selected" })).toBeVisible();
});
