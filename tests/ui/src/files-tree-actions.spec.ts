import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { choose, fileTab, treeRow } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** The Files tree's menu, Rename, Duplicate and Delete (files-shell.js and the tree card of context-menus.html). Both themes run each journey. */
const row = treeRow;
const rowsOf = (page: Page, sub = false) => page.locator(`.fx-menu${sub ? ".is-sub" : ":not(.is-sub)"} .menu-item`);
const field = (page: Page) => page.locator(".fx-name input");

function seed(app: LibraryApp): string {
  const dir = app.fixture.projectDir;
  for (const sub of ["data", "empty", "papers"]) mkdirSync(join(dir, sub), { recursive: true });
  writeFileSync(join(dir, "data/coupons.csv"), "a,b\n1,2\n");
  writeFileSync(join(dir, "data/spectrum.csv"), "a,b\n3,4\n");
  writeFileSync(join(dir, "data/notes.txt"), "first\n");
  writeFileSync(join(dir, "papers/one.txt"), "one\n");
  return dir;
}

async function start(page: Page, app: LibraryApp): Promise<string> {
  const dir = seed(app);
  await openApp(page, app, "#/files");
  await row(page, "data").click();
  await expect(row(page, "coupons.csv")).toBeVisible();
  return dir;
}

/** An agent with a model, which has nothing to say: what asks it is drawn (ADR-0075, amendment of 2026-12-24). */
test.use({ agent: { version: 1, steps: [] } });

test("the menu opens from a right-click, the Menu key and Shift+F10, and gives the focus back on Escape", async ({ page, app }) => {
  await start(page, app);
  const menu = page.locator(".fx-menu:not(.is-sub)");
  await row(page, "coupons.csv").click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAccessibleName("data/coupons.csv");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(row(page, "coupons.csv")).toBeFocused();
  for (const key of ["ContextMenu", "Shift+F10"]) {
    await page.keyboard.press(key);
    await expect(rowsOf(page).first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }
  // Eight rows at most, with the key of the ones that have one.
  await page.keyboard.press("Shift+F10");
  await expect(rowsOf(page)).toHaveText(["Open to the sideCtrl+Enter", "Open in", "Open as", "Rename…F2", "Duplicate", "Copy or move", "Ask the agent", "Delete…Del"]);
  // The keys open a submenu, move in it and come back.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(rowsOf(page, true)).toHaveText(["Table", "Text", "Always open .csv files as…"]);
  await expect(rowsOf(page, true).first()).toBeFocused();
  await expect(rowsOf(page, true).first()).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".fx-menu.is-sub")).toHaveCount(0);
  await expect(rowsOf(page).filter({ hasText: "Open as" })).toBeFocused();
  // What only the desktop can do is drawn with its reason.
  await rowsOf(page).filter({ hasText: "Copy or move" }).hover();
  await expect(rowsOf(page, true)).toHaveText(["CutCtrl+X", "CopyCtrl+C", "Copy pathCtrl+Alt+C", "Show in the file manager"]);
  await expect(rowsOf(page, true).last()).toHaveAttribute("title", "Only the desktop application can do this.");
  await rowsOf(page).filter({ hasText: "Ask the agent" }).hover();
  await expect(rowsOf(page, true)).toHaveText(["Summarise", "Check the data", "Something else…"]);
});

test("Duplicate makes a copy beside the file, with a name of its own", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, "coupons.csv").click({ button: "right" });
  await choose(page, "Duplicate");
  // Its name is asked for where it is; it has one already.
  await expect(field(page)).toHaveValue("coupons-copy.csv");
  await page.keyboard.press("Escape");
  await expect(row(page, "coupons-copy.csv")).toBeFocused();
  expect(readFileSync(join(dir, "data/coupons-copy.csv"), "utf8")).toBe("a,b\n1,2\n");
  await row(page, "coupons.csv").click({ button: "right" });
  await choose(page, "Duplicate");
  await expect(field(page)).toHaveValue("coupons-copy-2.csv");
  await field(page).fill("batch-b2.csv");
  await page.keyboard.press("Enter");
  await expect(row(page, "batch-b2.csv")).toBeVisible();
  expect(readFileSync(join(dir, "data/batch-b2.csv"), "utf8")).toBe("a,b\n1,2\n");
  expect(readFileSync(join(dir, "data/coupons.csv"), "utf8")).toBe("a,b\n1,2\n");
});

