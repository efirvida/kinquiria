import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

// The table is Jspreadsheet CE around our text model (ADR-0060, "CSV table: Jspreadsheet CE"): what a person does in the
// grid becomes an operation of @kinquiria/formats on the file's text, and Save writes only the bytes that changed.

/** CRLF, a quoted cell with a comma, one with an escaped quote and a "007": the bytes an edit must leave alone. */
const TEXT = 'id,name,note\r\n007,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n3,Poe,fine\r\n';
const SHEET = "id,name,score\n1,ann,10\n2,bob,20\n3,cy,30\n4,dee,40\n5,eli,50\n";

const tree = (page: Page) => page.getByRole("tree", { name: "Project files" });
const grid = (page: Page) => page.locator(".sheet-host");
const cellAt = (page: Page, row: number, col: number) => grid(page).locator(`tbody td[data-x="${col}"][data-y="${row}"]`);
const head = (page: Page, col: number) => grid(page).locator(`thead tr:first-child td[data-x="${col}"]`);
const rowNumber = (page: Page, row: number) => grid(page).locator(`tbody td.jss_row[data-y="${row}"]`);
const dot = (page: Page) => page.getByRole("tab", { name: /^table\.csv/ }).locator(".mod-dot");
const save = async (page: Page) => {
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(dot(page)).toHaveCount(0);
};

