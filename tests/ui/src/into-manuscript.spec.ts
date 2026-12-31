import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { serializeTable } from "../../../packages/formats/dist/index.js";
import { keepFigure, png } from "../../../packages/workbench-server/dist/kq-test-support.js";
import { openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { pdfOf, place, select, tool } from "./reader-app.ts";

/** "Put in the manuscript…" from each place that has something for it, up to what is written in the paper and saved. */
const MAIN = "manuscript/main.tex";
const paper = (app: LibraryApp) => readFileSync(join(app.fixture.projectDir, MAIN), "utf8");
const put = (app: LibraryApp, path: string, bytes: string | Buffer) => {
  mkdirSync(dirname(join(app.fixture.projectDir, path)), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, path), bytes);
};
const row = (page: Page) => page.getByRole("menuitem", { name: "Put in the manuscript…" });
const window = (page: Page, name: string) => page.getByRole("dialog", { name });
async function insert(page: Page, app: LibraryApp, name: string, text: string) {
  await window(page, name).getByRole("button", { name: "Insert", exact: true }).click();
  await expect(window(page, name)).toBeHidden();
  await page.keyboard.press("Control+s");
  await expect.poll(() => paper(app)).toContain(text);
  const at = paper(app).indexOf(text);
  // The caret was at the start of the file: it goes at the end of the text, on lines of its own.
  expect(paper(app).indexOf("\\begin{document}")).toBeLessThan(at);
  expect(at).toBeLessThan(paper(app).indexOf("\\bibliography"));
}