test("asking the agent from the menu opens the file and leaves the question in Agent, not sent", async ({ page, app }) => {
  await start(page, app);
  await row(page, "coupons.csv").click({ button: "right" });
  await choose(page, "Ask the agent", "Something else…");
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
  await expect(fileTab(page, "coupons.csv")).toHaveAttribute("aria-selected", "true");
});

test("F2 renames in place: the tab follows, the file moves on disk, and Esc leaves it as it was", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, "coupons.csv").click();
  await expect(fileTab(page, "coupons.csv")).toHaveAttribute("aria-selected", "true");
  await row(page, "coupons.csv").focus();
  await page.keyboard.press("F2");
  const input = field(page);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("coupons.csv");
  await page.keyboard.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(row(page, "coupons.csv")).toBeFocused();
  expect(existsSync(join(dir, "data/coupons.csv"))).toBe(true);

  await page.keyboard.press("F2");
  await input.fill("runs.csv");
  await input.press("Enter");
  await expect(input).toHaveCount(0);
  await expect(row(page, "runs.csv")).toBeVisible();
  await expect(row(page, "coupons.csv")).toHaveCount(0);
  await expect(fileTab(page, "runs.csv")).toHaveAttribute("aria-selected", "true");
  await expect(fileTab(page, "coupons.csv")).toHaveCount(0);
  expect(existsSync(join(dir, "data/coupons.csv"))).toBe(false);
  expect(readFileSync(join(dir, "data/runs.csv"), "utf8")).toBe("a,b\n1,2\n");
  await expect(row(page, "runs.csv")).toBeFocused();
});

test("a name that is taken or not allowed is refused in words, and the row stays for another try", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, "coupons.csv").focus();
  await page.keyboard.press("F2");
  const input = field(page);
  await input.fill("spectrum.csv");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "“spectrum.csv” already exists in data/." })).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.fill("a/b.csv");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "A name cannot contain /." })).toBeVisible();
  await input.fill("  ");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Write a name." })).toBeVisible();
  // The same name asks nothing.
  await input.fill("coupons.csv");
  await input.press("Enter");
  await expect(input).toHaveCount(0);
  expect(existsSync(join(dir, "data/coupons.csv"))).toBe(true);
});

test("Rename… in the menu renames a folder: the files in it open under the new name, with their unsaved text", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, "notes.txt").click();
  const editor = page.getByRole("textbox", { name: "notes.txt", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("more");
  await fileTab(page, "notes.txt").locator(".mod-dot").waitFor();
  await row(page, "data").click({ button: "right" });
  await choose(page, "Rename…");
  const input = field(page);
  await expect(input).toBeFocused();
  await input.fill("raw");
  await input.press("Enter");
  await expect(row(page, "raw")).toBeVisible();
  await expect(row(page, "notes.txt")).toBeVisible();
  await expect(fileTab(page, "notes.txt")).toHaveAttribute("title", "raw/notes.txt");
  await expect(fileTab(page, "notes.txt").locator(".mod-dot")).toBeVisible();
  expect(existsSync(join(dir, "raw/notes.txt"))).toBe(true);
  expect(existsSync(join(dir, "data"))).toBe(false);
  // The unsaved text is still the person's, and saving writes it where the file now is.
  await page.getByRole("textbox", { name: "notes.txt", exact: true }).focus();
  await page.keyboard.press("Control+s");
  await expect.poll(() => readFileSync(join(dir, "raw/notes.txt"), "utf8")).toContain("more");
});

