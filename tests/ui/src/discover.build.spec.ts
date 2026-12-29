import { expect } from "@playwright/test";
import { field, found, only, options, row, search, sent, startFrom, term, text } from "./discover-app.ts";
import { openApp, seedDiscover, startLibraryApp, test, watch } from "./library-app.ts";

const vocabulary = "Your vocabulary";
const say = "#qb-say";
const app_ = { libraryId: "thesis" };
/** The library's own data: the fixture's keywords ("meshes", "solvers") and authors, plus a preferred term and themes made through the server. */
async function seedVocabulary(app: { call(method: string, params: object): Promise<unknown> }) {
  await app.call("vocabulary.concept.bind", { forms: ["meshe", "solver"], preferredLabel: "numerical grid", ...app_ });
  await app.call("keywords.manual.create", { label: "boundary layer", ...app_ });
  const { themeId } = (await app.call("taxonomy.theme.save", { theme: { label: "Discretisation", definition: "Meshes and solvers.", includes: ["meshe", "solver"] }, ...app_ })) as { themeId?: string };
  const id = themeId ?? ((await app.call("taxonomy.get", app_)) as { themes: { id: string; label: string }[] }).themes.find((theme) => theme.label === "Discretisation")?.id;
  await app.call("taxonomy.theme.save", { theme: { label: "Flow near walls", definition: "Layers.", includes: ["boundary layer"], parentId: id }, ...app_ });
}

test("Build: concepts, and / or, what is left out, and the same search as text", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await expect(search(page)).toBeDisabled();
  await expect(page.locator(say)).toContainText("Add a word to search for.");
  // The text is folded: who wants to write it opens it.
  await expect(page.getByRole("textbox", { name: "The search as text" })).toBeHidden();
  await term(page, "cohesive zone");
  await term(page, "CZM");
  await expect(field(page)).toBeFocused();
  await page.getByRole("button", { name: "Add a concept" }).click();
  await expect(field(page, "Concept 2")).toBeFocused();
  await term(page, "fatigue", "Concept 2");
  await page.getByRole("button", { name: "Add a concept" }).click();
  await term(page, "delamination", "Concept 3");
  const code = await text(page);
  await expect(code).toHaveValue('("cohesive zone" OR CZM)\nAND fatigue\nAND delamination');
  const join = row(page, "Concept 3").getByRole("button", { name: "Joined with and. Change" });
  await join.focus();
  await page.keyboard.press("Enter");
  await expect(code).toHaveValue('("cohesive zone" OR CZM)\nAND fatigue\nOR delamination');
  await expect(row(page, "Concept 3").getByRole("button", { name: "Joined with or. Change" })).toBeFocused();
  await expect(page.locator(say)).toContainText("“and” is applied before “or”.");
  // A chain with "or" is bracketed, so what is left out is left out of all of it.
  await row(page, "Concept 2").getByRole("button", { name: /^fatigue/ }).click();
  await page.getByRole("menuitem", { name: "Leave it out" }).click();
  await expect(row(page, "Leave out")).toContainText("fatigue");
  await expect(code).toHaveValue('(("cohesive zone" OR CZM)\nOR delamination)\nNOT fatigue');
  await row(page, "Leave out").getByRole("button", { name: /^fatigue/ }).click();
  await page.getByRole("menuitem", { name: "Search for it" }).click();
  await expect(row(page, "Leave out")).toHaveCount(0);
  await expect(code).toHaveValue(/fatigue/);
  await expect(code).not.toHaveValue(/NOT/);
  await row(page, "Concept 1").getByRole("button", { name: "Remove Concept 1" }).click();
  await expect(code).not.toHaveValue(/cohesive/);
});

test("Build: the menu of a term has its field, its removal, and closes with Escape on the term", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await term(page, "wave");
  const chip = row(page, "Concept 1").getByRole("button", { name: /^wave/ });
  await chip.focus();
  await page.keyboard.press("Enter");
  await expect(chip).toHaveAttribute("aria-expanded", "true");
  // Near the edge of the page the menu opens to the other side: none of it is cut off.
  const left = (of: string) => page.locator(of).evaluate((el) => el.getBoundingClientRect().left);
  expect(await left(".qb-menu")).toBeGreaterThanOrEqual(await left("main"));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(chip).toBeFocused();
  await chip.click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const code = await text(page);
  await expect(code).toHaveValue("title:wave");
  await expect(row(page, "Concept 1")).toContainText("title only");
  await chip.click();
  await page.getByRole("menuitem", { name: "Remove", exact: true }).click();
  await expect(code).toHaveValue("");
  await expect(field(page)).toBeFocused();
});

