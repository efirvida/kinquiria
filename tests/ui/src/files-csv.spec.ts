import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { axis, cell, chartMode, choose, fileTab, head, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

// The table is our own grid over the file's text (ADR-0072): what a person does in it becomes an operation of
// @kinquiria/formats on that text, and Save writes only the bytes that changed.

/** CRLF, a quoted cell with a comma, one with an escaped quote and a "007": the bytes an edit must leave alone. */
const TEXT = 'id,name,note\r\n007,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n3,Poe,fine\r\n';
const SHEET = "id,name,score\n1,ann,10\n2,bob,20\n3,cy,30\n4,dee,40\n5,eli,50\n";

const rowNumber = (page: Page, row: number) => page.locator(`.grid-wrap tbody tr[data-row="${row}"] > th`);
const corner = (page: Page) => page.locator(".grid-wrap [data-corner]");
const rows = (page: Page) => page.locator(".grid-wrap tbody tr[data-row]");
const heads = (page: Page) => page.locator(".grid-wrap thead th[data-col]");
const foot = (page: Page) => page.locator(".viewer-foot");
const dot = (page: Page) => fileTab(page, "table.csv").locator(".mod-dot");
const mode = (page: Page, name: string) => page.getByRole("group", { name: "Show as" }).getByRole("button", { name });
const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dot(page)).toHaveCount(0);
};
const menu = async (page: Page, target: Locator, item: string, sub?: string) => {
  await target.click({ button: "right" });
  await choose(page, item, sub);
};
const typeIn = async (page: Page, target: Locator, value: string) => {
  await target.click();
  await page.keyboard.type(value);
  await page.keyboard.press("Enter");
};
const selected = (page: Page) => page.locator(".grid-wrap .is-selected");
const at = (page: Page, row: number, col: number) => expect(selected(page)).toHaveAttribute("data-cell", `${row},${col}`);

async function openSheet(page: Page, app: LibraryApp, text = SHEET): Promise<string> {
  const file = join(app.fixture.projectDir, "data", "table.csv");
  writeFileSync(file, text);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/table.csv");
  await cell(page, 0, 0).waitFor();
  return file;
}

test("edit a cell, insert a row and a column, delete a row: Save writes only those bytes, 007 and the quotes stay", async ({ page, app }) => {
  const file = await openSheet(page, app, TEXT);
  await typeIn(page, cell(page, 2, 0), "30");
  await expect(dot(page)).toBeVisible();
  expect(readFileSync(file, "utf8")).toBe(TEXT);

  await menu(page, cell(page, 0, 1), "Insert", "Row below");
  await expect(rows(page)).toHaveCount(4);
  await menu(page, cell(page, 0, 1), "Insert", "Column to the right");
  await expect(heads(page)).toHaveCount(4);
  await menu(page, cell(page, 1, 0), "Delete", "Row");
  await expect(rows(page)).toHaveCount(3);

  await save(page);
  expect(readFileSync(file, "utf8")).toBe('id,name,new_column,note\r\n007,"Doe, Jane",,ok\r\n2,Roe,,"say ""hi"""\r\n30,Poe,,fine\r\n');
});

test("Text edits the same buffer: a change there shows in the table, and Esc cancels a cell edit", async ({ page, app }) => {
  await openSheet(page, app, TEXT);
  await cell(page, 0, 0).dblclick();
  await page.keyboard.type("99");
  await page.keyboard.press("Escape");
  await expect(cell(page, 0, 0)).toHaveText("007");
  await expect(dot(page)).toHaveCount(0);

  await mode(page, "Text").click();
  const editor = page.getByRole("textbox", { name: "table.csv as text" });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("7");
  await mode(page, "Table").click();
  await expect(cell(page, 0, 0)).toHaveText("7007");
  await expect(dot(page)).toBeVisible();
});

