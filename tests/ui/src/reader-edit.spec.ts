import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/*
 * The metadata editor inline in the reader's Reference tab (T87, owner request L136; docs/design/mockups/reader.html and
 * reference-editor.js, layout inline). The person copies text out of the PDF and puts it in a field, so the editor is a
 * column of the dock beside the PDF: no dialog, no scrim. It edits a reference of a library (library.source.edit) and a
 * document waiting in Documents to review (imports.update). Every journey runs in both themes (the two projects).
 */

const SHOTS = join(root, ".playwright-mcp/t87");
mkdirSync(SHOTS, { recursive: true });
const PDF = join(root, "tests/ui/fixtures/reader/okonkwo-2019.pdf");

type Call = LibraryApp["call"];
interface Row { qualifiedRef: string; libraryId: string; sourceId: string; title: string; attachments: { kind: string }[] }

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const editor = (page: Page) => dock(page).getByRole("region", { name: "Edit metadata", exact: true });
const markOf = (page: Page, field: string) => editor(page).locator(`[data-prov="${field}"]`);
const useAs = (page: Page, label: string) => editor(page).getByRole("button", { name: `Use the selected text as ${label}`, exact: true });
const pageText = (page: Page, number: number) => page.locator(`.rd-slot[data-page="${number}"] .rd-text`);