test("Build: a typo, a preferred term, a theme with the themes below it, and an author come from the person's vocabulary", async ({ page, app }) => {
  await seedVocabulary(app);
  await openApp(page, app, "#/discover/build");
  const list = page.getByRole("menu", { name: "Suggestions" });
  await field(page).fill("bondary layr");
  await expect(list.getByRole("menuitem", { name: /^boundary layer/ })).toContainText("Keyword");
  // What was typed can always be searched, in each field.
  await expect(list.getByRole("menuitem", { name: /“bondary layr”/ })).toHaveCount(4);
  await list.getByRole("menuitem", { name: /^boundary layer/ }).click();
  const code = await text(page);
  await expect(code).toHaveValue('"boundary layer"');
  await row(page, "Concept 1").getByRole("button", { name: "Remove Concept 1" }).click();
  // A theme searches its keywords and those of the themes below it, not its own name.
  await field(page).fill("discret");
  await expect(list.getByRole("menuitem", { name: /Discretisation/ })).toContainText("Theme");
  await list.getByRole("menuitem", { name: /Discretisation/ }).click();
  for (const word of [/meshes/, /solvers/, /"boundary layer"/, /"numerical grid"/]) await expect(code).toHaveValue(word);
  await expect(code).not.toHaveValue(/Discretisation/);
  // One of its words can be unticked, and not the last one.
  const chip = row(page, "Concept 1").getByRole("button", { name: /^Discretisation/ });
  await chip.click();
  await page.getByRole("menu").getByRole("checkbox", { name: "solvers" }).uncheck();
  await expect(code).not.toHaveValue(/solvers/);
  await page.keyboard.press("Escape");
  await expect(chip).toContainText("3 words");
  // Without the synonyms, a preferred term is its own name.
  await row(page, "Concept 1").getByRole("button", { name: "Remove Concept 1" }).click();
  await field(page).fill("numerical");
  await expect(list.getByRole("menuitem", { name: /^numerical grid/ })).toContainText("Preferred term");
  await list.getByRole("menuitem", { name: /^numerical grid/ }).click();
  await expect(code).toHaveValue('("numerical grid" OR meshes OR solvers)');
  await page.getByRole("checkbox", { name: "Add the synonyms of my vocabulary" }).uncheck();
  await expect(code).toHaveValue('"numerical grid"');
  // An author sets the author field; the arrows reach the suggestion from the field.
  await field(page).fill("Lovelace");
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("menuitem", { name: /^Ada Lovelace/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(code).toHaveValue('("numerical grid" OR author:"Ada Lovelace")');
  await field(page).fill("crack");
  await field(page).press("Escape");
  await expect(list).toHaveCount(0);
  await expect(field(page)).toHaveValue("crack");
});

test("Build: the vocabulary beside the search is ticked and added as one concept, as several, or left out", async ({ page, app }) => {
  await seedVocabulary(app);
  await openApp(page, app, "#/discover/build");
  const beside = page.getByRole("complementary", { name: vocabulary });
  await beside.getByRole("button", { name: "All libraries" }).click();
  await expect(beside.getByRole("status")).toHaveText("Nothing ticked");
  await expect(beside.getByRole("button", { name: "Add as a concept" })).toBeDisabled();
  await beside.getByRole("checkbox", { name: "Discretisation" }).check();
  await beside.getByRole("searchbox", { name: "Find in your vocabulary" }).fill("boundary");
  await beside.getByRole("checkbox", { name: "boundary layer" }).first().check();
  await expect(beside.getByRole("status")).toHaveText("2 ticked");
  await beside.getByRole("button", { name: "One concept each (and)" }).click();
  await expect(row(page, "Concept 1")).toContainText("Discretisation");
  await expect(row(page, "Concept 2")).toContainText("boundary layer");
  await expect(beside.getByRole("status")).toHaveText("Nothing ticked");
  await beside.getByRole("checkbox", { name: "boundary layer" }).first().check();
  await beside.getByRole("button", { name: "Leave out" }).click();
  await expect(row(page, "Leave out")).toContainText("boundary layer");
  await beside.getByRole("searchbox").fill("nothing like this");
  await expect(beside).toContainText("Nothing with that word. You can still type it in the search.");
});

test("Build: a word that is not in the vocabulary can be added to it", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await term(page, "scarf repair");
  await row(page, "Concept 1").getByRole("button", { name: /^scarf repair/ }).click();
  await page.getByRole("menuitem", { name: "Add it to my vocabulary…" }).click();
  await expect(page).toHaveURL(/#\/library\/keywords/);
  await expect(page.getByRole("dialog").getByRole("textbox").first()).toHaveValue("scarf repair");
});

test("Build: the text can be written by hand; what cannot be read or shown as rows is said", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  const code = await text(page);
  await code.fill('("adhesive joint" OR bonding) AND title:fatigue NOT bolted');
  await expect(row(page, "Concept 1")).toContainText("adhesive joint");
  await expect(row(page, "Concept 2")).toContainText("title only");
  await expect(row(page, "Leave out")).toContainText("bolted");
  await expect(search(page)).toBeEnabled();
  await code.fill('"adhesive joint');
  await expect(page.locator(say)).toHaveText("This cannot be read yet: look for a missing quote, bracket or word.");
  await expect(search(page)).toBeDisabled();
  await code.fill("(a AND b OR c) AND d");
  await expect(page.locator(say)).toContainText("This search runs as written. It is too nested to show as rows.");
  await expect(search(page)).toBeEnabled();
  // Closed, nothing would say what runs.
  await page.locator("#qb-fold > summary").click();
  await expect(code).toBeVisible();
});

test("Build: each source that cannot run the search is named with its reason", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await term(page, "mesh");
  await expect(page.locator(say)).toHaveText("Every source chosen can run this search.");
  await (await text(page)).fill("(title:mesh OR wave) AND flow");
  await expect(page.locator(say)).toHaveText(
    "Not asked with this search: OpenAlex (it cannot mix fields in one concept, or leave out by field); Crossref (it takes only words joined by “and”); Semantic Scholar (it cannot search in one field).",
  );
  // Only the sources that are ticked are spoken of.
  await options(page).getByRole("checkbox", { name: "OpenAlex" }).uncheck();
  await options(page).getByRole("checkbox", { name: "Crossref" }).uncheck();
  await expect(page.locator(say)).toHaveText("Not asked with this search: Semantic Scholar (it cannot search in one field).");
});

