import { mkdirSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/*
 * Open the PDF, exclude, delete and discard (ADR-0058, T89; mockups library.html `#ref-remove`, the reference modal and
 * imports-inbox.html; remove-dialogs.js). Every journey runs in both themes (the two projects).
 */

const SHOTS = join(root, ".playwright-mcp/t89/app");
mkdirSync(SHOTS, { recursive: true });
const REFS = join(root, "packages/workbench-server/src/fixtures/refs.bib");
const WAVE = "Wave propagation on adaptive grids";

type Call = LibraryApp["call"];
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const thesisRow = (page: Page, title: string) => grid(page).locator('tr[data-ref^="thesis:"]').filter({ hasText: title });
const inboxTable = (page: Page) => page.getByRole("table", { name: "Documents waiting for a library", exact: true });
const inboxRow = (page: Page, title: string) => inboxTable(page).getByRole("row", { name: new RegExp(title) });
const confirmation = (page: Page) => page.getByRole("alertdialog");

interface Row { qualifiedRef: string; title: string; attachments: { kind: string }[] }
async function thesisRows(call: Call): Promise<Row[]> {
  return ((await call("library.sources", { libraryId: "thesis", limit: 100 })) as { rows: Row[] }).rows;
}
/** A thesis reference with a PDF, and one without. */
async function pick(call: Call) {
  const rows = await thesisRows(call);
  const withPdf = rows.find((row) => row.attachments.some((file) => file.kind === "pdf"));
  const without = rows.find((row) => !row.attachments.some((file) => file.kind === "pdf"));
  if (withPdf === undefined || without === undefined) throw new Error("the fixture needs a reference with and one without a PDF");
  return { withPdf, without };
}

async function begin(page: Page, app: LibraryApp, info: { project: { name: string } }, hash = "#/library") {
  const theme = info.project.name;
  await page.addInitScript((value) => { localStorage.setItem("gs-theme", value); }, theme);
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await openApp(page, app, hash);
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
}

/** Selects the reference by its title and opens it in the dock (Enter, as the table says). */
async function openInDock(page: Page, title: string) {
  const row = thesisRow(page, title);
  await row.click();
  await row.press("Enter");
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText(title);
}

test("Open PDF: from the dock, from the reference modal, and from a document waiting for a library", async ({ page, app }, info) => {
  const { withPdf } = await pick(app.call);
  await begin(page, app, info);
  await openInDock(page, withPdf.title);
  await dock(page).getByRole("link", { name: "Open PDF", exact: true }).click();
  await expect(page).toHaveURL(/#\/reader\?ref=/);
  await expect(page.locator(".rd-slot").first()).toBeVisible();

  // The reference modal of the Keywords dock holds the same Full text block, with the same Open PDF.
  await openApp(page, app, "#/library/keywords");
  const modal = page.locator(".ref-modal");
  const docs = page.locator(".kt-doc");
  await expect(docs.first()).toBeVisible();
  let found = false;
  for (let index = 0; index < Math.min(await docs.count(), 5) && !found; index++) {
    await docs.nth(index).click();
    await expect(modal.getByRole("heading", { name: "Full text" })).toBeVisible();
    found = (await modal.getByRole("link", { name: "Open PDF", exact: true }).count()) > 0;
    if (found) break;
    await modal.getByRole("button", { name: "Close", exact: true }).click();
  }
  expect(found).toBe(true);
  await expect(modal.getByRole("link", { name: "Open PDF", exact: true })).toHaveAttribute("href", /#\/reader\?ref=/);
  await page.screenshot({ path: `${SHOTS}/modal-open-pdf-${info.project.name}.png` });
  await modal.getByRole("button", { name: "Close", exact: true }).click();

  const excluded = (await app.call("library.source.exclude", { qualifiedRef: withPdf.qualifiedRef })) as { id: string };
  await openApp(page, app, "#/library/imports");
  const row = inboxTable(page).getByRole("row").filter({ hasText: "Excluded from Thesis" });
  await expect(row).toHaveCount(1);
  await row.getByRole("link", { name: "Open PDF", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/reader\\?path=inbox%3A${excluded.id}`));
  await expect(page.locator(".rd-slot").first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/waiting-reader-${info.project.name}.png` });
});

test("Open PDF in Documents to review: a .bib entry has no PDF and says so, disabled", async ({ page, app }, info) => {
  await copyFile(REFS, join(app.fixture.projectDir, "refs.bib"));
  await app.call("library.importFile", { path: "refs.bib", libraryId: "thesis" });
  await begin(page, app, info, "#/library/imports");
  const button = inboxRow(page, WAVE).getByRole("button", { name: "Open PDF", exact: true });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("title", "Open PDF: no PDF is attached");
  await expect(dock(page).getByRole("link", { name: "Open PDF", exact: true })).toHaveAttribute("aria-disabled", "true");
});

test("Exclude from the dock: the notice, the reference waits in Documents to review as Excluded from, Undo and Add to library bring it back", async ({ page, app }, info) => {
  const { withPdf } = await pick(app.call);
  const total = (await thesisRows(app.call)).length;
  await begin(page, app, info);
  await openInDock(page, withPdf.title);
  const remove = dock(page).getByRole("button", { name: /^Remove/ });
  await expect(remove).toHaveAttribute("aria-haspopup", "menu");
  await remove.click();
  await page.screenshot({ path: `${SHOTS}/menu-${info.project.name}.png` });
  await dock(page).getByRole("menuitem", { name: "Exclude from library", exact: true }).click();
  const notice = dock(page).getByRole("status");
  await expect(notice).toContainText("Excluded. It is waiting in Documents to review.");
  await page.screenshot({ path: `${SHOTS}/excluded-${info.project.name}.png` });
  // The dock does not show the server's "unknown source" error: it says the reference left the library, and Undo stays.
  await expect(dock(page).getByText("unknown source")).toHaveCount(0);
  await expect(dock(page).getByText("This reference is no longer in the library.")).toBeVisible();
  await expect.poll(async () => (await thesisRows(app.call)).length).toBe(total - 1);

  // Undo brings the same reference back, in the same library.
  await notice.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(dock(page).getByRole("status")).toContainText("Back in Thesis.");
  await expect.poll(async () => (await thesisRows(app.call)).map((row) => row.qualifiedRef)).toContain(withPdf.qualifiedRef);

  // Excluded again: Documents to review says where it came from, and Add to library… offers that library first.
  await app.call("library.source.exclude", { qualifiedRef: withPdf.qualifiedRef });
  await openApp(page, app, "#/library/imports");
  // The first exclusion was undone: that document went back into the library and is no longer called excluded.
  const row = inboxTable(page).getByRole("row").filter({ hasText: "Excluded from Thesis" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(withPdf.qualifiedRef);
  await row.click();
  await expect(dock(page).getByText("Excluded from Thesis", { exact: true })).toBeVisible();
  await expect(dock(page).getByText(/Adding it back to Thesis restores the same reference/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/inbox-excluded-${info.project.name}.png` });
  await row.getByRole("button", { name: /^Add to library/ }).click();
  const chooser = page.getByRole("dialog", { name: "Add to a library", exact: true });
  await expect(chooser.getByRole("radio", { name: /^Thesis/ })).toBeChecked();
  await chooser.getByRole("button", { name: "Add to library", exact: true }).click();
  await expect.poll(async () => (await thesisRows(app.call)).map((r) => r.qualifiedRef)).toContain(withPdf.qualifiedRef);
});

test("Exclude from the reference modal says where it went", async ({ page, app }, info) => {
  const { without } = await pick(app.call);
  await begin(page, app, info);
  await thesisRow(page, without.title).dblclick();
  const modal = page.locator(".ref-modal");
  await expect(modal).toBeVisible();
  await modal.getByRole("button", { name: /^Remove/ }).click();
  await modal.getByRole("menuitem", { name: "Exclude from library", exact: true }).click();
  await expect(modal.getByRole("status")).toContainText("Excluded. It is waiting in Documents to review.");
  await page.screenshot({ path: `${SHOTS}/modal-excluded-${info.project.name}.png` });
});

test("Delete: a confirmation names the reference and what is kept, Esc does not close it, Cancel declines, Delete removes it for good", async ({ page, app }, info) => {
  const { without } = await pick(app.call);
  const total = (await thesisRows(app.call)).length;
  await begin(page, app, info);
  await openInDock(page, without.title);
  await dock(page).getByRole("button", { name: /^Remove/ }).click();
  await dock(page).getByRole("menuitem", { name: "Delete…", exact: true }).click();
  const dialog = confirmation(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Delete this reference?" })).toBeVisible();
  await expect(dialog).toContainText(without.title);
  await expect(dialog).toContainText("Your notes and annotations stay in the project.");
  await expect(dialog).toContainText("PDF copy is removed");
  await page.screenshot({ path: `${SHOTS}/delete-${info.project.name}.png` });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect((await thesisRows(app.call)).length).toBe(total);

  await dock(page).getByRole("button", { name: /^Remove/ }).click();
  await dock(page).getByRole("menuitem", { name: "Delete…", exact: true }).click();
  await confirmation(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirmation(page)).toBeHidden();
  await expect(dock(page).getByRole("status")).toContainText("Deleted. Your notes and annotations stay in the project.");
  await expect.poll(async () => (await thesisRows(app.call)).length).toBe(total - 1);
});

test("Delete is refused while claims or evidence rest on the reference, in words, and nothing is deleted", async ({ page, app }, info) => {
  const { withPdf } = await pick(app.call);
  await seedClaimOn(app.fixture.thesisRoot, withPdf.qualifiedRef.split(":")[1] ?? "");
  const total = (await thesisRows(app.call)).length;
  await begin(page, app, info);
  await openInDock(page, withPdf.title);
  await dock(page).getByRole("button", { name: /^Remove/ }).click();
  await dock(page).getByRole("menuitem", { name: "Delete…", exact: true }).click();
  await confirmation(page).getByRole("button", { name: "Delete", exact: true }).click();
  const refusal = confirmation(page).getByRole("alert");
  await expect(refusal).toContainText("Not deleted.");
  await expect(refusal).toContainText("Retract it in the ledger and settle them first, or exclude it instead.");
  await page.screenshot({ path: `${SHOTS}/delete-refused-${info.project.name}.png` });
  await expect(confirmation(page)).toBeVisible();
  expect((await thesisRows(app.call)).length).toBe(total);

  // Excluding is not refused: the notice lists what rests on the reference, and Undo is there.
  await confirmation(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await dock(page).getByRole("button", { name: /^Remove/ }).click();
  await dock(page).getByRole("menuitem", { name: "Exclude from library", exact: true }).click();
  const notice = dock(page).getByRole("status");
  await expect(notice).toContainText("These rest on it and stay as they are:");
  await expect(notice).toContainText("Evidence links: EL-0001");
  await expect(notice.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/excluded-dependants-${info.project.name}.png` });
});

test("Discard: a confirmation, Esc does not close it, and the document leaves Documents to review", async ({ page, app }, info) => {
  await copyFile(REFS, join(app.fixture.projectDir, "refs.bib"));
  await app.call("library.importFile", { path: "refs.bib", libraryId: "thesis" });
  await begin(page, app, info, "#/library/imports");
  const counts = page.locator("dl.inbox-counts dd");
  await expect(counts.first()).toHaveText("4");
  await inboxRow(page, WAVE).getByRole("button", { name: "Discard", exact: true }).click();
  const dialog = confirmation(page);
  await expect(dialog.getByRole("heading", { name: "Discard this document?" })).toBeVisible();
  await expect(dialog).toContainText(WAVE);
  await expect(dialog).toContainText("Your notes and annotations stay in the project.");
  await page.screenshot({ path: `${SHOTS}/discard-${info.project.name}.png` });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(counts.first()).toHaveText("4");

  await inboxRow(page, WAVE).getByRole("button", { name: "Discard", exact: true }).click();
  await confirmation(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expect(confirmation(page)).toBeHidden();
  await expect(inboxRow(page, WAVE)).toHaveCount(0);
  await expect(counts.first()).toHaveText("3");
  await expect(page.getByRole("status").filter({ hasText: "Discarded" })).toContainText(WAVE);
  const left = (await app.call("imports.list", {})) as { documents: { fields: { title?: string } }[] };
  expect(left.documents.map((document) => document.fields.title)).not.toContain(WAVE);
});

test("a read-only library: Remove… is disabled and says why beside it", async ({ page, app }, info) => {
  await begin(page, app, info);
  const lab = (await app.call("library.sources", { libraryId: "lab-shared" })) as { rows: { title: string }[] };
  const title = lab.rows[0]?.title ?? "";
  const row = grid(page).locator('tr[data-ref^="lab-shared:"]').filter({ hasText: title });
  await row.click();
  await row.press("Enter");
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText(title);
  const button = dock(page).getByRole("button", { name: /^Remove/ });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("title", "Read-only library: nothing can be removed from it");
  await expect(button).toHaveAttribute("aria-describedby", "edit-readonly-note");
  await page.screenshot({ path: `${SHOTS}/readonly-${info.project.name}.png` });
  const ref = (await app.call("library.sources", { libraryId: "lab-shared" })) as { rows: { qualifiedRef: string }[] };
  await expect(app.call("library.source.exclude", { qualifiedRef: ref.rows[0]?.qualifiedRef })).rejects.toThrow(/read_only_library/);
});

/** A claim with an evidence link to one source, committed through the ledger the library keeps (as a person's review does). */
async function seedClaimOn(libraryRoot: string, sourceId: string): Promise<void> {
  const ledger = (await import("../../../packages/ledger/dist/index.js")) as unknown as {
    FileLedger: new (root: string) => { commitTransaction(request: object): Promise<{ accepted: boolean; problems: string[] }> };
    revisionHash(record: object): string;
    sha256Hex(text: string): string;
  };
  const claim = { kind: "claim", id: "C-0001", text: "A bounded claim", questionIds: ["Q-0001"] };
  const link = { kind: "evidence-link", id: "EL-0001", claimId: "C-0001", relation: "supports", target: { kind: "source", id: sourceId } };
  const records = [["claims/C-0001.json", claim], ["evidence-links/EL-0001.json", link]] as const;
  const bytes = (record: object) => `${JSON.stringify(record)}\n`;
  const ts = "2026-10-25T12:00:00.000Z";
  const result = await new ledger.FileLedger(libraryRoot).commitTransaction({
    transaction: {
      schemaVersion: 1, transactionId: "tx-claim", phase: "commit", ts, author: { id: "test" }, baseRevisions: [],
      canonicalization: "canonical-json.v1", eventId: "ev-claim",
      changes: records.map(([path, record]) => ({ path, operation: "create", newByteHash: ledger.sha256Hex(bytes(record)), newCanonicalHash: ledger.revisionHash(record) })),
    },
    event: {
      schemaVersion: 1, id: "ev-claim", ts, type: "derivation",
      activity: { kind: "verification", instrument: "test", capabilityVersion: "1" },
      used: [], generated: [{ kind: "evidence-link", id: "EL-0001" }], agent: { id: "test" }, outcome: "success",
    },
    contents: Object.fromEntries(records.map(([path, record]) => [path, bytes(record)])),
  });
  if (!result.accepted) throw new Error(result.problems.join("; "));
}
