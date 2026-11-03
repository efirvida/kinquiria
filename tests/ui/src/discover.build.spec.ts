import { expect, type Page } from "@playwright/test";
import { openApp, seedDiscover, startLibraryApp, test } from "./library-app.ts";

const field = (page: Page) => page.getByRole("combobox", { name: "Add a term" });
const code = (page: Page) => page.locator("#qcode");
async function typeTerm(page: Page, text: string) {
  await field(page).fill(text);
  await field(page).press("Enter");
}
/** The library's own data: the fixture's keywords ("meshes", "solvers") and authors, plus a preferred term and a theme made through the server. */
async function seedVocabulary(app: { call(method: string, params: object): Promise<unknown> }) {
  await app.call("vocabulary.concept.bind", { forms: ["meshe", "solver"], preferredLabel: "numerical grid", libraryId: "thesis" });
  await app.call("keywords.manual.create", { label: "boundary layer", libraryId: "thesis" });
  await app.call("taxonomy.theme.save", { theme: { label: "Discretisation", definition: "Meshes and solvers.", includes: ["meshe", "solver"] }, libraryId: "thesis" });
}

test("Build: an empty builder says how to start, with an example", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  const how = page.locator("#qb-empty");
  await expect(how).toBeVisible();
  await expect(how).toContainText("Start with one word or phrase.");
  await expect(how).toContainText('"cohesive zone" AND fatigue');
  await expect(page.locator("#qb-help")).toHaveText("Terms in a group are alternatives (OR). Groups are required together (AND): click the AND between two groups to make it OR.");
  await expect(page.locator("#add-target")).toHaveText("to a new group");
  await typeTerm(page, "mesh");
  await expect(how).toBeHidden();
});

test("Build: free text, groups, the connector, NOT, and the typed line", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await typeTerm(page, "cohesive zone");
  await typeTerm(page, "fatigue");
  await expect(code(page)).toContainText('"cohesive zone"\nAND fatigue');
  await expect(page.locator(".cc.is-free")).toHaveCount(2);
  // Add term to this group: the second word becomes an alternative of the first group.
  await page.getByRole("button", { name: "Add term to this group: group 1" }).click();
  await expect(page.locator("#add-target")).toHaveText("to group 1");
  await expect(field(page)).toBeFocused();
  await typeTerm(page, "CZM");
  await expect(code(page)).toContainText('("cohesive zone" OR CZM)\nAND fatigue');
  await expect(page.locator("#add-target")).toHaveText("to a new group");
  // Add group: the next term starts a group of its own, joined by AND; the connector flips it to OR.
  await page.getByRole("button", { name: "Add group", exact: true }).click();
  await typeTerm(page, "delamination");
  await expect(code(page)).toContainText('AND delamination');
  const join = page.getByRole("button", { name: /^Group 3 is joined to the group before by AND/ });
  await join.click();
  await expect(code(page)).toContainText('AND fatigue\nOR delamination');
  await expect(page.getByRole("button", { name: /^Group 3 is joined to the group before by OR/ })).toContainText("OR");
  // NOT is a labelled button on the term, and it is pressed once the term is left out.
  const not = page.getByRole("button", { name: "Leave out works with fatigue (NOT)" });
  await expect(not).toHaveAttribute("aria-pressed", "false");
  await not.click();
  await expect(page.getByRole("button", { name: "Leave out works with fatigue (NOT)" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".qb-row.is-not .qb-op")).toHaveText("NOT");
  // An OR chain with a NOT is bracketed so the NOT leaves out from all of it.
  await expect(code(page)).toHaveText(/^\(\("cohesive zone" OR CZM\)\nOR delamination\)\nNOT fatigue\nin: title, abstract/);
  await page.getByRole("button", { name: "Leave out works with fatigue (NOT)" }).click();
  // Put back, it is a group of its own at the end of the groups to search.
  await expect(code(page)).toContainText('("cohesive zone" OR CZM)\nOR delamination\nAND fatigue');
});

test("Build: a keyword typed with a typo, a preferred term, a theme and an author come from the library", async ({ page, app }) => {
  await seedVocabulary(app);
  await openApp(page, app, "#/discover/build");
  await field(page).fill("bondary layr");
  const list = page.getByRole("listbox", { name: "Suggestions" });
  await expect(list.getByRole("group", { name: "Keywords" }).getByRole("option", { name: /boundary layer/ })).toContainText("Keyword");
  await expect(list.getByRole("group", { name: "Keywords" }).getByRole("option", { name: /boundary layer/ })).toContainText("0");
  await expect(list.getByRole("group", { name: "As typed" }).getByRole("option")).toHaveCount(4);
  await list.getByRole("option", { name: /boundary layer/ }).click();
  await expect(code(page)).toContainText('"boundary layer"');
  // A theme searches its keywords, not its own name.
  await field(page).fill("discret");
  await list.getByRole("option", { name: /Discretisation/ }).click();
  await expect(code(page)).toContainText('AND ("numerical grid" OR meshes OR solvers)');
  await expect(code(page)).not.toContainText("Discretisation");
  await expect(page.locator(".cc-labels").last()).toHaveText("numerical grid · meshes · solvers");
  // A preferred term brings its labels while Expansion is concepts.
  await field(page).fill("numerical");
  await expect(list.getByRole("option", { name: /numerical grid/ })).toContainText("Preferred term");
  await list.getByRole("option", { name: /numerical grid/ }).click();
  await expect(code(page)).toContainText('AND ("numerical grid" OR meshes OR solvers)');
  // An author sets the author field; the keyboard path picks it.
  await field(page).fill("Lovelace");
  await expect(field(page)).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("option", { selected: true })).toContainText("Ada Lovelace");
  await page.keyboard.press("Enter");
  await expect(code(page)).toContainText('author:"Ada Lovelace"');
  // Text as typed can be bound to a field of the typed query.
  await field(page).fill("wave");
  await list.getByRole("option", { name: /“wave”.*title only/ }).click();
  await expect(code(page)).toContainText("title:wave");
  await field(page).fill("crack");
  await field(page).press("Escape");
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await field(page).press("Enter");
  await expect(code(page)).toContainText("AND crack");
});