test("Build: what is sent is the text, with the sources, the years and the works from each, and it is all there afterwards", async ({ page }) => {
  const app = await startLibraryApp({ discoverOnline: true });
  try {
    const calls = sent(page);
    await openApp(page, app, "#/discover/build");
    await term(page, "mesh");
    await expect(options(page).getByRole("checkbox")).toHaveCount(8);
    await only(page, "OpenAlex");
    await options(page).getByRole("combobox", { name: "From year" }).selectOption("2018");
    await options(page).getByRole("combobox", { name: "To year" }).selectOption("2022");
    await options(page).getByRole("spinbutton", { name: "From each source" }).fill("30");
    await search(page).click();
    await expect(found(page)).toContainText("Online fixture paper");
    const searches = calls.filter(({ method }) => method === "discover.search");
    expect(searches).toHaveLength(1);
    expect(searches[0]?.params).toMatchObject({ query: "mesh", providers: ["openalex"], yearFrom: 2018, yearTo: 2022, limit: 30, expansion: "none" });
    await expect(page.getByRole("heading", { level: 1, name: "mesh" })).toBeVisible();
    await expect(page.locator(".lit-head")).toContainText("2018–2022 · 1 found");
    await page.getByRole("button", { name: "See and edit the search" }).click();
    await expect(row(page, "Concept 1")).toContainText("mesh");
    await expect(options(page).getByRole("combobox", { name: "From year" })).toHaveValue("2018");
    await expect(options(page).getByRole("checkbox", { name: "Crossref" })).not.toBeChecked();
    await startFrom(page, "A question").click();
    await startFrom(page, "Build a search").click();
    await expect(row(page, "Concept 1")).toContainText("mesh");
  } finally {
    await app.close();
  }
});

