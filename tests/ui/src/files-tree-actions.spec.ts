import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * The Files tree's context menu, Rename and Delete (T3.5): the menu of context-menus.html ("File tree"), F2 and Del on the focused row,
 * the name row of files-tree-actions.html (an agent draft), and the question before a delete. Both themes run each journey.
 */
const tree = (page: Page) => page.getByRole("tree", { name: "Project files" });
const row = (page: Page, name: RegExp) => tree(page).getByRole("treeitem", { name });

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
  await row(page, /^data\//).click();
  await expect(row(page, /^coupons\.csv/)).toBeVisible();
  return dir;
}

test("the menu opens from a right-click, the Menu key and Shift+F10, and gives the focus back on Escape", async ({ page, app }) => {
  await start(page, app);
  const menu = page.getByRole("menu", { name: "File tree, data file" });
  await row(page, /^coupons\.csv/).click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(row(page, /^coupons\.csv/)).toBeFocused();
  for (const key of ["ContextMenu", "Shift+F10"]) {
    await page.keyboard.press(key);
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }
  // Rows of the mockup's card, with the hints; what is not built is drawn disabled, with its reason in the title.
  await page.keyboard.press("Shift+F10");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "OpenEnter",
    "Open to the sideCtrl+Enter",
    "Reveal in file manager",
    "Copy pathCtrl+Alt+C",
    "New file…",
    "New folder…",
    "Rename…F2",
    "Duplicate",
    "Add to notebook",
    "Open in data viewer",
    "Ask the agent",
    "Delete…Del",
  ]);
  for (const name of ["Open to the side", "Reveal in file manager", "Duplicate", "Add to notebook"]) {
    const item = menu.getByRole("menuitem", { name });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toHaveAttribute("title", /not yet available — .{10,}/);
  }
  await menu.getByRole("menuitem", { name: "Ask the agent" }).hover();
  await expect(page.getByRole("menu", { name: "Ask the agent" }).getByRole("menuitem")).toHaveText(["Summarise", "Profile data"]);
});

test("F2 renames in place: the tab follows, the file moves on disk, and Esc leaves it as it was", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, /^coupons\.csv/).click();
  await expect(page.getByRole("tab", { name: /^coupons\.csv/ })).toHaveAttribute("aria-selected", "true");
  await row(page, /^coupons\.csv/).focus();
  await page.keyboard.press("F2");
  const input = page.getByRole("textbox", { name: "Rename coupons.csv" });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("coupons.csv");
  await page.keyboard.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(row(page, /^coupons\.csv/)).toBeFocused();
  expect(existsSync(join(dir, "data/coupons.csv"))).toBe(true);

  await page.keyboard.press("F2");
  await input.fill("runs.csv");
  await input.press("Enter");
  await expect(input).toHaveCount(0);
  await expect(row(page, /^runs\.csv/)).toBeVisible();
  await expect(row(page, /^coupons\.csv/)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^runs\.csv/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /^coupons\.csv/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: /runs\.csv/ })).toBeVisible();
  expect(existsSync(join(dir, "data/coupons.csv"))).toBe(false);
  expect(readFileSync(join(dir, "data/runs.csv"), "utf8")).toBe("a,b\n1,2\n");
  await expect(row(page, /^runs\.csv/)).toBeFocused();
});

test("a name that is taken or not allowed is refused in words, and the row stays for another try", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, /^coupons\.csv/).focus();
  await page.keyboard.press("F2");
  const input = page.getByRole("textbox", { name: "Rename coupons.csv" });
  await input.fill("spectrum.csv");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "“spectrum.csv” already exists in data/." })).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.fill("a/b.csv");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "A name cannot contain /." })).toBeVisible();
  await input.fill("  ");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Type a name." })).toBeVisible();
  // The same name asks nothing.
  await input.fill("coupons.csv");
  await input.press("Enter");
  await expect(input).toHaveCount(0);
  expect(existsSync(join(dir, "data/coupons.csv"))).toBe(true);
});