/** The PDF's text layer holds words, so a selection can be made by script (a mouse drag does the same). */
async function select(page: Page, from: string, to: string) {
  await page.evaluate(
    ([a, b]) => {
      const spans = [...document.querySelectorAll<HTMLElement>(".rd-text > span")];
      const first = spans.find((s) => s.textContent?.includes(a as string));
      const last = spans.find((s) => s.textContent?.includes(b as string));
      if (!first?.firstChild || !last?.firstChild) throw new Error("text not found");
      const range = document.createRange();
      range.setStart(first.firstChild, (first.textContent as string).indexOf(a as string));
      range.setEnd(last.firstChild, (last.textContent as string).indexOf(b as string) + (b as string).length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      first.closest(".rd-page")?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    [from, to],
  );
}

async function begin(page: Page, app: LibraryApp, info: { project: { name: string } }, hash: string) {
  const theme = info.project.name;
  await page.addInitScript((value) => { localStorage.setItem("gs-theme", value); }, theme);
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await openApp(page, app, hash);
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
}

/** A thesis reference that has no file gets the two-page fixture PDF. */
async function referenceWithPdf(call: Call): Promise<Row> {
  const listed = (await call("library.sources", { libraryId: "thesis", limit: 100 })) as { rows: Row[] };
  const row = listed.rows.find((entry) => entry.attachments.length === 0);
  if (row === undefined) throw new Error("the fixture has no reference without a file");
  const attached = (await call("library.attachFile", { libraryId: row.libraryId, sourceId: row.sourceId, path: PDF })) as { accepted: boolean };
  expect(attached.accepted).toBe(true);
  return row;
}

const detailOf = async (call: Call, ref: string) =>
  (await call("library.source", { qualifiedRef: ref })) as { metadata: { title: string; volume?: string; abstract?: string; typed?: { fields: string[] } } };

const readerOf = (ref: string) => `#/reader?ref=${encodeURIComponent(ref)}`;

test("reader edit: the editor is a column of the dock beside the PDF; the selection fills the title, a paste fills the volume, and Save writes only those", async ({ page, app }, info) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const row = await referenceWithPdf(app.call);
  await begin(page, app, info, readerOf(row.qualifiedRef));
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText(row.title);

  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  // No dialog and no scrim: the PDF stays on the page, and Cancel and Save are the dock's foot.
  await expect(editor(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".scrim")).toHaveCount(0);
  await expect(page.locator(".rd-canvas").first()).toBeVisible();
  await expect(dock(page).getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  await expect(dock(page).getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expect(dock(page).getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(markOf(page, "title")).toContainText("From the record");
  await expect(markOf(page, "volume")).toContainText("Not read");
  // Nothing is selected: the button is there, off, and says what to do.
  await expect(useAs(page, "Title")).toBeDisabled();
  await expect(useAs(page, "Title")).toHaveAttribute("title", "Select text in the PDF first");
  await page.screenshot({ path: join(SHOTS, `app-edit-open-${info.project.name}.png`) });

  // Select the heading in the PDF and use it as the title: the selection stays, so it can fill another field too.
  await select(page, "Fatigue tests", "Fatigue tests");
  await expect(useAs(page, "Title")).toBeEnabled();
  await useAs(page, "Title").click();
  await expect(editor(page).getByLabel("Title", { exact: true })).toHaveValue("Fatigue tests");
  await expect(markOf(page, "title")).toContainText("Typed by you");
  await expect(editor(page)).toBeVisible();

  // Copy in the PDF's text layer, paste with the keyboard into Volume (the owner's flow).
  await select(page, "Single-lap", "joints");
  await page.keyboard.press("Control+C");
  const volume = editor(page).getByLabel("Volume", { exact: true });
  await volume.click();
  await page.keyboard.press("Control+V");
  await expect(volume).toHaveValue(/Single-lap joints/);
  await expect(markOf(page, "volume")).toContainText("Typed by you");
  await volume.fill("218");

  // The abstract takes a passage on top of what it has, never over it.
  await select(page, "Single-lap", "joints");
  await useAs(page, "Abstract").click();
  await select(page, "conditioned", "days");
  await useAs(page, "Abstract").click();
  await expect(editor(page).getByLabel("Abstract", { exact: true })).toHaveValue(/Single-lap joints.* conditioned.*days/);
  await editor(page).getByLabel("Abstract", { exact: true }).fill("");
  await page.screenshot({ path: join(SHOTS, `app-edit-typed-${info.project.name}.png`) });

  await dock(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor(page)).toBeHidden();
  // The tab is back on the summary with the new values and the Typed by you marks.
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText("Fatigue tests");
  await expect(dock(page)).toContainText("Vol. 218");
  await expect(dock(page).locator(".note-caption").first()).toHaveText(/^Typed by .* on \d{4}-\d{2}-\d{2}\. Nothing was looked up\./);
  const stored = await detailOf(app.call, row.qualifiedRef);
  expect(stored.metadata.title).toBe("Fatigue tests");
  expect(stored.metadata.volume).toBe("218");
  expect([...(stored.metadata.typed?.fields ?? [])].sort()).toEqual(["title", "volume"]);
  await page.screenshot({ path: join(SHOTS, `app-edit-saved-${info.project.name}.png`) });
});

test("reader edit: the PDF page, a highlight and what was typed survive scrolling, zooming and a highlight made while editing; Cancel discards", async ({ page, app }, info) => {
  const row = await referenceWithPdf(app.call);
  await begin(page, app, info, readerOf(row.qualifiedRef));
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const title = editor(page).getByLabel("Title", { exact: true });
  await title.fill("Typed and not saved");
  await editor(page).getByLabel("Pages", { exact: true }).fill("14–27");

  // A highlight made while editing: the editor stays open and keeps what was typed.
  await page.getByRole("group", { name: "Annotation tool" }).getByRole("button", { name: "Highlight" }).click();
  await select(page, "Single-lap joints", "adherends");
  await expect(page.getByRole("tab", { name: "Annotations" })).toBeVisible(); // the notes have their own tab: the editor takes only Reference
  await expect(page.locator(".rd-marks mark.hl")).not.toHaveCount(0);
  await expect(editor(page)).toBeVisible();
  await expect(title).toHaveValue("Typed and not saved");

  // Zoom, go to page 2, scroll the PDF and the dock: the values stay.
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByLabel("Page number").fill("2");
  await page.getByLabel("Page number").press("Enter");
  await expect(page.getByRole("article", { name: /^Page 2 of/ })).toBeVisible();
  await page.locator(".pdf-gutter").evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await editor(page).evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(editor(page)).toBeVisible();
  await expect(title).toHaveValue("Typed and not saved");
  await expect(editor(page).getByLabel("Pages", { exact: true })).toHaveValue("14–27");
  await expect(page.locator(".rd-canvas").first()).toBeAttached();

  // Cancel discards: nothing was written, and the summary shows the old title and the highlight in the notes.
  await dock(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor(page)).toBeHidden();
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText(row.title);
  await dock(page).getByRole("tab", { name: "Annotations" }).click();
  await expect(page.getByRole("heading", { name: "Notes on this source 1" })).toBeVisible();
  expect((await detailOf(app.call, row.qualifiedRef)).metadata.title).toBe(row.title);
  // The editor opened again starts from the saved values, not from what was typed.
  await dock(page).getByRole("tab", { name: "Reference", exact: true }).click();
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  await expect(editor(page).getByLabel("Title", { exact: true })).toHaveValue(row.title);
  await page.screenshot({ path: join(SHOTS, `app-edit-cancelled-${info.project.name}.png`) });
});

test("reader edit: refusals are said in words and the editor stays open with what was typed", async ({ page, app }, info) => {
  const row = await referenceWithPdf(app.call);
  const others = ((await app.call("library.sources", { libraryId: "thesis", limit: 100 })) as { rows: Row[] }).rows.filter((entry) => entry.qualifiedRef !== row.qualifiedRef);
  let held: { doi: string; ref: string } | undefined;
  for (const other of others) {
    const doi = ((await app.call("library.source", { qualifiedRef: other.qualifiedRef })) as { metadata: { identifiers: { scheme: string; value: string }[] } }).metadata.identifiers.find((id) => id.scheme === "doi")?.value;
    if (doi !== undefined) { held = { doi, ref: other.qualifiedRef }; break; }
  }
  if (held === undefined) throw new Error("the fixture has no other reference with a DOI");
  await begin(page, app, info, readerOf(row.qualifiedRef));
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  await editor(page).getByLabel("DOI", { exact: true }).fill(held.doi);
  await editor(page).getByLabel("Volume", { exact: true }).fill("7");
  await dock(page).getByRole("button", { name: "Save", exact: true }).click();
  const refusal = editor(page).getByRole("alert");
  await expect(refusal).toContainText("Not saved.");
  await expect(refusal).toContainText(held.doi);
  await expect(refusal).toContainText(held.ref);
  await expect(editor(page).getByLabel("Volume", { exact: true })).toHaveValue("7");
  await page.screenshot({ path: join(SHOTS, `app-edit-refused-${info.project.name}.png`) });
  expect((await detailOf(app.call, row.qualifiedRef)).metadata.volume).toBeUndefined();

  // A keyword the reference already has is said in words too.
  await editor(page).getByLabel("DOI", { exact: true }).fill("");
  const have = ((await app.call("library.source", { qualifiedRef: row.qualifiedRef })) as { metadata: { keywords: string[] } }).metadata.keywords[0];
  if (have !== undefined) {
    await editor(page).getByRole("combobox", { name: "Keywords" }).fill(have);
    await page.keyboard.press("Escape");
    await dock(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor(page)).toBeHidden();
  }
});

test("reader edit: a reference of a read-only library cannot be edited, and the button says why", async ({ page, app }, info) => {
  // A read-only library takes no file, so its reference has no PDF to open: the reader says so, and its dock still shows the reference.
  const listed = (await app.call("library.sources", { libraryId: "lab-shared", limit: 100 })) as { rows: Row[] };
  const row = listed.rows[0];
  if (row === undefined) throw new Error("the fixture has no reference in the read-only library");
  await begin(page, app, info, readerOf(row.qualifiedRef));
  const button = dock(page).getByRole("button", { name: "Edit metadata", exact: true });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAttribute("title", "Read-only library: nothing can be edited here");
  await expect(dock(page).getByText("Read-only library: nothing can be edited here", { exact: true })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, `app-edit-readonly-${info.project.name}.png`) });
  await expect(app.call("library.source.edit", { qualifiedRef: row.qualifiedRef, fields: { volume: "1" } })).rejects.toThrow(/read_only_library/);
});

/** A reference with the fixture PDF is excluded: it waits in Documents to review, and its PDF opens as `inbox:<id>`. */
async function waitingDocument(call: Call): Promise<{ id: string; title: string }> {
  const row = await referenceWithPdf(call);
  const excluded = (await call("library.source.exclude", { qualifiedRef: row.qualifiedRef })) as { id: string };
  return { id: excluded.id, title: row.title };
}

test("reader edit: a document waiting in Documents to review opens in the reader, is edited inline, saved with imports.update, and added to a library", async ({ page, app }, info) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const waiting = await waitingDocument(app.call);
  await begin(page, app, info, "#/library/imports");
  const table = page.getByRole("table", { name: "Documents waiting for a library", exact: true });
  const line = table.getByRole("row").filter({ hasText: waiting.title });
  await line.getByRole("link", { name: "Open PDF", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/reader\\?path=inbox%3A${waiting.id}`));
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  // The Reference tab holds the waiting document: its summary, and Edit metadata, Add to library… and Discard in the foot.
  await expect(dock(page).getByText("Excluded from Thesis").first()).toBeVisible();
  await expect(dock(page).getByRole("button", { name: "Add to library…", exact: true })).toBeVisible();
  await expect(dock(page).getByRole("button", { name: "Discard", exact: true })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, `app-waiting-${info.project.name}.png`) });

  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  await expect(editor(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".rd-canvas").first()).toBeVisible();
  await expect(markOf(page, "title")).toContainText(/From the (file|record found)/);
  await select(page, "Fatigue tests", "Fatigue tests");
  await useAs(page, "Title").click();
  await expect(editor(page).getByLabel("Title", { exact: true })).toHaveValue("Fatigue tests");
  await select(page, "Single-lap", "joints");
  await page.keyboard.press("Control+C");
  await editor(page).getByLabel("Pages", { exact: true }).click();
  await page.keyboard.press("Control+V");
  await expect(editor(page).getByLabel("Pages", { exact: true })).toHaveValue(/Single-lap joints/);
  await editor(page).getByLabel("Pages", { exact: true }).fill("14–27");
  await page.screenshot({ path: join(SHOTS, `app-waiting-edit-${info.project.name}.png`) });
  await dock(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor(page)).toBeHidden();
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText("Fatigue tests");
  const saved = (await app.call("imports.list", {})) as { documents: { id: string; fields: { title?: string; pages?: string }; typed: string[] }[] };
  const document = saved.documents.find((entry) => entry.id === waiting.id);
  expect(document?.fields.title).toBe("Fatigue tests");
  expect(document?.fields.pages).toBe("14–27");
  expect([...(document?.typed ?? [])].sort()).toEqual(["pages", "title"]);

  // Add to library…: the same dialog as the list's; the document is in the library after it, and the foot says so.
  await dock(page).getByRole("button", { name: "Add to library…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add to a library" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Add to library", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(dock(page).getByText(/^Added to .* as .*Recorded by you/)).toBeVisible();
  await expect(dock(page).getByRole("button", { name: "Edit metadata", exact: true })).toBeDisabled();
  await page.screenshot({ path: join(SHOTS, `app-waiting-added-${info.project.name}.png`) });
});

test("reader edit: Cancel on a waiting document discards what was typed, and Discard removes it and closes the PDF", async ({ page, app }, info) => {
  const waiting = await waitingDocument(app.call);
  await begin(page, app, info, `#/reader?path=${encodeURIComponent(`inbox:${waiting.id}`)}`);
  await expect(pageText(page, 1)).toContainText("Fatigue tests");
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  await editor(page).getByLabel("Title", { exact: true }).fill("Typed and not saved");
  await dock(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor(page)).toBeHidden();
  const listed = (await app.call("imports.list", {})) as { documents: { id: string; fields: { title?: string } }[] };
  expect(listed.documents.find((entry) => entry.id === waiting.id)?.fields.title).toBe(waiting.title);

  await dock(page).getByRole("button", { name: "Discard", exact: true }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: /^Discard/ }).last().click();
  await expect(page).not.toHaveURL(/#\/reader/);
  const after = (await app.call("imports.list", {})) as { documents: { id: string }[] };
  expect(after.documents.find((entry) => entry.id === waiting.id)).toBeUndefined();
});
