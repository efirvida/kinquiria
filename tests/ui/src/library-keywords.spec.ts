import { expect, type Page } from "@playwright/test";
import { IEA_TURBINE, IEA_WIND_TURBINE, seedIeaGroups, seedKeywordParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";

// The page Keywords (keywords.html): one list with a scope, filters and menus; what a keyword is and what can be done
// with it is in Details, folded.
const KEYWORDS = "#/library/keywords";
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Keyword filters", exact: true });
const rows = (page: Page) => page.getByRole("table", { name: "Keywords", exact: true }).locator("tbody tr[data-id]");
const row = (page: Page, name: string) => rows(page).filter({ has: page.locator(".cell-title", { hasText: new RegExp(`^${name}$`, "i") }) });
const fold = (page: Page, name: string) => dock(page).locator("details").filter({ has: page.locator("summary", { hasText: name }) });
const openFold = (page: Page, name: string) => fold(page, name).locator("summary").click();
const choose = async (page: Page, menu: string, item: string | RegExp) => {
  await toolbar(page).getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).or(page.getByRole("menuitemcheckbox", { name: item })).or(page.getByRole("menuitemradio", { name: item })).click();
};
const more = async (page: Page, item: string | RegExp) => {
  await dock(page).getByRole("button", { name: "More about this keyword" }).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const scope = async (page: Page, name: RegExp) => {
  await page.locator("#kt-scope-button").click();
  await page.getByRole("menuitemradio", { name }).click();
};
const title = (page: Page, name: string) => dock(page).getByRole("heading", { level: 2, name, exact: true });

test("Keywords: the scope says where the list comes from, filters and sort are in menus, and Details follows the row", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, KEYWORDS);
  await expect(page.getByRole("table", { name: "Keywords" }).getByRole("columnheader")).toHaveText(["Keyword", "References", "Given by", "Project"]);
  // Nothing is in the project, so the page opens on the libraries.
  await expect(page.locator("#kt-scope-button")).toContainText("All libraries");
  await page.locator("#kt-scope-button").click();
  await expect(page.getByRole("menu").getByRole("menuitemradio").filter({ hasText: "Read-only" })).toHaveCount(1);
  await page.keyboard.press("Escape");

  await scope(page, /Read-only/);
  await expect(page.locator("#kt-locked")).toContainText("You can choose its keywords for this project, but not change them.");
  await expect(toolbar(page).getByRole("button", { name: "New", exact: true })).toBeDisabled();
  await scope(page, /^All libraries/);
  await expect(page.locator("#kt-locked")).toHaveCount(0);

  await row(page, "floating platform").click();
  await expect(title(page, "floating platform")).toBeVisible();
  await expect(page.locator("#kd-project-state")).toHaveText("Not in this project");

  await choose(page, "More", "Sort by name");
  const names = await rows(page).locator(".cell-title").allInnerTexts();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));

  await toolbar(page).getByRole("searchbox").fill("__no_such_keyword__");
  await expect(page.getByText("No keyword matches.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(row(page, "floating platform")).toHaveCount(1);

  // With no model set up, nobody can be asked for variants.
  await row(page, "floating platform").click();
  await dock(page).getByRole("button", { name: "More about this keyword" }).click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Ask the agent for variants" })).toHaveCount(0);
});