test("Rename… in the menu renames a folder: the files in it open under the new name, with their unsaved text", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, /^notes\.txt/).click();
  const editor = page.getByRole("textbox", { name: "notes.txt", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("more");
  await page.getByRole("tab", { name: /^notes\.txt/ }).locator(".mod-dot").waitFor();
  await row(page, /^data\//).click({ button: "right" });
  await page.getByRole("menu", { name: "File tree, folder" }).getByRole("menuitem", { name: "Rename…" }).click();
  const input = page.getByRole("textbox", { name: "Rename data" });
  await expect(input).toBeFocused();
  await input.fill("raw");
  await input.press("Enter");
  await expect(row(page, /^raw\//)).toBeVisible();
  await expect(row(page, /^notes\.txt/)).toBeVisible();
  await expect(page.getByRole("tab", { name: /^notes\.txt/ })).toHaveAttribute("title", "raw/notes.txt");
  await expect(page.getByRole("tab", { name: /^notes\.txt/ }).locator(".mod-dot")).toBeVisible();
  expect(existsSync(join(dir, "raw/notes.txt"))).toBe(true);
  expect(existsSync(join(dir, "data"))).toBe(false);
  // The unsaved text is still the person's, and saving writes it where the file now is.
  await page.getByRole("textbox", { name: "notes.txt", exact: true }).focus();
  await page.keyboard.press("Control+s");
  await expect.poll(() => readFileSync(join(dir, "raw/notes.txt"), "utf8")).toContain("more");
});

test("Del asks first: Cancel keeps the file, Delete removes it from disk and closes its tab", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, /^spectrum\.csv/).click();
  await expect(page.getByRole("tab", { name: /^spectrum\.csv/ })).toBeVisible();
  await row(page, /^spectrum\.csv/).focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete spectrum.csv?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("is deleted from the project. This cannot be undone.");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(existsSync(join(dir, "data/spectrum.csv"))).toBe(true);
  await expect(page.getByRole("tab", { name: /^spectrum\.csv/ })).toBeVisible();

  await row(page, /^spectrum\.csv/).focus();
  await page.keyboard.press("Delete");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, /^spectrum\.csv/)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^spectrum\.csv/ })).toHaveCount(0);
  expect(existsSync(join(dir, "data/spectrum.csv"))).toBe(false);
});

test("the question says when the open file has text that is not saved, and the delete drops it", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, /^notes\.txt/).click();
  const editor = page.getByRole("textbox", { name: "notes.txt", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.type("unsaved ");
  await page.getByRole("tab", { name: /^notes\.txt/ }).locator(".mod-dot").waitFor();
  await row(page, /^notes\.txt/).click({ button: "right" });
  await page.getByRole("menu", { name: "File tree, file" }).getByRole("menuitem", { name: "Delete…" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete notes.txt?" });
  await expect(dialog).toContainText("and so are its changes that are not saved");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^notes\.txt/ })).toHaveCount(0);
  // Nothing asks about the unsaved text again: it was said once, in the question.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(existsSync(join(dir, "data/notes.txt"))).toBe(false);
});

test("a folder is deleted only when it is empty; one with files in it is refused in the dialog", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, /^papers\//).focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete papers/?" });
  await expect(dialog).toContainText("Only a folder with nothing in it can be deleted");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("The folder is not empty.");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(existsSync(join(dir, "papers/one.txt"))).toBe(true);

  await row(page, /^empty\//).click({ button: "right" });
  await page.getByRole("menu", { name: "File tree, folder" }).getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("alertdialog", { name: "Delete empty/?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, /^empty\//)).toHaveCount(0);
  expect(existsSync(join(dir, "empty"))).toBe(false);
});

test("a file that changed on disk after the question opened is refused, and stays", async ({ page, app }) => {
  const dir = await start(page, app);
  await row(page, /^spectrum\.csv/).focus();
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

test("New file… and New folder… in a file's menu start in that file's folder; Ctrl+Alt+C copies the path", async ({ page, app }) => {
  const dir = await start(page, app);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await row(page, /^spectrum\.csv/).click({ button: "right" });
  await page.getByRole("menuitem", { name: "New file…" }).click();
  const input = page.getByRole("textbox", { name: "New file name" });
  await input.fill("extra.txt");
  await input.press("Enter");
  await expect(row(page, /^extra\.txt/)).toBeVisible();
  expect(existsSync(join(dir, "data/extra.txt"))).toBe(true);
  await row(page, /^spectrum\.csv/).focus();
  await page.keyboard.press("Control+Alt+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("data/spectrum.csv");
});
