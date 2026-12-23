import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { button, choose, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { binOf, fakeLatexmk } from "./manuscript-build-fake.ts";
import { buildState, caret, dock, openState, seedReferencesParity, source, typed, words } from "./manuscript-parity.ts";

/**
 * Putting what the project keeps into the text (files-manuscript.html #insert-citation and the others, #complete, #first-use,
 * #line-missing; ADR-0068 decisions 3, 8 and 9): the window of Insert, the lists that open after a macro, and the line that
 * defines the macros. The project has a kept PNG and SVG figure, one changed and one gone, a kept table and a too long one,
 * accepted values and one changed by hand, and passages.
 */
const FILE = "manuscript/main.tex";
const disk = (app: LibraryApp) => readFileSync(join(app.fixture.projectDir, FILE), "utf8");

async function open(page: Page, app: LibraryApp) {
  await seedReferencesParity(app);
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Fatigue life of bonded joints");
  await source(page).focus();
  await page.keyboard.press("Control+End");
}
/**
 * A line of its own to type in, drawn before anything goes on it: Monaco closes a brace by itself only on a line whose colours are
 * worked out, which is at the next frame. A person never types within it; Playwright does.
 */
async function newLine(page: Page) {
  await page.keyboard.press("Enter");
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
/** Opens the window of Insert at the caret, by the menu of the text. */
async function insert(page: Page, row: string) {
  await source(page).focus();
  await page.keyboard.press("Shift+F10");
  await choose(page, "Insert", row);
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  return dialog;
}

test("the figures: the ones that can go in first, the others with the reason, and the text that will be written", async ({ page, app }) => {
  await open(page, app);
  const dialog = await insert(page, "Figure…");
  await expect(dialog.getByRole("heading", { name: "Insert a figure" })).toBeVisible();
  const rows = dialog.getByRole("option");
  await expect(rows).toHaveCount(4);
  const by = (title: string) => rows.filter({ hasText: title });
  await expect(by("S–N curve")).toContainText("An SVG file: the build makes an image of it at 300 ppi");
  await expect(by("Residuals against fitted life")).toHaveAttribute("aria-disabled", "true");
  await expect(by("Residuals against fitted life")).toContainText("It changed since it was kept. Keep it again in the notebook");
  await expect(by("Coupon thickness")).toHaveAttribute("aria-disabled", "true");
  await expect(by("Coupon thickness")).toContainText("Its file is missing");
  await dialog.getByText("What goes into the text").click();
  await expect(dialog.locator("pre")).toContainText("\\kqfigure[width=.9\\linewidth]{R-1d77f0a4}");
  const search = dialog.getByRole("combobox");
  await search.press("ArrowDown");
  await expect(dialog.locator("pre")).toContainText("{R-3f9a1c72}");
  // The arrows pass over what cannot go in.
  await search.press("ArrowDown");
  await expect(dialog.locator("pre")).toContainText("{R-3f9a1c72}");
  await search.fill("S–N");
  await expect(rows).toHaveCount(1);
  await expect(dialog.locator("pre")).toContainText("{R-1d77f0a4}");
  await search.fill("nothing like this");
  await expect(dialog.getByText("Nothing found.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Insert" })).toBeDisabled();
});

test("a figure goes in at the cursor and the line that defines it into the preamble, as one undo; the notice says so", async ({ page, app }) => {
  await open(page, app);
  const dialog = await insert(page, "Figure…");
  await dialog.getByRole("option").filter({ hasText: "S–N curve" }).waitFor();
  await dialog.getByRole("combobox").press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(source(page)).toBeFocused();
  await expect.poll(() => typed(page)).toContain("\\caption{\\kqcaption{R-1d77f0a4}}\\label{fig:R-1d77f0a4}");
  const text = await typed(page);
  const at = text.indexOf("\\input{kq-generated/references}");
  expect(at).toBeGreaterThan(text.indexOf("\\documentclass{article}"));
  expect(at).toBeLessThan(text.indexOf("\\begin{document}"));
  const notice = page.getByRole("status").filter({ hasText: "was added to the preamble" });
  await expect(notice).toHaveText(/^Line 2 was added to the preamble\. Figures, tables and values need it\./);
  await page.keyboard.press("Control+z");
  await expect.poll(() => typed(page)).not.toContain("\\kqfigure");
  expect(await typed(page)).not.toContain("kq-generated/references");
});

test("the line is added once, and the file that is saved has it with the value and the table", async ({ page, app }) => {
  await open(page, app);
  let dialog = await insert(page, "Value…");
  await expect(dialog.getByRole("option")).toHaveCount(4);
  await expect(dialog.getByRole("option", { name: /C-004\/mean/ })).toContainText("231\u202f400");
  await expect(dialog.getByRole("option", { name: /C-007\/interface_count/ })).toHaveAttribute("aria-disabled", "true");
  await dialog.getByRole("option", { name: /C-004\/mean/ }).click();
  await dialog.getByRole("button", { name: "Insert" }).click();
  await expect.poll(() => typed(page)).toContain("\\kqvalue{C-004/mean}");
  // After a value the menu is the one of the value: the table goes on a line of its own.
  await page.keyboard.press("Enter");
  dialog = await insert(page, "Table…");
  await expect(dialog.getByRole("option", { name: /Residuals of the S–N fit/ })).toContainText("46 rows, and 40 is the most a page takes. It is not cut, so it cannot go in");
  await expect(dialog.getByRole("option", { name: /Basquin/ })).toContainText("3 rows, 4 columns");
  await dialog.getByRole("combobox").press("Enter");
  await page.keyboard.press("Control+s");
  await expect.poll(() => disk(app)).toContain("\\kqtable{R-6a2fd1b8}");
  expect(disk(app)).toContain("\\caption{\\kqcaption{R-6a2fd1b8}}\\label{tab:R-6a2fd1b8}");
  expect(disk(app).match(/kq-generated\/references/g)).toHaveLength(1);
});

test("a citation, a passage and a label go in from the same window; Ctrl+Alt+C opens the citations", async ({ page, app }) => {
  await openState(page, app, "review");
  await caret(page, 25);
  await page.keyboard.press("Control+Alt+c");
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Insert a citation" })).toBeVisible();
  await dialog.getByRole("combobox").fill("block loading");
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect.poll(() => typed(page)).toContain("\\cite{haverkamp2018}");
  dialog = await insert(page, "Reference to a label…");
  // The labels of the other files of the manuscript are there too, with their file.
  await expect(dialog.getByRole("option", { name: /tab:fit/ })).toContainText("Table, results.tex line 4");
  await dialog.getByRole("combobox").fill("miner");
  await page.keyboard.press("Enter");
  await expect.poll(() => typed(page)).toContain("\\cite{haverkamp2018}\\eqref{eq:miner}");
  dialog = await insert(page, "Passage from a source…");
  await dialog.getByRole("option").first().waitFor();
  await page.keyboard.press("Enter");
  await expect.poll(() => typed(page)).toContain("\\eqref{eq:miner}\\kqcite{R-b7d2e905}");
});

test("Choose another value puts the new name in the place of the old one", async ({ page, app }) => {
  await openState(page, app, "review");
  await words(page, "C-004/mean").click({ button: "right" });
  await choose(page, "Choose another value…");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("option", { name: /C-004\/n/ }).click();
  await dialog.getByRole("button", { name: "Insert" }).click();
  await caret(page, 15, 50);
  await expect.poll(() => typed(page)).toMatch(/roseto\\kqvalue\{C-004\/n48\}cycles/);
});

const LISTS = {
  figure: "Figures you kept",
  table: "Tables you kept",
  value: "Values of your accepted claims",
  passage: "Passages you noted",
};

test("after \\kqfigure{ the kept figures are listed, the ones that cannot go in passed over; Enter writes the name", async ({ page, app }) => {
  await open(page, app);
  await newLine(page);
  await page.keyboard.type("\\kqfigure{");
  const list = page.getByRole("listbox", { name: LISTS.figure });
  await expect(list.getByRole("option")).toHaveCount(4);
  await expect(list.getByRole("option", { name: /R-1d77f0a4/ })).toHaveAttribute("aria-selected", "true");
  await expect(list.getByRole("option", { name: /R-8b04d6e1/ })).toHaveAttribute("aria-disabled", "true");
  await expect(list.getByRole("option", { name: /R-c52e7a90/ })).toContainText("Its file is missing");
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("option", { name: /R-3f9a1c72/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("option", { name: /R-1d77f0a4/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  await expect.poll(() => typed(page)).toContain("\\kqfigure{R-1d77f0a4}");
});

test("after \\kqvalue{ the list has the accepted values, narrows with what is typed, and Tab writes the one left", async ({ page, app }) => {
  await open(page, app);
  await newLine(page);
  await page.keyboard.type("\\kqvalue{C-0");
  const list = page.getByRole("listbox", { name: LISTS.value });
  await expect(list.getByRole("option")).toHaveCount(4);
  await expect(list.getByRole("option", { name: /C-004\/mean/ })).toContainText("231400");
  await expect(list.getByRole("option", { name: /C-007\/interface_count/ })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.type("04/n");
  await expect(list.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect.poll(() => typed(page)).toContain("\\kqvalue{C-004/n}");
  await expect(list).toHaveCount(0);
});

test("a list whose answer comes late is still the one of the text there is then, and one written from it does not open again", async ({ page, app }) => {
  await open(page, app);
  // Every answer of the references waits, so the list is asked for while the person goes on typing.
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON()?.method === "manuscript.references") await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await newLine(page);
  await page.keyboard.type("\\kqvalue{C-004/n");
  const list = page.getByRole("listbox", { name: LISTS.value });
  await expect(list.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Tab");
  await page.waitForTimeout(1000);
  await expect(list).toHaveCount(0);
  await expect.poll(() => typed(page)).toContain("\\kqvalue{C-004/n}");
});

test("after \\kqtable{, \\kqcaption{ and \\kqcite{ the lists are of tables, of figures and tables, and of passages", async ({ page, app }) => {
  await open(page, app);
  const options = () => page.locator(".cite-pop").getByRole("option");
  await newLine(page);
  await page.keyboard.type("\\kqtable{");
  await expect(page.getByRole("listbox", { name: LISTS.table }).getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(options()).toHaveCount(0);
  await page.keyboard.type("R-6a2fd1b8");
  await page.keyboard.press("End");
  await newLine(page);
  await page.keyboard.type("\\kqcaption{");
  await expect(options()).toHaveCount(6);
  await page.keyboard.press("Escape");
  await page.keyboard.type("R-6a2fd1b8");
  await page.keyboard.press("End");
  await newLine(page);
  await page.keyboard.type("\\kqcite{");
  await expect(page.getByRole("listbox", { name: LISTS.passage }).getByRole("option")).toHaveCount(3);
});

test("a macro in a text without the line says so, and one press adds it", async ({ page, app }) => {
  await open(page, app);
  await newLine(page);
  await page.keyboard.type("\\kqfigure{R-3f9a1c72}");
  const notice = page.getByRole("status").filter({ hasText: "The line that defines figures, tables and values is missing" });
  await notice.getByRole("button", { name: "Add the line" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByText("Line 2 was added to the preamble.")).toBeVisible();
  expect(await typed(page)).toContain("\\documentclass{article}\\input{kq-generated/references}\\title");
  await button(page, "OK").click();
  await expect(page.getByText("Line 2 was added to the preamble.")).toHaveCount(0);
});

test("a part of a manuscript has no preamble: the button is there and says where the line goes", async ({ page, app }) => {
  await open(page, app);
  mkdirSync(join(app.fixture.projectDir, "manuscript/sections"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "manuscript/sections/part.tex"), "\\section{Part}\n\\kqtable{R-6a2fd1b8}\n");
  await openFiles(page, "manuscript/sections/part.tex");
  await expect(button(page, "Add the line")).toHaveAttribute("aria-disabled", "true");
  await expect(button(page, "Add the line")).toHaveAttribute("title", "This file is a part and has no preamble. The line goes into the main file.");
});

const onMachine = (name: string): string | undefined =>
  spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim() || undefined;
const missing = onMachine("pdflatex") && onMachine("bibtex") ? undefined : "pdflatex and bibtex are not installed on this machine";

test("with the LaTeX of this computer a figure that was inserted is in the PDF, which was built by itself", { tag: "@real" }, async ({ page, app }) => {
  test.skip(missing !== undefined, missing);
  test.setTimeout(150_000);
  const bin = binOf(app);
  mkdirSync(bin, { recursive: true });
  for (const name of ["pdflatex", "bibtex"]) symlinkSync(onMachine(name) as string, join(bin, name));
  await seedReferencesParity(app);
  writeFileSync(join(app.fixture.projectDir, FILE), "\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nResults.\n\\end{document}\n");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Results.");
  await caret(page, 4, 9);
  const dialog = await insert(page, "Figure…");
  await dialog.getByRole("combobox").fill("Cycles to failure");
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 120_000 });
  expect(disk(app)).toContain("\\input{kq-generated/references}");
  await expect(page.getByRole("region", { name: "PDF preview" }).locator(".rd-text").first()).toContainText("Cycles to failure by batch, B1–B3", { timeout: 30_000 });
  await expect(dock(page)).toBeVisible();
});