test("Keywords: rows select like a desktop list, and several become one preferred term", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, KEYWORDS);
  await rows(page).first().click();
  await rows(page).first().press("ArrowDown");
  await expect(rows(page).nth(1)).toBeFocused();
  await expect(rows(page).nth(0)).toHaveAttribute("aria-selected", "false");
  await rows(page).nth(1).press("Shift+ArrowDown");
  await expect(title(page, "2 keywords selected")).toBeVisible();
  await rows(page).first().click();
  await rows(page).nth(2).click({ modifiers: ["Shift"] });
  await expect(title(page, "3 keywords selected")).toBeVisible();
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");

  await row(page, IEA_TURBINE).click();
  await row(page, IEA_WIND_TURBINE).click({ modifiers: ["Control"] });
  await expect(title(page, "2 keywords selected")).toBeVisible();
  const before = await app.call("vocabulary.concepts.list", {});
  await dock(page).getByRole("button", { name: "Make a preferred term…" }).click();
  const dialog = page.getByRole("dialog", { name: "New preferred term", exact: true });
  await expect(dialog.getByRole("group", { name: /^Picked:/ }).getByRole("button")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  expect(await app.call("vocabulary.concepts.list", {})).toEqual(before);

  await dock(page).getByRole("button", { name: "Make a preferred term…" }).click();
  await dialog.getByRole("textbox", { name: "Preferred term", exact: true }).fill("IEA reference turbine");
  await dialog.getByRole("button", { name: "Save preferred term" }).click();
  await expect(dialog).toHaveCount(0);
  // The two spellings are one row now, with its variants in Details and, when asked for, in the list.
  await expect(row(page, IEA_TURBINE)).toHaveCount(0);
  const term = row(page, "IEA reference turbine");
  await expect(term.locator(".cell-meta")).toHaveText("2 variants");
  await term.click();
  await expect(page.locator("#kd-variant-rows li")).toHaveCount(2);
  await choose(page, "More", "Show variants");
  await expect(page.locator("#keyword-rows tr.is-child")).toHaveCount(2);

  // Split: the variants are keywords again, and Undo joins them.
  await more(page, "Split into 2 keywords");
  await expect(term).toHaveCount(0);
  await expect(row(page, IEA_TURBINE)).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(term).toHaveCount(1);
  await term.click();

  // Edit: the same editor, with its variants picked; a third joins.
  await dock(page).getByRole("button", { name: "Edit…", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit preferred term", exact: true });
  await editor.getByRole("searchbox", { name: /^Filter / }).fill("floating");
  await editor.getByRole("checkbox", { name: /^floating platform/ }).check();
  await editor.getByRole("button", { name: "Save preferred term" }).click();
  await expect(term.locator(".cell-meta")).toHaveText("3 variants");
  await expect(row(page, "floating platform")).toHaveCount(0);
});

test("Keywords: a keyword is checked as it is written, a taken one says who holds it, and a new one is marked as yours", async ({ page, app }) => {
  await seedIeaGroups(app);
  await app.call("vocabulary.concept.bind", { forms: [IEA_TURBINE, IEA_WIND_TURBINE], preferredLabel: "IEA turbine" });
  await openApp(page, app, KEYWORDS);
  await choose(page, "New", "New preferred term…");
  const term = page.getByRole("dialog", { name: "New preferred term", exact: true });
  await expect(term.getByRole("button", { name: "Save preferred term" })).toBeDisabled();
  const taken = term.getByRole("checkbox", { name: new RegExp(`^${IEA_TURBINE}\\b`, "i") });
  await expect(taken).toBeDisabled();
  await expect(taken.locator("xpath=..")).toContainText("in IEA turbine");
  await term.getByRole("button", { name: "Cancel", exact: true }).click();

  await choose(page, "New", "New keyword…");
  const dialog = page.getByRole("dialog", { name: "New keyword", exact: true });
  const name = dialog.getByRole("textbox", { name: "Keyword", exact: true });
  await expect(name).toBeFocused();
  await name.fill("IEA turbine");
  await expect(dialog.locator("#keyword-check")).toContainText("Already a preferred term.");
  await name.fill(IEA_TURBINE);
  await expect(dialog.locator("#keyword-check")).toContainText("as a variant of IEA turbine");
  await expect(dialog.getByRole("button", { name: "Add keyword" })).toBeDisabled();
  await name.fill("a keyword nobody wrote");
  await expect(dialog.locator("#keyword-check")).toHaveText("Not in the vocabulary yet.");
  await dialog.getByRole("button", { name: "Add keyword" }).click();
  await expect(dialog).toHaveCount(0);
  const written = row(page, "a keyword nobody wrote");
  await expect(written.locator("td").nth(2)).toHaveText("by you, no references yet");
  await written.click();
  await openFold(page, "Printed as");
  await expect(fold(page, "Printed as")).toContainText("You wrote this keyword; no reference prints it.");
  await openFold(page, "History");
  await expect(page.locator("#kd-hist-rows")).toContainText(/Added by human:/);
});

test("Keywords: Details lists five references and then all, and a title opens the reference", async ({ page, app }) => {
  await seedKeywordParity(app);
  await openApp(page, app, KEYWORDS);
  await expect(title(page, "FEM")).toBeVisible();
  await openFold(page, "References");
  const list = page.locator("#group-documents .kt-doc");
  await expect(list).toHaveCount(5);
  await page.locator("#kd-docs-more").click();
  expect(await list.count()).toBeGreaterThan(5);
  const name = (await list.first().innerText()).trim();
  await list.first().click();
  const reference = page.getByRole("dialog", { name });
  await reference.getByRole("button", { name: "Close", exact: true }).click();
  await expect(reference).toHaveCount(0);
});

test("Keywords: the project's own, chosen by the person or cited, one by one and several together", async ({ page, app }) => {
  await seedKeywordParity(app);
  await seedIeaGroups(app);
  await openApp(page, app, KEYWORDS);
  await scope(page, /^This project/);
  await expect(rows(page)).toHaveCount(3);
  const cited = row(page, "variable amplitude loading");
  await expect(cited.getByText("Cited", { exact: true })).toHaveAttribute("title", /Remove the citations to take it out/);
  await cited.click();
  await expect(page.locator("#kd-project-state")).toHaveText("In this project because it is cited");
  await openFold(page, "Used in");
  await expect(fold(page, "Used in")).toContainText("spectrum-loading-hypotheses");
  // Chosen as well, it stays when the note goes; taken out again, the note still holds it.
  await more(page, "Add to project");
  await expect(page.locator("#kd-project-state")).toHaveText("In this project, chosen by you");
  await dock(page).getByRole("button", { name: "Remove from project" }).click();
  await expect(page.locator("#kd-project-state")).toHaveText("In this project because it is cited");
  await expect(rows(page)).toHaveCount(3);

  await scope(page, /^All libraries/);
  const platform = row(page, "floating platform");
  await platform.hover();
  await platform.getByRole("button", { name: "Add floating platform to the project" }).click();
  await expect(platform.getByText("In project", { exact: true })).toBeAttached();
  const stored = async () => ((await app.call("keywords.selection.list", {})) as { items: { kind: string; id: string }[] }).items.map((item) => `${item.kind}:${item.id}`);
  expect(await stored()).toContain("keyword:floating platform");
  await platform.hover();
  await platform.getByRole("button", { name: "Remove floating platform from the project" }).click();
  await expect.poll(stored).not.toContain("keyword:floating platform");

  await row(page, IEA_TURBINE).click();
  await row(page, IEA_WIND_TURBINE).click({ modifiers: ["Control"] });
  await dock(page).getByRole("button", { name: /^Add (2 )?to project$/ }).click();
  await expect(dock(page).getByRole("button", { name: /^Remove (2 )?from project$/ })).toBeVisible();
  await toolbar(page).getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Cited in this project" }).click();
  await page.keyboard.press("Escape");
  await expect(rows(page)).toHaveCount(1);
  await expect(toolbar(page).getByRole("button", { name: "Filters · 1", exact: true })).toBeVisible();
});

test("Keywords: a change made outside the page reaches the list", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, KEYWORDS);
  const items = [{ libraryId: "thesis", kind: "keyword", id: "floating platform" }];
  await app.call("keywords.selection.add", { items });
  await scope(page, /^This project/);
  await expect(rows(page)).toHaveCount(1);
  await app.call("keywords.selection.remove", { items });
  await expect(rows(page)).toHaveCount(0);
});

