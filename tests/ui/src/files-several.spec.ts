import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { answerWith } from "./answer.ts";
import { choose, fileTab, treeOf, treeRow as row } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** What VS Code taught of the files and their tabs (ADR-0109): several at once, moving, copying, and the keys of the tabs. */
async function start(page: Page, app: LibraryApp): Promise<(path: string) => boolean> {
  const dir = app.fixture.projectDir;
  for (const sub of ["data", "old", "old/deep"]) mkdirSync(join(dir, sub), { recursive: true });
  for (const name of ["a", "b", "c"]) writeFileSync(join(dir, `data/${name}.txt`), `text of ${name}\n`);
  await openApp(page, app, "#/files");
  await row(page, "data").click();
  await expect(row(page, "c.txt")).toBeVisible();
  return (path) => existsSync(join(dir, path));
}
const selected = (page: Page) => treeOf(page).locator('[aria-selected="true"]');
const active = (page: Page) => page.getByRole("tablist", { name: "Open files" }).locator('[aria-selected="true"]');

test("Ctrl and Shift select several without opening them, and Esc lets them go", async ({ page, app }) => {
  await start(page, app);
  await row(page, "a.txt").click();
  await row(page, "c.txt").click({ modifiers: ["ControlOrMeta"] });
  await expect(selected(page)).toHaveText(["a.txt", "c.txt"]);
  await expect(fileTab(page, "c.txt")).toHaveCount(0);
  await row(page, "c.txt").click({ modifiers: ["ControlOrMeta"] });
  await expect(selected(page)).toHaveText(["a.txt"]);
  await row(page, "a.txt").click();
  await row(page, "c.txt").click({ modifiers: ["Shift"] });
  await expect(selected(page)).toHaveText(["a.txt", "b.txt", "c.txt"]);
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveText(["a.txt"]);
  await row(page, "a.txt").focus();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(row(page, "b.txt")).toBeFocused();
  await expect(selected(page)).toHaveText(["a.txt", "b.txt"]);
});

test("cut and paste moves them with their open tabs, and Ctrl+Z puts them back", async ({ page, app }) => {
  const there = await start(page, app);
  await row(page, "a.txt").click();
  await fileTab(page, "a.txt").waitFor();
  await row(page, "b.txt").click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Control+x");
  await expect(row(page, "a.txt")).toHaveClass(/is-cut/);
  await row(page, "old").focus();
  await page.keyboard.press("Control+v");
  await expect(fileTab(page, "a.txt")).toHaveAttribute("title", "old/a.txt");
  await expect.poll(() => [there("old/a.txt"), there("old/b.txt"), there("data/a.txt")]).toEqual([true, true, false]);
  await expect(page.getByRole("contentinfo")).toContainText("2 items moved to old/. Ctrl+Z undoes it.");
  await expect(row(page, "b.txt")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(fileTab(page, "a.txt")).toHaveAttribute("title", "data/a.txt");
  await expect.poll(() => [there("data/b.txt"), there("old/b.txt")]).toEqual([true, false]);
});

test("copy and paste keeps the first ones, also of a folder and from its menu", async ({ page, app }) => {
  const there = await start(page, app);
  await row(page, "a.txt").focus();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(row(page, "a-copy.txt")).toBeVisible();
  await row(page, "data").click({ button: "right" });
  await choose(page, "Copy or move", "Copy");
  await row(page, "old").click({ button: "right" });
  await choose(page, "Copy or move", "Paste here");
  await expect.poll(() => there("old/data/c.txt")).toBe(true);
  expect(there("data/c.txt")).toBe(true);
});

test("dragging to a folder moves, a name that is taken there is refused in words, and Ctrl copies", async ({ page, app }) => {
  const there = await start(page, app);
  await row(page, "a.txt").dragTo(row(page, "old"));
  await expect.poll(() => [there("old/a.txt"), there("data/a.txt")]).toEqual([true, false]);
  // The tree is as it will be: a row that moves away under the pointer ends a drag.
  await expect(treeOf(page).locator('[data-path="old/a.txt"]')).toBeFocused();
  await expect(row(page, "a.txt")).toHaveCount(1);
  writeFileSync(join(app.fixture.projectDir, "data/a.txt"), "another\n");
  await expect(row(page, "a.txt")).toHaveCount(2);
  await row(page, "a.txt").first().dragTo(row(page, "old"));
  await expect(page.getByRole("alert").filter({ hasText: "a.txt was not moved" })).toBeVisible();
  expect(there("data/a.txt")).toBe(true);
  await page.keyboard.down("Control");
  await row(page, "c.txt").dragTo(row(page, "old"));
  await page.keyboard.up("Control");
  await expect.poll(() => there("old/c.txt")).toBe(true);
  expect(there("data/c.txt")).toBe(true);
});

test("what another window of the application drags is of its project, and moves nothing of this one", async ({ page, app }) => {
  const there = await start(page, app);
  await row(page, "a.txt").dragTo(row(page, "old"));
  await expect.poll(() => there("old/a.txt")).toBe(true);
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.setData("application/x-kinquiria-files", '["data/c.txt"]');
    return transfer;
  });
  await row(page, "data").dispatchEvent("dragover", { dataTransfer: data });
  await expect(row(page, "data")).not.toHaveClass(/is-drop/);
  await row(page, "data").dispatchEvent("drop", { dataTransfer: data });
  await expect(row(page, "data")).not.toHaveClass(/is-drop/);
  expect([there("old/a.txt"), there("data/a.txt"), there("data/c.txt")]).toEqual([true, false, true]);
});

