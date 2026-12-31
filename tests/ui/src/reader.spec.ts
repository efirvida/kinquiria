import { copyFileSync, createWriteStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { pdfWithSigns } from "../../../packages/harness/dist/pdf-signs-test-support.js";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { dock, more, noteCount, notes, notesOnDisk, PDF, pageText, pdfDrawn, place, select, tool, wordsAt, zoom } from "./reader-app.ts";
import { longTable } from "./reader-parity.ts";

/**
 * The PDF reader (ADR-0056, docs/design/mockups/reader.html): open a PDF over the bridge, its text layer, zoom,
 * go to page, search, mark a passage, write a note on it, find both after a reload, delete one, and say so in words
 * when the page has no text or the file is missing. A second journey opens a PDF of more than 50 MB and shows that
 * only the pages that are drawn are read.
 */
async function start(page: Page, app: LibraryApp, name = "okonkwo-2019.pdf") {
  const route = name === "okonkwo-2019.pdf" ? place(app, `papers/${name}`) : `#/reader?path=${encodeURIComponent(`papers/${name}`)}`;
  await openApp(page, app, route);
}
/** The form of a note beside its passage, and the note as it is read. */
const editorOf = (page: Page) => page.getByRole("dialog", { name: "Edit note", exact: true });
const cardOf = (page: Page) => page.getByRole("dialog", { name: /^(Note|Highlight)$/ });

/** An agent with a model, which has nothing to say: what asks it is drawn (ADR-0075, amendment of 2026-12-24). */
test.use({ agent: { version: 1, steps: [] } });

test("reader: open, text layer, zoom, go to page, search", async ({ page, app }) => {
  await start(page, app);
  const main = page.getByRole("main", { name: "Reader" });
  await expect(main.getByRole("article", { name: "Page 1 of okonkwo-2019" })).toBeVisible();
  // The text layer holds the page's words, so they can be selected and found.
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await expect(page.locator(".rd-canvas").first()).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Library views" }).getByRole("tab", { name: /^okonkwo-2019/ })).toBeVisible();

  const level = page.locator("#rd-zoom");
  await expect(level).toHaveAttribute("aria-label", "Zoom, 110 percent");
  await zoom(page, "Zoom in");
  await expect(level).toHaveAttribute("aria-label", "Zoom, 125 percent");
  const wide = (await page.locator(".rd-page").first().boundingBox())!.width;
  await zoom(page, "Zoom out");
  await zoom(page, "Zoom out");
  expect((await page.locator(".rd-page").first().boundingBox())!.width).toBeLessThan(wide);

  const number = page.getByRole("textbox", { name: "Page number" });
  await number.fill("2");
  await number.press("Enter");
  await expect(main.getByRole("article", { name: "Page 2 of okonkwo-2019" })).toBeVisible();
  await expect(pageText(page, 2)).toContainText("Life to failure");
  await more(page, "Next page");
  await expect(main.getByRole("article", { name: "Page 3 of okonkwo-2019" })).toBeVisible();
  await more(page, "Previous page");
  await number.fill("1");
  await number.press("Enter");

  await page.getByRole("button", { name: "Find in this document" }).click();
  await page.getByRole("searchbox", { name: "Find in this document" }).fill("stiffness");
  await expect(page.getByRole("status").filter({ hasText: "1 of 1" })).toBeVisible();
  await expect(main.getByRole("article", { name: "Page 2 of okonkwo-2019" })).toBeVisible();
  await expect(page.locator(".rd-match.is-current")).toBeVisible();
  await page.getByRole("searchbox", { name: "Find in this document" }).fill("nothing like this");
  await expect(page.getByRole("status").filter({ hasText: "No match" })).toBeVisible();
});

test("reader: a PDF is a tab of the Library, after its pages: side panel, close returns, two PDFs, reload", async ({ page, app }) => {
  await start(page, app);
  const second = join(app.fixture.projectDir, "papers", "second.pdf");
  copyFileSync(PDF, second);
  const views = page.getByRole("tablist", { name: "Library views" });
  const href = (name: string) => `#/reader?path=${encodeURIComponent(`papers/${name}`)}`;

  // The Library stays around the PDF: its side panel, its views strip with the PDF's tab after its pages, and the reader's dock.
  await expect(page.getByRole("complementary", { name: "Library side panel" })).toBeVisible();
  await expect(views.getByRole("tab")).toHaveText(["References", "Bibliometrics", /^okonkwo-2019/]);
  const tab = views.getByRole("tab", { name: /^okonkwo-2019/ });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(tab.getByRole("img", { name: "Close okonkwo-2019" })).toBeVisible();
  const panelTab = (name: string) => dock(page).getByRole("tab", { name, exact: true });
  await expect(dock(page).getByRole("tab")).toHaveText(["Agent", "Details", "Notes"]);
  // The dock opens on the notes: the notes are there, apart from the reference.
  await expect(panelTab("Notes")).toHaveAttribute("aria-selected", "true");
  await expect(dock(page).getByRole("list", { name: "Notes on this source" })).toBeAttached();
  await panelTab("Details").click();
  await expect(panelTab("Details")).toHaveAttribute("aria-selected", "true");
  await expect(notes(page)).toBeHidden();
  await panelTab("Notes").click();
  await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");

  // A second PDF is a second tab; the first one stays, and both survive a reload.
  await page.evaluate((hash) => { window.location.hash = hash; }, href("second.pdf"));
  await expect(page.getByRole("article", { name: "Page 1 of second" })).toBeVisible();
  await expect(views.getByRole("tab")).toHaveText(["References", "Bibliometrics", /^okonkwo-2019/, /^second/]);
  await expect(views.getByRole("tab", { name: /^second/ })).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(page.getByRole("article", { name: "Page 1 of second" })).toBeVisible();
  await expect(views.getByRole("tab")).toHaveText(["References", "Bibliometrics", /^okonkwo-2019/, /^second/]);

  // The other tab is a link back to its PDF.
  await views.getByRole("tab", { name: /^okonkwo-2019/ }).click();
  await expect(page.getByRole("article", { name: "Page 1 of okonkwo-2019" })).toBeVisible();

  // Closing the tab on show returns to the Library page before it; the other PDF's tab stays.
  await page.evaluate(() => { window.location.hash = "#/library/bibliometrics"; });
  await expect(views.getByRole("tab", { name: "Bibliometrics" })).toHaveAttribute("aria-selected", "true");
  await views.getByRole("tab", { name: /^second/ }).click();
  await expect(page.getByRole("article", { name: "Page 1 of second" })).toBeVisible();
  await views.getByRole("img", { name: "Close second" }).click();
  await expect(page).toHaveURL(/#\/library\/bibliometrics$/);
  await expect(views.getByRole("tab")).toHaveText(["References", "Bibliometrics", /^okonkwo-2019/]);
  await expect(views.getByRole("tab", { name: "Bibliometrics" })).toHaveAttribute("aria-selected", "true");
});

test("reader: a PDF opened from Files is in the same reader, with its tools, and its notes are a tab of that dock", async ({ page, app }) => {
  copyFileSync(PDF, join(app.fixture.projectDir, "papers", "second.pdf"));
  place(app, "papers/okonkwo-2019.pdf");
  await openApp(page, app, "#/files");
  const files = page.getByRole("main", { name: "File viewer" });
  const side = page.getByRole("complementary", { name: "Dock" });
  await page.getByRole("treeitem", { name: "papers", exact: true }).click();
  await page.getByRole("treeitem", { name: "okonkwo-2019.pdf", exact: true }).dblclick();
  await expect(page).toHaveURL(/#\/files/);
  await expect(files.getByRole("toolbar", { name: "Reader tools" })).toBeVisible();
  await expect(side.getByRole("tab", { name: "Notes" })).toHaveAttribute("aria-selected", "true");
  await expect(side.getByText("No notes on this source yet.")).toBeVisible();
  await expect(pageText(page, 1)).toContainText("Fatigue tests");

  // A passage is marked here and it is the note of the Library's tab over the same file.
  await tool(page, "Highlight").click();
  await select(page, "Fatigue tests");
  await expect(side.getByRole("list", { name: "Notes on this source" }).getByRole("listitem")).toHaveCount(1);
  await side.getByRole("tab", { name: "Details" }).click();
  await expect(side).toContainText("papers/okonkwo-2019.pdf");
  await expect(side).toContainText(/\d+ pages, /);

  // The words chosen go to the agent of the file.
  await tool(page, "Select").click();
  await select(page, "Fatigue tests");
  await files.getByRole("toolbar", { name: "Selected text" }).getByRole("button", { name: "Ask the agent" }).click();
  await expect(side.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
  await expect(side).toContainText("okonkwo-2019.pdf, the selected text");

  // Another PDF starts with nothing of the first one.
  await page.getByRole("treeitem", { name: "second.pdf", exact: true }).dblclick();
  await side.getByRole("tab", { name: "Notes" }).click();
  await expect(side.getByText("No notes on this source yet.")).toBeVisible();
  await page.evaluate(() => (window.location.hash = `#/reader?path=${encodeURIComponent("papers/okonkwo-2019.pdf")}`));
  await expect(page.getByRole("list", { name: "Notes on this source" }).getByRole("listitem")).toHaveCount(1);
});

test("reader: highlight, note, reload, delete", async ({ page, app }) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await expect(notes(page).getByRole("listitem")).toHaveCount(0);

  // Select (the default) reads: a selection creates nothing and opens no panel.
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  await expect(tools.getByRole("button")).toHaveText(["Hand", "Select", "Highlight", "Note", "Figure"]);
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
  await select(page, "Single-lap joints", "adherends");
  await expect(editorOf(page)).toBeHidden();
  await expect(notes(page).getByRole("listitem")).toHaveCount(0);
  expect(notesOnDisk(app)).toHaveLength(0);

  // Highlight tool: a selection becomes a highlight at once; the active tool again returns to Select.
  await tools.getByRole("button", { name: "Highlight" }).click();
  await select(page, "Single-lap joints", "adherends");
  await noteCount(page, 1);
  await expect(page.locator(".rd-marks mark.hl")).not.toHaveCount(0);
  await noteCount(page, 1);

  // Note tool: the Selected passage panel opens; Cancel closes it without a file.
  await tools.getByRole("button", { name: "Note" }).click();
  await expect(tools.getByRole("button", { name: "Highlight" })).toHaveAttribute("aria-pressed", "false");
  await select(page, "conditioned for 28 days", "before testing");
  const panel = editorOf(page);
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel).toBeHidden();
  expect(notesOnDisk(app)).toHaveLength(1);
  // Escape returns to Select, and so does the tool in use; H takes the hand.
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Note" }).click();
  await tools.getByRole("button", { name: "Note" }).click();
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Note" }).click();
  await page.keyboard.press("h");
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Note" }).click();

  await select(page, "conditioned for 28 days", "before testing");
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("Check the humidity against C-004.");
  await panel.getByRole("button", { name: "Save note" }).click();
  await expect(panel).toBeHidden();
  await noteCount(page, 2);
  expect(notesOnDisk(app)).toHaveLength(2);

  // Both survive a reload (they are files in the project).
  await page.reload();
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await noteCount(page, 2);
  await expect(notes(page).getByText("Check the humidity against C-004.").or(notes(page).getByText(/conditioned for 28 days/))).toBeVisible();
  await expect(page.locator(".rd-marks mark.hl")).not.toHaveCount(0);

  // Delete one from the list with the Delete key.
  await notes(page).getByRole("listitem").first().focus();
  await page.keyboard.press("Delete");
  await page.getByRole("dialog", { name: "Delete this note?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await noteCount(page, 1);
  expect(notesOnDisk(app)).toHaveLength(1);
});

test("reader: pages run one after another; the page number follows the scroll and a number scrolls", async ({ page, app }) => {
  await start(page, app);
  const gutter = page.locator(".pdf-gutter");
  const number = page.getByRole("textbox", { name: "Page number" });
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await expect(number).toHaveValue("1");
  // Every page has its place: three slots, one under the other.
  await expect(page.locator(".rd-slot")).toHaveCount(3);

  // Scrolling moves the number; typing a number scrolls to the page.
  await gutter.evaluate((box) => { box.scrollTop = box.scrollHeight; });
  await expect(number).toHaveValue("3");
  await number.fill("2");
  await number.press("Enter");
  await expect(number).toHaveValue("2");
  await expect.poll(async () => (await page.locator('.rd-slot[data-page="2"]').boundingBox())!.y - (await gutter.boundingBox())!.y).toBeLessThan(40);
  await more(page, "Previous page");
  await expect(number).toHaveValue("1");
  await more(page, "Next page");
  await expect(number).toHaveValue("2");

  // Who looks at another tab and comes back is on the page that was being read.
  const views = page.getByRole("tablist", { name: "Library views" });
  await views.getByRole("tab", { name: "Bibliometrics" }).click();
  await expect(gutter).toHaveCount(0);
  await views.getByRole("tab", { name: /^okonkwo-2019/ }).click();
  await expect(pageText(page, 2)).toBeVisible();
  await expect(number).toHaveValue("2");

  // Zoom keeps the page in view; the tool survives the page change.
  await zoom(page, "Zoom in");
  await expect(number).toHaveValue("2");
  await page.getByRole("group", { name: "Tool", exact: true }).getByRole("button", { name: "Highlight" }).click();
  await gutter.evaluate((box) => { box.scrollTop = 0; });
  await expect(number).toHaveValue("1");
  await expect(page.getByRole("group", { name: "Tool", exact: true }).getByRole("button", { name: "Highlight" })).toHaveAttribute("aria-pressed", "true");
});

test("reader: clicking a note opens a read-only card; Edit opens the editor, Cancel and Save return to the card; Delete… asks", async ({ page, app }) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  const editor = editorOf(page);
  const card = cardOf(page);
  const row = (n: number) => notes(page).getByRole("listitem").nth(n);

  // A note is written with the Note tool; Escape goes back to Select.
  await tools.getByRole("button", { name: "Note" }).click();
  await select(page, "conditioned for 28 days", "before testing");
  await editor.getByRole("textbox", { name: "Note", exact: true }).fill("Check the humidity against [[C-004]] first.");
  await editor.getByRole("button", { name: "Save note" }).click();
  await expect(editor).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");

  // With no tool to mark, clicking the note's row opens the read-only card: its place, rendered note, author and date; no field.
  await row(0).click();
  await expect(card).toBeVisible();
  await expect(card.getByText("p. 1")).toBeVisible();
  await expect(card.locator(".wikilink")).toHaveText("[[C-004]]");
  await expect(card.getByText("Check the humidity against")).toBeVisible();
  await expect(card.getByText(/^You · /)).toBeVisible();
  await expect(card.getByRole("textbox")).toHaveCount(0);
  await expect(editor).toBeHidden();

  // Escape, the close mark and a click outside each close it.
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await row(0).click();
  await card.getByRole("button", { name: "Close", exact: true }).click();
  await expect(card).toBeHidden();
  await row(0).click();
  await expect(card).toBeVisible();
  await page.locator(".pdf-gutter").click({ position: { x: 4, y: 4 } });
  await expect(card).toBeHidden();

  // Clicking the highlight on the page opens the same card.
  await page.locator(".rd-note-mark").first().click();
  await expect(card).toBeVisible();

  // Edit: the editor; Cancel returns to the card unchanged.
  await card.getByRole("button", { name: "Edit" }).click();
  await expect(editor).toBeVisible();
  await expect(card).toBeHidden();
  await editor.getByRole("textbox", { name: "Note", exact: true }).fill("changed but not saved");
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect(editor).toBeHidden();
  await expect(card.getByText("Check the humidity against")).toBeVisible();

  // Edit and Save: the file is written and the card shows the new text.
  await card.getByRole("button", { name: "Edit" }).click();
  await editor.getByRole("textbox", { name: "Note", exact: true }).fill("Humidity is **fixed** at 50 %.");
  await editor.getByRole("button", { name: "Save note" }).click();
  await expect(editor).toBeHidden();
  await expect(card.locator("strong")).toHaveText("fixed");
  expect(readFileSync(notesOnDisk(app)[0]!, "utf8")).toContain("Humidity is **fixed** at 50 %.");

  // A highlight without a note opens the same card, with Add a note.
  await page.keyboard.press("Escape");
  await tools.getByRole("button", { name: "Highlight" }).click();
  await select(page, "Single-lap joints", "adherends");
  await tools.getByRole("button", { name: "Highlight" }).click();
  await expect(notes(page).getByRole("listitem")).toHaveCount(2);
  await row(0).click();
  await expect(card.getByRole("heading", { name: "Highlight" })).toBeVisible();
  await card.getByRole("button", { name: "Add a note" }).click();
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect(card).toBeVisible();

  // Delete… asks; Cancel keeps it, Delete removes it.
  const ask = page.getByRole("dialog", { name: "Delete this note?" });
  const remove = async () => {
    await card.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitem", { name: /^Delete…/ }).click();
  };
  await remove();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(notes(page).getByRole("listitem")).toHaveCount(2);
  await remove();
  await ask.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(card).toBeHidden();
  await expect(notes(page).getByRole("listitem")).toHaveCount(1);
});

test("reader: a highlight has one of five colours: chosen in the toolbar, kept in the note's file and after a reload, changed from the card", async ({ page, app }) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  const control = page.getByRole("button", { name: /^Highlight colour:/ });
  const menu = page.getByRole("menu", { name: "Highlight colour" });

  // The colour is asked where it is used: with Highlight or Note on. It is yellow until another is chosen.
  await expect(control).toHaveCount(0);
  await tools.getByRole("button", { name: "Highlight" }).click();
  await expect(control).toHaveAttribute("aria-label", "Highlight colour: Yellow");
  await expect(control).toHaveAttribute("aria-haspopup", "menu");
  await control.click();
  await expect(menu.getByRole("menuitemradio")).toHaveCount(5);
  await expect(menu.getByRole("menuitemradio", { name: "Yellow" })).toHaveAttribute("aria-checked", "true");
  for (const name of ["Yellow", "Green", "Blue", "Pink", "Orange"]) await expect(menu.getByRole("menuitemradio", { name })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await control.click();
  await menu.getByRole("menuitemradio", { name: "Green" }).click();
  await expect(menu).toBeHidden();
  await expect(control).toHaveAttribute("aria-label", "Highlight colour: Green");

  // A new highlight is green, and its row says so in words; the file holds the colour.
  await select(page, "Single-lap joints", "adherends");
  await page.keyboard.press("Escape");
  await expect(page.locator(".rd-marks mark.hl-green")).not.toHaveCount(0);
  await expect(notes(page).getByRole("img", { name: "Green" })).toBeVisible();
  expect(readFileSync(notesOnDisk(app)[0]!, "utf8")).toContain('"color":"green"');

  // It survives a reload, and so does the colour chosen for the next ones (the session remembers it).
  await page.reload();
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await expect(page.locator(".rd-marks mark.hl-green")).not.toHaveCount(0);
  await tool(page, "Highlight").click();
  await expect(control).toHaveAttribute("aria-label", "Highlight colour: Green");
  await tool(page, "Hand").click();

  // The "…" of a highlight changes its colour; the page, the row and the file follow.
  await notes(page).getByRole("listitem").first().click();
  const card = cardOf(page);
  const colour = async (name: string) => {
    await card.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitem", { name: "Colour" }).click();
    return page.getByRole("menuitemradio", { name });
  };
  await expect(await colour("Green")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "Pink" }).click();
  await expect(page.locator(".rd-marks mark.hl-pink")).not.toHaveCount(0);
  await expect(page.locator(".rd-marks mark.hl-green")).toHaveCount(0);
  await expect(notes(page).getByRole("img", { name: "Pink" })).toBeVisible();
  expect(readFileSync(notesOnDisk(app)[0]!, "utf8")).toContain('"color":"pink"');

  // The editor of a note has the same row; the colour is saved with Save, not before.
  await card.getByRole("button", { name: "Add a note" }).click();
  const editor = editorOf(page);
  await editor.getByRole("radio", { name: "Blue" }).click();
  await editor.getByRole("textbox", { name: "Note", exact: true }).fill("Now a note.");
  await expect.poll(() => readFileSync(notesOnDisk(app)[0]!, "utf8")).toContain('"color":"pink"');
  await editor.getByRole("button", { name: "Save note" }).click();
  await expect(page.locator(".rd-marks mark.hl-blue")).not.toHaveCount(0);
  expect(readFileSync(notesOnDisk(app)[0]!, "utf8")).toContain('"color":"blue"');
});

test("reader: a library reference opens from Open PDF and from a double click, annotates, and survives a reload", async ({ page, app }) => {
  // A reference of the fixture library gets the readable PDF (the fixture's own PDFs are not drawable).
  const listed = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; libraryId: string; sourceId: string; title: string; attachments: unknown[] }[] };
  const row = listed.rows.find((r) => r.attachments.length === 0);
  if (row === undefined) throw new Error("the fixture has no reference without a file");
  const readable = join(app.fixture.projectDir, "okonkwo-2019.pdf");
  copyFileSync(PDF, readable);
  const attached = (await app.call("library.attachFile", { libraryId: row.libraryId, sourceId: row.sourceId, path: readable })) as { accepted: boolean };
  expect(attached.accepted).toBe(true);

  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  const line = grid.getByRole("row").filter({ hasText: row.title }).first();

  // The button: the dock's Open PDF is a link to the reader on that reference.
  await line.click();
  const open = page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("link", { name: "Open PDF" });
  await expect(open).not.toHaveAttribute("aria-disabled", "true");
  await expect(open).toHaveAttribute("href", new RegExp(`^#/reader\\?ref=${encodeURIComponent(row.qualifiedRef).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await open.click();
  await expect(page).toHaveURL(/#\/reader\?ref=/);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");

  // The double click on the row leads to the same place.
  await openApp(page, app);
  await grid.getByRole("row").filter({ hasText: row.title }).first().dblclick();
  await expect(page).toHaveURL(/#\/reader\?ref=/);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");

  // Mark a passage (Highlight is turned on first), reload: the mark is still there.
  await page.getByRole("group", { name: "Tool", exact: true }).getByRole("button", { name: "Highlight" }).click();
  await select(page, "Single-lap joints", "adherends");
  await noteCount(page, 1);
  await page.reload();
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await noteCount(page, 1);
  await expect(page.locator(".rd-marks mark.hl")).not.toHaveCount(0);

  // Open in Library: that reference, selected, with its Complete and History one step away.
  await dock(page).getByRole("tab", { name: "Details" }).click();
  await page.getByRole("button", { name: "More for this reference" }).click();
  await page.getByRole("menuitem", { name: "Open in Library" }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(line).toHaveAttribute("aria-selected", "true");
  await line.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Complete this reference" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "History…" })).toBeVisible();
});

test("reader: a page with no text layer and a file that is not there say so in words", async ({ page, app }) => {
  await start(page, app);
  await expect(page.getByRole("article", { name: "Page 1 of okonkwo-2019" })).toBeVisible();
  await page.getByRole("textbox", { name: "Page number" }).fill("3");
  await page.getByRole("textbox", { name: "Page number" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "This page has no text" })).toBeVisible();

  await openApp(page, app, "#/reader?path=papers%2Fnot-there.pdf");
  await expect(page.getByRole("alert").first()).toContainText("the PDF is not there (the file was moved or deleted)");
  await expect(page.locator(".rd-canvas")).toHaveCount(0);

  await openApp(page, app, "#/reader");
  await expect(page.getByRole("heading", { name: "Read a paper closely" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Choose it in the Library" }).click();
  await expect(page).toHaveURL(/#\/library$/);
});

test("reader: a PDF of more than 50 MB is read by ranges, not whole", async ({ page, app }) => {
  test.setTimeout(240_000);
  const dir = mkdtempSync(join(tmpdir(), "gs-bigpdf-"));
  try {
    const file = join(dir, "large.pdf");
    const pages = 2000;
    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(file);
      out.on("error", reject).on("finish", resolve);
      const offsets: number[] = [];
      let length = 0;
      const put = (text: string) => {
        out.write(text, "latin1");
        length += Buffer.byteLength(text, "latin1");
      };
      const obj = (n: number, body: string) => {
        offsets[n] = length;
        put(`${n} 0 obj\n${body}\nendobj\n`);
      };
      put("%PDF-1.4\n");
      obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
      obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
      // Each page carries ~27 KB of invisible filler (a comment-like text block) so the file grows past 50 MB.
      const filler = `${"0 0 m 1 1 l S\n".repeat(2000)}`;
      for (let i = 0; i < pages; i++) {
        const stream = `BT /F1 14 Tf 72 720 Td (Page ${i + 1} of the large file) Tj ET\n${filler}`;
        obj(4 + i * 2, `<< /Type /Page /Parent ${4 + pages * 2 + Math.floor(i / 20)} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
        obj(5 + i * 2, `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
      }
      // A balanced page tree, as real files have: a flat list of 2000 kids makes pdf.js read every page to find the last.
      const groups = Math.ceil(pages / 20);
      for (let g = 0; g < groups; g++) {
        const first = g * 20;
        const last = Math.min(pages, first + 20);
        obj(4 + pages * 2 + g, `<< /Type /Pages /Parent 2 0 R /Count ${last - first} /Kids [${Array.from({ length: last - first }, (_, k) => `${4 + (first + k) * 2} 0 R`).join(" ")}] >>`);
      }
      obj(2, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: groups }, (_, g) => `${4 + pages * 2 + g} 0 R`).join(" ")}] >>`);
      const total = 3 + pages * 2 + groups;
      const xref = length;
      put(`xref\n0 ${total + 1}\n0000000000 65535 f \n`);
      for (let n = 1; n <= total; n++) put(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
      put(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      out.end();
    });
    const bytes = statSync(file).size;
    expect(bytes).toBeGreaterThan(50 * 1024 * 1024);
    mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
    copyFileSync(file, join(app.fixture.projectDir, "papers", "large.pdf"));

    let reads = 0;
    let readBytes = 0;
    page.on("request", (request) => {
      const body = request.postData() ?? "";
      if (!body.includes('"reader.read"')) return;
      reads += 1;
      readBytes += Number(/"length":\s*(\d+)/.exec(body)?.[1] ?? 0);
    });
    await start(page, app, "large.pdf");
    const main = page.getByRole("main", { name: "Reader" });
    await expect(main.getByRole("article", { name: "Page 1 of large" })).toBeVisible({ timeout: 90_000 });
    await expect(pageText(page, 1)).toContainText("Page 1 of the large file", { timeout: 60_000 });
    const number = page.getByRole("textbox", { name: "Page number" });
    await number.fill("1500");
    await number.press("Enter");
    await expect(pageText(page, 1500)).toContainText("Page 1500 of the large file", { timeout: 60_000 });
    console.log(`large PDF: ${bytes} bytes, ${reads} reader.read requests, ${readBytes} bytes requested`);
    expect(reads).toBeGreaterThan(1);
    expect(readBytes).toBeLessThan(bytes / 10);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reader: keyboard order, Escape returns to Select, the note card takes focus, and axe holds with the card and the editor open", async ({ page, app }, info) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  const editor = editorOf(page);
  const card = cardOf(page);
  const serious = async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    return violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }));
  };

  // Tab walks the toolbar left to right: page, zoom, tools, find, the rest.
  await page.getByRole("textbox", { name: "Page number" }).focus();
  const order: string[] = [];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim() ?? ""));
  }
  expect(order).toEqual([expect.stringMatching(/^Zoom, /), "Hand", "Select", "Highlight", "Note", "Figure", "Find in this document", "More"]);

  // Escape returns to Select from Highlight and from Note.
  await tools.getByRole("button", { name: "Highlight" }).focus();
  await page.keyboard.press("Enter");
  await expect(tools.getByRole("button", { name: "Highlight" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");

  // A note, then its card: focus is inside it, Escape closes it and gives focus back.
  await tools.getByRole("button", { name: "Note" }).click();
  await select(page, "conditioned for 28 days", "before testing");
  await expect(editor).toBeVisible();
  expect(await serious(), "axe with the editor open").toEqual([]);
  await editor.getByRole("textbox", { name: "Note", exact: true }).fill("Check the humidity against [[C-004]] first.");
  await editor.getByRole("button", { name: "Save note" }).click();
  await expect(editor).toBeHidden();
  await page.keyboard.press("Escape");
  const row = notes(page).getByRole("listitem").first();
  await row.click();
  await expect(card).toBeVisible();
  await expect.poll(() => card.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  expect(await serious(), "axe with the card open").toEqual([]);
  if (process.env.T92_SHOTS) await page.screenshot({ path: `${process.env.T92_SHOTS}/t92b-app-card-${info.project.name}.png` });
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  expect(await serious(), "axe with the reader at rest").toEqual([]);
});

test("reader: Ctrl+wheel and Ctrl +, -, 0 zoom the page", async ({ page, app }) => {
  await start(page, app);
  const level = page.locator("#rd-zoom");
  await expect(level).toHaveAttribute("aria-label", "Zoom, 110 percent");
  await page.keyboard.press("Control+=");
  await expect(level).toHaveAttribute("aria-label", "Zoom, 125 percent");
  await page.keyboard.press("Control+-");
  await page.keyboard.press("Control+-");
  await page.keyboard.press("Control+-");
  await expect(level).toHaveAttribute("aria-label", "Zoom, 90 percent");
  // 0 fits the page: all of it is seen.
  await page.keyboard.press("Control+0");
  await expect(level).not.toHaveAttribute("aria-label", "Zoom, 90 percent");
  const whole = (await page.locator('.rd-slot[data-page="1"]').boundingBox())!;
  const fitted = Number(/(\d+) percent/.exec((await level.getAttribute("aria-label")) ?? "")?.[1]);
  expect(whole.height).toBeLessThanOrEqual((await page.locator(".pdf-gutter").boundingBox())!.height);
  const box = (await page.locator(".pdf-gutter").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect.poll(async () => Number(/(\d+) percent/.exec((await level.getAttribute("aria-label")) ?? "")?.[1])).toBeGreaterThan(fitted);
});

test("reader: right-click on the page offers what can be done there; with a passage selected its actions work", async ({ page, app }) => {
  await start(page, app);
  const words = pageText(page, 1).locator("span").filter({ hasText: /\w{5,}/ }).first();
  await expect(words).toBeVisible();
  // Nothing selected: the rows of the page.
  await words.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Page", exact: true });
  for (const name of ["Previous page", "Next page", "Mark an area", "Find evidence in this PDF"]) await expect(menu.getByText(name, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  // A passage selected: the bar beside it, and the same on a right click. Highlight makes the annotation.
  await select(page, "conditioned for 28 days", "before testing");
  const bar = page.getByRole("toolbar", { name: "Selected text" });
  await expect(bar.getByRole("button")).toHaveText(["Highlight", "Note", "Evidence…", "Ask the agent", ""]);
  const marked = await page.evaluate(() => {
    const box = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  await page.mouse.click(marked.x, marked.y, { button: "right" });
  const rows = page.getByRole("menu").first();
  for (const name of ["Highlight", "Note…", "Use as evidence…", "Ask the agent", "Copy", "Copy with citation"]) await expect(rows.getByText(name, { exact: true })).toBeVisible();
  await rows.getByText("Highlight", { exact: true }).click();
  await expect(rows).toBeHidden();
  await noteCount(page, 1);
});

test.describe("with a scripted agent", () => {
  test.use({
    agent: {
      version: 1,
      steps: [
        {
          action: "prompt",
          text: 'About this passage of page 1 of the PDF of papers/okonkwo-2019.pdf, "okonkwo-2019":\n\n> conditioned for 28 days before testing\n\nExplain this passage: what it claims, what it rests on, and anything in it that needs checking.',
        },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "tool_start", id: "r1", name: "library_read", input: { sourceId: "S-0001" } } },
        { action: "event", event: { type: "tool_end", id: "r1", name: "library_read", isError: false, result: '{"status":"ok","sourceId":"S-0001"}' } },
        { action: "event", event: { type: "text", text: "The coupons were conditioned for 28 days before testing, so the humidity history is fixed." } },
        { action: "event", event: { type: "turn_end" } },
      ],
    },
  });

  test("reader: Explain this passage starts a session about the selected passage in the dock's Agent tab", async ({ page, app }, info) => {
    await start(page, app);
    await expect(pageText(page, 1)).toContainText("Fatigue tests");
    await tool(page, "Select").click();
    await select(page, "conditioned for 28 days", "before testing");
    await page.getByRole("button", { name: "More for the selected text" }).click();
    await page.getByRole("menuitem", { name: "Explain this passage" }).click();
    await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Agent" })).toContainText("the humidity history is fixed");
    // The work is said in words, as on the agent's own page, and never as the call and its answer.
    await expect(page.getByRole("tabpanel", { name: "Agent" })).not.toContainText(/library_read|sourceId/);
    await page.screenshot({ path: info.outputPath("reader-agent-explain.png") });
  });

  test("reader: Find evidence in this PDF writes the whole question, and the person sends it", async ({ page, app }) => {
    await start(page, app);
    await dock(page).getByRole("tab", { name: "Agent" }).click();
    const tab = page.getByRole("tabpanel", { name: "Agent" });
    await tab.getByRole("button", { name: "Find evidence in this PDF" }).click();
    await expect(tab.getByRole("textbox", { name: "Message the agent" })).toHaveValue(/^Read the claims of my project and this whole PDF\./);
  });
});

/** What the local engine would find in a real paper; it finds nothing in the small fixture. */
async function giveFigures(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const { id, method } = route.request().postDataJSON();
    if (method !== "reader.objects") return route.continue();
    const result = {
      objects: [
        { page: 1, kind: "figure", x: 120, y: 300, width: 220, height: 140, caption: "Fig. 1: specimen geometry" },
        { page: 1, kind: "table", x: 120, y: 470, width: 260, height: 90 },
        { page: 2, kind: "table", x: 80, y: 400, width: 260, height: 90, caption: "Table 2. Cycles to failure" },
      ],
      headings: [
        { page: 1, y: 60, text: "3 Fatigue tests" },
        { page: 2, y: 60, text: "3.2 Life under spectrum loading" },
      ],
      engine: "liteparse",
      degraded: [],
    };
    await route.fulfill({ json: { id, ok: true, result } });
  });
}
/** A point of the first page, given in points of the PDF. Asked for again after what may have scrolled the page. */
async function onPage(page: Page) {
  const box = (await page.locator('.rd-slot[data-page="1"] .rd-page').boundingBox())!;
  return (x: number, y: number) => [box.x + x * 1.1, box.y + y * 1.1] as const;
}
const figureBar = (page: Page, name: string) => page.getByRole("toolbar", { name, exact: true });

test("reader: a figure is named under the hand, a click takes all of it, and its note shows the figure and not a quote", async ({ page, app }, info) => {
  await giveFigures(page);
  await start(page, app);
  const regions = page.locator('.rd-slot[data-page="1"] .rd-page > .rd-region');
  await expect(regions).toHaveCount(2);
  let at = await onPage(page);
  await page.mouse.move(...at(200, 360));
  await expect(page.locator(".rd-region-name").filter({ visible: true })).toHaveText(["Figure 1"]);
  await page.mouse.click(...at(200, 360));
  const bar = figureBar(page, "Figure 1");
  await expect(bar.getByRole("button")).toHaveText(["Extract data from the chart…", "Note", "Mark", "Evidence…", "Ask the agent", ""]);
  await expect(page.locator(".rd-region.is-chosen .rd-handle")).toHaveCount(4);
  await page.screenshot({ path: info.outputPath("reader-figure.png") });

  await bar.getByRole("button", { name: "Note" }).click();
  const panel = editorOf(page);
  await expect(panel).toContainText("Figure 1 · p. 1");
  await expect(panel.getByRole("img", { name: "Figure 1" }).locator("canvas[data-drawn]")).toBeVisible();
  await expect(panel.locator("blockquote")).toHaveCount(0);
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("The geometry we will copy.");
  await panel.getByRole("button", { name: "Save note" }).click();
  await expect(panel).toBeHidden();
  await noteCount(page, 1);
  const row = notes(page).getByRole("listitem").filter({ hasText: "The geometry we will copy." });
  await expect(row).toContainText("Figure 1 · p. 1");
  await expect(row.getByRole("img", { name: "Figure 1" }).locator("canvas[data-drawn]")).toBeVisible();
  // On the page the mark is a frame, not a wash over the picture; a click on it opens the note.
  await expect(page.locator(".rd-marks .rd-region.is-framed")).toHaveCount(1);
  await expect(page.locator(".rd-marks mark.hl")).toHaveCount(0);
  at = await onPage(page);
  await page.mouse.click(...at(200, 360));
  await expect(cardOf(page)).toContainText("The geometry we will copy.");
  await expect(cardOf(page).getByRole("img", { name: "Figure 1" })).toBeVisible();
  expect(notesOnDisk(app)).toHaveLength(1);
  // Dragging the page with the hand, starting on the table, takes nothing.
  await cardOf(page).getByRole("button", { name: "Close" }).click();
  at = await onPage(page);
  await page.mouse.move(...at(200, 510));
  await page.mouse.down();
  await page.mouse.move(...at(200, 450), { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("#rd-figure")).toHaveCount(0);
});

test("reader: the bar of a figure at the right stays in what is seen of the page, and nothing has to be scrolled across", async ({ page, app }) => {
  await giveFigures(page);
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await tool(page, "Figure").click();
  const gutter = page.locator(".pdf-gutter");
  const across = () => gutter.evaluate((element) => element.scrollWidth - element.clientWidth);
  const before = await across();
  const seen = (await gutter.boundingBox())!;
  const sheet = (await page.locator(".rd-page").first().boundingBox())!;
  const right = Math.min(sheet.x + sheet.width, seen.x + seen.width) - 30;
  await page.mouse.move(right - 40, sheet.y + 90);
  await page.mouse.down();
  await page.mouse.move(right, sheet.y + 150, { steps: 6 });
  await page.mouse.up();
  const bar = (await figureBar(page, "Marked area").boundingBox())!;
  expect(bar.x + bar.width).toBeLessThanOrEqual(seen.x + seen.width);
  expect(bar.x).toBeGreaterThanOrEqual(seen.x);
  expect(await across()).toBe(before);
});

test("reader: the Figure tool frames what is on the page, draws a box where nothing was found, and its corners adjust it", async ({ page, app }) => {
  await giveFigures(page);
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await tool(page, "Figure").click();
  await expect(page.locator('.rd-slot[data-page="1"] .rd-region-name').filter({ visible: true })).toHaveText(["Figure 1", "Table"]);
  const at = await onPage(page);
  // Over text too: with this tool the drag draws a box and selects nothing.
  await page.mouse.move(...at(80, 60));
  await page.mouse.down();
  await page.mouse.move(...at(300, 160), { steps: 8 });
  await expect(page.locator(".rd-drag")).toBeVisible();
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  const bar = figureBar(page, "Marked area");
  await expect(bar).toBeVisible();
  const frame = page.locator(".rd-region.is-chosen");
  const before = (await frame.boundingBox())!;
  const corner = (await frame.locator(".rd-handle.is-se").boundingBox())!;
  await page.mouse.move(corner.x + 5, corner.y + 5);
  await page.mouse.down();
  await page.mouse.move(corner.x + 65, corner.y + 45, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width - before.width)).toBeGreaterThan(50);
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "Mark" }).click();
  await noteCount(page, 1);
  expect(notesOnDisk(app)).toHaveLength(1);
  await expect(notes(page).getByRole("listitem")).toContainText("Marked area · p. 1");
  await expect(bar).toBeHidden();
  // Escape lets go of a figure, then of the tool.
  await page.mouse.click(...at(200, 510));
  await expect(figureBar(page, "Table")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#rd-figure")).toHaveCount(0);
  await expect(tool(page, "Figure")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");
});

/** A page with a table between rules and an equation with its number, as a journal prints them. */
const TABLE_ROWS = [["Adhesive", "Mean life", "Ratio"], ["Baseline", "1,677", "1.00"], ["Toughened T1", "2,314", "1.38"], ["Toughened T2", "1,989", "1.19"]];
const PRINTED = pdfDrawn([
  [
    // Lines as wide as the column: the number of an equation ends where they do.
    ...[748, 734, 720, 660, 646].map((y) => wordsAt(72, y, "The energy of the joint follows from its mass, and the life of each adhesive is in the table.")),
    wordsAt(250, 690, "E = m"), wordsAt(279, 690, "c"), wordsAt(285, 695, "2", 7), wordsAt(490.2, 690, "(1)"),
    ...[600, 584, 536].map((y) => `0.6 w 100 ${y} m 380 ${y} l S\n`),
    ...TABLE_ROWS.flatMap((cells, row) => cells.map((cell, column) => wordsAt([104, 220, 320][column]!, 588 - row * 15, cell))),
  ].join(""),
]);

test("reader: a note on an equation has its LaTeX, read from the page and drawn beside it", async ({ page, app }) => {
  place(app, "papers/printed.pdf", PRINTED);
  await start(page, app, "printed.pdf");
  await page.locator(".rd-page > .rd-region").first().click({ force: true });
  await figureBar(page, "Equation 1").getByRole("button", { name: "Note" }).click();
  const panel = editorOf(page);
  const words = panel.getByRole("textbox", { name: "Note", exact: true });
  await expect(words).toHaveValue("$$\\mathrm{E}=\\mathrm{mc}^{2}$$\n");
  await expect(panel.locator(".rd-math math")).toBeVisible();
  // What is typed over it is what is drawn; words can follow it.
  await words.fill("$$E=\\gamma mc^2$$\nOnly at rest, and it costs $5 or $6.");
  await expect(panel.locator(".rd-math math")).toContainText("γ");
  await panel.getByRole("button", { name: "Save note" }).click();
  await noteCount(page, 1);
  expect(readFileSync(notesOnDisk(app)[0]!, "utf8")).toContain("$$E=\\gamma mc^2$$");
  const row = notes(page).getByRole("listitem");
  await expect(row).toContainText("Only at rest");
  await expect(row).not.toContainText("gamma");
  await row.click();
  await expect(cardOf(page).locator("math")).toHaveCount(1);
  await expect(cardOf(page)).toContainText("$5 or $6");
});

test("reader: a table is read from the page, corrected and kept as a CSV beside what was printed", async ({ page, app }) => {
  place(app, "papers/printed.pdf", PRINTED);
  await start(page, app, "printed.pdf");
  await expect(pageText(page, 1)).toContainText("energy");
  await tool(page, "Figure").click();
  const at = await onPage(page);
  await page.mouse.move(...at(95, 188));
  await page.mouse.down();
  await page.mouse.move(...at(390, 262), { steps: 8 });
  await page.mouse.up();
  await figureBar(page, "Marked area").getByRole("button", { name: "Extract…" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Extract data from the chart…", "Extract table…", "Extract equation…"]);
  await page.getByRole("menuitem", { name: "Extract table…" }).click();
  const dialog = page.getByRole("dialog", { name: "Marked area" });
  await expect(dialog.getByRole("row")).toHaveCount(4);
  await expect(dialog.getByRole("textbox", { name: "Head, column 2" })).toHaveValue("Mean life");
  const life = dialog.getByRole("textbox", { name: "Toughened T1, column 2" });
  await life.fill("2,341");
  await expect(life).toHaveAttribute("title", "Printed: 2,314");
  await expect(dialog).toContainText("You changed 1 value.");
  // Enter goes down the column and saves nothing.
  await life.press("Enter");
  await expect(dialog.getByRole("textbox", { name: "Toughened T2, column 2" })).toBeFocused();
  await dialog.getByRole("button", { name: "Save as CSV" }).click();
  await expect(page).toHaveURL(/#\/files/);
  const [csv] = readdirSync(join(app.fixture.projectDir, "data/tables")).filter((name) => name.endsWith(".csv"));
  const kept = join(app.fixture.projectDir, "data/tables", csv!);
  expect(readFileSync(kept, "utf8").trim().split("\n")).toEqual(["Adhesive,Mean life,Ratio", "Baseline,1677,1.00", "Toughened T1,2341,1.38", "Toughened T2,1989,1.19"]);
  const record = JSON.parse(readFileSync(kept.replace(/csv$/, "table.json"), "utf8"));
  expect(record.printed[2]).toEqual(["Toughened T1", "2,314", "1.38"]);
  expect(record.source).toMatchObject({ page: 1, path: "papers/printed.pdf" });
});

test("reader: Highlight and Note are for text and go over a figure", async ({ page, app }) => {
  await giveFigures(page);
  await start(page, app);
  await expect(page.locator('.rd-slot[data-page="1"] .rd-page > .rd-region')).toHaveCount(2);
  const at = await onPage(page);
  for (const name of ["Highlight", "Note"] as const) {
    await tool(page, name).click();
    await expect(page.locator(".rd-page > .rd-region")).toHaveCount(0);
    await page.mouse.click(...at(200, 360));
    await expect(page.locator("#rd-figure")).toHaveCount(0);
    await expect(editorOf(page)).toHaveCount(0);
  }
  await noteCount(page, 0);
  await select(page, "conditioned for 28 days", "before testing");
  await expect(editorOf(page)).toBeVisible();
});

test("reader: the contents stand beside the pages when there is room, and take the person to a heading or a figure", async ({ page, app }, info) => {
  await page.setViewportSize({ width: 1900, height: 900 });
  await giveFigures(page);
  await start(page, app);
  const contents = page.getByRole("navigation", { name: "Contents", exact: true });
  const button = page.getByRole("button", { name: "Contents", exact: true });
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(contents).toContainText("these headings were read from its text");
  await expect(contents.getByRole("treeitem", { name: /Life under spectrum/ })).toHaveAttribute("aria-level", "2");
  await page.screenshot({ path: info.outputPath("reader-contents.png") });

  // The table without a caption is counted apart, out of the way until it is asked for.
  await expect(contents.getByRole("treeitem", { name: "Table", exact: false })).toHaveText([/^Tables/, /^Table 2/]);
  const unnamed = contents.getByRole("treeitem", { name: /^Without a caption/ });
  await expect(unnamed).toHaveText(/1$/);
  await expect(unnamed).toHaveAttribute("aria-expanded", "false");
  await unnamed.click();
  await contents.getByRole("treeitem", { name: /^Table on page 1/ }).click();
  await expect(figureBar(page, "Table")).toBeVisible();
  await contents.getByRole("treeitem", { name: /Table 2/ }).click();
  await expect(figureBar(page, "Table 2")).toBeVisible();
  await expect(figureBar(page, "Table 2").getByRole("button", { name: "Extract table…" })).toBeFocused();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => v.id)).toEqual([]);
  const place = await page.evaluate(() => {
    const top = document.querySelector("#rd-gutter")!.getBoundingClientRect();
    const frame = document.querySelector(".rd-region.is-chosen")!.getBoundingClientRect();
    return { over: frame.top - top.top, under: top.bottom - frame.bottom };
  });
  expect(place.over).toBeGreaterThan(0);
  expect(place.under).toBeGreaterThan(0);

  // Closed by the person, they stay closed the next time.
  await button.click();
  await expect(contents).toBeHidden();
  await page.reload();
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await expect(contents).toBeHidden();

  // In a narrow reader they open over the pages, and close when a place is chosen.
  await page.setViewportSize({ width: 1200, height: 800 });
  await button.click();
  await expect(contents).toBeVisible();
  await contents.getByRole("treeitem", { name: /Fatigue tests/ }).click();
  await expect(contents).toBeHidden();
});

test("reader: a note takes tags: free text, suggested from the tags already used; they show on its card and survive a reload", async ({ page, app }, info) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  await tools.getByRole("button", { name: "Note" }).click();
  const panel = editorOf(page);

  // First note: two free tags typed, one with a comma, one with Enter.
  await select(page, "Single-lap joints", "adherends");
  await expect(panel).toBeVisible();
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("Joint geometry.");
  const tagField = panel.getByRole("combobox", { name: "Tags" });
  await tagField.fill("block-order");
  await tagField.press(",");
  await tagField.fill("S–N curve");
  await tagField.press("Enter");
  await expect(panel.getByRole("button", { name: "Remove tag block-order" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Remove tag S–N curve" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("reader-note-tags.png") });
  await panel.getByRole("button", { name: "Save note" }).click();
  await expect(panel).toBeHidden();
  expect(notesOnDisk(app).map((file) => readFileSync(file, "utf8")).join("\n")).toContain("block-order");

  // Second note (the Note tool stays on): typing part of a used tag suggests it; choosing it is optional.
  await select(page, "conditioned for 28 days", "before testing");
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("Humidity check.");
  const second = panel.getByRole("combobox", { name: "Tags" });
  await second.fill("block");
  const option = panel.getByRole("option", { name: /block-order/ });
  await expect(option).toBeVisible();
  await expect(panel.getByText("Used on notes", { exact: true })).toBeVisible();
  await option.click();
  await second.fill("my own tag");
  await panel.getByRole("button", { name: "Save note" }).click();
  await expect(panel).toBeHidden();

  // The card shows the tags; they are still there after a reload.
  await notes(page).getByRole("listitem").filter({ hasText: "Humidity check" }).click();
  const card = cardOf(page);
  await expect(card.getByRole("group", { name: "Tags" })).toContainText("block-order");
  await expect(card.getByRole("group", { name: "Tags" })).toContainText("my own tag");
  await page.reload();
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await notes(page).getByRole("listitem").filter({ hasText: "Humidity check" }).click();
  await expect(cardOf(page).getByRole("group", { name: "Tags" })).toContainText("my own tag");
});

test("reader: Hand moves the page by dragging it, with a hand cursor and no text selection; Select selects text", async ({ page, app }, info) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  // The first drag of the person selects words, as in every reader of PDF.
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
  const words = (await pageText(page, 1).locator("span").filter({ hasText: "conditioned for 28 days" }).first().boundingBox())!;
  await page.mouse.move(words.x + 2, words.y + words.height / 2);
  await page.mouse.down();
  await page.mouse.move(words.x + words.width - 2, words.y + words.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("toolbar", { name: "Selected text" })).toBeVisible();
  await page.keyboard.press("Escape");
  await tools.getByRole("button", { name: "Hand" }).click();
  const gutter = page.locator(".pdf-gutter");
  // Zoomed in, the page is larger than the column in both directions.
  for (let i = 0; i < 4; i++) await page.keyboard.press("Control+=");
  const box = (await gutter.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(centre.x, centre.y);
  expect(await page.locator(".rd-slot[data-page=\"1\"] .rd-page").evaluate((el) => getComputedStyle(el).cursor)).toBe("grab");
  const before = await gutter.evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }));
  await page.mouse.down();
  await page.mouse.move(centre.x - 120, centre.y - 160, { steps: 8 });
  await expect(gutter).toHaveClass(/is-panning/);
  await page.screenshot({ path: info.outputPath("reader-hand-panning.png") });
  await page.mouse.up();
  const after = await gutter.evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }));
  expect(after.top).toBeGreaterThan(before.top + 100);
  expect(after.left).toBeGreaterThan(before.left + 40);
  await expect(gutter).not.toHaveClass(/is-panning/);
  // Dragging over text with Hand selects nothing.
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");

  // Select: the text cursor, and a drag selects text.
  await tools.getByRole("button", { name: "Select" }).click();
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
  const cursor = await pageText(page, 1).locator("span").first().evaluate((el) => getComputedStyle(el).cursor);
  expect(cursor).toBe("text");
  await select(page, "conditioned for 28 days", "before testing");
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toContain("conditioned for 28 days");
  // The first Escape lets the passage go, and Select stays.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("toolbar", { name: "Selected text" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
});

