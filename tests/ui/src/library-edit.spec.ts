import { expect, type Page } from "@playwright/test";
import { openApp, startLibraryApp, test } from "./library-app.ts";

/*
 * Editing a reference that is already in a library (ADR-0057, T85; mockup docs/design/mockups/reference-editor.js, opened by
 * library.html `#ref-edit` and the reference modal). Every journey runs in both themes (the two projects).
 */

const ADAPTIVE = "Adaptive mesh refinement for wave propagation"; // thesis, DOI 10.5555/thesis.1, keywords meshes, solvers
const GALERKIN = "A discontinuous Galerkin scheme for conservation laws"; // thesis, DOI 10.5555/thesis.2
const NO_KEYWORDS = "Krylov subspace methods in practice"; // thesis, no keywords

const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });

/** The thesis library's row of a title (Lab shared lists the same titles). */
const thesisRow = (page: Page, title: string) => grid(page).locator('tr[data-ref^="thesis:"]').filter({ hasText: title });

/** Selects the reference by its title and opens it in the dock (Enter, as the table says). */
async function openInDock(page: Page, title: string) {
  const row = thesisRow(page, title);
  await row.click();
  await row.press("Enter");
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText(title);
}

const editor = (page: Page) => page.getByRole("dialog", { name: "Edit metadata", exact: true });
const markOf = (page: Page, field: string) => editor(page).locator(`[data-prov="${field}"]`);
const refOf = async (app: { call(method: string, params: object): Promise<unknown> }, title: string) => {
  const found = (await app.call("library.sources", { libraryId: "thesis", filter: title })) as {
    rows: { qualifiedRef: string; title: string }[];
  };
  return found.rows.find((row) => row.title === title)?.qualifiedRef ?? "";
};
const detailOf = async (app: { call(method: string, params: object): Promise<unknown> }, ref: string) =>
  (await app.call("library.source", { qualifiedRef: ref })) as {
    metadata: { title: string; abstract?: string; volume?: string; pages?: string; keywords: string[]; typed?: { fields: string[] } };
  };

test("edit metadata: change the title, add volume and pages, see Typed by you, save, and the new values stay", async ({ page, app }, info) => {
  await openApp(page, app);
  await openInDock(page, ADAPTIVE);
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const dialog = editor(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("What you change here is your own assertion", { exact: false })).toBeVisible();
  await expect(markOf(page, "title")).toContainText("From the record");
  await expect(markOf(page, "volume")).toContainText("Not read");
  await page.screenshot({ path: info.outputPath("app-edit-open.png") });

  await dialog.getByLabel("Title", { exact: true }).fill("Adaptive mesh refinement, revised");
  await dialog.getByLabel("Volume", { exact: true }).fill("218");
  await dialog.getByLabel("Pages", { exact: true }).fill("14–27");
  await expect(markOf(page, "title")).toContainText("Typed by you");
  await expect(markOf(page, "volume")).toContainText("Typed by you");
  await expect(markOf(page, "pages")).toContainText("Typed by you");
  await expect(markOf(page, "authors")).toContainText("From the record");
  await page.screenshot({ path: info.outputPath("app-edit-typed.png") });

  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  // The table and the dock show the new values.
  await expect(thesisRow(page, "Adaptive mesh refinement, revised")).toHaveCount(1);
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText("Adaptive mesh refinement, revised");
  await expect(dock(page)).toContainText("Vol. 218");
  await expect(dock(page)).toContainText("pp. 14–27");
  // The server keeps it as a person's assertion: the three fields are typed.
  const ref = await refOf(app, "Adaptive mesh refinement, revised");
  const stored = await detailOf(app, ref);
  expect(stored.metadata.typed?.fields.sort()).toEqual(["pages", "title", "volume"]);

  // A reload keeps them, and the dialog marks them Typed by you.
  await page.reload();
  await page.getByRole("status").filter({ hasText: /^Connected/ }).waitFor();
  await openInDock(page, "Adaptive mesh refinement, revised");
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  await expect(markOf(page, "title")).toContainText("Typed by you");
  await expect(editor(page).getByLabel("Volume", { exact: true })).toHaveValue("218");
  await editor(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor(page)).toBeHidden();
});

test("edit metadata: a new keyword is added, the declared ones stay, and the Keywords view counts it", async ({ page, app }) => {
  await openApp(page, app);
  await openInDock(page, NO_KEYWORDS);
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const dialog = editor(page);
  await expect(dialog.getByText("Keywords can be added here, including ones other references already have;", { exact: false })).toBeVisible();
  const field = dialog.getByRole("combobox", { name: "Keywords", exact: true });
  await field.fill("weld seam");
  await expect(markOf(page, "keywords")).toContainText("Typed by you");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  const stored = await detailOf(app, await refOf(app, NO_KEYWORDS));
  expect(stored.metadata.keywords).toContain("weld seam");
  await page.goto(`${app.origin}/index.html#/library/keywords`);
  await expect(page.getByText("weld seam", { exact: true }).first()).toBeVisible();
});

