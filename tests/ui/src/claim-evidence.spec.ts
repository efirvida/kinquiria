import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { seedPassages, seedResults } from "./ledger-parity.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { dock, pageText, pdfOf, place, select, tool } from "./reader-app.ts";

/** From a passage to an accepted claim (ADR-0056 decision 9): written in Claims, in the reader and from a note. */
const CLAIM = "Waves are damped by the adhesive";
const rows = (page: Page) => page.getByRole("table", { name: "Claims", exact: true }).locator("tbody tr");
const evidence = (page: Page) => dock(page).getByRole("region", { name: "Evidence" });
const accept = (page: Page) => dock(page).getByRole("button", { name: "Accept" });
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const admitted = (app: LibraryApp) => {
  const dir = join(app.fixture.thesisRoot, "claims");
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
};
const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
/** Chooses one of the passages or the notes in the window of a claim. */
async function choose(page: Page, kind: "passage" | "note" | "result", words: string): Promise<void> {
  await page.getByRole("button", { name: `From a ${kind}…` }).click();
  const picker = dialog(page, `Add a ${kind}`);
  await picker.getByRole("searchbox").fill(words);
  await expect(picker.getByRole("radio")).toHaveCount(1);
  await picker.getByRole("button", { name: "Add", exact: true }).click();
  await expect(picker).toBeHidden();
}
/** Opens a reference of the library with a PDF the browser can draw. */
async function openReader(page: Page, app: LibraryApp): Promise<void> {
  const listed = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; libraryId: string; sourceId: string; attachments: unknown[] }[] };
  const row = listed.rows.find(({ attachments }) => attachments.length === 0);
  if (row === undefined) throw new Error("the fixture has no reference without a file");
  place(app, "papers/waves.pdf", pdfOf([["Adaptive mesh refinement keeps the error small.", "The adhesive damps the waves."]]));
  await app.call("library.attachFile", { libraryId: row.libraryId, sourceId: row.sourceId, path: join(app.fixture.projectDir, "papers/waves.pdf") });
  await openApp(page, app, `#/reader?ref=${encodeURIComponent(row.qualifiedRef)}`);
  await expect(pageText(page, 1)).toContainText("Adaptive mesh", { timeout: 20_000 });
}

