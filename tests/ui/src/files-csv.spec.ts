import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/** CRLF, a quoted cell with a comma and one with an escaped quote: the bytes a cell edit must leave alone. */
const TEXT = 'id,name,note\r\n1,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n3,Poe,fine\r\n';

const tree = (page: Page) => page.getByRole("tree", { name: "Project files" });

async function open(page: Page): Promise<void> {
  await tree(page).getByRole("treeitem", { name: /^data\// }).click();
  await tree(page).getByRole("treeitem", { name: /^table\.csv/ }).click();
  await page.getByRole("table", { name: /^table\.csv, rows/ }).waitFor();
}

const cellAt = (page: Page, row: number, col: number) =>
  page.getByRole("table", { name: /^table\.csv, rows/ }).locator(`[data-cell="${row},${col}"]`);

test("edit a cell, add a row and a column, delete a row: Save writes only those bytes", async ({ page, app }) => {
  const file = join(app.fixture.projectDir, "data", "table.csv");
  writeFileSync(file, TEXT);
  await openApp(page, app, "#/files");
  await open(page);

  // A cell: double click, type, Enter.
  await cellAt(page, 2, 0).dblclick();
  await page.getByRole("textbox", { name: "id, row 3" }).fill("30");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: /^table\.csv/ }).locator(".mod-dot")).toBeVisible();
  expect(readFileSync(file, "utf8")).toBe(TEXT);

  // A row after row 1, and a column after "name".
  await cellAt(page, 0, 1).click();
  await page.getByRole("button", { name: "Add row" }).click();
  await expect(page.getByRole("table", { name: /^table\.csv, rows 1 to 4 of 4/ })).toBeVisible();
  await cellAt(page, 0, 1).click();
  await page.getByRole("button", { name: "Add column" }).click();
  await expect(page.getByRole("columnheader", { name: "new_column" })).toBeVisible();

  // Delete the added row (row 2 now).
  await cellAt(page, 1, 0).click();
  await page.getByRole("button", { name: "Delete row" }).click();
  await expect(page.getByRole("table", { name: /^table\.csv, rows 1 to 3 of 3/ })).toBeVisible();

  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByRole("tab", { name: /^table\.csv/ }).locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(file, "utf8")).toBe(
    'id,name,new_column,note\r\n1,"Doe, Jane",,ok\r\n2,Roe,,"say ""hi"""\r\n30,Poe,,fine\r\n',
  );
});

test("Text mode edits the same buffer: a change there shows in the table, and Esc cancels a cell edit", async ({ page, app }) => {
  writeFileSync(join(app.fixture.projectDir, "data", "table.csv"), TEXT);
  await openApp(page, app, "#/files");
  await open(page);

  await cellAt(page, 0, 0).dblclick();
  await page.getByRole("textbox", { name: "id, row 1" }).fill("99");
  await page.keyboard.press("Escape");
  await expect(cellAt(page, 0, 0)).toHaveText("1");
  await expect(page.getByRole("tab", { name: /^table\.csv/ }).locator(".mod-dot")).toHaveCount(0);

  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Text" }).click();
  const editor = page.getByRole("textbox", { name: "table.csv", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("7");
  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Table" }).click();
  await expect(cellAt(page, 0, 0)).toHaveText("71");
  await expect(page.getByRole("tab", { name: /^table\.csv/ }).locator(".mod-dot")).toBeVisible();
});
