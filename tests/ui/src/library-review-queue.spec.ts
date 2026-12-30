import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { inferKeywordsInLibrary } from "../../../packages/harness/dist/index.js";
import { importBibliography } from "./bibliography-seed.ts";
import { libraryDir, seedInferredParity, seedPeople, seedProposalGroups, seedReviewQueueParity, seedTaxonomyParity } from "./keyword-parity.ts";
import { answerWith, holdEvents, tellPage } from "./answer.ts";
import { type LibraryApp, openApp, standInDesktop, test } from "./library-app.ts";

// The review queue (keyword-review.html): one list of what waits for the person, in groups; Review in the dock explains
// one suggestion and decides it. Only the person decides, and every decision can be undone.
const QUEUE = "#/library/review-queue";
const main = (page: Page) => page.getByRole("main", { name: "Suggested keywords", exact: true });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const rows = (page: Page) => main(page).getByRole("article");
const item = (page: Page, text: string) => rows(page).filter({ hasText: text });
const count = (page: Page) => page.locator("#rq-count");
const accept = (page: Page) => dock(page).getByRole("button", { name: "Accept", exact: true });
const reject = (page: Page) => dock(page).getByRole("button", { name: "Reject", exact: true });
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });
const inMenu = async (page: Page, menu: string, name: string) => {
  await page.getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menuitem", { name }).or(page.getByRole("menuitemcheckbox", { name })).click();
};
type Concepts = { concepts: { preferredLabel: string; forms: string[]; createdBy: string }[] };
const concepts = async (app: LibraryApp) => ((await app.call("vocabulary.concepts.list", {})) as Concepts).concepts;

const QUOTE = "joint compliance grows with every load cycle";
/** Two references without keywords, and a keyword the agent suggested for each with the words that ground it. */
async function seedInferred(app: LibraryApp): Promise<void> {
  const entry = (key: string, title: string, abstract: string) =>
    `@article{${key},\n  title={${title}},\n  author={Researcher, Example},\n  year={2019},\n  doi={10.5555/${key}},\n  abstract={${abstract}}\n}`;
  await writeFile(
    join(app.fixture.projectDir, "inferred-seed.bib"),
    [entry("inf-1", "Stiffness of bonded joints", `We show that ${QUOTE}.`), entry("inf-2", "Load sequence effects", "The order of the blocks changes the life of the joint.")].join("\n\n"),
  );
  await importBibliography(app, "inferred-seed.bib", "thesis");
  const { rows: sources } = (await app.call("library.sources", { includeKeywords: true, limit: 50 })) as { rows: { title: string; qualifiedRef: string }[] };
  const ref = (title: string) => sources.find((row) => row.title === title)?.qualifiedRef ?? "";
  await inferKeywordsInLibrary(
    {
      workspace: app.fixture.projectDir,
      libraryRoot: libraryDir(app),
      items: [
        { ref: ref("Stiffness of bonded joints"), keywords: [{ label: "Stiffness degradation", field: "abstract", quote: QUOTE }] },
        { ref: ref("Load sequence effects"), keywords: [{ label: "Load sequence effects", field: "abstract", quote: "The order of the blocks" }] },
      ],
    },
    { model: "claude-haiku-5-5" },
  );
}

test("Suggested keywords: one count, groups that fold, filters in a menu, and Review explains the suggestion selected", async ({ page, app }) => {
  await seedReviewQueueParity(app);
  await seedInferredParity(app);
  await seedTaxonomyParity(app);
  await openApp(page, app, QUEUE);
  await expect(count(page)).toHaveText("17 to review");
  const link = page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Suggested keywords/ });
  await expect(link).toContainText("17");
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(["Words that mean the same", "New keywords", "New themes", "From an imported vocabulary", "People"]);
  await expect(rows(page)).toHaveCount(17);
  await main(page).locator("details[data-kind=same] > summary").click();
  await expect(main(page).locator("details[data-kind=same] article").first()).toBeHidden();
  await main(page).locator("details[data-kind=same] > summary").click();

  // One of the two words belongs to another term: it cannot be accepted, and the sentence says why.
  await item(page, "FEM").click();
  await expect(dock(page)).toContainText("is already a variant of");
  await expect(accept(page)).toBeDisabled();
  await expect(reject(page)).toBeEnabled();

  await main(page).getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "The agent was not sure" }).click();
  await page.keyboard.press("Escape");
  await expect(rows(page)).toHaveCount(2);
  await item(page, "debonding").click();
  await expect(dock(page)).toContainText("Not sure: the answer changed when the two words were asked in the other order.");
  await dock(page).locator("summary", { hasText: "How the agent checked" }).click();
  await expect(dock(page).locator("details[open]")).toContainText("titles");
});

