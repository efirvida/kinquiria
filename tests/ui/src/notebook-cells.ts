import { expect, type Locator } from "@playwright/test";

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
