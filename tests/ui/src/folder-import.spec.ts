import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { startServer } from "./server.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

async function importPapers(page: Page, app: LibraryApp) {
  await openApp(page, app, "#/library/import");
  await page.getByRole("textbox", { name: "Folder", exact: true }).fill("papers");
  await page.getByRole("button", { name: "Start import" }).click();
  const review = page.getByRole("table", { name: "One row per file" });
  await expect(review).toBeVisible({ timeout: 60_000 });
  return review;
}

const rowOf = (review: ReturnType<Page["getByRole"]>, name: RegExp) =>
  review.getByRole("row").filter({ hasText: name }).first();

test("the progress names the file being read, and a reloaded window finds the import from its task row", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await app.bigFolder("big", 40);
  await openApp(page, app, "#/library/import");
  await page.getByRole("textbox", { name: "Folder", exact: true }).fill("big");
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.locator(".current-file")).toContainText(/^Reading\s*copy-\d+\.pdf$/);
  await expect(page.getByTestId("file-count")).toHaveText(/^File \d+ of 40$/);
  const bar = page.getByRole("contentinfo", { name: "Status bar" });
  await expect(bar).toContainText(/Importing big\/ · file \d+ of 40/);
  await expect(page.getByRole("main", { name: "Import" }).getByText("Not yet available")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "One row per file" })).toBeVisible({ timeout: 120_000 });
  // The task row carries its folder and library: the window remembers nothing of the run.
  await page.reload({ waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("textbox", { name: "Folder", exact: true })).toHaveValue("big");
  await expect(page.getByRole("combobox", { name: "Destination library" })).toHaveValue("thesis");
  await expect(page.getByTestId("file-count")).toHaveText("40 of 40 files read");
  await expect(bar).toContainText("Imported big/ · 40 of 40 files read");
  // folder-import.html, "When the import is finished": Resume and Cancel are drawn disabled, with the reason as title.
  const finished = page.getByRole("group", { name: "When the import is finished" });
  await expect(finished.getByRole("button", { name: "Resume" })).toBeDisabled();
  await expect(finished.getByRole("button", { name: "Resume" })).toHaveAttribute("title", "The import is finished");
  await expect(finished.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.includes("import.run")))).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});