async function openSheet(page: Page, app: Parameters<typeof openApp>[1], text = SHEET): Promise<string> {
  const file = join(app.fixture.projectDir, "data", "table.csv");
  writeFileSync(file, text);
  await openApp(page, app, "#/files");
  await tree(page).getByRole("treeitem", { name: /^data\// }).click();
  await tree(page).getByRole("treeitem", { name: /^table\.csv/ }).click();
  await cellAt(page, 0, 0).waitFor();
  return file;
}

/** A right click on `target` and a choice in the menu the grid opens (context-menus.html). */
const choose = async (page: Page, target: Locator, item: string | RegExp) => {
  await target.click({ button: "right" });
  await page.locator(".jcontextmenu > div:not(.header)", { hasText: item }).first().click();
};
const menuItems = async (page: Page, target: Locator) => {
  await target.click({ button: "right" });
  const items = await page.locator(".jcontextmenu > div:not(.header)").allInnerTexts();
  await page.keyboard.press("Escape");
  return items.map((item) => item.replace(/\s+/g, " ").trim()).filter(Boolean);
};
const typeIn = async (page: Page, target: Locator, value: string) => {
  await target.click();
  await page.keyboard.type(value);
  await page.keyboard.press("Enter");
};

test("edit a cell, insert a row and a column, delete a row: Save writes only those bytes, 007 and the quotes stay", async ({ page, app }) => {
  const file = await openSheet(page, app, TEXT);
  await typeIn(page, cellAt(page, 2, 0), "30");
  await expect(dot(page)).toBeVisible();
  expect(readFileSync(file, "utf8")).toBe(TEXT);

  await choose(page, cellAt(page, 0, 1), "Insert row below");
  await expect(grid(page).locator("tbody tr")).toHaveCount(4);
  await choose(page, cellAt(page, 0, 1), "Insert column right");
  await expect(head(page, 2)).toHaveText("new_column");
  await choose(page, cellAt(page, 1, 0), "Delete row");
  await expect(grid(page).locator("tbody tr")).toHaveCount(3);

  await save(page);
  expect(readFileSync(file, "utf8")).toBe(
    'id,name,new_column,note\r\n007,"Doe, Jane",,ok\r\n2,Roe,,"say ""hi"""\r\n30,Poe,,fine\r\n',
  );
});

test("Text mode edits the same buffer: a change there shows in the table, and Esc cancels a cell edit", async ({ page, app }) => {
  await openSheet(page, app, TEXT);
  await cellAt(page, 0, 0).dblclick();
  await page.keyboard.type("99");
  await page.keyboard.press("Escape");
  await expect(cellAt(page, 0, 0)).toHaveText("007");
  await expect(dot(page)).toHaveCount(0);

  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Text" }).click();
  const editor = page.getByRole("textbox", { name: "table.csv", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("7");
  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Table" }).click();
  await expect(cellAt(page, 0, 0)).toHaveText("7007");
  await expect(dot(page)).toBeVisible();
});

test("a range is selected with the keys, copied as TSV, pasted, filled, cleared; undo and redo agree with the dirty mark", async ({ page, app }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const file = await openSheet(page, app);
  const clip = () => page.evaluate(() => navigator.clipboard.readText());

  await cellAt(page, 0, 0).click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Control+c");
  expect(await clip()).toBe("1\tann\n2\tbob");

  await cellAt(page, 3, 1).click();
  await page.keyboard.press("Control+v");
  await expect(cellAt(page, 3, 1)).toHaveText("1");
  await expect(cellAt(page, 3, 2)).toHaveText("ann");
  await expect(cellAt(page, 4, 1)).toHaveText("2");
  await expect(dot(page)).toBeVisible();

  // What a spreadsheet put on the clipboard: CRLF, a quoted cell with a tab and a line break.
  await page.evaluate(() => navigator.clipboard.writeText('x\t"y\tz"\r\n"a\nb"\tw\r\n'));
  await cellAt(page, 0, 1).click();
  await page.keyboard.press("Control+v");
  await expect(cellAt(page, 0, 1)).toHaveText("x");
  await expect(cellAt(page, 0, 2)).toHaveText("y\tz");
  await expect(cellAt(page, 1, 1)).toHaveText("a b");

  // Delete clears the range; Ctrl+D fills down.
  await cellAt(page, 2, 2).click();
  await page.keyboard.press("Delete");
  await expect(cellAt(page, 2, 2)).toHaveText("");
  await cellAt(page, 2, 0).click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+d");
  await expect(cellAt(page, 3, 0)).toHaveText("3");
  await expect(cellAt(page, 4, 0)).toHaveText("3");

  // Undo walks back to the saved text (and the mark goes), redo forward (and it comes back).
  for (let n = 0; n < 4; n++) await page.keyboard.press("Control+z");
  await expect(dot(page)).toHaveCount(0);
  await expect(cellAt(page, 3, 1)).toHaveText("dee");
  for (let n = 0; n < 4; n++) await page.keyboard.press("Control+y");
  await expect(dot(page)).toBeVisible();
  await expect(cellAt(page, 3, 0)).toHaveText("3");

  await save(page);
  expect(readFileSync(file, "utf8")).toBe('id,name,score\n1,x,y\tz\n2,"a\nb",w\n3,cy,\n3,1,ann\n3,2,bob\n');
});

test("sort is a view: the grid is sorted, the file keeps its order, and an edit in the sorted grid changes the right row", async ({ page, app }) => {
  const file = await openSheet(page, app);
  await choose(page, head(page, 2), "Sort descending");
  await expect(cellAt(page, 0, 1)).toHaveText("eli");
  await expect(page.getByText("Sorted by score, descending")).toBeVisible();
  expect(readFileSync(file, "utf8")).toBe(SHEET);

  await typeIn(page, cellAt(page, 0, 1), "ELI");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name,score\n1,ann,10\n2,bob,20\n3,cy,30\n4,dee,40\n5,ELI,50\n");

  await choose(page, rowNumber(page, 1), "Delete row");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name,score\n1,ann,10\n2,bob,20\n3,cy,30\n5,ELI,50\n");

  await choose(page, grid(page).locator(".jss_selectall"), "Clear sorts");
  await expect(cellAt(page, 0, 1)).toHaveText("ann");
});

test("a column's filter is the grid's own and only hides rows; the file does not change", async ({ page, app }) => {
  const file = await openSheet(page, app);
  await choose(page, head(page, 1), "Filter…");
  const list = page.locator(".jdropdown-container, .jdropdown-content, .jdropdown-menu").first();
  await expect(list).toBeVisible();
  // The grid's filter row is not drawn, yet its dialog is: it is on top, not clipped by the zero-height row, and it
  // opens under the head (rows below it do not move).
  const box = (await list.boundingBox())!;
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest(".jdropdown-container, .jdropdown-content, .jdropdown-menu") !== null, [box.x + 6, box.y + 6])).toBe(true);
  expect(box.y).toBeLessThan((await cellAt(page, 1, 1).boundingBox())!.y);
  expect(readFileSync(file, "utf8")).toBe(SHEET);
});

test("rows and columns: insert, duplicate, move, delete several; rename a head; hide; delimiter", async ({ page, app }) => {
  const file = await openSheet(page, app);

  await choose(page, rowNumber(page, 1), "Insert row above");
  await choose(page, rowNumber(page, 2), "Duplicate row");
  await choose(page, rowNumber(page, 2), "Move row down");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name,score\n1,ann,10\n,,\n2,bob,20\n2,bob,20\n3,cy,30\n4,dee,40\n5,eli,50\n");

  await rowNumber(page, 1).click();
  await rowNumber(page, 2).click({ modifiers: ["Shift"] });
  await choose(page, rowNumber(page, 2), /Delete 2 rows/);
  await expect(grid(page).locator("tbody tr")).toHaveCount(5);

  await head(page, 1).dblclick();
  await expect(page.getByRole("textbox", { name: "Column name, name" })).toBeFocused();
  await page.keyboard.type("who");
  await page.keyboard.press("Enter");
  await expect(head(page, 1)).toHaveText("who");

  await choose(page, head(page, 2), "Duplicate column");
  await expect(grid(page).locator("thead tr:first-child td[data-x]")).toHaveCount(4);
  await choose(page, head(page, 3), "Hide column");
  await expect(head(page, 3)).toBeHidden();
  await choose(page, grid(page).locator(".jss_selectall"), /Show column score/);
  await expect(head(page, 3)).toBeVisible();
  await choose(page, head(page, 3), "Delete column");
  await expect(grid(page).locator("thead tr:first-child td[data-x]")).toHaveCount(3);

  await choose(page, grid(page).locator(".jss_selectall"), /Use semicolon as the delimiter/);
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id;who;score\n1;ann;10\n2;bob;20\n3;cy;30\n4;dee;40\n5;eli;50\n");
});

test("find and replace: count, case, whole cell, regular expression, replace one and all, Esc closes", async ({ page, app }) => {
  const file = await openSheet(page, app, "id,name,score\n1,Ann,10\n2,ann,20\n3,Bob,10\n4,anna,30\n");
  await cellAt(page, 0, 0).click();
  await page.keyboard.press("Control+h");
  const find = page.getByRole("textbox", { name: "Find in cells" });
  await expect(page.getByRole("textbox", { name: "Replace with" })).toBeFocused();
  await cellAt(page, 0, 0).click();
  await page.keyboard.press("Control+f");
  await expect(find).toBeFocused();
  await find.fill("ann");
  const count = page.getByRole("search", { name: "Find and replace in table" }).getByRole("status");
  await expect(count).toHaveText("1 of 3");
  await page.getByRole("button", { name: "Aa" }).click();
  await expect(count).toHaveText("1 of 2");
  await page.getByRole("button", { name: "Aa" }).click();
  await page.getByRole("button", { name: ".*" }).click();
  await find.fill("^a(n+)a?$");
  await expect(count).toHaveText("1 of 3");
  await page.getByRole("textbox", { name: "Replace with" }).fill("x$1");
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await page.getByRole("button", { name: "Replace all" }).click();
  await expect(cellAt(page, 3, 1)).toHaveText("xnn");
  await page.keyboard.press("Escape");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name,score\n1,xnn,10\n2,xnn,20\n3,Bob,10\n4,xnn,30\n");
});

test("50 000 rows: only the rows in view are drawn, the last row is reached, edited and saved", async ({ page, app }) => {
  const lines = ["id,name,score"];
  for (let n = 1; n <= 50_000; n++) lines.push(`${n},row ${n},${(n * 7) % 1000}`);
  const file = await openSheet(page, app, `${lines.join("\n")}\n`);
  expect(await grid(page).locator("tbody tr").count()).toBeLessThan(1_000);
  await expect(page.getByText(/^Rows 1–\d+ of 50000$/)).toBeVisible();

  const started = Date.now();
  // Ctrl+Down goes to the last row, and the grid draws a window of rows around it.
  await cellAt(page, 0, 2).click();
  await page.keyboard.press("Control+ArrowDown");
  await cellAt(page, 49_999, 2).waitFor();
  expect(Date.now() - started).toBeLessThan(5_000);
  expect(await grid(page).locator("tbody tr").count()).toBeLessThan(1_000);
  await typeIn(page, cellAt(page, 49_999, 2), "1");
  await save(page);
  expect(readFileSync(file, "utf8").endsWith("50000,row 50000,1\n")).toBe(true);
});

test("a table above the edit limit can be sorted but not changed", async ({ page, app }) => {
  const lines = ["id,name,score"];
  for (let n = 1; n <= 80_000; n++) lines.push(`${n},a fairly long name for the row number ${n},${n % 100}`);
  const file = await openSheet(page, app, `${lines.join("\n")}\n`);
  const text = readFileSync(file, "utf8");
  await expect(page.getByRole("button", { name: /^Save/ })).toHaveAttribute("aria-disabled", "true");
  expect(await menuItems(page, cellAt(page, 6, 0))).toEqual(["Copy Ctrl+C"]);
  await choose(page, head(page, 2), "Sort descending");
  await expect(page.getByText("Sorted by score, descending")).toBeVisible();
  await cellAt(page, 6, 0).click();
  await page.keyboard.type("q");
  expect(readFileSync(file, "utf8")).toBe(text);
});

test("the head keeps one line for its title and facts, and everything in it, at 1440 and at 1100 pixels", async ({ page, app }) => {
  await openSheet(page, app);
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    const bar = page.locator(".viewer-head");
    const box = await bar.boundingBox();
    expect(box?.height, `head height at ${width}`).toBeLessThan(70);
    expect(await bar.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), `head overflow at ${width}`).toBe(true);
    for (const selector of [".viewer-title", ".viewer-meta"]) {
      const lines = await bar.locator(selector).evaluate((element) => Math.round(element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight || "20")));
      expect(lines, `${selector} lines at ${width}`).toBeLessThanOrEqual(1);
    }
    await expect(page.getByRole("button", { name: "Open in notebook" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Save/ })).toBeVisible();
    await expect(page.getByRole("group", { name: "Mode" })).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Find in table" })).toBeVisible();
  }
});

test("the grid writes no inline event handler, and the corner still refuses a selection start", async ({ page, app }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __violations: string[] };
    w.__violations = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__violations.push(`${e.violatedDirective} ${e.sourceFile}:${e.lineNumber}`), true);
  });
  await openSheet(page, app);
  const corner = grid(page).locator(".jss_corner");
  await expect(corner).toHaveCount(1);
  expect(await grid(page).locator("[onselectstart]").count(), "no on* attribute in the grid").toBe(0);
  const cancelled = await corner.evaluate((el) => !el.dispatchEvent(new Event("selectstart", { cancelable: true })));
  expect(cancelled, "selectstart on the corner is cancelled by our listener").toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations)).toEqual([]);
});