test("the keys of a grid: arrows, Home and End, with Ctrl to the edges, pages, F2, Enter, Tab while writing", async ({ page, app }) => {
  const long = `id,name,score\n${Array.from({ length: 200 }, (_, n) => `${n + 1},row ${n + 1},${n % 7}`).join("\n")}\n`;
  await openSheet(page, app, long);
  await cell(page, 0, 0).click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await at(page, 1, 1);
  await page.keyboard.press("End");
  await at(page, 1, 2);
  await page.keyboard.press("Home");
  await at(page, 1, 0);
  await page.keyboard.press("Control+End");
  await at(page, 199, 2);
  await expect(cell(page, 199, 2)).toBeInViewport();
  await page.keyboard.press("Control+Home");
  await at(page, 0, 0);
  await page.keyboard.press("PageDown");
  const row = Number((await selected(page).getAttribute("data-cell"))?.split(",")[0]);
  expect(row).toBeGreaterThan(10);
  await page.keyboard.press("PageUp");
  await at(page, 0, 0);
  await page.keyboard.press("Control+ArrowDown");
  await at(page, 199, 0);
  await page.keyboard.press("Control+ArrowUp");
  await at(page, 0, 0);

  // F2 opens the cell with its text; Tab keeps it and goes to the next cell; Enter keeps it and goes down.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("F2");
  await expect(page.getByRole("textbox", { name: "name, row 1" })).toHaveValue("row 1");
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await page.keyboard.press("Tab");
  await at(page, 0, 2);
  await expect(cell(page, 0, 1)).toHaveText("row 1!");
  await page.keyboard.type("42");
  await page.keyboard.press("Enter");
  await at(page, 1, 2);
  await expect(cell(page, 0, 2)).toHaveText("42");

  // Up from the first row is the name of the column, with its menu and its F2.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(head(page, "score")).toBeFocused();
  await page.keyboard.press("Shift+F10");
  await expect(page.locator(".fx-menu")).toHaveAccessibleName("Column score");
  await page.keyboard.press("Escape");
  await expect(head(page, "score")).toBeFocused();
});

test("a range is selected with the keys, copied as TSV, pasted, filled, cleared; undo and redo agree with the dirty mark", async ({ page, app }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const file = await openSheet(page, app);
  const clip = () => page.evaluate(() => navigator.clipboard.readText());

  await cell(page, 0, 0).click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(foot(page)).toContainText("4 cells selected");
  await page.keyboard.press("Control+c");
  await expect.poll(clip).toBe("1\tann\n2\tbob");

  await cell(page, 3, 1).click();
  await page.keyboard.press("Control+v");
  await expect(cell(page, 3, 1)).toHaveText("1");
  await expect(cell(page, 3, 2)).toHaveText("ann");
  await expect(cell(page, 4, 1)).toHaveText("2");
  await expect(dot(page)).toBeVisible();

  // What a spreadsheet put on the clipboard: CRLF, a quoted cell with a tab and a line break.
  await page.evaluate(() => navigator.clipboard.writeText('x\t"y\tz"\r\n"a\nb"\tw\r\n'));
  await cell(page, 0, 1).click();
  await page.keyboard.press("Control+v");
  await expect(cell(page, 0, 1)).toHaveText("x");
  await expect(cell(page, 0, 2)).toHaveText("y\tz");
  await expect(cell(page, 1, 1)).toHaveText("a b");

  // Delete clears the range, and an empty cell says NA; Ctrl+D fills down.
  await cell(page, 2, 2).click();
  await page.keyboard.press("Delete");
  await expect(cell(page, 2, 2)).toHaveText("NA");
  await cell(page, 2, 0).click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+d");
  await expect(cell(page, 3, 0)).toHaveText("3");
  await expect(cell(page, 4, 0)).toHaveText("3");

  // Undo walks back to the saved text (and the mark goes), redo forward (and it comes back).
  for (let n = 0; n < 4; n++) await page.keyboard.press("Control+z");
  await expect(dot(page)).toHaveCount(0);
  await expect(cell(page, 3, 1)).toHaveText("dee");
  for (let n = 0; n < 4; n++) await page.keyboard.press("Control+y");
  await expect(dot(page)).toBeVisible();
  await expect(cell(page, 3, 0)).toHaveText("3");

  await save(page);
  expect(readFileSync(file, "utf8")).toBe('id,name,score\n1,x,y\tz\n2,"a\nb",w\n3,cy,\n3,1,ann\n3,2,bob\n');
});