test("a table and a picture of the project go in from their menus, as they are saved now", async ({ page, app }) => {
  put(app, "data/life-by-batch.csv", "batch,life\nB1,10\nB2,12\n");
  put(app, "figures/curve.png", png(40, 90));
  await openApp(page, app, "#/files");
  await openFiles(page, "data/life-by-batch.csv");
  await page.getByRole("button", { name: "More for this table" }).click();
  await row(page).click();
  const tables = window(page, "Insert a table");
  await expect(tables.getByRole("option", { selected: true })).toContainText("Life by batchlife-by-batch.csv. 2 rows, 2 columns");
  await insert(page, app, "Insert a table", "\\kqtable{R-");
  await openFiles(page, "figures/curve.png");
  await page.getByRole("button", { name: "More for this file" }).click();
  await row(page).click();
  await expect(window(page, "Insert a figure").getByRole("option", { selected: true })).toContainText("Curvecurve.png");
  await window(page, "Insert a figure").getByRole("button", { name: "Insert", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect.poll(() => paper(app)).toContain("\\kqfigure[width=.9\\linewidth]{R-");
});

test("a table read from a paper says whose numbers they are, and one too long says why it stays out", async ({ page, app }) => {
  put(app, "data/tables/t2.csv", "batch,life\nB1,10\n");
  put(app, "data/tables/t2.table.json", serializeTable({ version: 1, source: { name: "Table 2", work: "Wang and Li 2022" }, headRows: 1, printed: [["batch", "life"], ["B1", "10"]], changed: [] }));
  put(app, "data/long.csv", `n\n${"1\n".repeat(41)}`);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/long.csv");
  await page.getByRole("button", { name: "More for this table" }).click();
  await row(page).click();
  await expect(page.getByRole("alert")).toContainText("41 rows, and 40 is the most a page takes");
  await openFiles(page, "data/tables/t2.csv");
  await page.getByRole("button", { name: "More for this table" }).click();
  await row(page).click();
  await expect(window(page, "Insert a table").getByRole("option", { selected: true })).toContainText("Table 2, Wang and Li 2022");
  await insert(page, app, "Insert a table", "read from Table 2 of Wang and Li 2022");
});

test("a passage of a source goes in between quotation marks with its citation, or as the citation alone", async ({ page, app }) => {
  const { rows } = (await app.call("library.sources", { filter: "", limit: 1 })) as { rows: { libraryId: string; sourceId: string; qualifiedRef: string }[] };
  const source = rows[0]!;
  place(app, "papers/life.pdf", pdfOf([["Life falls by 12 % once the load ratio drifts."]]));
  await app.call("library.attachFile", { libraryId: source.libraryId, sourceId: source.sourceId, path: join(app.fixture.projectDir, "papers/life.pdf") });
  await openApp(page, app, `#/reader?ref=${encodeURIComponent(source.qualifiedRef)}`);
  await page.locator(".rd-text > span").first().waitFor();
  const quote = async () => {
    await tool(page, "Select").click();
    await select(page, "Life falls", "ratio drifts");
    await page.getByRole("button", { name: "More for the selected text" }).click();
    await row(page).click();
  };
  await quote();
  const passages = window(page, "Insert a passage from a source");
  await expect(passages.getByRole("option", { selected: true })).toContainText("Life falls by 12 % once the load ratio drifts");
  const words = passages.getByRole("checkbox", { name: "With its words, between quotation marks" });
  await expect(words).toBeChecked();
  await insert(page, app, "Insert a passage from a source", "``Life falls by 12 \\% once the load ratio drifts''~\\kqcite{R-");
  // It was marked in the PDF, so it is found again, and its mark offers the same.
  await openApp(page, app, "#/notes");
  await page.getByRole("grid", { name: "Notes" }).getByRole("row", { name: /Life falls/ }).click({ button: "right" });
  await row(page).click();
  await words.uncheck();
  await passages.getByRole("button", { name: "Insert", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect.poll(() => paper(app)).toMatch(/^\\kqcite\{R-/m);
});

test("a note goes in with its words, and without a manuscript the reason is said", async ({ page, app }) => {
  await app.call("notes.create", { title: "Where cracks start", text: "Most start at the interface." });
  await openApp(page, app, "#/notes");
  const note = page.getByRole("grid", { name: "Notes" }).getByRole("row", { name: /Where cracks start/ });
  await note.click({ button: "right" });
  await row(page).click();
  const notes = window(page, "Insert a note");
  await expect(notes.getByRole("option", { selected: true })).toContainText("Where cracks start");
  await expect(notes.getByRole("region", { name: "Preview" })).toContainText("Most start at the interface.");
  await insert(page, app, "Insert a note", "\\kqnote{R-");
  rmSync(join(app.fixture.projectDir, "manuscript"), { recursive: true });
  await openApp(page, app, "#/notes");
  await note.click({ button: "right" });
  await row(page).click();
  const refused = page.getByRole("alertdialog", { name: "The note was not put in the manuscript" });
  await expect(refused).toContainText("This project has no manuscript yet.");
  await refused.getByRole("button", { name: "Close" }).last().click();
  await expect(refused).toBeHidden();
});

test("the figures and tables of the paper are in one place: one is gone to, and one that is kept goes in from there", async ({ page, app }) => {
  const h = { fixture: app.fixture } as unknown as Parameters<typeof keepFigure>[0];
  keepFigure(h, { id: "R-11111111", title: "Lives by batch" });
  put(app, MAIN, `${"% \n".repeat(60)}\\documentclass{article}\n\\begin{document}\nText.\n\n\\begin{figure}\n  \\includegraphics{drawn}\n  \\caption{Drawn by \\emph{hand}}\n\\end{figure}\n\\end{document}\n`);
  await openApp(page, app, "#/files");
  await openFiles(page, MAIN);
  const list = page.getByRole("region", { name: "Figures and tables" });
  const drawn = list.getByRole("list", { name: "Figures and tables" });
  const left = list.getByRole("list", { name: "Kept and not in the text" });
  await expect(drawn.getByRole("button")).toHaveText(["Figure 1\u2002Drawn by hand"]);
  await drawn.getByRole("button").click();
  await expect(page.getByText("Ln 65, Col 1")).toBeVisible();
  await left.getByRole("button", { name: "Lives by batch" }).click();
  await expect(window(page, "Insert a figure").getByRole("option", { selected: true })).toContainText("Lives by batch");
  await window(page, "Insert a figure").getByRole("button", { name: "Insert", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect.poll(() => paper(app)).toContain("{R-11111111}");
  await expect(drawn.getByRole("button")).toHaveCount(2);
  await expect(left).toBeHidden();
});

test("a figure that nobody named goes in with its caption selected, to be written over", async ({ page, app }) => {
  const h = { fixture: app.fixture } as unknown as Parameters<typeof keepFigure>[0];
  keepFigure(h, { id: "R-11111111", title: "life-cell-2-output-1" });
  await openApp(page, app, "#/files");
  await openFiles(page, MAIN);
  await page.getByRole("list", { name: "Kept and not in the text" }).getByRole("button", { name: "life-cell-2-output-1" }).click();
  await window(page, "Insert a figure").getByRole("button", { name: "Insert", exact: true }).click();
  await expect(window(page, "Insert a figure")).toBeHidden();
  await page.keyboard.type("Life of each coupon.");
  await page.keyboard.press("Control+s");
  await expect.poll(() => paper(app)).toContain("\\caption{Life of each coupon.}\\label{fig:R-11111111}");
});