test("reader: the tags field suggests every theme of the library taxonomy, and a chosen theme is a vocabulary tag", async ({ page, app }, info) => {
  // Two themes of the thesis library; neither is selected by the project.
  await app.call("taxonomy.theme.save", { theme: { label: "Adhesive ageing", definition: "How joints age in service." }, libraryId: "thesis" });
  await app.call("taxonomy.theme.save", { theme: { label: "Spectrum loading", definition: "Variable amplitude load blocks." }, libraryId: "thesis" });
  const suggested = (await app.call("notes.tagSuggestions", {})) as { themes: { label: string }[] };
  expect(suggested.themes.map((theme) => theme.label)).toEqual(expect.arrayContaining(["Adhesive ageing", "Spectrum loading"]));

  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await page.getByRole("group", { name: "Tool", exact: true }).getByRole("button", { name: "Note" }).click();
  await select(page, "Single-lap joints", "adherends");
  const panel = editorOf(page);
  const field = panel.getByRole("combobox", { name: "Tags" });
  await field.fill("ageing");
  const option = panel.getByRole("option", { name: /Adhesive ageing/ });
  await expect(option).toBeVisible();
  await expect(panel.getByText("Themes", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("reader-tag-themes.png") });
  await option.click();
  // A theme is kept as a vocabulary tag: the solid chip with the tag icon.
  const chip = panel.locator(".tag.tag-solid", { hasText: "Adhesive ageing" });
  await expect(chip).toBeVisible();
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("Joints age in service.");
  await panel.getByRole("button", { name: "Save note" }).click();
  await expect(panel).toBeHidden();
  expect(notesOnDisk(app).map((file) => readFileSync(file, "utf8")).join("\n")).toContain("Adhesive ageing");
});

