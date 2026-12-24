import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { IEA_TURBINE, IEA_WIND_TURBINE, seedIeaGroups, seedKeywordParity } from "./keyword-parity.ts";

// seedKeywordParity: the project selected the terms FEM and "cohesive zone model", and a note cites
// "variable amplitude loading" (keywords.html draws the same three states: In project, Cited, + Add).
test("Keywords: the project's keywords are live — scope, Project cell, dock, bulk and filters", async ({ page, app }) => {
  await seedKeywordParity(app);
  await seedIeaGroups(app);
  await openApp(page, app, "#/library/keywords");

  const main = page.getByRole("main", { name: "Keywords", exact: true });
  const toolbar = main.getByRole("toolbar", { name: "Keyword filters", exact: true });
  const scope = toolbar.getByRole("group", { name: "Show keywords from", exact: true });
  const inLibrary = scope.getByRole("button", { name: /^All in/ });
  const inThisProject = scope.getByRole("button", { name: /^In project/ });
  const table = main.getByRole("table", { name: /^Keywords in/ });
  const rows = table.locator("tbody tr");
  const row = (name: string) => rows.filter({ has: page.locator(".cell-title", { hasText: new RegExp(`^${name}$`, "i") }) });
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const denominator = main.locator("#kt-denom");

  // The project has keywords, so the view opens on them: two selected terms and one cited keyword.
  await expect(inThisProject).toHaveAttribute("aria-pressed", "true");
  await expect(inThisProject).toContainText("3");
  await expect(inLibrary).toHaveAttribute("aria-pressed", "false");
  await expect(rows).toHaveCount(3);
  await expect(denominator).toContainText("3 in this project");
  const fem = row("FEM");
  await expect(fem.getByRole("button", { name: "FEM is in the project. Remove it", exact: true })).toHaveAttribute("aria-pressed", "true");
  const cited = row("variable amplitude loading").getByRole("img", { name: /^variable amplitude loading is in the project because it is cited in note spectrum-loading-hypotheses/ });
  await expect(cited).toHaveText("Cited");
  await expect(cited).toHaveAttribute("title", /Remove the citations to take it out/);

  // Add: a keyword of the library is in the project from its Project cell.
  await inLibrary.click();
  await expect(inLibrary).toHaveAttribute("aria-pressed", "true");
  expect(await rows.count()).toBeGreaterThan(3);
  const platform = row("floating platform");
  await platform.getByRole("button", { name: "Add floating platform to the project", exact: true }).click();
  await expect(platform.getByRole("button", { name: "floating platform is in the project. Remove it", exact: true })).toBeVisible();
  await expect(inThisProject).toContainText("4");
  await expect(denominator).toContainText("4 in this project");
  // The row was not selected by the click on its cell.
  await expect(platform).toHaveAttribute("aria-selected", "false");
  const stored = async () => ((await app.call("keywords.selection.list", {})) as { items: { kind: string; id: string }[] }).items.map((item) => `${item.kind}:${item.id}`);
  expect(await stored()).toContain("keyword:floating platform");

  // Remove: the same cell takes it out again.
  await platform.getByRole("button", { name: "floating platform is in the project. Remove it", exact: true }).click();
  await expect(platform.getByRole("button", { name: "Add floating platform to the project", exact: true })).toBeVisible();
  await expect(inThisProject).toContainText("3");
  expect(await stored()).not.toContain("keyword:floating platform");

  await inThisProject.click();
  // Cited: the dock says where, links to it, and the person can still select it so it stays when the note goes.
  await row("variable amplitude loading").click();
  const summary = dock.getByRole("region", { name: "Summary", exact: true });
  await expect(summary).toContainText("Cited in 1 place");
  const cites = summary.getByRole("list", { name: "Cited in", exact: true });
  await expect(cites).toContainText("note");
  await expect(cites.getByRole("link", { name: "spectrum-loading-hypotheses.md" })).toHaveAttribute("href", "#/notes?note=spectrum-loading-hypotheses.md");
  await dock.getByRole("button", { name: "Add variable amplitude loading to this project", exact: true }).click();
  await expect(summary).toContainText("Selected, and cited in 1 place");
  await expect(row("variable amplitude loading").getByRole("button", { name: "variable amplitude loading is in the project. Remove it", exact: true })).toBeVisible();
  await dock.getByRole("button", { name: "Remove variable amplitude loading from this project", exact: true }).click();
  // Removing the selection leaves it cited: it cannot leave the project while the note cites it.
  await expect(summary).toContainText("Cited in 1 place");
  await expect(row("variable amplitude loading").getByRole("img")).toHaveText("Cited");
  await expect(rows).toHaveCount(3);

  // Dock Project fact of a selected row, and Remove from the dock.
  await fem.click();
  await expect(summary).toContainText("Selected by you");
  await expect(summary.getByRole("list", { name: "Cited in", exact: true })).toBeHidden();
  await expect(dock.getByRole("button", { name: "Remove FEM from this project", exact: true })).toBeVisible();

  // Bulk: two keywords outside the project are added together, then taken out together.
  await inLibrary.click();
  await row(IEA_TURBINE).click();
  await row(IEA_WIND_TURBINE).click({ modifiers: ["Control"] });
  await expect(dock.getByRole("heading", { level: 2, name: "2 keywords selected", exact: true })).toBeVisible();
  const bulk = dock.getByRole("button", { name: "Add 2 to project", exact: true });
  await bulk.click();
  await expect(dock.getByRole("button", { name: "Remove 2 from project", exact: true })).toBeVisible();
  await expect(inThisProject).toContainText("5");
  await expect(row(IEA_TURBINE).getByRole("button", { name: /is in the project\. Remove it$/ })).toBeVisible();
  await dock.getByRole("button", { name: "Remove 2 from project", exact: true }).click();
  await expect(dock.getByRole("button", { name: "Add 2 to project", exact: true })).toBeVisible();
  await expect(inThisProject).toContainText("3");

  // Filter menu: Selected by you / Cited in the project.
  await toolbar.getByRole("button", { name: "Filter", exact: true }).click();
  const menu = page.getByRole("menu", { name: "Filter keywords by", exact: true });
  for (const name of ["Selected by you", "Cited in the project"]) await expect(menu.getByRole("menuitemcheckbox", { name })).toBeEnabled();
  await menu.getByRole("menuitemcheckbox", { name: "Selected by you" }).click();
  await expect(rows).toHaveCount(2);
  await menu.getByRole("menuitemcheckbox", { name: "Selected by you" }).click();
  await menu.getByRole("menuitemcheckbox", { name: "Cited in the project" }).click();
  await expect(rows).toHaveCount(1);
  await expect(row("variable amplitude loading")).toHaveCount(1);
});

test("Keywords: a change made outside the view reaches the table", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, "#/library/keywords");
  const scope = page.getByRole("group", { name: "Show keywords from", exact: true });
  // Nothing is in the project: the view opens on the library.
  await expect(scope.getByRole("button", { name: /^All in/ })).toHaveAttribute("aria-pressed", "true");
  await expect(scope.getByRole("button", { name: /^In project/ })).toContainText("0");
  await app.call("keywords.selection.add", { items: [{ libraryId: "thesis", kind: "keyword", id: "floating platform" }] });
  await expect(scope.getByRole("button", { name: /^In project/ })).toContainText("1");
  await scope.getByRole("button", { name: /^In project/ }).click();
  const rows = page.getByRole("table", { name: /^Keywords in/ }).locator("tbody tr[data-id]");
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByRole("button", { name: "floating platform is in the project. Remove it", exact: true })).toBeVisible();
  await app.call("keywords.selection.remove", { items: [{ libraryId: "thesis", kind: "keyword", id: "floating platform" }] });
  await expect(rows).toHaveCount(0);
});
