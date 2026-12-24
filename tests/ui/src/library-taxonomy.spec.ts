import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { recordExpansion } from "../../../packages/harness/dist/index.js";
import { importBibliography } from "./bibliography-seed.ts";
import { type LibraryApp, openApp, seedDiscover, test } from "./library-app.ts";

// Taxonomy (taxonomy.html) and the page of a theme (taxonomy-theme.html): the themes of one library as a tree, what a
// theme includes and excludes, and the references that wait for a person or that a person confirmed.
const main = (page: Page) => page.getByRole("main", { name: "Taxonomy", exact: true });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const table = (page: Page) => page.getByRole("table", { name: "Themes and their references", exact: true });
const row = (page: Page, name: string) => table(page).locator(`tr[data-theme-label="${name}"]`);
const confirmed = (page: Page, name: string) => row(page, name).locator("td").nth(1);
const due = (page: Page, name: string) => row(page, name).locator("td").nth(2);
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });
const theme = async (page: Page, item: string) => {
  await dock(page).getByRole("button", { name: "More about this theme" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
const more = async (page: Page, item: string) => {
  await main(page).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
const filter = async (page: Page, item: string) => {
  await main(page).getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("menuitemcheckbox", { name: item }).click();
  await page.keyboard.press("Escape");
};
const order = (page: Page) => table(page).locator("tr[data-theme-label]").evaluateAll((rows) => rows.map((element) => (element as HTMLElement).dataset.themeLabel));
const save = (app: LibraryApp, value: object) => app.call("taxonomy.theme.save", { theme: value });

/** Seven references carry "variable amplitude" (one also "constant amplitude", which its theme excludes), two "ageing". */
async function seed(app: LibraryApp): Promise<void> {
  const keywords = [...Array(4).fill("variable amplitude"), "variable amplitude, ageing", "variable amplitude, ageing", "variable amplitude, constant amplitude"];
  await writeFile(
    join(app.fixture.projectDir, "taxonomy.bib"),
    keywords
      .map((words, index) => `@article{tx-${index + 1},\n  title={Taxonomy journey source ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/taxonomy-journey.${index + 1}},\n  keywords={${words}}\n}`)
      .join("\n\n"),
  );
  await importBibliography(app, "taxonomy.bib", "thesis");
  await save(app, { label: "Loading and spectra", definition: "How the load history is described." });
  await save(app, { label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude"], excludes: ["constant amplitude"] });
  await save(app, { label: "Environment and ageing", definition: "Ageing of the adhesive.", includes: ["ageing"] });
  await save(app, { label: "Joints", definition: "Bonded joints." });
}
const open = async (page: Page, app: LibraryApp) => {
  await openApp(page, app, "#/library/taxonomy");
  await expect(due(page, "Variable amplitude")).toHaveText("6");
};

test("Taxonomy: one tree with its counts, folded and walked with the keys, its keywords shown when asked for", async ({ page, app }) => {
  await seed(app);
  await open(page, app);
  await expect(table(page).getByRole("columnheader")).toHaveText(["Theme", "References", "To confirm", "Project"]);
  await row(page, "Loading and spectra").getByRole("button", { name: "Fold Loading and spectra" }).click();
  await expect(row(page, "Variable amplitude")).toHaveCount(0);
  await row(page, "Loading and spectra").getByRole("button", { name: "Unfold Loading and spectra" }).click();
  await row(page, "Loading and spectra").click();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Variable amplitude")).toBeFocused();
  await expect(dock(page).getByRole("heading", { level: 2, name: "Variable amplitude" })).toBeVisible();

  // What is in no theme has its place at the end, folded.
  await expect(table(page).locator(".tx-rest-row")).toHaveCount(0);
  await more(page, "Unfold all");
  await expect(table(page).locator(".tx-rest-row .cell-title")).toHaveText(["None of the themes", "Another subject", "Unclear", "Not sorted yet", "Not looked at"]);
  await more(page, "Fold all");
  await expect(table(page).locator(".tx-rest-row")).toHaveCount(0);
  await more(page, "Unfold all");

  await filter(page, "Show keywords");
  const keyword = table(page).locator("tr.th-kw-row", { hasText: "ageing" });
  await expect(keyword.locator("td").nth(1)).toHaveText("2");
  await keyword.click();
  await expect(dock(page).getByRole("heading", { level: 2, name: "ageing" })).toBeVisible();
  // The way back to its theme.
  await page.locator("#kd-back-button").click();
  await expect(dock(page).getByRole("heading", { level: 2, name: "Environment and ageing" })).toBeVisible();

  await filter(page, "Count confirmed only");
  await expect(due(page, "Variable amplitude")).toHaveText("");
  await main(page).getByRole("searchbox", { name: "Filter themes" }).fill("ageing");
  await expect.poll(() => order(page)).toEqual(["Environment and ageing"]);
});

test("Taxonomy: a theme is written with its keywords picked, checked, edited, moved and deleted, and Undo brings it back", async ({ page, app }) => {
  await seed(app);
  await open(page, app);
  await main(page).getByRole("button", { name: "New theme" }).click();
  const creating = dialog(page, "New theme");
  await expect(creating.getByLabel("Theme name")).toBeFocused();
  await creating.getByRole("button", { name: "Save", exact: true }).click();
  await expect(creating.getByRole("alert")).toHaveText("A theme needs a name.");
  await creating.getByLabel("Theme name").fill("environment AND ageing");
  await creating.getByLabel("Definition").fill("Temperature in the bond line.");
  await creating.getByRole("button", { name: "Save", exact: true }).click();
  await expect(creating.getByRole("alert")).toContainText("already a theme named “Environment and ageing”");
  await creating.getByLabel("Theme name").fill("Thermal effects");
  await creating.getByLabel("Parent theme").selectOption({ label: "Environment and ageing" });
  // A keyword picked on one side is taken on the other.
  const includes = creating.getByRole("group", { name: "Includes", exact: true });
  const excludes = creating.getByRole("group", { name: "Excludes", exact: true });
  await includes.getByRole("checkbox", { name: /^ageing/ }).check();
  await expect(excludes.getByRole("checkbox", { name: /^ageing/ })).toBeDisabled();
  await excludes.getByRole("checkbox", { name: /^constant amplitude/ }).check();
  await creating.getByRole("button", { name: "Save", exact: true }).click();
  await expect(creating).toHaveCount(0);
  await expect(row(page, "Thermal effects")).toHaveAttribute("data-level", "1");
  await expect(row(page, "Thermal effects")).toHaveAttribute("aria-selected", "true");

  await dock(page).getByRole("button", { name: "Edit…", exact: true }).click();
  const editing = page.getByRole("dialog");
  await editing.getByLabel("Theme name").fill("Discarded");
  await editing.getByRole("button", { name: "Cancel", exact: true }).click();
  await dock(page).getByRole("button", { name: "Edit…", exact: true }).click();
  await expect(editing.getByLabel("Theme name")).toHaveValue("Thermal effects");
  await editing.getByLabel("Theme name").fill("Temperature");
  await editing.getByRole("button", { name: "Save", exact: true }).click();
  await expect(row(page, "Temperature")).toHaveCount(1);

  await row(page, "Joints").click();
  await theme(page, "Move up");
  await expect.poll(() => order(page)).toEqual(["Loading and spectra", "Variable amplitude", "Joints", "Environment and ageing", "Temperature"]);
  await undo(page).click();
  await expect.poll(() => order(page)).toEqual(["Loading and spectra", "Variable amplitude", "Environment and ageing", "Temperature", "Joints"]);

  // Deleting a theme says what it does first; the themes below it go to the top level.
  await row(page, "Loading and spectra").click();
  await theme(page, "Delete theme…");
  const deleting = dialog(page, "Delete Loading and spectra?");
  await expect(deleting.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(deleting.getByRole("listitem")).toHaveText(["1 theme below it moves to the top level"]);
  await deleting.getByRole("button", { name: "Delete theme", exact: true }).click();
  await expect(row(page, "Loading and spectra")).toHaveCount(0);
  await expect(row(page, "Variable amplitude")).toHaveAttribute("data-level", "0");
  await undo(page).click();
  await expect(row(page, "Variable amplitude")).toHaveAttribute("data-level", "1");
});

test("Taxonomy: a reference is confirmed, moved and added by hand, and the history says who and when", async ({ page, app }) => {
  await seed(app);
  await open(page, app);
  await row(page, "Variable amplitude").click();
  const waiting = dock(page).locator("#as-proposed > li");
  await dock(page).locator("summary", { hasText: "To confirm" }).click();
  await expect(waiting).toHaveCount(3);
  await dock(page).getByRole("button", { name: "Show all 6" }).click();
  await expect(waiting).toHaveCount(6);
  // A title opens the reference.
  await waiting.first().getByRole("button", { name: /^Taxonomy journey source/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();

  await waiting.first().getByRole("button", { name: /^Confirm / }).click();
  await expect(confirmed(page, "Variable amplitude")).toHaveText("1");
  await expect(due(page, "Variable amplitude")).toHaveText("5");

  // Every Move… can be pressed: it lay under the actions of the next row.
  for (const at of [0, 1, 4]) {
    await waiting.nth(at).getByRole("button", { name: /^Move… / }).click();
    await dialog(page, "Move to another theme").getByRole("button", { name: "Cancel" }).click();
  }
  await waiting.first().getByRole("button", { name: /^Move… / }).click();
  const moving = dialog(page, "Move to another theme");
  await expect(moving.getByLabel("Theme", { exact: true }).locator("option")).toHaveText(["Loading and spectra", "Environment and ageing", "Joints", "None of the themes", "Another subject", "Unclear"]);
  await moving.getByLabel("Theme", { exact: true }).selectOption({ label: "Joints" });
  await moving.getByRole("button", { name: "Move", exact: true }).click();
  await expect(confirmed(page, "Joints")).toHaveText("1");
  await expect(due(page, "Variable amplitude")).toHaveText("4");
  await undo(page).click();
  await expect(confirmed(page, "Joints")).toHaveText("0");
  await expect(due(page, "Variable amplitude")).toHaveText("5");

  await theme(page, "Add references…");
  const adding = dialog(page, "Add references");
  await adding.getByRole("searchbox", { name: "Filter references" }).fill("journey source 7");
  await adding.getByRole("checkbox", { name: /Taxonomy journey source 7/ }).check();
  await adding.getByRole("button", { name: "Add 1", exact: true }).click();
  await expect(adding).toHaveCount(0);
  await expect(confirmed(page, "Variable amplitude")).toHaveText("2");
  await theme(page, "Add references…");
  await adding.getByRole("searchbox", { name: "Filter references" }).fill("journey source 7");
  await expect(adding.getByRole("checkbox", { name: /Taxonomy journey source 7/ })).toBeDisabled();
  await adding.getByRole("button", { name: "Cancel" }).click();

  // The history of the theme, and that of all of them.
  await theme(page, "History…");
  const history = page.getByRole("dialog", { name: /^History/ });
  await expect(history).toContainText("Taxonomy journey source 7");
  await expect(history).toContainText(/\d{4}-\d{2}-\d{2}|\d+ \w+ \d{4}/);
  await history.getByRole("button", { name: "Close" }).first().click();
  await more(page, "History…");
  await expect(history).toContainText("Environment and ageing");
  await history.getByRole("button", { name: "Close" }).first().click();

  await page.reload();
  await expect(confirmed(page, "Variable amplitude")).toHaveText("2");
});

test("Taxonomy: the page of a theme lists its references and its coverage; a theme and its keywords join the project", async ({ page, app }) => {
  await seed(app);
  await save(app, { id: "loading-and-spectra.variable-amplitude", label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude", "ageing"], excludes: ["constant amplitude"] });
  const { keys } = seedDiscover(app);
  const doi = (n: number) => `10.5555/taxonomy-journey.${n}`;
  recordExpansion(app.fixture.projectDir, {
    ts: "2026-12-24T10:00:00.000Z", libraryId: "thesis", direction: "references", depth: 1, budget: 50, used: 7, seeds: 7, stoppedBy: "done",
    candidates: [
      { key: keys[0]!, citedBy: 3, cites: 0, depth: 1, citedByDois: [doi(1), doi(2), doi(3)] },
      { key: keys[1]!, citedBy: 1, cites: 0, depth: 1, citedByDois: [doi(1)] },
    ],
  });
  await open(page, app);
  await row(page, "Joints").hover();
  await row(page, "Joints").getByRole("button", { name: "Add Joints to the project" }).click();
  await expect(row(page, "Joints").getByText("In project", { exact: true })).toBeAttached();
  await filter(page, "In this project");
  await expect.poll(() => order(page)).toEqual(["Joints"]);
  await filter(page, "In this project");

  await row(page, "Variable amplitude").dblclick();
  await expect(page).toHaveURL(/#\/library\/theme\/thesis\/loading-and-spectra\.variable-amplitude$/);
  const place = page.getByRole("main");
  await expect(place.getByRole("heading", { level: 1, name: "Variable amplitude" })).toBeVisible();
  await place.getByRole("button", { name: /^Confirm Taxonomy journey source/ }).first().click();
  await expect(place.getByRole("button", { name: /^Confirm Taxonomy journey source/ })).toHaveCount(5);
  await place.getByRole("tab", { name: /^Coverage/ }).click();
  await expect(place).toContainText("About this library, not about the field.");
  // What the last walk of references says is missing, and the keyword with the fewest references.
  await expect(place).toContainText("1 work is cited here but is not in the library");
  await expect(place).toContainText("Only 2 references about ageing");
  await place.getByRole("link", { name: /Taxonomy/ }).first().click();
  await expect(confirmed(page, "Variable amplitude")).toHaveText("1");
});

test("Taxonomy: a library that cannot be written shows its themes and says why nothing changes; no model, no suggestions", async ({ page, app }) => {
  await seed(app);
  await open(page, app);
  await more(page, "Suggest themes…");
  await dialog(page, "Suggest themes").getByRole("button", { name: "Start" }).click();
  await expect(dialog(page, "Suggest themes").getByRole("alert")).toContainText("Settings › Models");
  await dialog(page, "Suggest themes").getByRole("button", { name: "Cancel" }).click();
  await page.locator("#kt-scope-button").click();
  await page.getByRole("menuitemradio", { name: /Read-only/ }).click();
  await expect(page.locator("#tx-locked")).toContainText("You can choose its themes for this project, but not change them.");
  await expect(main(page).getByRole("button", { name: "New theme" })).toBeDisabled();
});

test("Taxonomy: a theme takes its keywords to the search builder of Discover", async ({ page, app }) => {
  await seed(app);
  await open(page, app);
  await row(page, "Variable amplitude").click();
  await theme(page, "Search literature with it…");
  await expect(page).toHaveURL(/#\/discover/);
  await expect(page.getByRole("main")).toContainText("Variable amplitude");
});
