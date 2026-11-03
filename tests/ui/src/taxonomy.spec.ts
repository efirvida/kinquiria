import { importBibliography } from "./bibliography-seed.ts";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * The Taxonomy view as docs/design/mockups/taxonomy.html draws it: one tree-table of themes, the theme editor
 * in a dialog with pickers, the History of the taxonomy, More actions (move, delete), the keywords under each theme and the
 * Keyword tab of the dock, and the articles of a theme.
 */
const regions = (page: Page) => ({
  main: page.getByRole("main", { name: "Taxonomy", exact: true }),
  dock: page.getByRole("complementary", { name: "Dock", exact: true }),
});
const table = (page: Page) => regions(page).main.getByRole("table", { name: "Themes and their sources" });
// A parent's row also names its twisty ("Fold <theme>"), so a theme row is found by its text, not by the start of its name.
const row = (page: Page, name: string | RegExp) => table(page).locator("tr[data-theme-label]").filter({ hasText: name });
const save = (app: LibraryApp, theme: object, note?: string) => app.call("taxonomy.theme.save", { theme, ...(note === undefined ? {} : { note }) });

/** Seven sources carry "variable amplitude" (one also "constant amplitude"), two carry "ageing": a theme with more than five articles. */
async function seed(app: LibraryApp): Promise<void> {
  const keywords = [
    "variable amplitude", "variable amplitude", "variable amplitude", "variable amplitude",
    "variable amplitude, ageing", "variable amplitude, ageing", "variable amplitude, constant amplitude",
  ];
  const bibtex = keywords.map((words, index) =>
    `@article{tx-${index + 1},\n  title={Taxonomy journey source ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/taxonomy-journey.${index + 1}},\n  keywords={${words}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "taxonomy-journey.bib"), bibtex);
  await importBibliography(app, "taxonomy-journey.bib", "thesis");
  await save(app, { label: "Loading and spectra", definition: "How the load history is described." });
  await save(app, { label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude"], excludes: ["constant amplitude"] });
  await save(app, { label: "Environment and ageing", definition: "Ageing of the adhesive.", includes: ["ageing"] });
  await save(app, { label: "Joints", definition: "Bonded joints." });
}

test("Taxonomy: one tree-table, the way the mockup draws it", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { main } = regions(page);
  await expect(main.getByRole("table")).toHaveCount(1);
  await expect(main.getByRole("tree")).toHaveCount(0);
  await expect(main.getByText("A theme is a subject you sort the library's sources into.")).toBeVisible();
  await expect(table(page).getByRole("columnheader")).toHaveText(["Theme", "Confirmed", "Proposed", "Project"]);

  // Top-level themes are set in capitals, subthemes in regular weight with the corner-down mark; no folder icons.
  const top = row(page, /^Loading and spectra/);
  await expect(top.locator(".cell-title")).toHaveCSS("text-transform", "uppercase");
  const sub = row(page, /^Variable amplitude/);
  await expect(sub.locator(".cell-title")).toHaveCSS("text-transform", "none");
  await expect(sub.locator(".cell-title")).toHaveCSS("font-weight", "400");
  // One mark ahead of the name: the twisty of a parent, the corner of a subtheme; a leaf at the top has a gap.
  // The twisty is a button that carries aria-expanded and aria-controls (axe: aria-conditional-attr).
  await expect(top.locator(".cell-lead > button.twisty-btn > svg.twisty")).toHaveCount(1);
  await expect(top).not.toHaveAttribute("aria-expanded", /.*/);
  await expect(top.getByRole("button", { name: "Fold Loading and spectra" })).toHaveAttribute("aria-controls", /tx-row-/);
  await expect(sub.locator(".cell-lead > svg")).toHaveCount(1);
  await expect(row(page, /^Joints/).locator(".cell-lead > svg")).toHaveCount(0);

  // A row selects its theme; the twisty folds the themes below it.
  await sub.click();
  await expect(sub).toHaveAttribute("aria-selected", "true");
  await expect(top).toHaveAttribute("aria-selected", "false");
  await expect(regions(page).dock.getByRole("heading", { level: 2, name: "Variable amplitude" })).toBeVisible();
  const twisty = top.locator(".twisty-btn");
  await twisty.click();
  await expect(twisty).toHaveAttribute("aria-expanded", "false");
  await expect(sub).toBeHidden();
  // Keyboard: the twisty is in the tab order and Enter folds and unfolds.
  await twisty.focus();
  await page.keyboard.press("Enter");
  await expect(twisty).toHaveAttribute("aria-expanded", "true");
  await expect(sub).toBeVisible();
});

test("Taxonomy: Show keywords lists a theme's Includes, and a keyword opens the Keyword tab", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { main, dock } = regions(page);
  const switchBox = main.getByRole("switch", { name: "Show keywords" });
  await expect(switchBox).toHaveAttribute("aria-checked", "false");
  await expect(table(page).locator("tr.th-kw-row").first()).toBeHidden();
  await switchBox.click();
  await expect(switchBox).toHaveAttribute("aria-checked", "true");
  const keyword = table(page).locator("tr.th-kw-row", { hasText: "variable amplitude" });
  await expect(keyword).toBeVisible();
  await expect(keyword).toContainText("7 sources");

  await keyword.click();
  await expect(dock.getByRole("tab", { name: "Keyword" })).toHaveAttribute("aria-selected", "true");
  await expect(dock.getByRole("tab")).toHaveText(["Agent", "Theme", "Keyword", "Review", "Claim"]);
  await expect(dock.getByRole("heading", { level: 2, name: /variable amplitude/i })).toBeVisible();
  await expect(keyword).toHaveAttribute("aria-selected", "true");

  // A theme row returns to the Theme tab; the dock's Includes and Excludes buttons open the Keyword tab again.
  await row(page, /^Variable amplitude/).click();
  await expect(dock.getByRole("tab", { name: "Theme" })).toHaveAttribute("aria-selected", "true");
  await dock.getByRole("region", { name: /^Includes/ }).getByRole("button", { name: /variable amplitude/ }).click();
  await expect(dock.getByRole("tab", { name: "Keyword" })).toHaveAttribute("aria-selected", "true");
  await expect(dock.getByRole("heading", { level: 2, name: /variable amplitude/i })).toBeVisible();
  await row(page, /^Variable amplitude/).click();
  await dock.getByRole("region", { name: /^Includes/ }).getByRole("button", { name: /constant amplitude/ }).click();
  await expect(dock.getByRole("heading", { level: 2, name: /constant amplitude/i })).toBeVisible();
});

test("Taxonomy: the Project column adds a theme and a keyword to the project", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { main } = regions(page);
  await main.getByRole("switch", { name: "Show keywords" }).click();
  const joints = row(page, /^Joints/);
  await joints.hover();
  await joints.getByRole("button", { name: "Add Joints to the project" }).click();
  await expect(joints.getByRole("button", { name: "Joints is in the project. Remove it" })).toBeVisible();
  const keyword = table(page).locator("tr.th-kw-row", { hasText: "ageing" });
  await keyword.hover();
  await keyword.getByRole("button", { name: /^Add ageing to the project$/ }).click();
  await expect(keyword.getByRole("button", { name: /is in the project\. Remove it$/ })).toBeVisible();
});

test("Taxonomy: a theme is created in a dialog with Includes and Excludes picked, never typed", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { main } = regions(page);
  const opener = main.getByRole("button", { name: "New theme" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "New theme" });
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Theme", "Includes", "Excludes"]);
  await expect(dialog.getByLabel("Theme name")).toBeFocused();
  await expect(dialog).toContainText("Saving adds a line to the theme’s history: what changed, who and when.");
  await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeVisible();

  // Escape does not close it; the corner Close does, and focus returns to what opened it.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByLabel("Theme name").fill("Thermal effects");
  await dialog.getByLabel("Parent theme").selectOption({ label: "Environment and ageing" });
  await dialog.getByLabel("Definition").fill("Temperature in the bond line.");
  const includes = dialog.getByRole("group", { name: "Includes", exact: true });
  const excludes = dialog.getByRole("group", { name: "Excludes", exact: true });
  await includes.getByLabel("ageing").check();
  // A keyword picked on one side is taken on the other.
  await expect(excludes.getByLabel("ageing")).toBeDisabled();
  await excludes.getByLabel("constant amplitude").check();
  await expect(includes.getByLabel("constant amplitude")).toBeDisabled();
  await expect(dialog.getByRole("group", { name: "Picked: Includes" })).toContainText("ageing");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();

  await expect(main.getByLabel("Taxonomy version")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(page, /^Thermal effects/)).toHaveAttribute("data-level", "1");
  const saved = await app.call("taxonomy.get", {}) as { themes: { label: string; includes: string[]; excludes: string[] }[] };
  const made = saved.themes.find((theme) => theme.label === "Thermal effects");
  expect(made?.includes).toEqual(["ageing"]);
  expect(made?.excludes).toEqual(["constant amplitude"]);
});

test("Taxonomy: More actions moves a theme and deletes it after saying what changes", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { dock } = regions(page);
  await row(page, /^Environment and ageing/).click();
  await dock.getByRole("button", { name: "More actions" }).click();
  const menu = dock.getByRole("menu", { name: "Theme actions" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Move up", "Move down", "Delete theme…"]);
  await expect(menu).toContainText("Each change is added to the theme’s history.");

  // Move down: the theme goes after Joints and the move is one line of the history; the view shows it.
  await menu.getByRole("menuitem", { name: "Move down" }).click();
  await expect.poll(() => table(page).locator("tr[data-theme-label]").evaluateAll((rows) => rows.map((tr) => (tr as HTMLElement).dataset.themeLabel))).toEqual(["Loading and spectra", "Variable amplitude", "Joints", "Environment and ageing"]);

  // Already last: the server refuses and the dock says so.
  await dock.getByRole("button", { name: "More actions" }).click();
  await dock.getByRole("menuitem", { name: "Move down" }).click();
  await expect(dock.getByRole("alert")).toContainText("last of its siblings");
  await dock.getByRole("button", { name: "More actions" }).click();
  await dock.getByRole("menuitem", { name: "Move up" }).click();
  await expect.poll(() => table(page).locator("tr[data-theme-label]").evaluateAll((rows) => rows.map((tr) => (tr as HTMLElement).dataset.themeLabel))).toEqual(["Loading and spectra", "Variable amplitude", "Environment and ageing", "Joints"]);

  // A theme with sub-themes cannot be deleted: the dialog says why and offers no deletion.
  await row(page, /^Loading and spectra/).click();
  await dock.getByRole("button", { name: "More actions" }).click();
  await dock.getByRole("menuitem", { name: "Delete theme…" }).click();
  const refused = page.getByRole("dialog", { name: "Delete Loading and spectra?" });
  await expect(refused.getByRole("alert")).toContainText("has child themes");
  await expect(refused.getByRole("button", { name: /^Delete/ })).toBeDisabled();
  await refused.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // A theme with sources says what becomes of them; Cancel changes nothing, Delete adds a line to the history.
  await row(page, /^Variable amplitude/).click();
  await dock.getByRole("button", { name: "More actions" }).click();
  await dock.getByRole("menuitem", { name: "Delete theme…" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Variable amplitude?" });
  await expect(dialog).toContainText("The theme is removed. The deletion is added to the taxonomy’s history.");
  await expect(dialog.getByRole("listitem")).toHaveText([/proposed assignments are withdrawn/]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, /^Variable amplitude/)).toHaveCount(1);
  await dock.getByRole("button", { name: "More actions" }).click();
  await dock.getByRole("menuitem", { name: "Delete theme…" }).click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, /^Variable amplitude/)).toHaveCount(0);
});

test("Taxonomy: History lists every change to the taxonomy, newest first, and each theme has its own", async ({ page, app }) => {
  await seed(app);
  await save(app, { id: "loading-and-spectra.variable-amplitude", label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude", "ageing"], excludes: [] });
  await openApp(page, app, "#/library/taxonomy");
  const { main, dock } = regions(page);
  const open = main.getByRole("button", { name: "History", exact: true });
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(main.getByRole("heading", { name: "History of the taxonomy" })).toBeHidden();
  await open.click();
  await expect(open).toHaveAttribute("aria-expanded", "true");
  const list = main.locator(".tx-log-list");
  await expect(list.getByRole("listitem")).toHaveCount(5);
  await expect(list.getByRole("listitem").first()).toContainText("Variable amplitude");
  await expect(list.locator("ins").first()).toHaveText("ageing");
  await expect(list.locator("del").first()).toHaveText("constant amplitude");
  await main.getByRole("button", { name: "Close the history" }).click();
  await expect(main.getByRole("heading", { name: "History of the taxonomy" })).toBeHidden();
  await expect(open).toBeFocused();

  // The theme's own history: its lines, newest first.
  await row(page, /^Variable amplitude/).click();
  const hist = dock.getByRole("region", { name: /^History/ });
  await expect(hist).toContainText("Includes changed, Excludes changed");
});

test("Taxonomy: the articles of a theme, five then all, a title opens the reference, Confirm and Move to… per row", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { dock } = regions(page);
  await row(page, /^Variable amplitude/).click();
  const articles = dock.getByRole("list", { name: "Articles in this theme" });
  await expect(dock.getByRole("heading", { name: /^Articles in this theme/ })).toContainText("6");
  await expect(articles.getByRole("listitem")).toHaveCount(5);
  const more = dock.getByRole("button", { name: "Show all 6" });
  await more.click();
  await expect(articles.getByRole("listitem")).toHaveCount(6);
  await dock.getByRole("button", { name: "Show fewer" }).click();
  await expect(articles.getByRole("listitem")).toHaveCount(5);

  // A title opens the reference in a dialog.
  await articles.getByRole("button", { name: /^Taxonomy journey source/ }).first().click();
  const reference = page.getByRole("dialog");
  await expect(reference.getByRole("button", { name: "Close" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reference).toBeVisible();
  await reference.getByRole("button", { name: "Close" }).click();
  await expect(reference).toHaveCount(0);

  // Confirm turns the first row into Confirmed; Move to… opens the move picker.
  const title = (await articles.getByRole("listitem").first().locator(".as-title").textContent()) ?? "";
  await articles.getByRole("listitem").first().getByRole("button", { name: "Confirm" }).click();
  // Confirmed rows sort after the ones still waiting for a person, so it is the sixth now.
  await dock.getByRole("button", { name: "Show all 6" }).click();
  const confirmed = articles.getByRole("listitem").filter({ hasText: title });
  await expect(confirmed.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(confirmed.getByRole("button", { name: "Confirm" })).toHaveCount(0);
  const second = articles.getByRole("listitem").nth(1);
  await second.getByRole("button", { name: "Move to…" }).click();
  await expect(second.getByRole("combobox", { name: "Move to theme" })).toBeVisible();
});

test("Taxonomy: Add article… confirms library sources in the theme by hand; the column help and the counts follow the list", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { main, dock } = regions(page);
  await expect(main.locator("#column-help")).toContainText("Confirmed = sources a person placed in the theme: confirmed from a proposal, moved here, or added by hand.");
  await expect(table(page).getByRole("columnheader", { name: "Confirmed" })).toHaveAttribute("title", "Sources a person placed in the theme");
  await row(page, /^Variable amplitude/).click();
  const heading = dock.getByRole("heading", { name: /^Articles in this theme/ });
  await expect(heading).toContainText("6");
  await expect(dock.getByRole("region", { name: /^Articles in this theme/ })).toContainText("0 confirmed · 6 proposed");

  const opener = dock.getByRole("button", { name: "Add article…" });
  await expect(opener).toHaveAttribute("aria-haspopup", "dialog");
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Add articles to Variable amplitude" });
  await expect(dialog).toContainText("Sources you add become confirmed in this theme.");
  const add = dialog.getByRole("button", { name: "Add", exact: true });
  await expect(add).toBeDisabled();
  await dialog.getByRole("searchbox", { name: "Filter Sources of the library" }).fill("no such title");
  await expect(dialog.getByText("No source matches.")).toBeVisible();
  await dialog.getByRole("searchbox", { name: "Filter Sources of the library" }).fill("journey source 7");
  await dialog.getByRole("group", { name: "Sources of the library" }).getByLabel(/Taxonomy journey source 7/).check();
  await expect(dialog.getByRole("group", { name: "Picked: Sources of the library" })).toContainText("Taxonomy journey source 7");
  await dialog.getByRole("button", { name: "Add 1" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(dock.getByRole("region", { name: /^Articles in this theme/ })).toContainText("1 confirmed · 6 proposed");

  // A source already confirmed here cannot be picked again.
  await opener.click();
  await dialog.getByRole("searchbox", { name: "Filter Sources of the library" }).fill("journey source 7");
  await expect(dialog.getByLabel(/Taxonomy journey source 7/)).toBeDisabled();
  await expect(dialog).toContainText("Already confirmed here");
});

test("Taxonomy: what a person does to sources is in the theme's History and in the History of the taxonomy, with who and when", async ({ page, app }) => {
  await seed(app);
  await openApp(page, app, "#/library/taxonomy");
  const { main, dock } = regions(page);
  await row(page, /^Variable amplitude/).click();

  // Add article…: two sources by hand.
  await dock.getByRole("button", { name: "Add article…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add articles to Variable amplitude" });
  await dialog.getByRole("searchbox", { name: "Filter Sources of the library" }).fill("journey source 7");
  await dialog.getByRole("group", { name: "Sources of the library" }).getByLabel(/Taxonomy journey source 7/).check();
  await dialog.getByRole("searchbox", { name: "Filter Sources of the library" }).fill("journey source 5");
  await dialog.getByRole("group", { name: "Sources of the library" }).getByLabel(/Taxonomy journey source 5/).check();
  await dialog.getByRole("button", { name: "Add 2" }).click();
  await expect(dialog).toHaveCount(0);

  const hist = dock.getByRole("region", { name: /^History/ });
  await expect(hist).toContainText("Added 2 sources by hand");
  await expect(hist).not.toContainText("Deleted");

  // Confirm one proposal, then move another to a second theme.
  const articles = dock.getByRole("list", { name: "Articles in this theme" });
  await articles.getByRole("listitem").filter({ has: page.getByText("Proposed", { exact: true }) }).first().getByRole("button", { name: "Confirm" }).click();
  await expect(hist).toContainText(/Confirmed Taxonomy journey source \d/);
  const other = articles.getByRole("listitem").filter({ has: page.getByText("Proposed", { exact: true }) }).first();
  const moved = (await other.locator(".as-title").textContent()) ?? "";
  await other.getByRole("button", { name: "Move to…" }).click();
  await other.getByRole("combobox", { name: "Move to theme" }).selectOption({ label: "Environment and ageing" });
  await other.getByRole("button", { name: "Move", exact: true }).click();
  await expect(hist).toContainText(`Moved ${moved} from Variable amplitude to Environment and ageing`);

  // The theme's History: the words, who, the day.
  // The fixture pins the day, so the date is asserted by its shape and the actor by name.
  const stamp = /\d{4}-\d{2}-\d{2}/;
  await expect(hist).toContainText(new RegExp(`${stamp.source}\\s*Added 2 sources by hand · \\S+`));

  // The History of the taxonomy: the same lines, none drawn as a removed theme.
  await main.getByRole("button", { name: "History", exact: true }).click();
  const log = main.locator("#tx-log .tx-log-list");
  const added = log.getByRole("listitem").filter({ hasText: "Added 2 sources by hand" });
  await expect(added).toHaveCount(1);
  await expect(added).toContainText(new RegExp(`Added 2 sources by hand · \\S+ · ${stamp.source}`));
  await expect(added).not.toContainText("removed");
  await expect(added.locator(".tx-log-mark")).toHaveAttribute("aria-label", "Assigned");
  await expect(log.getByRole("listitem").filter({ hasText: /^.?\s*Confirmed Taxonomy journey source/ })).toHaveCount(1);
  await expect(log.getByRole("listitem").filter({ hasText: `Moved ${moved} from Variable amplitude to Environment and ageing` })).toHaveCount(1);
  await expect(log.locator(".is-removed")).toHaveCount(0);
});
