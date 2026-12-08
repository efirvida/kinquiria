import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { binOf, fakeLatexmk } from "./manuscript-build-fake.ts";
import { seedReferencesParity } from "./manuscript-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * Using references in the editor (files-manuscript-references.html, ADR-0068 decisions 3, 8, 9): the Insert menu and its four
 * pickers, what choosing writes, the line that inputs the definitions. The project has a kept PNG and SVG figure, one changed and
 * one gone, a kept table and a too long one, admitted values and a drifted one, and passages.
 */
const source = (page: Page) => page.getByRole("textbox", { name: "main.tex source" });
const shown = (page: Page) => page.locator(".monaco-editor .view-lines");
const lines = async (page: Page) =>
  (
    await page.locator(".monaco-editor .view-lines .view-line").evaluateAll((nodes) =>
      nodes
        .map((node) => ({ top: Number.parseFloat((node as HTMLElement).style.top), text: node.textContent ?? "" }))
        .sort((a, b) => a.top - b.top)
        .map((line) => line.text),
    )
  ).map((line) => line.replace(/\u00a0/g, " "));
/** The editor's text with its white space removed: wrapped lines and no-break spaces do not matter to what is asked. */
const flat = async (page: Page) => (await lines(page)).join("").replace(/\s+/g, "");
const has = (text: string) => text.replace(/\s+/g, "");
const insertButton = (page: Page) => page.getByRole("button", { name: "Insert" });

async function open(page: Page, app: LibraryApp) {
  await seedReferencesParity(app);
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(shown(page)).toContainText("Fatigue life of bonded joints");
}