test("order is a view: the file keeps its own, an edit changes the right row, and a second column breaks the ties", async ({ page, app }) => {
  const file = await openSheet(page, app);
  await menu(page, head(page, "score"), "Order", "Largest first");
  await expect(cell(page, 0, 1)).toHaveText("eli");
  await expect(head(page, "score")).toHaveAttribute("aria-sort", "descending");
  await expect(foot(page)).toContainText("ordered by score, largest first");
  expect(readFileSync(file, "utf8")).toBe(SHEET);

  await typeIn(page, cell(page, 0, 1), "ELI");
  await menu(page, rowNumber(page, 1), "Delete row");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name,score\n1,ann,10\n2,bob,20\n3,cy,30\n5,ELI,50\n");

  await menu(page, head(page, "name"), "Order", "Then by this, smallest first");
  await expect(foot(page)).toContainText("then by name");
  await menu(page, corner(page), "View", "Clear filters and order");
  await expect(cell(page, 0, 1)).toHaveText("ann");
  await expect(foot(page)).toHaveText(/^4 rows/);
});

test("a filter hides rows and says how many; it takes values or a comparison, and the file does not change", async ({ page, app }) => {
  const file = await openSheet(page, app);
  await menu(page, head(page, "name"), "Filter…");
  const box = page.getByRole("dialog", { name: "Filter name" });
  await box.getByRole("checkbox", { name: /^bob/ }).uncheck();
  await box.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(foot(page)).toContainText("4 rows of 5");
  await expect(foot(page)).toContainText("1 row hidden by the filter");

  await menu(page, head(page, "score"), "Filter…");
  const score = page.getByRole("dialog", { name: "Filter score" });
  await score.getByRole("combobox", { name: "Show rows where score" }).selectOption({ label: "is between" });
  await score.getByRole("textbox", { name: "From" }).fill("25");
  await score.getByRole("textbox", { name: "To" }).fill("45");
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(2);
  await expect(cell(page, 0, 1)).toHaveText("cy");

  // An edit lands in its row, which leaves with it when it is no longer one of the values; the filter of one column goes on its own.
  await typeIn(page, cell(page, 1, 1), "DEE");
  await menu(page, head(page, "score"), "Filter…");
  await score.getByRole("button", { name: "Clear" }).click();
  await expect(rows(page)).toHaveCount(3);
  await save(page);
  expect(readFileSync(file, "utf8")).toBe(SHEET.replace("dee", "DEE"));
});

test("rows and columns: insert, duplicate, delete several; rename a column; move, hide, separator", async ({ page, app }) => {
  const file = await openSheet(page, app);
  await menu(page, rowNumber(page, 1), "Insert", "Row above");
  await menu(page, rowNumber(page, 2), "Duplicate row");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name,score\n1,ann,10\n,,\n2,bob,20\n2,bob,20\n3,cy,30\n4,dee,40\n5,eli,50\n");

  await rowNumber(page, 1).click();
  await rowNumber(page, 2).click({ modifiers: ["Shift"] });
  await menu(page, rowNumber(page, 2), "Delete row");
  await expect(rows(page)).toHaveCount(5);

  await head(page, "name").dblclick();
  await expect(page.getByRole("textbox", { name: "Name of the column" })).toBeFocused();
  await page.keyboard.type("who");
  await page.keyboard.press("Enter");
  await expect(head(page, "who")).toBeVisible();

  await menu(page, head(page, "score"), "Move or copy", "Duplicate");
  await expect(heads(page)).toHaveCount(4);
  await heads(page).nth(3).click({ button: "right" });
  await choose(page, "Hide column");
  await expect(heads(page)).toHaveCount(3);
  await expect(foot(page)).toContainText("1 column hidden");
  await menu(page, corner(page), "View", "Show hidden columns");
  await expect(heads(page)).toHaveCount(4);
  await menu(page, heads(page).nth(3), "Delete column");
  await expect(heads(page)).toHaveCount(3);
  await menu(page, head(page, "score"), "Move or copy", "Move to the left");
  await expect(heads(page).nth(1)).toContainText("score");

  await menu(page, corner(page), "Separator", "Semicolon");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id;score;who\n1;10;ann\n2;20;bob\n3;30;cy\n4;40;dee\n5;50;eli\n");
});

test("Clean up removes repeated rows and spaces, and says how many", async ({ page, app }) => {
  const file = await openSheet(page, app, "id,name\n1, ann \n2,bob\n2,bob\n");
  await menu(page, corner(page), "Clean up", "Remove repeated rows");
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("1 repeated row removed");
  await page.getByRole("button", { name: "More for this table" }).click();
  await choose(page, "Clean up", "Remove spaces around values");
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name\n1,ann\n2,bob\n");
});