test("Suggested keywords: a pair is accepted with the word to keep, the next is rejected with a key, Undo brings each back", async ({ page, app }) => {
  await seedProposalGroups(app);
  await openApp(page, app, QUEUE);
  await expect(rows(page)).toHaveCount(2);
  await item(page, "FEM").click();
  await dock(page).getByRole("radio", { name: "FEM", exact: true }).check();
  await accept(page).click();
  await expect(item(page, "FEM")).toHaveCount(0);
  await expect(count(page)).toHaveText("1 to review");
  const [term] = await concepts(app);
  expect(term?.preferredLabel).toBe("FEM");
  expect(term?.forms).toEqual(["fem", "finite element method"]);
  expect(term?.createdBy).toMatch(/^human:/);
  // The next one is selected.
  await expect(dock(page).getByRole("heading", { level: 2 })).toContainText("glass fib");

  await undo(page).click();
  await expect(count(page)).toHaveText("2 to review");
  expect(await concepts(app)).toEqual([]);

  await item(page, "glass fib").click();
  await item(page, "glass fib").press("r");
  await expect(item(page, "glass fib")).toHaveCount(0);
  await expect(item(page, "FEM")).toBeFocused();
  // What was decided is folded away, not gone, and says who decided.
  await inMenu(page, "More", "Show decided ones");
  await item(page, "glass fib").click();
  await expect(item(page, "glass fib")).toContainText("Rejected");
  await dock(page).getByRole("button", { name: "Undo", exact: true }).click();
  await expect(count(page)).toHaveText("2 to review");

  await item(page, "FEM").click();
  await item(page, "FEM").press("a");
  await expect(count(page)).toHaveText("1 to review");
  await page.reload();
  await expect(count(page)).toHaveText("1 to review");
});

test("Suggested keywords: a pair can be edited before it is accepted, or kept apart", async ({ page, app }) => {
  await seedProposalGroups(app);
  await openApp(page, app, QUEUE);
  await item(page, "FEM").click();
  await inMenu(page, "More about this suggestion", "Edit before accepting…");
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("group", { name: /^Picked:/ }).getByRole("button")).toHaveCount(2);
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await concepts(app)).toEqual([]);
  await inMenu(page, "More about this suggestion", "Edit before accepting…");
  await editor.getByRole("textbox", { name: "Preferred term", exact: true }).fill("Finite element analysis");
  await editor.getByRole("checkbox", { name: /^rainflow counting\b/ }).check();
  await editor.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const [term] = await concepts(app);
  expect(term?.preferredLabel).toBe("Finite element analysis");
  expect(term?.forms).toEqual(["fem", "finite element method", "rainflow counting"]);

  await item(page, "glass fib").click();
  await inMenu(page, "More about this suggestion", "Keep apart, and do not ask again");
  await expect(page.getByText("Nothing to review.", { exact: true })).toBeVisible();
  const split = (await app.call("vocabulary.proposals.list", { state: "split" })) as { proposals: unknown[] };
  expect(split.proposals).toHaveLength(1);
});

test("Suggested keywords: a suggested keyword shows the words that ground it; accepted, it is marked as suggested", async ({ page, app }) => {
  await seedInferred(app);
  await openApp(page, app, QUEUE);
  await item(page, "Stiffness degradation").click();
  await expect(dock(page).locator(".rq-quote")).toContainText(QUOTE);
  await expect(dock(page).locator(".rq-quote")).toContainText("Researcher 2019, abstract");
  await accept(page).click();
  await expect(item(page, "Stiffness degradation")).toHaveCount(0);
  const inferred = async () => ((await app.call("keywords.provenance", {})) as { keywords: { normalForm: string; inferred: number }[] }).keywords.find((keyword) => keyword.normalForm === "stiffness degradation")?.inferred;
  expect(await inferred()).toBe(1);
  await undo(page).click();
  await expect(count(page)).toHaveText("2 to review");
  expect(await inferred()).toBeUndefined();

  await item(page, "Load sequence effects").click();
  await reject(page).click();
  const rejected = (await app.call("keywords.infer.list", { state: "rejected" })) as { proposals: { normalForm: string; decidedBy?: string }[] };
  expect(rejected.proposals.map((proposal) => proposal.normalForm)).toEqual(["load sequence effect"]);
  expect(rejected.proposals[0]?.decidedBy).toMatch(/^human:/);
});