test("Del asks first: Cancel keeps the file, Delete removes it from disk and closes its tab", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, "spectrum.csv").click();
  await expect(fileTab(page, "spectrum.csv")).toBeVisible();
  await row(page, "spectrum.csv").focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete spectrum.csv?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("goes to the trash of this computer.");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(existsSync(join(dir, "data/spectrum.csv"))).toBe(true);
  await expect(fileTab(page, "spectrum.csv")).toBeVisible();

  await row(page, "spectrum.csv").focus();
  await page.keyboard.press("Delete");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, "spectrum.csv")).toHaveCount(0);
  await expect(fileTab(page, "spectrum.csv")).toHaveCount(0);
  expect(existsSync(join(dir, "data/spectrum.csv"))).toBe(false);
  expect(existsSync(join(app.trash.folder, "spectrum.csv"))).toBe(true);
});

test("a trash that does not take a file deletes nothing, and the question then offers to delete it for good", async ({ page, app }) => {
  const dir = await start(page, app);
  app.trash.refuses = true;
  await row(page, "spectrum.csv").focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete spectrum.csv?" });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toContainText("The trash of this computer did not take it, so nothing was deleted.");
  await expect(dialog).toContainText("This cannot be undone.");
  expect(existsSync(join(dir, "data/spectrum.csv"))).toBe(true);
  await dialog.getByRole("button", { name: "Delete for good" }).click();
  await expect(row(page, "spectrum.csv")).toHaveCount(0);
  expect(existsSync(join(dir, "data/spectrum.csv"))).toBe(false);
});

test("original data is kept as it came: nothing changes it here or on disk, a copy is changed, and it can be let go", async ({ page, app }) => {
  test.skip(process.getuid?.() === 0, "the administrator can write anywhere: nothing is refused");
  const dir = await start(page, app);
  const file = join(dir, "data/spectrum.csv");
  const before = readFileSync(file, "utf8");
  await row(page, "spectrum.csv").click();
  await page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab", { name: "Details" }).click();
  const keep = page.getByRole("checkbox", { name: "Keep as it came" });
  await keep.check();
  const said = page.getByRole("status").filter({ hasText: "Original data." });
  await expect(said).toContainText("To change it, work on a copy.");
  expect(() => writeFileSync(file, "x")).toThrow(/EACCES/);
  const cell = page.getByRole("gridcell").first();
  await cell.dblclick();
  await expect(page.getByRole("grid").getByRole("textbox")).toHaveCount(0);

  await said.getByRole("button", { name: "Save a copy" }).click();
  await expect(fileTab(page, "spectrum-copy.csv")).toHaveAttribute("aria-selected", "true");
  await expect(said).toHaveCount(0);
  await cell.dblclick();
  await expect(page.getByRole("grid").getByRole("textbox")).toHaveCount(1);
  await page.keyboard.press("Escape");

  await fileTab(page, "spectrum.csv").click();
  await keep.uncheck();
  await expect(said).toHaveCount(0);
  await cell.dblclick();
  await expect(page.getByRole("grid").getByRole("textbox")).toHaveCount(1);
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("the question says when the open file has text that is not saved, and the delete drops it", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, "notes.txt").click();
  const editor = page.getByRole("textbox", { name: "notes.txt", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.type("unsaved ");
  await fileTab(page, "notes.txt").locator(".mod-dot").waitFor();
  await row(page, "notes.txt").click({ button: "right" });
  await choose(page, "Delete…");
  const dialog = page.getByRole("alertdialog", { name: "Delete notes.txt?" });
  await expect(dialog).toContainText("Its changes that are not saved are lost.");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(fileTab(page, "notes.txt")).toHaveCount(0);
  // Nothing asks about the unsaved text again: it was said once, in the question.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(existsSync(join(dir, "data/notes.txt"))).toBe(false);
});

test("a folder is deleted with what it has, and its open files with it; not when one of them is kept as it came", async ({ page, app }) => {
  const dir = await start(page, app);
  await app.call("files.original", { path: "papers/one.txt", keep: true });
  await row(page, "papers").click();
  await row(page, "one.txt").click();
  await expect(fileTab(page, "one.txt")).toBeVisible();
  await row(page, "papers").focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete papers/?" });
  await expect(dialog).toContainText("with all that is in it");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("It has papers/one.txt, which is kept as it came, so nothing was deleted.");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(existsSync(join(dir, "papers/one.txt"))).toBe(true);

  await app.call("files.original", { path: "papers/one.txt", keep: false });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, "papers")).toHaveCount(0);
  await expect(fileTab(page, "one.txt")).toHaveCount(0);
  expect(existsSync(join(dir, "papers"))).toBe(false);
});