test("find and replace: count, case, whole cell, regular expression, replace one and all, Esc closes", async ({ page, app }) => {
  const file = await openSheet(page, app, "id,name,score\n1,Ann,10\n2,ann,20\n3,Bob,10\n4,anna,30\n");
  await cell(page, 0, 0).click();
  await page.keyboard.press("Control+f");
  const find = page.getByRole("textbox", { name: "Find in cells" });
  const bar = page.getByRole("search", { name: "Find and replace in the table" });
  await expect(find).toBeFocused();
  await find.fill("ann");
  await expect(bar).toContainText("1 of 3");
  await page.keyboard.press("Enter");
  await expect(bar).toContainText("2 of 3");
  const how = async (option: string) => {
    await bar.getByRole("button", { name: "Options" }).click();
    await choose(page, option);
  };
  await how("Same capitals");
  await expect(bar).toContainText("of 2");
  await how("Same capitals");
  await how("Regular expression");
  await find.fill("^a(n+)a?$");
  await expect(bar).toContainText("of 3");
  await page.getByRole("textbox", { name: "Replace with" }).fill("x$1");
  await bar.getByRole("button", { name: "Replace", exact: true }).click();
  await bar.getByRole("button", { name: "Replace all" }).click();
  await expect(cell(page, 3, 1)).toHaveText("xnn");
  await find.focus();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await save(page);
  expect(readFileSync(file, "utf8")).toBe("id,name,score\n1,xnn,10\n2,xnn,20\n3,Bob,10\n4,xnn,30\n");
});

test("50 000 rows: only the rows in view are drawn, the last row is reached, edited and saved", async ({ page, app }) => {
  const lines = ["id,name,score"];
  for (let n = 1; n <= 50_000; n++) lines.push(`${n},row ${n},${(n * 7) % 1000}`);
  const file = await openSheet(page, app, `${lines.join("\n")}\n`);
  expect(await rows(page).count()).toBeLessThan(200);
  await expect(page.getByRole("grid", { name: "table.csv" })).toHaveAttribute("aria-rowcount", "50001");

  const started = Date.now();
  await cell(page, 0, 2).click();
  await page.keyboard.press("Control+ArrowDown");
  await cell(page, 49_999, 2).waitFor();
  expect(Date.now() - started).toBeLessThan(5_000);
  expect(await rows(page).count()).toBeLessThan(200);
  await typeIn(page, cell(page, 49_999, 2), "1");
  await save(page);
  expect(readFileSync(file, "utf8").endsWith("50000,row 50000,1\n")).toBe(true);
});

test("a table above the edit limit has every row: ordered, filtered, searched and copied, not changed", async ({ page, app }) => {
  const lines = ["id,name,score"];
  for (let n = 1; n <= 80_000; n++) lines.push(`${n},a fairly long name for the row number ${n},${n % 100}`);
  const file = await openSheet(page, app, `${lines.join("\n")}\n`);
  const text = readFileSync(file, "utf8");
  await expect(page.getByRole("status").filter({ hasText: "Read only." })).toContainText("All rows are here; you can order, filter, search and copy.");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await cell(page, 0, 0).click();
  await page.keyboard.press("Control+End");
  await expect(cell(page, 79_999, 1)).toHaveText("a fairly long name for the row number 80000");

  await menu(page, head(page, "score"), "Order", "Largest first");
  await expect(foot(page)).toContainText("ordered by score, largest first");
  await page.keyboard.press("Control+Home");
  await expect(cell(page, 0, 2)).toHaveText("99");

  await cell(page, 6, 0).click({ button: "right" });
  const cut = page.locator(".fx-menu .menu-item").filter({ hasText: "Cut" });
  await expect(cut).toHaveAttribute("aria-disabled", "true");
  await expect(cut).toHaveAttribute("title", "This table is read only.");
  await page.keyboard.press("Escape");
  await page.keyboard.type("q");
  await expect(dot(page)).toHaveCount(0);
  expect(readFileSync(file, "utf8")).toBe(text);
});