test("Build: the counts line follows the expansion and leaves pending proposals out", async ({ page, app }) => {
  await seedVocabulary(app);
  await openApp(page, app, "#/discover/build");
  await field(page).fill("numerical");
  await page.getByRole("listbox", { name: "Suggestions" }).getByRole("option", { name: /numerical grid/ }).click();
  const hint = page.locator("#exp-hint");
  await expect(hint).toHaveText("Declared with the query and recorded with the results: 1 concepts → 3 labels. 0 pending proposals are not used.");
  const expansion = page.getByRole("group", { name: "Expansion", exact: true });
  await expansion.getByRole("button", { name: "none", exact: true }).click();
  await expect(hint).toContainText("1 concepts → 1 labels.");
  await expect(code(page)).not.toContainText("solvers");
  await expansion.getByRole("button", { name: "concepts", exact: true }).click();
  await page.getByRole("button", { name: "Remove numerical grid from the query" }).click();
  await expect(hint).toContainText("0 concepts → 0 labels.");
});

test("Build: keyboard — Enter on the connector and on NOT, Escape closes the list", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await typeTerm(page, "alpha");
  await typeTerm(page, "beta");
  const join = page.getByRole("button", { name: /^Group 2 is joined/ });
  await join.focus();
  await page.keyboard.press("Enter");
  await expect(code(page)).toContainText("alpha\nOR beta");
  await page.getByRole("button", { name: "Leave out works with beta (NOT)" }).focus();
  await page.keyboard.press("Space");
  await expect(code(page)).toContainText("alpha\nNOT beta");
  await page.getByRole("button", { name: "Remove beta from the query" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".cc")).toHaveCount(1);
});

test("Build: providers and years are sent with the run and the results show like the other modes", async ({ page }) => {
  const app = await startLibraryApp({ discoverOnline: true });
  try {
    const searches: { providers: string[]; yearFrom: number; yearTo: number; expansion: string }[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/rpc") && request.postDataJSON().method === "discover.search") searches.push(request.postDataJSON().params);
    });
    await openApp(page, app, "#/discover/build");
    await typeTerm(page, "mesh");
    const providers = page.locator("#builder").getByRole("group", { name: "Providers", exact: true });
    await expect(providers.getByRole("checkbox")).toHaveCount(8); // the mockup draws six: the server also serves PubMed and IEEE Xplore
    for (const input of await providers.getByRole("checkbox").all()) if (await input.isEnabled()) await input.uncheck();
    await providers.getByRole("checkbox", { name: "OpenAlex", exact: true }).check();
    await page.locator("#y-from").selectOption("2018");
    await page.locator("#y-to").selectOption("2022");
    await expect(page.locator("#qcode")).toContainText("years: 2018–2022");
    await page.getByRole("button", { name: "Run search", exact: true }).click();
    await expect(page.getByRole("table", { name: "Search results", exact: true })).toContainText("Online fixture paper");
    expect(searches).toHaveLength(1);
    expect(searches[0]).toMatchObject({ providers: ["openalex"], yearFrom: 2018, yearTo: 2022, expansion: "concepts" });
    // The same selection survives a change of mode and back.
    await page.getByRole("tab", { name: /^From sources/ }).click();
    await page.getByRole("tab", { name: /^Build the query/ }).click();
    await expect(page.locator("#y-from")).toHaveValue("2018");
    await expect(providers.getByRole("checkbox", { name: "Crossref", exact: true })).not.toBeChecked();
    await expect(page.locator(".cc-name")).toHaveText("mesh");
  } finally {
    await app.close();
  }
});

test("Build: a From year after the To year is refused in words and nothing is searched", async ({ page, app }) => {
  const sent: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/rpc")) sent.push(request.postDataJSON().method); });
  await openApp(page, app, "#/discover/build");
  await typeTerm(page, "mesh");
  await page.locator("#y-from").selectOption("2024");
  await page.locator("#y-to").selectOption("2020");
  await page.getByRole("button", { name: "Run search", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("The From year must not be after the To year.");
  expect(sent).not.toContain("discover.search");
});

test("Build: the plan-loaded banner, Back to the plan and Discard", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover/build");
  await typeTerm(page, "mine");
  await page.evaluate(() => { location.hash = "#/discover/build-2"; });
  const banner = page.getByRole("status").filter({ hasText: "Loaded from the agent's plan" });
  await expect(banner).toContainText("Loaded from the agent's plan · query 2 of 3 · edit and run it yourself");
  await expect(page.locator("#qcode")).toContainText('NOT "bolted joint"');
  await expect(page.locator(".qb-row.is-not .qb-op")).toHaveText("NOT");
  await expect(page.locator("#y-from")).toHaveValue("2015");
  await banner.getByRole("button", { name: "Back to the plan" }).click();
  await expect(page.getByRole("tab", { name: /^Ask the agent/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /^Build the query/ }).click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.locator(".cc-name")).toHaveText("mine");
});