test("Suggested keywords: several are chosen with Ctrl, Shift or Ctrl+A, decided at once, and one Undo brings them all back", async ({ page, app }) => {
  await seedInferred(app);
  await seedReviewQueueParity(app);
  await openApp(page, app, QUEUE);
  const all = (await rows(page).count());
  const seeded = rows(page).filter({ hasText: "Researcher 2019" });
  await seeded.first().click();
  await seeded.last().click({ modifiers: ["ControlOrMeta"] });
  await expect(dock(page).getByRole("heading", { name: "2 suggestions selected" })).toBeVisible();
  await dock(page).getByRole("button", { name: "Accept 2", exact: true }).click();
  await expect(page.locator("#vt-say")).toContainText("Accepted: 2 suggestions");
  await expect(count(page)).toHaveText(`${all - 2} to review`);
  const accepted = async () => ((await app.call("keywords.infer.list", { state: "accepted" })) as { proposals: unknown[] }).proposals.length;
  expect(await accepted()).toBe(2);
  await undo(page).click();
  await expect(count(page)).toHaveText(`${all} to review`);
  expect(await accepted()).toBe(0);

  // A range, with the keys and with the mouse; a plain click leaves one.
  await rows(page).first().click();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(dock(page).getByRole("heading", { name: "2 suggestions selected" })).toBeVisible();
  await rows(page).nth(3).click({ modifiers: ["Shift"] });
  await expect(dock(page).getByRole("heading", { name: "4 suggestions selected" })).toBeVisible();
  await rows(page).first().click();
  await expect(accept(page)).toBeVisible();

  // All of them: what cannot be accepted is said, and stays.
  await page.keyboard.press("ControlOrMeta+a");
  await expect(dock(page).getByRole("heading", { name: `${all} suggestions selected` })).toBeVisible();
  await expect(dock(page)).toContainText("cannot be accepted");
  await page.keyboard.press("r");
  await expect(count(page)).toHaveText("0 to review");
  await undo(page).click();
  await expect(count(page)).toHaveText(`${all} to review`);
});

test.describe("with a model", () => {
  test.use({ agent: { each: [] } });
  test("Suggested keywords: the line that says the agent is reading says when it finished, and how many wait", async ({ page, app }) => {
    await answerWith(page, (method) => (method === "keywords.infer.ask" ? { taskId: "asked", batch: 2, remaining: 0 } : undefined));
    await holdEvents(page);
    await openApp(page, app, "#/library/keywords");
    await inMenu(page, "More", "Suggest missing keywords…");
    await page.getByRole("dialog").getByRole("button", { name: "Start" }).click();
    await expect(page.locator("#vt-say")).toContainText("The agent is reading 2 references.");
    await tellPage(page, "agent.state", { sessionId: "another", state: "idle" });
    await tellPage(page, "agent.state", { sessionId: "asked", state: "working" });
    await expect(page.locator("#vt-say")).toContainText("The agent is reading");
    await seedInferred(app);
    await tellPage(page, "keywords.changed", {});
    await tellPage(page, "agent.state", { sessionId: "asked", state: "idle" });
    await expect(page.locator("#vt-say")).toHaveText(/The agent finished\. 2 new suggestions wait in Suggested keywords\./);
  });
});

test("Suggested keywords: with no model set up, nobody is offered to look for words, and an empty queue says what it needs", async ({ page, app }) => {
  await openApp(page, app, QUEUE);
  const needs = page.getByRole("status").filter({ hasText: "The agent needs a model." });
  await expect(needs).toContainText("What a vocabulary you import matches with your keywords waits here too.");
  await expect(needs.getByRole("link", { name: "Set up a model" })).toHaveAttribute("href", "#/settings/models");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /the agent/ })).toHaveCount(0);
});

