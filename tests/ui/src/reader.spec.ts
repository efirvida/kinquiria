import { copyFileSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { dock, more, noteCount, notes, notesOnDisk, PDF, pageText, place, select, tool, zoom } from "./reader-app.ts";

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
  // The dock opens on the notes: the outline and the notes are there, apart from the reference.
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

test("reader: highlight, note, reload, delete", async ({ page, app }) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await expect(notes(page).getByRole("listitem")).toHaveCount(0);

  // Hand (the default) reads: a selection creates nothing and opens no panel.
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  await expect(tools.getByRole("button")).toHaveText(["Hand", "Select", "Highlight", "Note"]);
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");
  await select(page, "Single-lap joints", "adherends");
  await expect(editorOf(page)).toBeHidden();
  await expect(notes(page).getByRole("listitem")).toHaveCount(0);
  expect(notesOnDisk(app)).toHaveLength(0);

  // Highlight tool: a selection becomes a highlight at once; the active tool again returns to Hand.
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
  // Escape returns to Hand; H does too.
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Note" }).click();
  await tools.getByRole("button", { name: "Note" }).click();
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");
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

  // A note is written with the Note tool; Escape goes back to Hand.
  await tools.getByRole("button", { name: "Note" }).click();
  await select(page, "conditioned for 28 days", "before testing");
  await editor.getByRole("textbox", { name: "Note", exact: true }).fill("Check the humidity against [[C-004]] first.");
  await editor.getByRole("button", { name: "Save note" }).click();
  await expect(editor).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");

  // In Hand, clicking the note's row opens the read-only card: its place, rendered note, author and date; no field.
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
  await expect(page.getByRole("alert").first()).toContainText("No PDF was named");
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

test("reader: keyboard order, Escape returns to Hand, the note card takes focus, and axe holds with the card and the editor open", async ({ page, app }, info) => {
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
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim() ?? ""));
  }
  expect(order).toEqual([expect.stringMatching(/^Zoom, /), "Hand", "Select", "Highlight", "Note", "Find in this document", "More"]);

  // Escape returns to Hand from Highlight and from Note.
  await tools.getByRole("button", { name: "Highlight" }).focus();
  await page.keyboard.press("Enter");
  await expect(tools.getByRole("button", { name: "Highlight" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");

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
  // Hand moves the page; text is selected with the Select tool.
  await tool(page, "Select").click();

  // Nothing selected: the rows of the page.
  await words.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Page", exact: true });
  for (const name of ["Previous page", "Next page", "Mark an area"]) await expect(menu.getByText(name, { exact: true })).toBeVisible();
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
    await page.screenshot({ path: info.outputPath("reader-agent-explain.png") });
  });
});

test("reader: the Area tool marks a figure, a table or an equation by dragging a box, on a page that has text", async ({ page, app }, info) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  await more(page, "Mark an area");
  await expect(tools.getByRole("button", { name: "Area" })).toHaveAttribute("aria-pressed", "true");
  const box = (await page.locator('.rd-slot[data-page="1"] .rd-page').boundingBox())!;
  // Over text too: with the Area tool the drag draws a box and selects nothing.
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.35, { steps: 8 });
  await expect(page.locator(".rd-drag")).toBeVisible();
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  const panel = editorOf(page);
  const marked = page.getByRole("menu", { name: "Marked area" });
  await marked.getByRole("menuitem", { name: "Note on it…" }).click();
  await expect(panel).toBeVisible();
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("Figure 1: the specimen geometry.");
  await panel.getByRole("button", { name: "Save note" }).click();
  await expect(panel).toBeHidden();
  await noteCount(page, 1);
  await expect(page.locator(".rd-marks mark.hl")).not.toHaveCount(0);
  expect(notesOnDisk(app)).toHaveLength(1);
  // A second box, highlighted, is a highlight of the region only.
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.7, { steps: 8 });
  await page.mouse.up();
  await marked.getByRole("menuitem", { name: "Highlight it" }).click();
  await noteCount(page, 2);
  expect(notesOnDisk(app)).toHaveLength(2);
  // Escape returns to Hand.
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");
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


test("reader: with Highlight or Note on, a detected object shows a cross and a click selects the whole object; text still selects by dragging", async ({ page, app }, info) => {
  // The local engine finds nothing in the small fixture, so the reader's answer is given: a figure and a table on page 1.
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "reader.objects") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.result = {
      ...body.result,
      objects: [
        { page: 1, kind: "figure", x: 120, y: 300, width: 220, height: 140, caption: "Figure 1: specimen geometry" },
        { page: 1, kind: "table", x: 120, y: 470, width: 260, height: 90 },
      ],
    };
    await route.fulfill({ response, json: body });
  });
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  const box = (await page.locator('.rd-slot[data-page="1"] .rd-page').boundingBox())!;
  const scale = 1.1;
  const at = (x: number, y: number) => ({ x: box.x + x * scale, y: box.y + y * scale });

  // Hand reads: no cross, no outline.
  await page.mouse.move(at(200, 360).x, at(200, 360).y);
  await expect(page.locator(".rd-object")).toHaveCount(0);

  // Highlight on: over the figure the cross and its outline appear; over the page's text they do not.
  await tools.getByRole("button", { name: "Highlight" }).click();
  await page.mouse.move(at(200, 360).x, at(200, 360).y);
  await expect(page.locator(".rd-object")).toHaveCount(1);
  await expect(page.locator(".rd-object-kind")).toHaveText("Figure");
  await expect(page.locator(".rd-page.is-object")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("reader-object-hover.png") });
  await page.mouse.move(at(200, 220).x, at(200, 220).y);
  await expect(page.locator(".rd-object")).toHaveCount(0);

  // A click on the figure highlights the whole object at once.
  await page.mouse.click(at(200, 360).x, at(200, 360).y);
  await noteCount(page, 1);
  await expect(page.locator(".rd-marks mark.hl")).not.toHaveCount(0);

  // Note on: a click on the table opens the panel with the object as the passage; Save keeps the note.
  await tools.getByRole("button", { name: "Note" }).click();
  await page.mouse.click(at(200, 510).x, at(200, 510).y);
  const panel = editorOf(page);
  await expect(panel).toBeVisible();
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("Table of the specimen lots.");
  await panel.getByRole("button", { name: "Save note" }).click();
  await noteCount(page, 2);
  expect(notesOnDisk(app)).toHaveLength(2);
  await expect(panel).toBeHidden();

  // Text still selects by dragging, with the Note tool on.
  await select(page, "conditioned for 28 days", "before testing");
  await expect(panel).toBeVisible();
});

test("reader: Hand moves the page by dragging it, with a hand cursor and no text selection; Select selects text", async ({ page, app }, info) => {
  await start(page, app);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  const tools = page.getByRole("group", { name: "Tool", exact: true });
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");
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
  // Hand again: no selection is made by dragging, and Escape or H come back to it (the first Escape lets the passage go).
  await page.keyboard.press("Escape");
  await expect(page.getByRole("toolbar", { name: "Selected text" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(tools.getByRole("button", { name: "Hand" })).toHaveAttribute("aria-pressed", "true");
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