test("a table opens in a new notebook that reads it; the answer to leave Files is remembered, and forgotten in Settings", async ({ page, app }) => {
  await openSheet(page, app);
  const openIn = async (what: string) => {
    await fileTab(page, "table.csv").click({ button: "right" });
    await choose(page, "Open in", what);
  };
  const ask = page.getByRole("alertdialog", { name: "Open in Analysis?" });
  await openIn("A notebook");
  await ask.getByRole("checkbox", { name: "Remember my choice" }).check();
  await ask.getByRole("button", { name: "Open in Analysis" }).click();
  await expect(page).toHaveURL(/#\/notebook/);
  await expect(page.getByRole("main")).toContainText('pd.read_csv("data/table.csv")');

  // Asked no more.
  await openApp(page, app, "#/files");
  await openFiles(page, "data/table.csv");
  await openIn("A new script");
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText('read_csv("data/table.csv")');

  await openApp(page, app, "#/settings/permissions");
  await page.getByRole("button", { name: /^Forget: .*Analysis/ }).click();
  await expect(page.getByRole("button", { name: /^Forget: .*Analysis/ })).toHaveCount(0);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/table.csv");
  await openIn("A notebook");
  await expect(ask).toBeVisible();
});

test("the table runs with no inline script or handler refused by the page's policy", async ({ page, app }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __violations: string[] };
    w.__violations = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__violations.push(`${e.violatedDirective} ${e.sourceFile}:${e.lineNumber}`), true);
  });
  await openSheet(page, app);
  await menu(page, cell(page, 0, 0), "Edit cell");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations)).toEqual([]);
});

const COUPONS = "coupon,batch,stress,cycles\na,B1,60,100\nb,B1,50,300\nc,B2,40,NA\nd,B2,30,about 5\ne,B2,20,700\nf,B3,10,900\n";

const stressAgainstCycles = async (page: Page) => {
  await axis(page, "X", "cycles");
  await axis(page, "Y", "stress");
};

test("a chart of the rows the table shows: it counts what it leaves out, follows the filter and keeps its columns", async ({ page, app }) => {
  const file = await openSheet(page, app, COUPONS);
  await chartMode(page);
  const chart = page.locator("figure.ch");
  const caption = chart.locator("figcaption");
  // The first columns that vary and fit, in their order: the first goes across, as in any spreadsheet.
  const pick = (name: string) => page.getByRole("region", { name: "Columns of the chart" }).getByRole("combobox", { name, exact: true });
  await expect(pick("X").locator("option:checked")).toHaveText("stress");
  await expect(pick("Y").locator("option:checked")).toHaveText("cycles");
  await stressAgainstCycles(page);
  await expect(pick("Colour").locator("option:checked")).toHaveText("batch");
  await expect(caption).toHaveText("stress against cycles. n = 4. 2 of 6 rows are not drawn: a value is missing in 1, and is not a number in 1.");
  await expect(chart.locator("path.m")).toHaveCount(4);
  await expect(chart.locator(".ch-key")).toHaveText("B1B2B3");
  // A column of words cannot be an axis of numbers.
  await expect(pick("X").getByRole("option", { name: "batch" })).toHaveCount(0);

  await chart.locator("path.m").first().hover();
  await expect(chart.locator(".ch-tip")).toHaveText("a\ncycles: 100\nstress: 60\nbatch: B1");

  await axis(page, "Kind", "Bars");
  await axis(page, "Y", "stress");
  await expect(caption).toHaveText("Mean stress for each batch. n = 6. All 6 rows are drawn.");
  await expect(chart.locator("path.m").first()).toHaveAttribute("data-tip", "B1\nmean 55, n = 2");

  await mode(page, "Table").click();
  await menu(page, cell(page, 0, 0), "Insert", "Column to the left");
  await menu(page, head(page, "batch"), "Filter…");
  const box = page.getByRole("dialog", { name: "Filter batch" });
  await box.getByRole("checkbox", { name: /^B2/ }).uncheck();
  await box.getByRole("button", { name: "Filter", exact: true }).click();
  await chartMode(page);
  // The columns moved, and the chart still has its own.
  await expect(pick("X").locator("option:checked")).toHaveText("batch");
  await expect(caption).toHaveText("Mean stress for each batch. n = 3. All 3 rows are drawn. The filter hides 3 more.");

  await axis(page, "Kind", "Surface");
  await expect(chart.getByRole("heading")).toHaveText("Choose a column for Z");
  await axis(page, "Z", "stress");
  await page.getByRole("button", { name: "Show the rows as points in 3D" }).click();
  await expect(pick("Kind").locator("option:checked")).toHaveText("Points");
  await expect(pick("Z").locator("option:checked")).not.toHaveText("None");
  // The chart is a way to look: nothing of it is in the file.
  expect(readFileSync(file, "utf8")).toBe(COUPONS);
});