test("reader: a passage over a sign that the PDF names wrongly and over the end of a line is quoted as the page shows it, found by its check, and still there when the PDF is opened again", async ({ page, app }, info) => {
  const listed = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; libraryId: string; sourceId: string; attachments: unknown[] }[] };
  const row = listed.rows.find((r) => r.attachments.length === 0)!;
  const lines = ["The regression gave a slope of −0.37 ± 0.06 (p < 0.05), accord-", "ing to the well-known model, in 3/", "4 of the samples."];
  place(app, "papers/signs.pdf", pdfWithSigns([lines, ["The second page has 26 samples."]]));
  await app.call("library.attachFile", { libraryId: row.libraryId, sourceId: row.sourceId, path: join(app.fixture.projectDir, "papers/signs.pdf") });
  const address = `#/reader?ref=${encodeURIComponent(row.qualifiedRef)}`;
  await openApp(page, app, address);
  await expect(pageText(page, 1)).toContainText("a slope of −0.37 ± 0.06 (p < 0.05)");
  const quote = "a slope of −0.37 ± 0.06 (p < 0.05), accord-ing to the well-known model, in 3/4 of the samples";

  // What is copied is what is quoted.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await tool(page, "Select").click();
  await select(page, "a slope of", "of the samples");
  await page.keyboard.press("Control+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(quote);

  await tool(page, "Note").click();
  await select(page, "a slope of", "of the samples");
  const panel = editorOf(page);
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("The slope is negative.");
  await panel.getByRole("button", { name: "Save note" }).click();
  await noteCount(page, 1);
  expect(readFileSync(notesOnDisk(app)[0]!, "utf8")).toContain(quote);

  // As evidence of a claim it is looked for in the stored PDF.
  await notes(page).getByRole("listitem").click();
  await cardOf(page).getByRole("button", { name: "Use as evidence…" }).click();
  await page.getByRole("dialog", { name: "Use as evidence" }).getByRole("button", { name: "Add evidence" }).click();
  const claim = page.getByRole("dialog", { name: "New claim from this passage" });
  await claim.getByRole("textbox", { name: "What do you claim?" }).fill("The slope is negative");
  await claim.getByRole("button", { name: "Make draft" }).click();
  await expect(claim).toBeHidden();
  await openApp(page, app, "#/ledger");
  await page.getByRole("table", { name: "Claims", exact: true }).locator("tbody tr").first().click();
  await expect(dock(page).getByRole("region", { name: "Checks" })).toContainText("Passed");

  await openApp(page, app, address);
  await noteCount(page, 1);
  await expect(page.locator(".rd-marks mark.hl-person").first()).toHaveAttribute("aria-label", quote);
  // It covers the three lines.
  const tops = await page.locator(".rd-marks mark.hl-person").evaluateAll((marks) => new Set(marks.map((mark) => Math.round(mark.getBoundingClientRect().top / 12))).size);
  expect(tops).toBeGreaterThanOrEqual(3);
  await page.screenshot({ path: info.outputPath("reader-signs.png") });

  // A passage cited before the signs were corrected is found at the same place.
  await openApp(page, app, `${address}&page=1&q=${encodeURIComponent("a slope of 20.37 6 0.06 (p , 0.05), accord- ing")}`);
  await expect(page.locator(".rd-match").first()).toBeVisible();

  // Find takes the hyphen of the keyboard for a minus, and a word that a line breaks as one.
  await page.getByRole("button", { name: "Find in this document" }).click();
  for (const words of ["-0.37", "according"]) {
    await page.getByRole("searchbox", { name: "Find in this document" }).fill(words);
    await expect(page.getByRole("status").filter({ hasText: "1 of 1" })).toBeVisible();
  }
});

