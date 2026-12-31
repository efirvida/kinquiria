import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { seedKeywordParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";
import { startWithSources } from "./library-parity.ts";

/*
 * Documents to review (S14, T60): a .bib file lands in the inbox, nothing enters a library by itself, and a
 * person adds each document to one library. The spec runs in both themes (the light and dark projects).
 */

const REFS = join(root, "packages/workbench-server/src/fixtures/refs.bib");
const WAVE = "Wave propagation on adaptive grids";
const ADAPTIVE = "Adaptive mesh refinement for wave propagation";

/** The fixture's .bib: four documents (three with a DOI); the adaptive one carries a DOI the thesis library holds. */
async function importRefs(app: { fixture: { projectDir: string }; call(method: string, params: object): Promise<unknown> }) {
  await copyFile(REFS, join(app.fixture.projectDir, "refs.bib"));
  const report = (await app.call("library.importFile", { path: "refs.bib", libraryId: "thesis" })) as { documentIds: string[] };
  return report.documentIds;
}

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const inboxTable = (page: Page) => page.getByRole("grid", { name: "Documents waiting for a library", exact: true });
const rowOf = (page: Page, title: string) => inboxTable(page).getByRole("row", { name: new RegExp(title) });
const sidePanelRow = (page: Page) => page.getByRole("complementary", { name: "Library side panel" }).getByRole("link", { name: /Documents to review/ });

const show = (page: Page, name: string) => page.getByRole("group", { name: "Show" }).getByRole("button", { name: new RegExp(`^${name} `) });
/** Chooses a row of a document's "…". */
async function act(page: Page, title: string, name: string) {
  // The button shows on the row under the pointer, and on the selected one.
  await rowOf(page, title).hover();
  await rowOf(page, title).getByRole("button", { name: "More for this document" }).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
}
const chooser = (page: Page) => page.getByRole("dialog", { name: "Add to a library", exact: true });

test("documents to review: groups, edit, add to a library, and the same work in a library", async ({ page, app }) => {
  const ids = await importRefs(app);
  expect(ids).toHaveLength(4);
  await openApp(page, app, "#/library/imports");
  await expect(page.getByRole("main", { name: "Documents to review", exact: true }).getByRole("heading", { level: 1, name: "Documents to review" })).toBeVisible();
  // The groups count the rows, and the side panel counts what waits.
  await expect(show(page, "All")).toHaveText("All 4");
  await expect(show(page, "To confirm")).toHaveText("To confirm 1");
  await expect(sidePanelRow(page).locator(".chip")).toHaveText("4");
  await expect(inboxTable(page).getByRole("row")).toHaveCount(5);
  await expect(rowOf(page, ADAPTIVE)).toContainText("Same DOI in Thesis");
  await show(page, "To confirm").click();
  await expect(inboxTable(page).getByRole("row")).toHaveCount(2);
  await expect(dock(page).getByRole("article", { name: "Same DOI" })).toBeVisible();
  await show(page, "All").click();
  await page.getByRole("searchbox", { name: "Search these documents" }).fill("adaptive grids");
  await expect(inboxTable(page).getByRole("row")).toHaveCount(2);
  await page.getByRole("searchbox", { name: "Search these documents" }).fill("nothing like this");
  await expect(page.getByText("No document matches.")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search these documents" }).fill("");

  // Edit: a refused value stays in the dialog and says why; a valid one is kept as typed by the person.
  await rowOf(page, WAVE).click();
  await expect(dock(page).getByRole("heading", { level: 2, name: WAVE })).toBeVisible();
  await dock(page).getByRole("button", { name: "Edit metadata…" }).click();
  const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  await editor.getByRole("textbox", { name: "Year", exact: true }).fill("20x");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("year must be four digits");
  await editor.getByRole("textbox", { name: "Year", exact: true }).fill("2022");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(rowOf(page, WAVE)).toContainText("Your changes are saved.");
  const saved = (await app.call("imports.list", {})) as { documents: { id: string; fields: { year?: string }; typed: string[] }[] };
  expect(saved.documents.find((document) => document.id === ids[0])).toMatchObject({ fields: { year: "2022" }, typed: ["year"] });

  // Add to a library: a read-only one is drawn with its reason and cannot be chosen.
  await dock(page).getByRole("button", { name: "Add to library…" }).click();
  await expect(chooser(page).getByRole("radio", { name: /Lab shared/ })).toBeDisabled();
  await chooser(page).getByRole("radio", { name: /^Thesis/ }).check();
  await chooser(page).getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(chooser(page)).toBeHidden();
  await expect(rowOf(page, WAVE)).toContainText(/Added to Thesis/);
  await expect(show(page, "All")).toHaveText("All 3");
  await expect(sidePanelRow(page).locator(".chip")).toHaveText("3");
  const added = (await app.call("library.sources", { libraryId: "thesis", filter: "Wave propagation" })) as { rows: { title: string }[] };
  expect(added.rows.map((row) => row.title)).toContain(WAVE);

  // The library already has this work: adding it there is refused, and the dock leads to the reference it has.
  await act(page, ADAPTIVE, "Add to library…");
  await chooser(page).getByRole("radio", { name: /^Thesis/ }).check();
  await chooser(page).getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(rowOf(page, ADAPTIVE)).toContainText("Not added: it is already in");
  await dock(page).getByRole("link", { name: "Open that reference" }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(dock(page).getByRole("heading", { level: 2, name: ADAPTIVE })).toBeVisible();
});

test("two works with the same DOI: the person says so, and the library takes the second one", async ({ page, app }) => {
  await importRefs(app);
  await openApp(page, app, "#/library/imports");
  await rowOf(page, ADAPTIVE).click();
  await dock(page).getByRole("article", { name: "Same DOI" }).getByRole("button", { name: "Two works", exact: true }).click();
  await expect(rowOf(page, ADAPTIVE)).toContainText("A different work, says you");
  await expect(show(page, "To confirm")).toHaveText("To confirm 0");
  await act(page, ADAPTIVE, "Add to library…");
  await chooser(page).getByRole("radio", { name: /^Thesis/ }).check();
  await chooser(page).getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(rowOf(page, ADAPTIVE)).toContainText("Added to Thesis");
  const { rows } = (await app.call("library.sources", { libraryId: "thesis", filter: ADAPTIVE })) as { rows: object[] };
  expect(rows).toHaveLength(2);
});

test("a title the library already has: it holds the document back, and the question waits on the screen", async ({ page, app }) => {
  await writeFile(join(app.fixture.projectDir, "same.bib"), `@article{same, title={${ADAPTIVE}}, author={Sosa, A.}}\n@article{other, title={Another one}, doi={10.5555/other.1}}`);
  await app.call("library.importFile", { path: "same.bib", libraryId: "thesis" });
  await openApp(page, app, "#/library/imports");
  await act(page, ADAPTIVE, "Add to library…");
  await chooser(page).getByRole("radio", { name: /^Thesis/ }).check();
  await chooser(page).getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(rowOf(page, ADAPTIVE)).toContainText("Same title in Thesis");
  const card = dock(page).getByRole("article", { name: "Same title" });
  await expect(card.getByRole("table", { name: "Both records" })).toBeVisible();
  await card.getByRole("button", { name: "Two works", exact: true }).click();
  await expect(card).toBeHidden();
  await expect(rowOf(page, ADAPTIVE)).toContainText("A different work, says you");
});

test("the ready ones go into one library together, and the others stay", async ({ page }) => {
  const app = await startWithSources("answer");
  try {
    await importRefs(app);
    const waiting = async () => ((await app.call("imports.list", {})) as { documents: { state: string; outcome: string; heldBy?: object }[] }).documents.filter(({ state }) => state === "waiting");
    await expect.poll(async () => (await waiting()).filter(({ outcome }) => outcome === "identified").length, { timeout: 30_000 }).toBeGreaterThan(1);
    await openApp(page, app, "#/library/imports");
    const ready = Number(((await show(page, "Ready").textContent()) ?? "").replace(/\D/g, ""));
    expect(ready).toBeGreaterThan(1);
    await page.getByRole("button", { name: `Add the ${ready} ready to a library…` }).click();
    await expect(chooser(page)).toContainText(`Add ${ready} documents? Each becomes one reference in the library you choose. The ones to confirm stay here.`);
    await chooser(page).getByRole("radio", { name: /^Thesis/ }).check();
    await chooser(page).getByRole("button", { name: "Add to library", exact: true }).click();
    await expect(chooser(page)).toBeHidden({ timeout: 20_000 });
    await expect(show(page, "All")).toHaveText(`All ${4 - ready}`);
    expect(await waiting()).toHaveLength(4 - ready);
  } finally {
    await app.close();
  }
});

test("the keys: the arrows move, Enter adds, Delete discards, and a right click has the same menu", async ({ page, app }) => {
  await importRefs(app);
  await openApp(page, app, "#/library/imports");
  const selected = inboxTable(page).getByRole("row", { selected: true });
  await selected.focus();
  await page.keyboard.press("End");
  await expect(inboxTable(page).getByRole("row").last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await chooser(page).getByRole("button", { name: "Cancel" }).click();
  await rowOf(page, WAVE).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /^Add to library…/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await selected.focus();
  await page.keyboard.press("Delete");
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("Discard this document?");
  await ask.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.locator("#discard-result")).toContainText(`Discarded ${WAVE}`);
  await expect(show(page, "All")).toHaveText("All 3");
});

test("an empty page says what comes here, and the import of a folder starts from it", async ({ page, app }) => {
  await openApp(page, app, "#/library/imports");
  await expect(page.getByRole("heading", { name: "Nothing waits for a library" })).toBeVisible();
  await page.getByRole("region", { name: "Nothing waits for a library" }).getByRole("link", { name: "Import a folder of PDFs…" }).click();
  await expect(page).toHaveURL(/#\/library\/import$/);
});

test("the editor fills the other fields from the DOI, says when the network is off, and refuses a DOI the library holds", async ({ page, app }) => {
  await importRefs(app);
  await openApp(page, app, "#/library/imports");

  // The fill control asks for the DOI in the field. The network is off: the editor says so and keeps the fields.
  await act(page, ADAPTIVE, "Edit metadata…");
  const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  await expect(editor).toBeVisible();
  const fill = editor.getByRole("button", { name: "Fill the other fields", exact: true });
  await expect(fill).toBeEnabled();
  await fill.click();
  await expect(editor.locator("#ed-fill-msg")).toContainText("The network is off for this project, so nothing was looked up.");
  await expect(editor.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(ADAPTIVE);
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor).toBeHidden();

  // A DOI the thesis library already holds is refused in the editor, with the record it collides with.
  await act(page, WAVE, "Edit metadata…");
  await expect(editor).toBeVisible();
  await editor.getByRole("textbox", { name: "DOI", exact: true }).fill("10.5555/thesis.1");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  const refusal = editor.getByRole("alert");
  await expect(refusal).toContainText("Not saved.");
  await expect(refusal).toContainText("DOI 10.5555/thesis.1 already belongs to Thesis, as thesis:S-");
  await expect(refusal.getByRole("link", { name: /^Open thesis:S-\d{4}$/ })).toBeVisible();
  await expect(refusal.getByRole("button", { name: "Discard this document", exact: true })).toBeEnabled();
  await expect(editor).toBeVisible();
});

test("the keywords field is one field: suggestions of the library's keywords appear while typing, choosing one is optional, and a new term is kept", async ({ page, app }) => {
  await seedKeywordParity(app);
  await importRefs(app);
  await openApp(page, app, "#/library/imports");

  await act(page, WAVE, "Edit metadata…");
  const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  await expect(editor).toBeVisible();
  // One field: no filter box and no checkbox list of the library's keywords any more.
  await expect(editor.getByRole("searchbox")).toHaveCount(0);
  await expect(editor.getByRole("checkbox")).toHaveCount(0);
  const field = editor.getByRole("combobox", { name: "Keywords", exact: true });
  await expect(field).toHaveAttribute("aria-expanded", "false");

  // Typing a term opens the suggestions (a preferred term matches by its variants too): the printed form and the documents count, never a blocker.
  await field.fill("");
  await field.pressSequentially("fin");
  await expect(field).toHaveAttribute("aria-expanded", "true");
  const listbox = editor.getByRole("listbox", { name: "Keywords in the library", exact: true });
  const option = listbox.getByRole("option", { name: /^FEM\b.*\d+$/ });
  await expect(option).toBeVisible();
  await expect(option.locator(".meta")).toContainText(/finite element/i);
  await expect(option.locator(".hint")).toHaveText(/^\d+$/);
  // The popover does not hide the field.
  const fieldBox = await field.boundingBox();
  const listBox = await listbox.boundingBox();
  expect(listBox!.y).toBeGreaterThanOrEqual(fieldBox!.y + fieldBox!.height);

  // The match is fuzzy: a typing mistake still finds the preferred term through its variant, and choosing stays optional.
  await field.fill("");
  await field.pressSequentially("finte elemnt");
  await expect(listbox.getByRole("option", { name: /^FEM\b.*\d+$/ })).toBeVisible();
  // The row says which variant matched, the closest first, even through the typing mistakes.
  await expect(listbox.getByRole("option", { name: /^FEM\b/ }).locator(".meta")).toContainText(/finite element/i);
  await field.fill("");
  await field.pressSequentially("fin");
  await expect(option).toBeVisible();

  // ArrowDown moves, Enter chooses: the typed term is replaced by the form.
  await field.press("ArrowDown");
  await expect(field).toHaveAttribute("aria-activedescendant", /-opt-0$/);
  await field.press("Enter");
  await expect(field).toHaveValue("FEM, ");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(editor).toBeVisible();

  // A term that matches nothing stays as typed: no list, no "No keyword matches" refusal.
  await field.pressSequentially("weld seam");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(editor.getByText("No keyword matches")).toHaveCount(0);
  // A form already in the field is not added twice.
  await field.pressSequentially(", fem");
  await field.blur();
  await expect(field).toHaveValue("FEM, weld seam");
  // Esc closes only the popover: the dialog stays.
  await field.pressSequentially(", fin");
  await field.press("Escape");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(editor).toBeVisible();
  await field.fill("FEM, weld seam");

  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toBeHidden();
  const saved = (await app.call("imports.list", {})) as { documents: { fields: { title?: string; keywords?: string | string[] } }[] };
  const kept = saved.documents.find((document) => document.fields.title === WAVE);
  const keywords = Array.isArray(kept?.fields.keywords) ? kept?.fields.keywords : String(kept?.fields.keywords ?? "").split(/[,;]/).map((term) => term.trim());
  expect(keywords).toEqual(["FEM", "weld seam"]);
});

test("a document found only by its title is one question: rejected it stays as its file has it, accepted it is ready with its DOI", async ({ page }) => {
  const app = await startWithSources("nothing");
  try {
    await writeFile(join(app.fixture.projectDir, "two.bib"), "@misc{one, title={Report on bonded joint testing}, author={Ferreira, L.}, year={2009}}\n@misc{two, title={Bonded joint testing report}, author={Ferreira, L.}, year={2009}}");
    const { documentIds } = (await app.call("library.importFile", { path: "two.bib", libraryId: "thesis" })) as { documentIds: string[] };
    for (const id of documentIds) await app.call("imports.findWorks", { id, title: "Bonded joint testing: a report" });
    await openApp(page, app, "#/library/imports");
    await expect(show(page, "To confirm")).toHaveText("To confirm 2");
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    const card = dock.getByRole("article", { name: "Title match" });
    const grid = page.getByRole("grid", { name: "Documents waiting for a library" });
    await grid.getByRole("row", { name: /^Report on bonded/ }).click();
    await card.getByRole("button", { name: "Reject" }).click();
    await expect(grid.getByRole("row", { name: /^Report on bonded/ })).toContainText("Complete in its file");
    await grid.getByRole("row", { name: /^Bonded joint testing report/ }).click();
    await card.getByRole("button", { name: "Accept" }).click();
    await expect(dock).toContainText("10.5555/rep.2009.041");
    await expect(grid.getByRole("row", { name: /^Bonded joint testing/ })).toContainText("Confirmed by you");
    await expect(show(page, "To confirm")).toHaveText("To confirm 0");
  } finally {
    await app.close();
  }
});

test("several documents are added or discarded at once; the ones to confirm wait their turn", async ({ page, app }) => {
  await importRefs(app);
  await openApp(page, app, "#/library/imports");
  await rowOf(page, WAVE).click();
  await page.keyboard.press("Control+a");
  await expect(dock(page).getByRole("heading", { name: "4 documents selected" })).toBeVisible();
  // One of the four has the DOI of a reference of the library: it is not added with the others.
  await dock(page).getByRole("button", { name: "Add 3 to a library…" }).click();
  await chooser(page).getByRole("button", { name: "Add to library", exact: true }).click();
  // Those added leave the list: what stays is what waits for an answer.
  await expect(page.locator("#add-result")).toHaveText("3 documents added to Thesis. Go to the library");
  await expect(inboxTable(page).getByRole("row")).toHaveCount(2);
  await expect(rowOf(page, ADAPTIVE)).toContainText("Same DOI in Thesis");
});

test("Shift takes a range of documents, and Delete discards them all", async ({ page, app }) => {
  await importRefs(app);
  await openApp(page, app, "#/library/imports");
  const rows = inboxTable(page).getByRole("row");
  await rows.nth(1).click();
  await rows.nth(3).click({ modifiers: ["Shift"] });
  await expect(inboxTable(page).getByRole("row", { selected: true })).toHaveCount(3);
  await page.keyboard.press("Delete");
  const ask = page.getByRole("alertdialog", { name: "Discard these documents?" });
  await expect(ask).toContainText("Discard 3 documents?");
  await ask.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect(page.locator("#discard-result")).toContainText("Discarded 3 documents.");
});

test("many are added in groups, with how many there are so far, and Cancel leaves the rest waiting", async ({ page, app }) => {
  const words = ["creep", "wear", "sliding", "fatigue", "impact"];
  const entries = Array.from({ length: 45 }, (_, n) => `@article{k${n}, title={On ${words[n % 5]} number ${n} of ${words[(n * 3) % 5]}}, author={Writer${n}, A.}, year={${1960 + n}}, doi={10.5555/many.${n}}}`);
  await writeFile(join(app.fixture.projectDir, "many.bib"), entries.join("\n"));
  await app.call("library.importFile", { path: "many.bib", libraryId: "thesis" });
  // The second group waits for the test.
  let groups = 0;
  let go = () => {};
  const held = new Promise<void>((resolve) => {
    go = resolve;
  });
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method === "imports.promoteMany" && ++groups === 2) await held;
    await route.fallback();
  });
  await openApp(page, app, "#/library/imports");
  await page.getByRole("button", { name: "Add the 45 ready to a library…" }).click();
  await chooser(page).getByRole("radio", { name: /^Thesis/ }).check();
  await chooser(page).getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(chooser(page).getByRole("button", { name: "Adding… 20 so far" })).toBeVisible();
  await chooser(page).getByRole("button", { name: "Cancel" }).click();
  go();
  await expect(chooser(page)).toBeHidden();
  await expect(page.getByText("40 documents added to Thesis.")).toBeVisible();
  await expect(show(page, "All")).toHaveText("All 5");
  expect(groups).toBe(2);
});