test("the Progress card in flight names the file in a code span and is the card folder-import.html draws, in this theme", async ({ page, app, browser }, info) => {
  await app.bigFolder("big", 200);
  await openApp(page, app, "#/library/import");
  await page.getByRole("textbox", { name: "Folder", exact: true }).fill("big");
  await page.getByRole("button", { name: "Start import" }).click();
  const card = page.getByRole("region", { name: "Progress" });
  await expect(card.locator(".current-file code")).toHaveText(/^copy-\d+\.pdf$/);
  // The picture is taken first: the run is short, and what is looked at is the card in flight.
  const output = join(root, "tests/ui/test-results/folder-import-progress");
  mkdirSync(output, { recursive: true });
  await card.screenshot({ path: join(output, `app-${info.project.name}.png`) });
  await expect(card.locator(".current-file span")).toHaveText("Reading");
  await expect(card.getByRole("progressbar", { name: "Importing big/" })).toHaveAttribute("aria-valuetext", /^File \d+ of 200$/);
  await expect(card.locator("dl.counts")).toBeVisible();
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  try {
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/folder-import.html`);
    await mockup.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, info.project.name);
    await mockup.evaluate(() => document.fonts.ready);
    const drawn = mockup.getByRole("region", { name: "Progress" });
    await expect(drawn.locator(".current-file span")).toHaveText("Reading");
    await expect(drawn.locator(".current-file code")).toBeVisible();
    await drawn.screenshot({ path: join(output, `mockup-${info.project.name}.png`) });
  } finally {
    await context.close();
    await server.close();
  }
  await expect(page.getByRole("table", { name: "One row per file" })).toBeVisible({ timeout: 120_000 });
});

test("Look up DOIs online is drawn unavailable with its reason and cannot be switched on in this build", async ({ page, app }, info) => {
  await openApp(page, app, "#/library/import");
  const toggle = page.getByRole("switch", { name: "Look up DOIs online" });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(toggle).toHaveAttribute("aria-disabled", "true");
  await expect(toggle).toHaveAttribute("title", /network grant/);
  await expect(page.getByText("Needs a network grant", { exact: true })).toBeVisible();
  await toggle.click({ force: true });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: `test-results/screenshots/${info.project.name}/folder-import-doi-switch.png` });
});

// S14: a folder import keeps every PDF in the documents to review and admits no source, so the server never returns
// a candidate or a source id for a file; the mockup (folder-import.html) predates that. Needs the owner's mockup (T63/T65).
test.fixme("a person picks a candidate for an ambiguous file, once", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const review = await importPapers(page, app);
  const row = rowOf(review, /twin\/notes\.pdf/);
  await expect(row).toContainText("Needs a decision");
  const candidates = review.getByRole("list", { name: "Candidates" });
  await expect(candidates.getByRole("listitem").first()).toBeVisible();
  const count = await candidates.getByRole("listitem").count();
  await expect(row).toContainText(`${count} ${count === 1 ? "candidate" : "candidates"}, below`);
  const before = await app.call("library.sources", { libraryId: "thesis" }) as { total: number };
  await candidates.getByRole("button", { name: "Use this candidate" }).first().click();
  await expect(review.getByRole("status").filter({ hasText: /^Decided by you/ })).toContainText("candidate 1");
  await expect(row).toContainText("Identified");
  await expect(row).toContainText("Decided by you");
  // The decision is a person's action; it survives a reload and cannot be taken twice.
  await page.reload({ waitUntil: "load" });
  const again = page.getByRole("table", { name: "One row per file" });
  await expect(rowOf(again, /twin\/notes\.pdf/)).toContainText("Decided by you");
  await again.getByRole("button", { name: "Use this candidate" }).first().click();
  await expect(again.getByRole("status").filter({ hasText: /Already decided by you/ })).toContainText("The choice cannot be changed here.");
  expect(((await app.call("library.sources", { libraryId: "thesis" })) as { total: number }).total).toBeGreaterThanOrEqual(before.total);
  expect(seen.forbidden).toEqual([]);
});

// S14: a folder import keeps every PDF in the documents to review and admits no source, so the server never returns
// a candidate or a source id for a file; the mockup (folder-import.html) predates that. Needs the owner's mockup (T63/T65).
test.fixme("keeping an ambiguous file as a new source adds that file alone", async ({ page, app }) => {
  const review = await importPapers(page, app);
  const row = rowOf(review, /twin\/notes\.pdf/);
  const before = ((await app.call("library.sources", { libraryId: "thesis" })) as { total: number }).total;
  await review.getByRole("button", { name: "Keep as a new source" }).click();
  // folder-import.html: the file reads Identified and links to the new source.
  await expect(row).toContainText("Identified");
  await expect(row.getByRole("link", { name: /^thesis:S-\d+$/ })).toBeVisible();
  await expect(review.getByRole("status").filter({ hasText: /kept as a new source/ })).toBeVisible();
  expect(((await app.call("library.sources", { libraryId: "thesis" })) as { total: number }).total).toBe(before + 1);
});

// S14: a folder import keeps every PDF in the documents to review and admits no source, so the server never returns
// a candidate or a source id for a file; the mockup (folder-import.html) predates that. Needs the owner's mockup (T63/T65).
test.fixme("a typed DOI or title is kept as typed, marked as not resolved, and a malformed DOI is refused", async ({ page, app }) => {
  const review = await importPapers(page, app);
  const row = rowOf(review, /new-a\.pdf/);
  await expect(row).toContainText("Kept as file only");
  const field = row.getByRole("textbox", { name: /DOI or title for new-a\.pdf/ });
  // Refusals say why, in words, and change nothing.
  await row.getByRole("button", { name: "Identify" }).click();
  await expect(review.getByRole("alert").filter({ hasText: "Nothing typed." })).toBeVisible();
  await field.fill("10.12");
  await field.press("Enter");
  await expect(review.getByRole("alert").filter({ hasText: /not a valid DOI/ })).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(row.getByText("Typed by you · not resolved")).toHaveCount(0);
  // A valid DOI is stored unresolved, with its mark.
  await field.fill("10.1234/abcd.5678");
  await row.getByRole("button", { name: "Identify" }).click();
  await expect(row.getByText("Typed by you · not resolved")).toBeVisible();
  await expect(row).toContainText("Typed by you: DOI 10.1234/abcd.5678. Nothing was looked up.");
  const detail = review.getByRole("row").filter({ hasText: /Typed identification of new-a\.pdf/ });
  await expect(detail).toContainText("What you typed is kept as written.");
  // Once typed, the field does not take a second value.
  await field.fill("10.1234/other");
  await field.press("Enter");
  await expect(review.getByRole("alert").filter({ hasText: /Already decided: you typed this on/ })).toBeVisible();
  // The mark survives a reload, read from the source and not remembered by the window.
  await page.reload({ waitUntil: "load" });
  const again = rowOf(page.getByRole("table", { name: "One row per file" }), /new-a\.pdf/);
  await expect(again.getByText("Typed by you · not resolved")).toBeVisible();
});

// S14: a folder import keeps every PDF in the documents to review and admits no source, so the server never returns
// a candidate or a source id for a file; the mockup (folder-import.html) predates that. Needs the owner's mockup (T63/T65).
test.fixme("a typed title is stored as a title, not as a DOI", async ({ page, app }) => {
  const review = await importPapers(page, app);
  const row = rowOf(review, /new-b\.pdf/);
  await row.getByRole("textbox", { name: /DOI or title for new-b\.pdf/ }).fill("Fatigue of bonded joints");
  await row.getByRole("button", { name: "Identify" }).click();
  await expect(row).toContainText("Typed by you: title “Fatigue of bonded joints”. Nothing was looked up.");
  await expect(row.getByText("Typed by you · not resolved")).toBeVisible();
});

// S14: a folder import keeps every PDF in the documents to review and admits no source, so the server never returns
// a candidate or a source id for a file; the mockup (folder-import.html) predates that. Needs the owner's mockup (T63/T65).
test.fixme("a typed DOI carries its mark in the references table and in the reference's detail", async ({ page, app }) => {
  const review = await importPapers(page, app);
  const row = rowOf(review, /new-a\.pdf/);
  const field = row.getByRole("textbox", { name: /DOI or title for new-a\.pdf/ });
  await field.fill("10.1234/abcd.5678");
  await field.press("Enter");
  await expect(row.getByText("Typed by you · not resolved")).toBeVisible();
  // Reload: the window has forgotten the value, so the second one reaches the server and is refused there.
  await page.reload({ waitUntil: "load" });
  const again = rowOf(page.getByRole("table", { name: "One row per file" }), /new-a\.pdf/);
  await expect(again.getByText("Typed by you · not resolved")).toBeVisible();
  // The references table: an icon-only chip after the title, named and explained in words.
  await page.evaluate(() => {
    location.hash = "#/library";
  });
  const mark = page.getByRole("grid", { name: /^References in/ }).getByRole("img", { name: "Typed by you" });
  await expect(mark).toHaveCount(1);
  await expect(mark).toHaveAttribute("title", "Typed by you: the DOI was not looked up.");
  await mark.click();
  // The detail: the full chip beside the DOI, and the line under the fields.
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.locator(".typed-chip")).toHaveText("Typed by you");
  await expect(dock.locator(".note-caption").filter({ hasText: "Nothing was looked up." })).toHaveText(
    /^Typed by you on \d{4}-\d{2}-\d{2}\. Nothing was looked up\.$/,
  );
});