/** Drops files of the computer on a row, as the file manager of the system does. */
async function dropFiles(page: Page, on: string, names: readonly string[]): Promise<void> {
  const data = await page.evaluateHandle((all) => {
    const transfer = new DataTransfer();
    for (const name of all) transfer.items.add(new File(["1\n"], name));
    return transfer;
  }, names);
  await row(page, on).dispatchEvent("dragover", { dataTransfer: data });
  await expect(row(page, on)).toHaveClass(/is-drop/);
  await row(page, on).dispatchEvent("drop", { dataTransfer: data });
}

test("files of the computer dropped on a folder are copied into it, and what could not be read is said", async ({ page, app }) => {
  const there = await start(page, app);
  // The desktop application copies them; here its answer is given, and the copy is made by hand.
  const asked: unknown[] = [];
  await answerWith(page, (method, params) => {
    if (method !== "files.add") return undefined;
    asked.push([(params.files as unknown[]).length, params.to]);
    return { added: ["old/new.csv"], refused: ["locked.csv"] };
  });
  await page.evaluate(() => Object.assign(window, { workbench: {} }));
  writeFileSync(join(app.fixture.projectDir, "old/new.csv"), "1\n");
  await dropFiles(page, "old", ["new.csv", "locked.csv"]);
  expect(there("old/new.csv")).toBe(true);
  await expect(row(page, "new.csv")).toBeFocused();
  await expect(page.getByRole("contentinfo")).toContainText("new.csv copied to old/.");
  await expect(page.getByRole("alert").filter({ hasText: "Not copied: locked.csv. What cannot be read stays out." })).toBeVisible();
  expect(asked).toEqual([[2, "old"]]);
});

test("in a browser, files dropped on the tree do not take the page away, and it is said who can copy them", async ({ page, app }) => {
  await start(page, app);
  await dropFiles(page, "old", ["new.csv"]);
  await expect(page.getByRole("alert").filter({ hasText: "Only the desktop application can copy files" })).toBeVisible();
});

