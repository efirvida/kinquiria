import { expect, type Locator, type Page } from "@playwright/test";

/** A cell's source as it is read (the mockup's `pre.src`) or, once edited, as the editor shows it. */
export const sourceOf = (cell: Locator): Locator => cell.locator("pre.src, .ed-monaco.is-cell .view-lines");

/**
 * Edits a cell the way a person does with the keyboard: the cell takes the focus, Enter opens its
 * source, and the editor holds the focus. Returns the editor.
 */
export async function openEditor(cell: Locator, name = "Python source"): Promise<Locator> {
  await cell.focus();
  await cell.page().keyboard.press("Enter");
  const editor = cell.getByRole("textbox", { name });
  await expect(editor).toBeFocused();
  return editor;
}

/** The names of cells: "Code cell 2, run 1", "Text cell, heading", "Plain text cell". */
export const CELL = /^(Code|Text|Plain text) cell/;
export const cellAt = (page: Page, n: number): Locator => page.getByRole("region", { name: CELL }).nth(n - 1);
export const outputAt = (page: Page, n: number): Locator => cellAt(page, n).getByLabel(`Output of cell ${n}`, { exact: true });
export const toolbar = (page: Page): Locator => page.getByRole("toolbar", { name: "Notebook actions" });
/** The mark of the tabs of notebooks with changes that are not saved. */
export const unsavedMark = (page: Page): Locator => page.locator(".tab .mod-dot");
/** The close mark of a notebook's tab, for the pointer; the keyboard closes with Delete. */
export const closeMark = (page: Page, file: string): Locator => page.locator(`.tab-close[title="Close ${file}"]`);
/** A row of the menu that opens under the selected cell's "…", or of its submenu. */
export async function cellMenu(page: Page, n: number, ...path: string[]): Promise<void> {
  await cellAt(page, n).getByRole("button", { name: "Cell actions" }).click();
  await choose(page, ...path);
}
/** Chooses a row of the open menu by the start of its words; each one but the last opens a submenu. */
export async function choose(page: Page, ...path: string[]): Promise<void> {
  for (const [at, words] of path.entries())
    await page.getByRole("menu").nth(at).locator(".menu-item").filter({ has: page.locator(".grow", { hasText: new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }) }).first().click();
}
