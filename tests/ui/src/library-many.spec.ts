import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/** Several references at once (ADR-0112): how they are selected, and what can be done with them. */
const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const rows = (page: Page) => grid(page).locator("tbody").getByRole("row");
const selected = (page: Page) => grid(page).getByRole("row", { selected: true });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const heading = (page: Page, n: number) => dock(page).getByRole("heading", { name: `${n} references selected`, exact: true });
const thesis = (page: Page) => page.getByRole("tree", { name: "Libraries and collections" }).getByRole("treeitem", { name: /^thesis/i }).first().click();

test("Ctrl, Shift, the arrows and Ctrl+A select as in a list of files", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  await rows(page).nth(0).click();
  await expect(selected(page)).toHaveCount(1);
  await rows(page).nth(3).click({ modifiers: ["Shift"] });
  await expect(selected(page)).toHaveCount(4);
  await expect(heading(page, 4)).toBeVisible();
  await rows(page).nth(1).click({ modifiers: ["ControlOrMeta"] });
  await expect(heading(page, 3)).toBeVisible();
  await expect(rows(page).nth(1)).toHaveAttribute("aria-selected", "false");
  await rows(page).nth(1).click();
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(heading(page, 3)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(selected(page)).toHaveCount(await rows(page).count());
  // Another list has another selection.
  await thesis(page);
  await expect(dock(page).getByRole("heading", { name: /references selected/ })).toHaveCount(0);
});

test("a selection and a list are saved as a file with their keys", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  await rows(page).nth(0).click();
  await rows(page).nth(1).click({ modifiers: ["ControlOrMeta"] });
  const save = async (press: () => Promise<void>) => {
    const [download] = await Promise.all([page.waitForEvent("download"), press()]);
    return { name: download.suggestedFilename(), text: await readFile(await download.path(), "utf8") };
  };
  await dock(page).getByRole("button", { name: "Export", exact: true }).click();
  const ris = await save(() => page.getByRole("menuitem", { name: "RIS (.ris)" }).click());
  expect(ris.name).toBe("references.ris");
  expect(ris.text.match(/^TY {2}- /gm)).toHaveLength(2);
  await expect(dock(page).getByRole("status")).toHaveText("2 references saved in references.ris.");

  const total = await rows(page).count();
  await page.getByRole("toolbar", { name: "Library filters" }).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export this list" }).click();
  const bib = await save(() => page.getByRole("menuitem", { name: "BibTeX (.bib)" }).click());
  expect(bib.text.match(/^@\w+\{/gm)).toHaveLength(total);
});

test("what is marked to read is one press away, and leaves when it is not to read any more", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  await rows(page).nth(0).click();
  await rows(page).nth(2).click({ modifiers: ["Shift"] });
  await dock(page).getByRole("button", { name: "Mark as to read" }).click();
  await expect(dock(page).getByRole("status")).toHaveText("3 references marked as to read.");
  const list = page.getByRole("link", { name: /^To read/ });
  await expect(list).toContainText("3");
  await list.click();
  await expect(rows(page)).toHaveCount(3);
  await expect(list).toHaveAttribute("aria-current", "page");
  await rows(page).nth(0).click();
  await dock(page).getByRole("group", { name: "Reading" }).getByRole("button", { name: "Read", exact: true }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole("treeitem", { name: /^All libraries/ }).click();
  await expect.poll(() => rows(page).count()).toBeGreaterThan(3);
});

test("references go to a theme together and one by one, and their details say it", async ({ page, app }) => {
  await app.call("taxonomy.theme.save", { libraryId: "thesis", theme: { label: "Meshes", definition: "How the mesh is made." } });
  await openApp(page, app, "#/library");
  await thesis(page);
  await rows(page).nth(0).click();
  await rows(page).nth(1).click({ modifiers: ["Shift"] });
  await dock(page).getByRole("button", { name: "Add to a theme" }).click();
  await page.getByRole("menuitem", { name: "Meshes" }).click();
  await expect(dock(page).getByRole("status")).toHaveText("2 references added to Meshes.");
  await rows(page).nth(2).click();
  const themes = dock(page).locator("details").filter({ has: page.locator("summary", { hasText: "Themes" }) });
  await themes.locator("summary").click();
  await expect(themes).toContainText("In no theme.");
  await themes.getByRole("button", { name: "Add to a theme" }).click();
  await page.getByRole("menuitem", { name: "Meshes" }).click();
  await expect(themes.getByRole("link", { name: "Meshes" })).toBeVisible();
});

test("several references are deleted together, and the ones of a read-only library are not", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  await rows(page).nth(0).click();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(dock(page).getByRole("button", { name: "Delete…" })).toBeDisabled();
  await thesis(page);
  await rows(page).nth(0).click();
  const before = await rows(page).count();
  await rows(page).nth(1).click({ modifiers: ["Shift"] });
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete these references?" });
  await expect(dialog).toContainText("Delete 2 references from");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows(page)).toHaveCount(before - 2);
  await expect(dock(page).getByRole("status")).toContainText("2 references deleted.");
});