test("a chart leaves as a picture with its colours named and what it says, and its numbers as a table and as a CSV", async ({ page, app }) => {
  await openSheet(page, app, COUPONS);
  await chartMode(page);
  await stressAgainstCycles(page);
  await expect(page.locator("figure.ch path.m")).toHaveCount(4);
  const saved = async (as: string) => {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "More for this table" }).click();
    await page.getByRole("menuitem", { name: "Export" }).hover();
    await page.getByRole("menuitem", { name: as, exact: true }).click();
    const file = await download;
    return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
  };
  const said = "stress against cycles. n = 4. 2 of 6 rows are not drawn: a value is missing in 1, and is not a number in 1.";
  const svg = await saved("SVG");
  expect(svg.name).toBe("stress-against-cycles.svg");
  const drawn = await page.evaluate((text) => {
    const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    return { texts: [...root.querySelectorAll("text")].map((one) => one.textContent), marks: root.querySelectorAll("path").length, error: root.querySelector("parsererror") !== null };
  }, svg.bytes.toString("utf8"));
  expect(drawn.error).toBe(false);
  for (const name of ["B1", "B2", "B3", "cycles", "stress"]) expect(drawn.texts).toContain(name);
  expect(drawn.texts.join(" ")).toContain(said);
  expect(svg.bytes.toString("utf8"), "the colours are ones that any program reads").not.toMatch(/var\(|color-mix|color\(srgb/);
  expect((await saved("PNG")).bytes.subarray(1, 4).toString("latin1")).toBe("PNG");

  const csv = (await saved("Data as CSV")).bytes.toString("utf8").trim().split("\n");
  expect(csv[0]).toBe(`# ${said}`);
  expect(csv[1]).toBe('"cycles","stress","batch"');
  expect(csv).toHaveLength(6);

  await axis(page, "Kind", "Bars");
  await axis(page, "Y", "stress");
  await page.getByRole("button", { name: "More for this table" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Show the numbers" }).click();
  await page.keyboard.press("Escape");
  const numbers = page.locator("#chart-numbers table");
  await expect(numbers.locator("thead th")).toHaveText(["batch", "stress, mean", "rows"]);
  await expect(numbers.locator("tbody tr").first()).toHaveText("B1552");
});

test("one row for each pair of X and Y is drawn as a surface", async ({ page, app }) => {
  const lines = ["x,y,z"];
  for (let x = 0; x < 4; x++) for (let y = 0; y < 5; y++) lines.push(`${x},${y},${x * y}`);
  await openSheet(page, app, `${lines.join("\n")}\n`);
  await chartMode(page);
  await axis(page, "Kind", "Surface");
  await expect(page.locator("figure.ch path.m")).toHaveCount(12);
  await expect(page.locator("figure.ch figcaption")).toHaveText("z against x and y. n = 20. All 20 rows are drawn.");
});

test("the columns are described beside the table: its bytes stay, and a column renamed here keeps what was said of it", async ({ page, app }) => {
  const file = await openSheet(page, app);
  const columns = page.locator("#fx-columns");
  await page.getByRole("tab", { name: "Details" }).click();
  await expect(columns).toContainText("not described");
  await columns.locator("summary").click();
  await columns.getByRole("button", { name: "Describe the columns…" }).click();
  const dialog = page.getByRole("dialog", { name: "What the columns are" });
  await dialog.getByLabel("What score is").fill("Points of the test");
  await dialog.getByLabel("Unit of score").fill("points");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(columns).toContainText("1 of 3 described");
  await expect(columns.locator("dt")).toHaveText("scorepoints");
  expect(readFileSync(file, "utf8")).toBe(SHEET);

  await head(page, "score").dblclick();
  await page.getByRole("textbox", { name: "Name of the column" }).fill("result");
  await page.keyboard.press("Enter");
  await expect(columns.locator("dt")).toHaveText("resultpoints");
  await expect(columns.locator("dd")).toHaveText("Points of the test");
});