async function picker(page: Page, item: string) {
  await insertButton(page).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("the Insert menu has the six items of the draft; citation and label say they are not available yet", async ({ page, app }) => {
  await open(page, app);
  await insertButton(page).click();
  const menu = page.getByRole("menu", { name: "Insert" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Citation from the library…Ctrl+Alt+C",
    "Reference to a label…",
    "Value from the ledger…",
    "Figure from an artifact…",
    "Table from a run…",
    "Passage from a source…",
  ]);
  await expect(menu.getByRole("menuitem", { name: /^Citation/ })).toHaveAttribute("aria-disabled", "true");
  await expect(menu.getByRole("menuitem", { name: /^Reference to a label/ })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("the figure picker lists the kept figures with their states, the SVG insertable, and says what it will write", async ({ page, app }) => {
  await open(page, app);
  await picker(page, "Figure from an artifact…");
  const box = page.getByRole("group", { name: "Figure from an artifact" });
  await expect(box.getByRole("status")).toHaveText("4 kept figures. 2 can be inserted.");
  const rows = box.getByRole("option");
  await expect(rows).toHaveCount(4);
  const by = (title: string) => rows.filter({ hasText: title });
  await expect(by("Cycles to failure by batch")).not.toHaveAttribute("aria-disabled", "true");
  await expect(by("Cycles to failure by batch")).toContainText("Kept");
  await expect(by("S–N curve")).not.toHaveAttribute("aria-disabled", "true");
  await expect(by("S–N curve")).toContainText("Kept, SVG");
  await expect(by("S–N curve")).toContainText("converts it to an image at 300 ppi");
  await expect(by("Residuals against fitted life")).toHaveAttribute("aria-disabled", "true");
  await expect(by("Residuals against fitted life")).toContainText("Changed since kept");
  await expect(by("Residuals against fitted life")).toContainText("In the PDF: ?? R-8b04d6e1: changed since kept");
  await expect(by("Coupon thickness")).toHaveAttribute("aria-disabled", "true");
  await expect(by("Coupon thickness")).toContainText("File missing");
  // The rows come in the order of their ids; the keyboard starts on the first that can be inserted, and the text is that row's.
  await expect(box.getByLabel("What is inserted")).toContainText("\\kqfigure[width=.9\\linewidth]{R-1d77f0a4}");
  await box.getByRole("combobox").press("ArrowDown");
  await expect(box.getByLabel("What is inserted")).toContainText("\\kqfigure[width=.9\\linewidth]{R-3f9a1c72}");
  // The filter narrows the list and the text follows the row the keyboard is on.
  await box.getByRole("combobox").fill("S–N");
  await expect(rows).toHaveCount(1);
  await expect(box.getByLabel("What is inserted")).toContainText("\\kqfigure[width=.9\\linewidth]{R-1d77f0a4}");
});

test("choosing a figure writes the block at the cursor and the definitions line in the preamble, as one undo; then the notice says so", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await picker(page, "Figure from an artifact…");
  await page.getByRole("group", { name: "Figure from an artifact" }).getByRole("combobox").press("Enter");
  await expect(page.getByRole("group", { name: "Figure from an artifact" })).toHaveCount(0);
  await expect.poll(() => flat(page)).toContain(has("\\kqfigure[width=.9\\linewidth]{R-1d77f0a4}"));
  const text = await flat(page);
  expect(text).toContain(has("\\caption{\\kqcaption{R-1d77f0a4}}\\label{fig:R-1d77f0a4}"));
  // The definitions line is in the preamble: after \documentclass, before \begin{document}; the block is at the end.
  const at = text.indexOf(has("\\input{kq-generated/references}"));
  expect(at).toBeGreaterThan(text.indexOf("\\documentclass{article}"));
  expect(at).toBeLessThan(text.indexOf("\\begin{document}"));
  expect(text.indexOf("\\begin{figure}")).toBeGreaterThan(text.indexOf("\\end{document}"));
  const notice = page.getByRole("status").filter({ hasText: "Added" });
  await expect(notice).toContainText("\\input{kq-generated/references} to the preamble, line 2. It defines the reference macros, and the build writes that file.");
  // One undo takes back the block and the preamble line together.
  await source(page).focus();
  await page.keyboard.press("Control+z");
  await expect.poll(() => flat(page)).not.toContain("\\kqfigure");
  expect(await flat(page)).not.toContain("kq-generated/references");
});

test("a second insertion does not add the line again", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await picker(page, "Value from the ledger…");
  await page.getByRole("group", { name: "Value from the ledger" }).getByRole("combobox").press("Enter");
  await expect.poll(() => flat(page)).toContain("\\kqvalue{C-004/");
  await picker(page, "Value from the ledger…");
  await page.getByRole("group", { name: "Value from the ledger" }).getByRole("combobox").press("Enter");
  const text = (await lines(page)).join("\n");
  expect(text.match(/kq-generated\/references/g)?.length).toBe(1);
});

test("the table, value and passage pickers: counts, states, reasons in the build's words", async ({ page, app }) => {
  await open(page, app);
  await picker(page, "Table from a run…");
  let box = page.getByRole("group", { name: "Table from a run" });
  await expect(box.getByRole("status")).toHaveText("2 kept tables. 1 can be inserted.");
  await expect(box.getByRole("option", { name: /Residuals of the S–N fit/ })).toContainText("the table has 46 rows below the header and the limit is 40");
  await expect(box.getByRole("option", { name: /Basquin/ })).toContainText("3 rows, 4 columns");
  await page.keyboard.press("Escape");

  await picker(page, "Value from the ledger…");
  box = page.getByRole("group", { name: "Value from the ledger" });
  await expect(box.getByRole("status")).toHaveText("4 values. 3 can be inserted.");
  await expect(box.getByRole("option", { name: /C-004\/mean/ })).toContainText("231400");
  await expect(box.getByRole("option", { name: /C-007\/interface_count/ })).toContainText("Drifted");
  await expect(box.getByRole("option", { name: /C-007\/interface_count/ })).toContainText("?? C-007/interface_count: drifted: claims/C-007.json differs from its admitted revision");
  await page.keyboard.press("Escape");

  await picker(page, "Passage from a source…");
  box = page.getByRole("group", { name: "Passage from a source" });
  await expect(box.getByRole("status")).toContainText("3 passages. 2 can be inserted. The PDF shows the citation with its page; the quote is not printed.");
  await expect(box.getByRole("option", { name: /Regripping|b = -0.092/ }).first()).toBeVisible();
  await expect(box.getByRole("option", { name: /a project file/ })).toContainText("a passage of a project file has no citation key");
  await expect(box.getByRole("option", { name: /PDF page 7/ })).toContainText("Cites with page");
  await expect(box.getByRole("option", { name: /no PDF page/ })).toContainText("No page");
});

test("what is written is what the build's file holds: the saved file has the block and the line", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await picker(page, "Table from a run…");
  await page.getByRole("group", { name: "Table from a run" }).getByRole("combobox").press("Enter");
  await page.keyboard.press("Control+s");
  await expect.poll(() => readFileSync(join(app.fixture.projectDir, "manuscript/main.tex"), "utf8")).toContain("\\kqtable{R-6a2fd1b8}");
  const saved = readFileSync(join(app.fixture.projectDir, "manuscript/main.tex"), "utf8");
  expect(saved).toContain("\\caption{\\kqcaption{R-6a2fd1b8}}\\label{tab:R-6a2fd1b8}");
  expect(saved).toContain("\\input{kq-generated/references}");
});

test("after \\kqfigure{ the editor lists the kept figures, the ones that cannot be used drawn and passed over; Enter writes the id", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\\kqfigure{");
  const list = page.getByRole("listbox", { name: "Kept figures of the project" });
  await expect(list.getByRole("option")).toHaveCount(4);
  await expect(list.getByRole("option", { name: /R-1d77f0a4/ })).toHaveAttribute("aria-selected", "true");
  await expect(list.getByRole("option", { name: /R-8b04d6e1/ })).toContainText("Changed since kept");
  await expect(list.getByRole("option", { name: /R-8b04d6e1/ })).toHaveAttribute("aria-disabled", "true");
  await expect(list.getByRole("option", { name: /R-c52e7a90/ })).toContainText("File missing");
  // ArrowDown goes to the other row that can be used, not to the ones that cannot.
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("option", { name: /R-3f9a1c72/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  await expect.poll(() => flat(page)).toContain("\\kqfigure{R-3f9a1c72}");
});

test("after \\kqvalue{ the list is of admitted values with their value; a drifted one is drawn with its state", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\\kqvalue{C-0");
  const list = page.getByRole("listbox", { name: "Admitted values of the ledger" });
  await expect(list.getByRole("option")).toHaveCount(4);
  await expect(list.getByRole("option", { name: /C-004\/mean/ })).toContainText("231400");
  await expect(list.getByRole("option", { name: /C-007\/interface_count/ })).toContainText("Drifted");
  await page.keyboard.type("04/n");
  await expect(list.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect.poll(() => flat(page)).toContain("\\kqvalue{C-004/n}");
});

test("after \\kqtable{, \\kqcaption{ and \\kqcite{ the lists are of tables, of figures and tables, and of passages", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\\kqtable{");
  await expect(page.getByRole("listbox", { name: "Kept tables of the project" }).getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page.keyboard.type("R-6a2fd1b8}\n\\kqcaption{");
  await expect(page.getByRole("listbox", { name: "Kept figures of the project" }).getByRole("option")).toHaveCount(6);
  await page.keyboard.press("Escape");
  await page.keyboard.type("R-6a2fd1b8}\n\\kqcite{");
  await expect(page.getByRole("listbox", { name: "Kept passages of the project" }).getByRole("option")).toHaveCount(3);
});

test("the line missing: a macro typed in a manuscript that does not input the definitions says so, and the action adds the line in one edit", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\\kqfigure{R-3f9a1c72}");
  const pane = page.getByRole("region", { name: "LaTeX source" });
  const notice = pane.getByRole("status").filter({ hasText: "The reference definitions are not input" });
  await expect(notice).toContainText("main.tex uses \\kqfigure but does not input kq-generated/references. Until it does, LaTeX stops with “Undefined control sequence”.");
  await notice.getByRole("button", { name: "Add the line to the preamble" }).click();
  await expect(notice).toHaveCount(0);
  await expect(pane.getByRole("status").filter({ hasText: "to the preamble, line 2" })).toBeVisible();
  expect(await flat(page)).toContain(has("\\documentclass{article}\\input{kq-generated/references}\\title"));
});

test("a part of a manuscript has no preamble: the action is drawn and says why it cannot act", async ({ page, app }) => {
  await open(page, app);
  const tree = page.getByRole("tree", { name: "Project files" });
  mkdirSync(join(app.fixture.projectDir, "manuscript", "sections"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "manuscript", "sections", "part.tex"), "\\section{Part}\n\\kqtable{R-6a2fd1b8}\n");
  await page.getByRole("button", { name: "Refresh" }).click();
  await tree.getByRole("treeitem", { name: /^manuscript\// }).click();
  await tree.getByRole("treeitem", { name: /^sections\// }).click();
  await tree.getByRole("treeitem", { name: /^part\.tex/ }).click();
  const action = page.getByRole("button", { name: "Add the line to the preamble" });
  await expect(action).toHaveAttribute("aria-disabled", "true");
  await expect(action).toHaveAttribute("title", /no \\begin\{document\}/);
});

const onMachine = (name: string): string | undefined => {
  const found = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
  return found === "" ? undefined : found;
};
const realTools = onMachine("pdflatex") && onMachine("bibtex") ? undefined : "pdflatex and bibtex are not installed on this machine";

test("end to end with this machine's pdflatex: insert a figure with the picker, save, Build: nothing unresolved, the caption is in the PDF", async ({ page, app }) => {
  test.skip(realTools !== undefined, realTools);
  test.setTimeout(150_000);
  const bin = binOf(app);
  mkdirSync(bin, { recursive: true });
  for (const name of ["pdflatex", "bibtex"]) symlinkSync(onMachine(name) as string, join(bin, name));
  await seedReferencesParity(app);
  writeFileSync(
    join(app.fixture.projectDir, "manuscript", "main.tex"),
    "\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nResults.\n\\end{document}\n",
  );
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(shown(page)).toContainText("Results.");
  await source(page).focus();
  // The end of the line "Results.", inside the document.
  await page.keyboard.press("Control+Home");
  for (let line = 1; line < 4; line++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await picker(page, "Figure from an artifact…");
  const box = page.getByRole("group", { name: "Figure from an artifact" });
  await box.getByRole("combobox").fill("Cycles to failure");
  await box.getByRole("combobox").press("Enter");
  await expect.poll(() => flat(page)).toContain(has("\\kqfigure[width=.9\\linewidth]{R-3f9a1c72}"));
  await page.keyboard.press("Control+s");
  await expect.poll(() => readFileSync(join(app.fixture.projectDir, "manuscript/main.tex"), "utf8")).toContain("\\input{kq-generated/references}");
  const dock = page.getByRole("complementary", { name: "Dock" });
  await dock.getByRole("tab", { name: "Build" }).click();
  await page.getByRole("main", { name: "File viewer" }).getByRole("button", { name: /^Build/ }).first().click();
  await expect(dock.locator(".dock-head .chip")).toHaveText("Succeeded", { timeout: 120_000 });
  await expect(dock.getByRole("heading", { name: /^Not resolved/ })).toHaveCount(0);
  const pdf = page.getByRole("region", { name: "PDF preview" });
  await expect(pdf.locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 30_000 });
  await expect(pdf.locator(".rd-text").first()).toContainText("Cycles to failure by batch, B1–B3", { timeout: 30_000 });
});