test("Del asks once about all of them", async ({ page, app }) => {
  const there = await start(page, app);
  await row(page, "a.txt").click();
  await row(page, "b.txt").click({ modifiers: ["Shift"] });
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete 2 items?" });
  await expect(dialog).toContainText("a.txt and b.txt go to the trash of this computer.");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, "a.txt")).toHaveCount(0);
  expect([there("data/a.txt"), there("data/b.txt"), there("data/c.txt")]).toEqual([false, false, true]);
  await expect(fileTab(page, "a.txt")).toHaveCount(0);
});

test("two open files with the same name say their folder in the tab", async ({ page, app }) => {
  mkdirSync(join(app.fixture.projectDir, "data", "again"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "data", "again", "a.txt"), "another\n");
  await start(page, app);
  await row(page, "a.txt").click();
  await expect(active(page).locator(".tab-from")).toHaveCount(0);
  await row(page, "again").click();
  await expect(row(page, "a.txt")).toHaveCount(2);
  await row(page, "a.txt").first().click();
  await expect(active(page).locator(".tab-from")).toHaveText("again");
  await page.keyboard.press("Control+w");
  await expect(page.locator(".tab-from")).toHaveCount(0);
});

test("the keys of the tabs: the one read before, the one beside, and the one closed last", async ({ page, app }) => {
  await start(page, app);
  for (const name of ["a.txt", "b.txt", "c.txt"]) {
    await row(page, name).click();
    await expect(active(page)).toContainText(name);
  }
  // One press goes back and forth between two; held, it goes on to older ones.
  await page.keyboard.press("Control+Tab");
  await expect(active(page)).toContainText("b.txt");
  await page.keyboard.press("Control+Tab");
  await expect(active(page)).toContainText("c.txt");
  await page.keyboard.down("Control");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.up("Control");
  await expect(active(page)).toContainText("a.txt");
  // The keyboard is in the text, and the keys work from it.
  await expect(page.getByRole("textbox", { name: "a.txt", exact: true })).toBeFocused();
  await page.keyboard.press("Control+PageDown");
  await expect(active(page)).toContainText("b.txt");
  await page.keyboard.press("Control+PageUp");
  await page.keyboard.press("Control+PageUp");
  await expect(active(page)).toContainText("c.txt");
  await page.keyboard.press("Control+w");
  await expect(fileTab(page, "c.txt")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+t");
  await expect(active(page)).toContainText("c.txt");
  await page.keyboard.press("Control+n");
  await expect(page.locator(".fx-name input")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+,");
  await expect(page).toHaveURL(/#\/settings/);
});

test("a name that is begun while a file comes back keeps the keyboard", async ({ page, app }) => {
  await start(page, app);
  for (const name of ["a.txt", "b.txt"]) {
    await row(page, name).click();
    await expect(active(page)).toContainText(name);
  }
  await page.keyboard.press("Control+w");
  await expect(fileTab(page, "b.txt")).toHaveCount(0);
  // The two keys arrive together, before the file has been read.
  await page.evaluate(() => {
    for (const [key, shiftKey] of [["T", true], ["n", false]] as const)
      window.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, ctrlKey: true, bubbles: true }));
  });
  const name = page.locator(".fx-name input");
  await expect(name).toBeFocused();
  await expect(active(page)).toContainText("b.txt");
  await expect(page.getByRole("textbox", { name: "b.txt", exact: true })).toBeAttached();
  await expect(name).toBeFocused();
});

test("with many files open, the one on screen keeps its name", async ({ page, app }) => {
  const names = ["first", "second", "third", "fourth", "fifth", "sixth"].map((name) => `${name}-long-name.tex`);
  await start(page, app);
  for (const name of names) writeFileSync(join(app.fixture.projectDir, "data", name), "\\documentclass{article}\n");
  await expect(row(page, names.at(-1) as string)).toBeVisible();
  for (const name of names) await row(page, name).dblclick();
  const whole = active(page).locator(".trunc");
  await expect(whole).toHaveText(names.at(-1) as string);
  expect(await whole.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
});