test("Suggested keywords: a vocabulary the person chose is matched with the keywords; its subject is accepted, and Undo takes it back", async ({ page, app }) => {
  await seedProposalGroups(app);
  const file = join(app.fixture.projectDir, "msc.ttl");
  await writeFile(file, `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<urn:msc> a skos:ConceptScheme ; skos:prefLabel "MSC2020"@en .
<urn:1> a skos:Concept ; skos:notation "74A45" ; skos:prefLabel "Cycle counting"@en ; skos:altLabel "Rainflow counting"@en .
<urn:2> a skos:Concept ; skos:prefLabel "Stochastic calculus"@en .
`);
  await standInDesktop(page, { "dialog.chooseVocabulary": file });
  await openApp(page, app, "#/library/keywords");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import a vocabulary…" }).click();
  const dialog = page.getByRole("dialog", { name: "Import a vocabulary" });
  await expect(dialog.getByRole("button", { name: "Look for matches" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Choose a file…" }).click();
  await expect(dialog.getByRole("status")).toHaveText("msc.ttl");
  await dialog.getByRole("button", { name: "Look for matches" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#vt-say")).toContainText("MSC2020: 2 subjects read, 1 suggestion. They wait in Suggested keywords.");
  expect(await concepts(app)).toEqual([]);
  await page.locator("#vt-say").getByRole("link", { name: "Suggested keywords" }).click();

  const group = main(page).locator("details[data-kind=import]");
  await expect(group.getByRole("heading", { level: 2 })).toHaveText("From an imported vocabulary");
  await expect(group.getByRole("article")).toContainText("as a new preferred term");
  await group.getByRole("article").click();
  await expect(dock(page)).toContainText("Suggested from MSC2020");
  await expect(dock(page)).toContainText("Subject 74A45. “rainflow counting” is another name of it");
  await accept(page).click();
  await expect(group).toHaveCount(0);
  expect((await concepts(app)).map(({ preferredLabel, forms }) => ({ preferredLabel, forms }))).toEqual([{ preferredLabel: "Cycle counting", forms: ["cycle counting", "rainflow counting"] }]);
  await undo(page).click();
  await expect(group.getByRole("article")).toHaveCount(1);
  expect(await concepts(app)).toEqual([]);
});

test("Importing a vocabulary: a file that is none is refused in the dialog, and a browser says it needs the desktop app", async ({ page, app }) => {
  const file = join(app.fixture.projectDir, "data.csv");
  await writeFile(file, "x,y\n1,2\n");
  await openApp(page, app, QUEUE);
  await inMenu(page, "More", "Import a vocabulary…");
  const dialog = page.getByRole("dialog", { name: "Import a vocabulary" });
  await dialog.getByRole("button", { name: "Choose a file…" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choosing a file needs the desktop app");
  await standInDesktop(page, { "dialog.chooseVocabulary": file });
  await page.goto("about:blank");
  await openApp(page, app, "#/library/taxonomy");
  await inMenu(page, "More", "Import a vocabulary…");
  await dialog.getByRole("button", { name: "Choose a file…" }).click();
  await dialog.getByRole("button", { name: "Look for matches" }).click();
  await expect(dialog.getByRole("alert")).toContainText("No subject could be read in this file.");
});

test("People: two names that may be one person are joined by the person, counted as one in Bibliometrics, and taken apart again", async ({ page, app }) => {
  await seedPeople(app);
  await openApp(page, app, QUEUE);
  const people = item(page, "C. Okonkwo and Chidi Okonkwo");
  await expect(people).toContainText("from similar names");
  await expect(people).toContainText("2 and 1 references");
  await people.click();
  await expect(people).toBeInViewport();
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText("C. Okonkwo and Chidi Okonkwo are one person");
  await expect(dock(page)).toContainText("Same surname and initial. 1 co-author in common: Lena Haverkamp.");
  await dock(page).locator("summary", { hasText: "What accepting does" }).click();
  await expect(dock(page).getByText(/^Counts their 3 references as one author’s in Bibliometrics/)).toBeVisible();
  const authors = async () => {
    const { byAuthor } = (await app.call("library.bibliometrics", { libraryId: "thesis" })) as { byAuthor: { rows: { label?: string; count: number }[] } };
    return byAuthor.rows.filter(({ label }) => label?.includes("Okonkwo")).map(({ label, count }) => `${label} ${count}`);
  };
  expect(await authors()).toHaveLength(3);
  await accept(page).click();
  await expect(people).toHaveCount(0);
  expect(await authors()).toEqual(["Chidi Okonkwo 3"]);
  // Taken back from the notice, it waits again; rejected, it is not asked again and can be found among the decided ones.
  await undo(page).click();
  await expect(people).toBeVisible();
  await expect.poll(authors).toHaveLength(3);
  await reject(page).click();
  await expect(people).toHaveCount(0);
  await inMenu(page, "More", "Show decided ones");
  await people.click();
  await expect(people).toContainText("Rejected");
  await dock(page).getByRole("button", { name: "Undo", exact: true }).click();
  await expect(people).not.toContainText("Rejected");
});