test("Build: a first year after the last one, or no source, cannot be searched, and says why", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await term(page, "mesh");
  await options(page).getByRole("combobox", { name: "From year" }).selectOption("2024");
  await options(page).getByRole("combobox", { name: "To year" }).selectOption("2020");
  await expect(search(page)).toBeDisabled();
  await expect(search(page)).toHaveAccessibleDescription("The first year is after the last one.");
  await options(page).getByRole("combobox", { name: "To year" }).selectOption("2025");
  await only(page);
  await expect(search(page)).toHaveAccessibleDescription("Choose at least one source.");
});

test("Build: a search of the agent opens in the builder, and the one being built comes back with Undo", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, "#/discover/build");
  await term(page, "mine");
  await page.goto(`${app.origin}/index.html#/discover/results/run/${run.id}`);
  await page.getByRole("button", { name: "See and edit the 3 searches" }).click();
  await page.getByRole("menuitem", { name: /^2\. / }).click();
  const code = await text(page);
  // The text stays as it was sent.
  await expect(code).toHaveValue('("cohesive zone model" OR "CZM" OR "S–N curve") AND "variable amplitude loading" AND ("adhesive joint" OR "bonded joint") NOT "bolted joint"');
  await expect(row(page, "Leave out")).toContainText("bolted joint");
  await expect(options(page).getByRole("combobox", { name: "From year" })).toHaveValue("2015");
  await expect(options(page).getByRole("checkbox", { name: "Crossref" })).not.toBeChecked();
  await expect(page.getByText("This search took the place of the one you were building.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Concept 1")).toContainText("mine");
  await expect(row(page, "Concept 2")).toHaveCount(0);
});

test("Build: a kept search with no first year does not take the one the form had", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, "#/discover/build");
  await options(page).getByRole("combobox", { name: "From year" }).selectOption("2018");
  await page.goto(`${app.origin}/index.html#/discover/results/run/${run.id}`);
  await page.getByRole("button", { name: "See and edit the 3 searches" }).click();
  await page.getByRole("menuitem", { name: /^3\. / }).click();
  await expect(options(page).getByRole("combobox", { name: "From year" })).toHaveValue("");
});

test("Build: a search of the agent that rows cannot show opens as text, and runs as written", async ({ page, app }) => {
  seedDiscover(app, '"mesh" OR NOT "wave"');
  await openApp(page, app, "#/discover/build-2");
  await expect(page.getByRole("textbox", { name: "The search as text" })).toHaveValue(/NOT/);
  await expect(page.locator(say)).toContainText("It is too nested to show as rows.");
});

test("Build: offline, each source says it was not asked and nothing is recorded", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/discover/build");
  await term(page, "mesh");
  await search(page).click();
  await page.getByRole("button", { name: "5 did not" }).click();
  const gave = page.getByRole("table", { name: "What each source gave" });
  await expect(gave.locator("tbody tr")).toHaveCount(5);
  await expect(gave).toContainText("Not asked: there is no network access");
  await expect(page.getByText("No source answered, so this does not say that nothing exists.")).toBeVisible();
  expect(await app.call("discover.runs", {})).toMatchObject({ runs: [] });
  expect(seen.forbidden).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("Build: a theme and several keywords chosen in Vocabulary open the builder with them", async ({ page, app }) => {
  await seedVocabulary(app);
  await openApp(page, app, "#/library/taxonomy");
  await page.getByRole("table", { name: "Themes and their references" }).getByRole("row", { name: /Discretisation/ }).click();
  await page.getByRole("complementary", { name: "Dock" }).getByRole("button", { name: /^More about this/ }).click();
  await page.getByRole("menuitem", { name: /Search literature/ }).click();
  await expect(page).toHaveURL(/#\/discover\/build$/);
  await expect(row(page, "Concept 1")).toContainText("Discretisation");
  await expect(await text(page)).toHaveValue(/"boundary layer"/);
});