test("edit metadata: a keyword the library already holds elsewhere is attached to this reference; one it already has is not duplicated", async ({ page, app }) => {
  await openApp(page, app);
  await openInDock(page, NO_KEYWORDS);
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const dialog = editor(page);
  // "meshes" belongs to other references of the library: attaching it to this one is allowed (ADR-0057 decision 9, amended).
  await dialog.getByLabel("Volume", { exact: true }).fill("7");
  await dialog.getByRole("combobox", { name: "Keywords", exact: true }).fill("meshes");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  const stored = await detailOf(app, await refOf(app, NO_KEYWORDS));
  expect(stored.metadata.volume).toBe("7");
  expect(stored.metadata.keywords).toContain("meshes");

  // Typing it again for the same reference adds nothing: the editor sends only keywords the reference lacks, so the
  // other change saves and the keyword is not duplicated (the server's own refusal, duplicate_keyword, is tested there).
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const again = editor(page);
  await again.getByLabel("Volume", { exact: true }).fill("8");
  await again.getByRole("combobox", { name: "Keywords", exact: true }).fill("meshes");
  await again.getByRole("button", { name: "Save", exact: true }).click();
  await expect(again).toBeHidden();
  const twice = await detailOf(app, await refOf(app, NO_KEYWORDS));
  expect(twice.metadata.volume).toBe("8");
  expect(twice.metadata.keywords.filter((keyword: string) => keyword === "meshes")).toHaveLength(1);
});