test("a file that changed on disk after the question opened is refused, and stays", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, "spectrum.csv").focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete spectrum.csv?" });
  await expect(dialog).toBeVisible();
  // The revision the person saw is read when the question opens; give it time, then change the file under it.
  await page.waitForTimeout(300);
  writeFileSync(join(dir, "data/spectrum.csv"), "changed elsewhere\n");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("The file changed since it was read.");
  expect(existsSync(join(dir, "data/spectrum.csv"))).toBe(true);
});

test("New file… in a folder's menu starts in that folder; Ctrl+Alt+C copies the path", async ({ page, app }) => {
  const dir = await start(page, app);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await row(page, "data").click({ button: "right" });
  await choose(page, "New file…");
  const input = field(page);
  await input.fill("extra.txt");
  await input.press("Enter");
  await expect(row(page, "extra.txt")).toBeVisible();
  expect(existsSync(join(dir, "data/extra.txt"))).toBe(true);
  await row(page, "spectrum.csv").focus();
  await page.keyboard.press("Control+Alt+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("data/spectrum.csv");
});

test("a name is typed in its folder, and leaving it as it was ends it", async ({ page, app }) => {
  await start(page, app);
  await row(page, "data").click({ button: "right" });
  await choose(page, "New file…");
  const names = () => page.getByRole("tree", { name: "Project files" }).getByRole("treeitem").evaluateAll((all) => { const names = all.map((one) => one.getAttribute("aria-label") ?? one.textContent); return names.slice(names.findIndex((name) => name?.startsWith("data"))); });
  expect((await names()).slice(0, 3)).toEqual(["data", "New file in data/", "coupons.csv"]);
  await row(page, "empty").click();
  await expect(field(page)).toHaveCount(0);
  // Its keys are those of a text, and not those of the tree.
  await row(page, "coupons.csv").focus();
  await page.keyboard.press("F2");
  await expect(field(page)).toBeFocused();
  expect((await names())[1]).toBe("Rename coupons.csv");
  await page.keyboard.press("Home");
  await page.keyboard.press("Delete");
  await expect(field(page)).toHaveValue("oupons.csv");
  await page.keyboard.press("Escape");
  await expect(row(page, "coupons.csv")).toBeFocused();
});

test("a name can be typed for a folder that is not there yet, and another key begins another name", async ({ page, app }) => {
  const dir = await start(page, app);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await choose(page, "New figure of several panels…");
  const name = page.getByRole("textbox", { name: "New figure in figures/" });
  await expect(name).toBeFocused();
  // One name at a time: what was being named is left.
  await name.press("Escape");
  await row(page, "data").focus();
  await page.keyboard.press("F2");
  await expect(page.getByRole("textbox", { name: "Rename data" })).toBeFocused();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await choose(page, "New figure of several panels…");
  await expect(field(page)).toHaveCount(1);
  await name.fill("life");
  await name.press("Enter");
  await expect.poll(() => existsSync(join(dir, "figures/life.kqfigure"))).toBe(true);
});