test("Keywords: a term takes its variants to the search builder of Discover", async ({ page, app }) => {
  await seedKeywordParity(app);
  await openApp(page, app, KEYWORDS);
  await expect(title(page, "FEM")).toBeVisible();
  await more(page, "Search literature with it…");
  await expect(page).toHaveURL(/#\/discover/);
  await expect(page.getByRole("main")).toContainText("FEM");
  await expect(page.getByRole("main")).toContainText(/finite element method/i);
});

test("Keywords: the details of a keyword and of a preferred term have the words that a search sends for them", async ({ page, app }) => {
  await seedKeywordParity(app);
  await openApp(page, app, "#/library/keywords");
  const details = page.getByRole("complementary", { name: "Dock", exact: true });
  const fold = details.locator("details").filter({ hasText: "Words a search uses" });
  const words = details.locator("#kd-search-words li");
  await page.locator("#keyword-rows tr", { hasText: "FEM" }).first().click();
  await fold.locator("summary").click();
  await expect(words).toHaveText(["FEM", "finite element method"]);
  await expect(fold).toContainText("A work with any of them is found.");
  if (process.env.PARITY_SHOTS !== undefined) await page.screenshot({ path: `${process.env.PARITY_SHOTS}/keywords-words-app-${test.info().project.name}.png` });
  await page.locator("#keyword-rows tr", { hasText: "variable amplitude loading" }).first().click();
  if (!(await words.first().isVisible())) await fold.locator("summary").click();
  await expect(words).toHaveText(["variable amplitude loading"]);

  // They are the words of the search itself.
  await page.locator("#keyword-rows tr", { hasText: "FEM" }).first().click();
  await details.getByRole("button", { name: "More about this keyword" }).click();
  await page.getByRole("menuitem", { name: "Search literature with it…" }).click();
  await expect(page).toHaveURL(/#\/discover\/build/);
  await expect(page.getByRole("main")).toContainText("FEM");
  await expect(page.getByRole("main")).toContainText("finite element method");
});