test("a claim is written with a passage, the passage is found, and the person accepts it", async ({ page, app }) => {
  await seedPassages(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await page.getByRole("main").getByRole("button", { name: "New claim" }).click();
  const claim = dialog(page, "New claim");
  await claim.getByRole("textbox", { name: "What do you claim?" }).fill(CLAIM);
  await choose(page, "passage", "adaptive");
  expect(await serious(page)).toEqual([]);
  // The one that was chosen is not offered again, and it can be taken out.
  await claim.getByRole("button", { name: /^Remove / }).click();
  await expect(claim.getByRole("combobox")).toHaveCount(0);
  await choose(page, "passage", "adaptive");
  // How it bears on the claim is not answered for the person: saving asks for it.
  const bears = claim.getByRole("combobox", { name: "How it bears on the claim" });
  await expect(bears).toHaveValue("");
  await claim.getByRole("button", { name: "Save as a draft" }).click();
  await expect(bears).toBeFocused();
  await bears.selectOption({ label: "For" });
  await claim.getByRole("button", { name: "Save as a draft" }).click();
  await expect(claim).toBeHidden();
  await expect(evidence(page)).toContainText("Adaptive mesh refinement");
  await expect(dock(page).getByRole("region", { name: "Checks" })).toContainText("Passed");
  expect(admitted(app)).toEqual([]); // nothing is accepted by itself
  await accept(page).click();
  await expect(dock(page).getByRole("region", { name: "Draft" })).toBeHidden();
  expect(admitted(app)).toHaveLength(1);

  // An accepted claim takes more evidence, against it too, and keeps what it has.
  await dock(page).getByRole("button", { name: "Claim options" }).click();
  await page.getByRole("menuitem", { name: "Add evidence…" }).click();
  const edit = page.getByRole("dialog", { name: /^Add evidence to C-/ });
  await expect(edit.getByRole("button", { name: "From a passage…" })).toBeFocused();
  await expect(edit.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await choose(page, "note", "frequency");
  await edit.getByRole("combobox", { name: "How it bears on the claim" }).selectOption({ label: "Against" });
  await edit.getByRole("button", { name: /^Save/ }).click();
  await expect(edit).toBeHidden();
  await expect(evidence(page).getByRole("heading", { name: "Against 1" })).toBeVisible();
  await expect(evidence(page).getByRole("heading", { name: "For 1" })).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test("a result of the person is evidence of a claim, is accepted with it, and leads to where it came from", async ({ page, app }) => {
  await seedResults(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await page.getByRole("main").getByRole("button", { name: "New claim" }).click();
  const claim = dialog(page, "New claim");
  await claim.getByRole("textbox", { name: "What do you claim?" }).fill(CLAIM);
  await claim.getByRole("button", { name: "From a result…" }).click();
  const picker = dialog(page, "Add a result");
  const name = "Fatigue life of the coupons";
  expect(await serious(page)).toEqual([]);
  await picker.getByRole("radio", { name }).check();
  await picker.getByRole("button", { name: "Add", exact: true }).click();
  await expect(picker).toBeHidden();
  await claim.getByRole("combobox", { name: "How it bears on the claim" }).selectOption({ label: "For" });
  await claim.getByRole("button", { name: "Save as a draft" }).click();
  await expect(claim).toBeHidden();
  await expect(evidence(page).getByRole("heading", { name: "For 1" })).toBeVisible();
  await expect(evidence(page)).toContainText(name);
  await accept(page).click();
  await expect(dock(page).getByRole("region", { name: "Draft" })).toBeHidden();
  expect(admitted(app)).toHaveLength(1);
  await expect(evidence(page).getByRole("link", { name })).toHaveAttribute("href", /^#\//);
  expect(seen.errors).toEqual([]);
});

test("a passage that is not in the text is kept with the draft and said, and the draft waits until it goes", async ({ page, app }) => {
  await seedPassages(app, [{ quote: "Adaptive mesh refinement" }, { quote: "Words nobody wrote in this paper" }]);
  await openApp(page, app, "#/ledger");
  await page.getByRole("main").getByRole("button", { name: "New claim" }).click();
  await dialog(page, "New claim").getByRole("textbox", { name: "What do you claim?" }).fill(CLAIM);
  await choose(page, "passage", "adaptive");
  await choose(page, "passage", "nobody");
  for (const bears of await dialog(page, "New claim").getByRole("combobox", { name: "How it bears on the claim" }).all()) await bears.selectOption({ label: "For" });
  await dialog(page, "New claim").getByRole("button", { name: "Save as a draft" }).click();
  await expect(evidence(page).getByText("Not found")).toHaveCount(1);
  await expect(accept(page)).toBeDisabled();
  await expect(accept(page)).toHaveAttribute("title", "Every passage has to be found in its source first.");
  await dock(page).getByRole("button", { name: "Claim options" }).click();
  await page.getByRole("menuitem", { name: "Edit…" }).click();
  const edit = page.getByRole("dialog", { name: /^Edit C-/ });
  await edit.getByRole("button", { name: /^Remove / }).nth(1).click();
  await edit.getByRole("button", { name: "Save as a draft" }).click();
  await expect(edit).toBeHidden();
  await expect(evidence(page).getByText("Not found")).toHaveCount(0);
  await accept(page).click();
  await expect.poll(() => admitted(app).length).toBe(1);
});

test("in the reader a passage makes a claim, and another goes against it", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openReader(page, app);
  await tool(page, "Select").click();
  await select(page, "Adaptive mesh refinement");
  const bar = page.getByRole("toolbar", { name: "Selected text" });
  await bar.getByRole("button", { name: "More for the selected text" }).click();
  await page.getByRole("menuitem", { name: "New claim from this passage…" }).click();
  const made = dialog(page, "New claim from this passage");
  await expect(made).toContainText("Adaptive mesh refinement");
  await made.getByRole("textbox", { name: "What do you claim?" }).fill(CLAIM);
  await made.getByRole("button", { name: "Make draft" }).click();
  // The claim takes the place of the reference in Details.
  const shown = dock(page).getByRole("region", { name: "Claim", exact: true });
  await expect(shown).toContainText(CLAIM);

  // Cancelled, it leaves no highlight.
  const marks = async () => ((await app.call("notes.list", {})) as { notes: unknown[] }).notes.length;
  const before = await marks();
  await select(page, "The adhesive damps the waves");
  await bar.getByRole("button", { name: "Evidence…" }).click();
  const card = dialog(page, "Use as evidence");
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(card).toBeHidden();
  expect(await marks()).toBe(before);

  await select(page, "The adhesive damps the waves");
  await bar.getByRole("button", { name: "Evidence…" }).click();
  await expect(card.getByRole("combobox", { name: "Claim" })).toContainText(CLAIM);
  await expect(card.getByRole("radio", { checked: true })).toHaveCount(0);
  await card.getByRole("button", { name: "Add evidence" }).click();
  await expect(card.getByRole("radio", { name: "Supports it" })).toBeFocused();
  await card.getByRole("radio", { name: "Is against it" }).check({ force: true });
  expect(await serious(page)).toEqual([]);
  await card.getByRole("button", { name: "Add evidence" }).click();
  await expect(card).toBeHidden();
  await expect(shown).toContainText("The adhesive damps the waves");
  expect(await marks()).toBe(before + 1);

  await openApp(page, app, "#/ledger");
  await rows(page).first().click();
  await expect(evidence(page).getByRole("heading", { name: "Against 1" })).toBeVisible();
  await accept(page).click();
  await expect.poll(() => admitted(app).length).toBe(1);
  expect(seen.errors).toEqual([]);
});

test("the evidence goes to the claim one is on: the newest, or the last that got some", async ({ page, app }) => {
  await openReader(page, app);
  await tool(page, "Select").click();
  const bar = page.getByRole("toolbar", { name: "Selected text" });
  const make = async (words: string, claim: string) => {
    await select(page, words);
    await bar.getByRole("button", { name: "More for the selected text" }).click();
    await page.getByRole("menuitem", { name: "New claim from this passage…" }).click();
    const made = dialog(page, "New claim from this passage");
    await made.getByRole("textbox", { name: "What do you claim?" }).fill(claim);
    await made.getByRole("button", { name: "Make draft" }).click();
    await expect(dock(page).getByRole("region", { name: "Claim", exact: true })).toContainText(claim);
  };
  await make("Adaptive mesh refinement", "The first claim.");
  await make("Adaptive mesh refinement", "The second claim.");
  const card = dialog(page, "Use as evidence");
  const which = card.getByRole("combobox", { name: "Claim" }).locator("option:checked");
  await select(page, "The adhesive damps the waves");
  await bar.getByRole("button", { name: "Evidence…" }).click();
  await expect(which).toContainText("The second claim.");
  await card.getByRole("combobox", { name: "Claim" }).selectOption({ index: 0 });
  await card.getByRole("radio", { name: "Supports it" }).check({ force: true });
  await card.getByRole("button", { name: "Add evidence" }).click();
  await expect(card).toBeHidden();
  await select(page, "Adaptive mesh refinement");
  await bar.getByRole("button", { name: "Evidence…" }).click();
  await expect(which).toContainText("The first claim.");
});

test("a PDF that no library has cannot be evidence, and the button says why", async ({ page, app }) => {
  await openApp(page, app, place(app, "papers/okonkwo-2019.pdf"));
  await expect(pageText(page, 1)).toContainText("Fatigue tests", { timeout: 20_000 });
  await tool(page, "Select").click();
  await select(page, "Fatigue tests");
  const button = page.getByRole("toolbar", { name: "Selected text" }).getByRole("button", { name: "Evidence…" });
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAttribute("title", /^Add this PDF to a library first/);
});

test("a note makes a claim, and then it is not deleted", async ({ page, app }) => {
  await seedPassages(app);
  await openApp(page, app, "#/notes");
  const note = page.getByRole("grid", { name: "Notes" }).getByRole("row", { name: /frequency/ });
  await note.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Make a claim from it…" }).click();
  const made = dialog(page, "New claim from this note");
  await made.getByRole("textbox", { name: "What do you claim?" }).fill(CLAIM);
  await made.getByRole("button", { name: "Make draft" }).click();
  await expect(made).toBeHidden();
  await note.click();
  const used = page.getByRole("region", { name: "Details" }).getByRole("link", { name: new RegExp(CLAIM) });
  await page.getByRole("region", { name: "Details" }).locator("summary", { hasText: "Used in" }).click();
  await expect(used).toBeVisible();
  await note.focus();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toContainText(CLAIM);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();
  await used.click();
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText(CLAIM);
  await expect(evidence(page)).toContainText("Fixture full text number 1");
});

test("a claim is commented on; the comment is answered, closed and opened again", async ({ page, app }) => {
  await app.call("ledger.claim.save", { text: CLAIM });
  await openApp(page, app, "#/ledger");
  await rows(page).first().click();
  const fold = dock(page).locator("summary", { hasText: "Comments" });
  await expect(fold).toContainText("none");
  await fold.click();
  await dock(page).getByRole("textbox", { name: "Comment on this claim" }).fill("At which temperature?");
  await page.keyboard.press("Enter");
  const comment = dock(page).getByRole("article", { name: /^Comment by You/ });
  await expect(comment).toContainText("At which temperature?");
  await expect(fold).toContainText("1 open");
  await expect(dock(page).getByRole("textbox", { name: "Comment on this claim" })).toHaveValue("");
  await comment.getByRole("button", { name: "Mark as answered" }).click();
  await expect(comment).toContainText("Answered");
  await comment.getByRole("button", { name: "Close" }).click();
  await expect(comment).toContainText("Closed");
  expect(await serious(page)).toEqual([]);
  await page.reload();
  await rows(page).first().click();
  await fold.click();
  await comment.getByRole("button", { name: "Open again" }).click();
  await expect(fold).toContainText("1 open");
});