test("edit metadata: Clear removes the abstract, explicitly", async ({ page, app }) => {
  const ref = await refOf(app, ADAPTIVE);
  // Give it an abstract through the editor's own method, then clear it in the dialog.
  await app.call("library.source.edit", { qualifiedRef: ref, fields: { abstract: "An abstract that will be cleared." } });
  await openApp(page, app);
  await openInDock(page, ADAPTIVE);
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const dialog = editor(page);
  await expect(dialog.getByLabel("Abstract", { exact: true })).toHaveValue("An abstract that will be cleared.");
  // The title cannot be cleared and keywords only grow: they have no Clear.
  await expect(dialog.getByRole("button", { name: "Clear Title" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Clear Keywords" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Clear Abstract" }).click();
  await expect(markOf(page, "abstract")).toContainText("Cleared when you save");
  await expect(dialog.getByLabel("Abstract", { exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Keep Abstract" }).click();
  await expect(dialog.getByLabel("Abstract", { exact: true })).toHaveValue("An abstract that will be cleared.");
  await dialog.getByRole("button", { name: "Clear Abstract" }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await detailOf(app, ref)).metadata.abstract).toBeUndefined();
});

test("edit metadata: a DOI another reference holds is refused naming the holder, and nothing is saved", async ({ page, app }, info) => {
  await openApp(page, app);
  await openInDock(page, GALERKIN);
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const dialog = editor(page);
  await dialog.getByLabel("DOI", { exact: true }).fill("10.5555/thesis.1");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  const refusal = dialog.getByRole("alert");
  await expect(refusal).toContainText("Not saved.");
  await expect(refusal).toContainText("10.5555/thesis.1");
  await expect(refusal).toContainText("already belongs to");
  await expect(refusal).toContainText("Nothing was saved.");
  const holder = await refOf(app, ADAPTIVE);
  await expect(refusal.getByRole("link", { name: `Open ${holder}` })).toBeVisible();
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: info.outputPath("app-edit-duplicate.png") });
  const stored = (await app.call("library.source", { qualifiedRef: await refOf(app, GALERKIN) })) as { metadata: { identifiers: { scheme: string; value: string }[] } };
  expect(stored.metadata.identifiers.find((entry) => entry.scheme === "doi")?.value).toBe("10.5555/thesis.2");
});

test("edit metadata: a reference of a read-only library cannot be edited, and the button says why", async ({ page, app }, info) => {
  await openApp(page, app);
  const lab = (await app.call("library.sources", { libraryId: "lab-shared" })) as { rows: { title: string }[] };
  const title = lab.rows[0]?.title ?? "";
  const row = grid(page).locator('tr[data-ref^="lab-shared:"]').filter({ hasText: title });
  await row.click();
  await row.press("Enter");
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText(title);
  const button = dock(page).getByRole("button", { name: "Edit metadata", exact: true });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAttribute("title", "Read-only library: nothing can be edited here");
  await expect(dock(page).getByText("Read-only library: nothing can be edited here", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("app-edit-readonly.png") });
  // The server refuses too, in words.
  const ref = (await app.call("library.sources", { libraryId: "lab-shared" })) as { rows: { qualifiedRef: string }[] };
  await expect(app.call("library.source.edit", { qualifiedRef: ref.rows[0]?.qualifiedRef, fields: { volume: "1" } })).rejects.toThrow(/read_only_library/);
});

test("edit metadata: the modal opened by a double click edits too", async ({ page, app }, info) => {
  await openApp(page, app);
  await thesisRow(page, NO_KEYWORDS).dblclick();
  const modal = page.locator(".ref-modal");
  await expect(modal).toBeVisible();
  await page.screenshot({ path: info.outputPath("app-edit-modal.png") });
  await modal.getByRole("button", { name: "Edit metadata", exact: true }).click();
  const dialog = editor(page);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Publisher", { exact: true }).fill("Test Press");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  // Back on the reference modal, which shows the saved metadata.
  await expect(modal).toBeVisible();
  await expect.poll(async () => ((await app.call("library.source", { qualifiedRef: await refOf(app, NO_KEYWORDS) })) as { metadata: { typed?: { fields: string[] } } }).metadata.typed?.fields).toContain("publisher");
});

test("edit metadata: Refresh from the DOI is always drawn, on while the DOI field holds a DOI, and asks again even when the data is complete", async ({ page, app }, info) => {
  await openApp(page, app);
  await openInDock(page, ADAPTIVE);
  await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
  const dialog = editor(page);
  const refresh = dialog.getByRole("button", { name: "Refresh from the DOI", exact: true });
  await expect(refresh).toBeVisible();
  await expect(refresh).toBeEnabled();
  await page.screenshot({ path: info.outputPath("app-edit-refresh.png") });
  await dialog.getByLabel("DOI", { exact: true }).fill("");
  await expect(refresh).toBeVisible();
  await expect(refresh).toBeDisabled();
  await expect(dialog.getByText("Fill is off until the DOI field holds a DOI.")).toBeVisible();
});

test("edit metadata: a refresh proposes each change; Accept keeps it, Keep previous puts the old value back, and Save waits until all are decided", async ({ page }, info) => {
  const crossref = {
    status: 200,
    headers: {},
    body: JSON.stringify({ message: { DOI: "10.5555/thesis.1", title: [ADAPTIVE], issued: { "date-parts": [[2031]] }, publisher: "Refreshed Press", "container-title": ["Refreshed Journal"] } }),
  };
  const app = await startLibraryApp({ discoverHttp: { get: async () => crossref } });
  try {
    await openApp(page, app);
    await openInDock(page, ADAPTIVE);
    await dock(page).getByRole("button", { name: "Edit metadata", exact: true }).click();
    const dialog = editor(page);
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await dialog.getByRole("button", { name: "Refresh from the DOI", exact: true }).click();

    // Every field the record changed is proposed, with what it was, and Save waits.
    await expect(markOf(page, "year")).toContainText("Update proposed");
    await expect(markOf(page, "year")).toContainText("Was:");
    await expect(dialog.getByLabel("Year", { exact: true })).toHaveValue("2031");
    await expect(dialog.locator("#ed-fill-msg")).toContainText("Save is off until every one is decided");
    await expect(save).toBeDisabled();
    await page.screenshot({ path: info.outputPath("app-edit-proposed.png") });

    // Keep previous puts the old value back; Accept keeps the new one.
    const was = (await markOf(page, "year").locator(".ed-was").textContent())?.replace("Was: ", "") ?? "";
    await dialog.getByRole("button", { name: "Keep the previous Year", exact: true }).click();
    await expect(dialog.getByLabel("Year", { exact: true })).toHaveValue(was);
    await expect(markOf(page, "year")).not.toContainText("Update proposed");
    await expect(save).toBeDisabled();
    await dialog.getByRole("button", { name: "Accept all", exact: true }).click();
    await expect(dialog.getByLabel("Publisher", { exact: true })).toHaveValue("Refreshed Press");
    await expect(markOf(page, "publisher")).toContainText("From the record found");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog).toBeHidden();
    const detail = (await app.call("library.source", { qualifiedRef: await refOf(app, ADAPTIVE) })) as { metadata: { publisher?: string; year?: number } };
    expect(detail.metadata.publisher).toBe("Refreshed Press");
    expect(detail.metadata.year).not.toBe(2031);
  } finally {
    await app.close();
  }
});