test("reader: a table with a head over several columns goes on with the next page, and is kept with both", async ({ page, app }) => {
  await start(page, app);
  await longTable(page);
  const dialog = page.getByRole("dialog", { name: "Table 2" });
  await expect(dialog.getByRole("columnheader").filter({ has: page.getByRole("textbox", { name: "Head, columns 2 to 3" }) })).toHaveAttribute("colspan", "2");
  // Enter goes down its own column, also under a head that covers two.
  await dialog.getByRole("textbox", { name: "Head, columns 2 to 3" }).press("Enter");
  await expect(dialog.getByRole("textbox", { name: "Head, column 2" })).toBeFocused();
  await dialog.getByRole("button", { name: "Add the rows of page 2" }).click();
  await expect(dialog.getByRole("row")).toHaveCount(5);
  await expect(dialog.getByRole("heading", { name: "On the page · p. 2" })).toBeVisible();
  await dialog.getByRole("button", { name: "Save as CSV" }).click();
  await expect(dialog).toHaveCount(0);
  const folder = join(app.fixture.projectDir, "data/tables");
  const read = (end: string) => readFileSync(join(folder, readdirSync(folder).find((name) => name.endsWith(end))!), "utf8");
  expect(read(".csv").split("\n")).toEqual(["Adhesive,Life Mean (cycles),Life Ratio", "Baseline,167700,1.00", "Toughened T1,231400,1.38", "Toughened T2,198900,1.19", ""]);
  expect(JSON.parse(read(".table.json"))).toMatchObject({ spans: [{ row: 0, column: 1, rows: 1, columns: 2 }], more: [{ page: 2 }] });
});

test("reader: what was written on the line that says that a table goes on is not of a row of the next page", async ({ page, app }) => {
  await start(page, app);
  await longTable(page, true);
  const dialog = page.getByRole("dialog", { name: "Table 2" });
  const values = () => dialog.getByRole("table").getByRole("textbox").evaluateAll((cells) => cells.map((cell) => (cell as HTMLInputElement).value));
  const cells = await values();
  await dialog.getByRole("table").getByRole("textbox").nth(cells.indexOf("Continued on next page")).fill("Mine");
  await dialog.getByRole("table").getByRole("textbox").nth(cells.indexOf("Baseline")).fill("Base");
  await dialog.getByRole("button", { name: "Add the rows of page 2" }).click();
  await expect(dialog.getByRole("heading", { name: "On the page · p. 2" })).toBeVisible();
  await expect(dialog.getByRole("row")).toHaveCount(5);
  const now = await values();
  expect(now).toContain("Base");
  expect(now).toContain("Toughened T2");
  expect(now).not.toContain("Mine");
});
