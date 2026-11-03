import { mkdirSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { seedKeywordParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";

/*
 * Documents to review (S14, T60): a .bib file lands in the inbox, nothing enters a library by itself, and a
 * person adds each document to one library. The spec runs in both themes (the light and dark projects).
 */

const REFS = join(root, "packages/workbench-server/src/fixtures/refs.bib");
/** Screenshots survive the run here: Playwright removes a passing test's own output folder. */
const SHOTS = join(root, "tests/ui/test-results/imports-inbox");
mkdirSync(SHOTS, { recursive: true });
const WAVE = "Wave propagation on adaptive grids";
const ADAPTIVE = "Adaptive mesh refinement for wave propagation";

/** The fixture's .bib: four documents (three with a DOI); the adaptive one carries a DOI the thesis library holds. */
async function importRefs(app: { fixture: { projectDir: string }; call(method: string, params: object): Promise<unknown> }) {
  await copyFile(REFS, join(app.fixture.projectDir, "refs.bib"));
  const report = (await app.call("library.importFile", { path: "refs.bib", libraryId: "thesis" })) as { documentIds: string[] };
  return report.documentIds;
}

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const inboxTable = (page: Page) => page.getByRole("table", { name: "Documents waiting for a library", exact: true });
const rowOf = (page: Page, title: string) => inboxTable(page).getByRole("row", { name: new RegExp(title) });
const sidePanelRow = (page: Page) => page.getByRole("complementary", { name: "Library side panel" }).getByRole("link", { name: /Documents to review/ });

test("documents to review: counts, edit, add to a library, duplicate refusal and discard", async ({ page, app }, info) => {
  const ids = await importRefs(app);
  expect(ids).toHaveLength(4);
  const theme = info.project.name;
  await page.addInitScript((value) => { localStorage.setItem("gs-theme", value); }, theme);
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await openApp(page, app, "#/library/imports");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);

  // The screen: its heading, the counts that follow the rows, and the side panel row with the waiting count.
  await expect(page.getByRole("main", { name: "Documents to review", exact: true }).getByRole("heading", { level: 1, name: "Documents to review" })).toBeVisible();
  const counts = page.locator("dl.inbox-counts dd");
  await expect(counts).toHaveText(["4", "3", "1"]);
  await expect(sidePanelRow(page).locator(".chip")).toHaveText("4");
  await expect(inboxTable(page).getByRole("row")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Discard", exact: true }).first()).toBeEnabled();

  // The default selection is the first document; the dock's Document tab shows what was read and where it came from.
  await expect(dock(page).getByRole("tab", { name: "Document", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(dock(page).getByRole("heading", { level: 2, name: WAVE })).toBeVisible();
  await rowOf(page, ADAPTIVE).click();
  await expect(dock(page).getByRole("heading", { level: 2, name: ADAPTIVE })).toBeVisible();

  // Edit: a valid year is saved, the row says so, and the field is marked as typed.
  await rowOf(page, WAVE).getByRole("button", { name: "Edit", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  await expect(editor).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/editor-${theme}.png` });
  await editor.getByRole("textbox", { name: "Year", exact: true }).fill("20x");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  // A refused value stays in the dialog and says why, in the server's words.
  await expect(editor.getByRole("alert")).toContainText("year must be four digits");
  await editor.getByRole("textbox", { name: "Year", exact: true }).fill("2022");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(rowOf(page, WAVE)).toContainText("Metadata saved by you");
  await expect(dock(page).getByRole("heading", { level: 2, name: WAVE })).toBeVisible();
  const saved = (await app.call("imports.list", {})) as { documents: { id: string; fields: { year?: string }; typed: string[] }[] };
  expect(saved.documents.find((document) => document.id === ids[0])).toMatchObject({ fields: { year: "2022" }, typed: ["year"] });

  // Add to library: the read-only libraries are disabled with the reason; a person picks one library.
  await rowOf(page, WAVE).getByRole("button", { name: /^Add to library/ }).click();
  const chooser = page.getByRole("dialog", { name: "Add to a library", exact: true });
  await page.screenshot({ path: `${SHOTS}/add-${theme}.png` });
  await expect(chooser.getByRole("radio", { name: /Lab shared/ })).toBeDisabled();
  await expect(chooser.getByRole("button", { name: "Add to library", exact: true })).toBeDisabled();
  await chooser.getByRole("radio", { name: /^Thesis/ }).check();
  await chooser.getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(chooser).toBeHidden();
  await expect(rowOf(page, WAVE)).toContainText(/Added to Thesis as thesis:S-\d+/);
  await expect(counts).toHaveText(["3", "2", "1"]);
  await expect(sidePanelRow(page).locator(".chip")).toHaveText("3");
  // The promoted document is in the library: the References grid of Thesis lists it.
  const added = (await app.call("library.sources", { libraryId: "thesis", filter: "Wave propagation" })) as { rows: { title: string }[] };
  expect(added.rows.map((row) => row.title)).toContain(WAVE);

  // A duplicate is refused: the row keeps its document and links to the record the library already holds.
  await rowOf(page, ADAPTIVE).getByRole("button", { name: /^Add to library/ }).click();
  await page.getByRole("dialog", { name: "Add to a library", exact: true }).getByRole("radio", { name: /^Thesis/ }).check();
  await page.getByRole("dialog", { name: "Add to a library", exact: true }).getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(rowOf(page, ADAPTIVE)).toContainText("already in Thesis as");
  const held = rowOf(page, ADAPTIVE).getByRole("link", { name: /^thesis:S-\d+$/ });
  await expect(held).toBeVisible();
  await expect(counts).toHaveText(["3", "2", "1"]);
  // The link opens the record the library already holds, in References.
  await held.click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(dock(page).getByRole("heading", { level: 2 })).toBeVisible();

  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${SHOTS}/list-${theme}.png`, fullPage: false });
  // The promoted document is in the library's References, which a person reads from the Library view.
  await openApp(page, app, "#/library");
  await expect(page.getByRole("grid", { name: /^References in/ }).getByRole("row", { name: new RegExp(WAVE) })).toBeVisible();
});

test("the editor fills the other fields from the DOI, says when no network grant is held, and refuses a DOI the library holds", async ({ page, app }, info) => {
  await importRefs(app);
  const theme = info.project.name;
  await page.addInitScript((value) => { localStorage.setItem("gs-theme", value); }, theme);
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await openApp(page, app, "#/library/imports");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);

  // The fill control asks for the DOI in the field. This build holds no network grant: the editor says so and keeps the fields.
  await rowOf(page, ADAPTIVE).getByRole("button", { name: "Edit", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  await expect(editor).toBeVisible();
  const fill = editor.getByRole("button", { name: "Fill the other fields", exact: true });
  await expect(fill).toBeEnabled();
  await fill.click();
  await expect(editor.locator("#ed-fill-msg")).toContainText("Unavailable: this build has no network grant");
  await expect(fill).toHaveAttribute("aria-disabled", "true");
  await expect(editor.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(ADAPTIVE);
  await page.screenshot({ path: `${SHOTS}/fill-unavailable-${theme}.png` });
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor).toBeHidden();

  // A DOI the thesis library already holds is refused in the editor, with the record it collides with.
  await rowOf(page, WAVE).getByRole("button", { name: "Edit", exact: true }).click();
  await expect(editor).toBeVisible();
  await editor.getByRole("textbox", { name: "DOI", exact: true }).fill("10.5555/thesis.1");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  const refusal = editor.getByRole("alert");
  await expect(refusal).toContainText("Not saved.");
  await expect(refusal).toContainText("DOI 10.5555/thesis.1 already belongs to Thesis, as thesis:S-");
  await expect(refusal.getByRole("link", { name: /^Open thesis:S-\d{4}$/ })).toBeVisible();
  await expect(refusal.getByRole("button", { name: "Discard this document", exact: true })).toBeEnabled();
  await expect(editor).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/refused-duplicate-${theme}.png` });
});

test("the keywords field is one field: suggestions of the library's keywords appear while typing, choosing one is optional, and a new term is kept", async ({ page, app }, info) => {
  await seedKeywordParity(app);
  await importRefs(app);
  const theme = info.project.name;
  await page.addInitScript((value) => { localStorage.setItem("gs-theme", value); }, theme);
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await openApp(page, app, "#/library/imports");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);

  await rowOf(page, WAVE).getByRole("button", { name: "Edit", exact: true }).click();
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
  await page.screenshot({ path: `${SHOTS}/keywords-suggest-${theme}.png` });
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
