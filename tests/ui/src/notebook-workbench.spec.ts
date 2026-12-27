import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, openApp, test, watch } from "./library-app.ts";
import { dock } from "./analysis-parity.ts";
import { cellMenu, choose } from "./notebook-cells.ts";
import { seedNotebookParity } from "./notebook-parity.ts";
import { layoutPath, layoutRelative } from "@kinquiria/workbench-server";

/**
 * The notebook as a place to work (notebook-dock.html): run with Ctrl+Enter or Shift+Enter, line numbers and the
 * completions of the kernel, the kernel's variables in the dock, and notes and kept artifacts made from cells and
 * outputs (notebook-note-artifact.html). The kernel here answers with fixed names, as the Python kernel does with
 * what it holds; the real one was driven by hand over a copy of p1.
 */
const names = [
  { name: "coupons", type: "DataFrame", summary: "48 × 7", size: 23_654 },
  { name: "b", type: "float64", summary: "-0.0878", size: 8 },
  { name: "label", type: "str", summary: "'S–N'", size: 52 },
];
const kernel = {
  ...fakeKernel,
  async complete(source: string, cursor: number) {
    const typed = /[\w]*$/.exec(source.slice(0, cursor))?.[0] ?? "";
    const all = [
      { name: "polyfit", kind: "function", detail: "(x, y, deg)" },
      { name: "polyval", kind: "function", detail: "(p, x)" },
      { name: "pi", kind: "statement", detail: "" },
    ];
    return { from: cursor - typed.length, completions: all.filter((item) => item.name.startsWith(typed)) };
  },
  async variables() {
    return { running: true, variables: names };
  },
  async inspect(name: string) {
    const found = names.find((item) => item.name === name);
    if (found === undefined) return undefined;
    return name === "coupons"
      ? { ...found, table: { columns: ["", "coupon_id", "cycles"], rows: [["0", "BJ-B1-01", "523400"], ["1", "BJ-B1-02", "154300"]], shape: [48, 7] } }
      : { ...found, text: found.summary };
  },
};

const CELL = /^(Code|Text|Plain text) cell/;
const cell = (page: Page, n: number) => page.getByRole("region", { name: CELL }).nth(n - 1);

test.describe("working in a notebook", () => {
  test.use({ kernel });

  test("Ctrl+Enter runs the cell where it is, Shift+Enter goes on to the next, and at the end adds one", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(3);
    // From the cell itself, without opening its editor.
    await cell(page, 2).focus();
    await page.keyboard.press("Control+Enter");
    await expect(cell(page, 2).getByLabel("Output of cell 2")).toContainText("reading coupons");
    await expect(cell(page, 2)).toBeFocused();
    // From inside the editor, and on to the next cell.
    await cell(page, 2).focus();
    await page.keyboard.press("Enter");
    await expect(cell(page, 2).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.press("Shift+Enter");
    await expect(cell(page, 3)).toBeFocused();
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(3);
    // Shift+Enter on the last cell adds a code cell, which takes the focus.
    await cell(page, 3).focus();
    await page.keyboard.press("Shift+Enter");
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(4);
    await expect(cell(page, 4).getByRole("textbox", { name: "Python source" })).toBeFocused();
  });

  test("the editor offers the kernel's names as the person types, and Tab takes one", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await cell(page, 2).focus();
    await page.keyboard.press("Enter");
    await expect(cell(page, 2).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("\nnp.poly");
    const options = cell(page, 2).locator(".suggest-widget .monaco-list-row");
    await expect(options).toHaveCount(2);
    await expect(options.first()).toContainText("polyfit");
    await expect(options.first()).toContainText("(x, y, deg)");
    await page.keyboard.press("Tab");
    await expect(cell(page, 2).locator(".view-lines")).toContainText("np.polyfit");
    // Tab never leaves the cell (ADR-0064 decision 2, amending ADR-0062 decision 3): Escape is the way out.
    await page.keyboard.press("Escape");
    await expect(cell(page, 2)).toBeFocused();
  });

  test("the dock lists the kernel's variables, finds one, looks at it, and has the agent beside it", async ({ page, app }) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/notebook");
    const tabs = page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab");
    await expect(tabs).toHaveText([/^Agent/, "Results"]);
    await expect(dock(page).getByRole("tab", { name: "Results" })).toHaveAttribute("aria-selected", "true");
    const table = dock(page).getByRole("table", { name: "Variables" });
    await expect(table.locator("tbody tr")).toHaveCount(3);
    await expect(table.getByRole("row", { name: /coupons DataFrame 48 × 7/ })).toBeVisible();
    // The search opens with its button and narrows the list; without a match it says so.
    const find = dock(page).getByRole("button", { name: "Search variables" });
    await find.click();
    const box = dock(page).getByRole("searchbox", { name: "Search variables" });
    await expect(box).toBeFocused();
    await box.fill("lab");
    await expect(table.locator("tbody tr")).toHaveCount(1);
    await box.fill("zzz");
    await expect(dock(page).getByText("No variable matches “zzz”.")).toBeVisible();
    await find.click();
    await expect(table.locator("tbody tr")).toHaveCount(3);
    // A look at one: the first rows of a frame, or the text of a value.
    await table.getByRole("row", { name: /coupons/ }).click();
    const look = page.getByRole("table", { name: "First rows of coupons" });
    await expect(look.getByRole("columnheader", { name: "coupon_id" })).toBeVisible();
    await expect(look.getByRole("cell", { name: "BJ-B1-01" })).toBeVisible();
    await table.getByRole("row", { name: /label/ }).focus();
    await page.keyboard.press("Enter");
    await expect(dock(page).getByRole("heading", { name: "label" })).toBeVisible();
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });
});

test.describe("making notes and keeping outputs", () => {
  test.use({ kernel });

  async function open(page: Page, app: Parameters<typeof openApp>[1]) {
    await seedNotebookParity(app);
    await openApp(page, app, "#/notebook");
    await page.getByRole("list", { name: "Notebooks", exact: true }).getByRole("link", { name: /^fatigue-sn-fit/ }).click();
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(5);
  }
  const project = (app: { fixture: { projectDir: string } }, path: string) => join(app.fixture.projectDir, path);

  test("a note from a cell is a Markdown file that names the notebook, the cell and the run, with the code", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 3).focus();
    await cellMenu(page, 3, "Make a note…");
    const dialog = page.getByRole("dialog", { name: "New note" });
    await expect(dialog).toContainText("About cell 3, run at ");
    await expect(dialog.getByLabel("Title")).toHaveValue("fatigue-sn-fit, cell 3");
    await dialog.getByLabel("Title").fill("Basquin fit");
    await dialog.getByLabel("Note", { exact: true }).fill("b = −0.088.");
    await dialog.getByPlaceholder("Add a tag").fill("fatigue");
    await page.keyboard.press("Enter");
    await expect(dialog.getByText("fatigue", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Create note" }).click();
    // The line under the cell: the title is a link to it in Notes.
    const saved = cell(page, 3).getByRole("status").filter({ hasText: "Note created: Basquin fit" });
    await expect(saved.getByRole("link", { name: "Basquin fit" })).toHaveAttribute("href", "#/notes?note=.kinquiria%2Fnotes%2Fbasquin-fit.md");
    expect(existsSync(project(app, "notes")), "no notes folder at the project's root").toBe(false);
    const text = readFileSync(project(app, layoutRelative("notes", "basquin-fit.md")), "utf8");
    expect(text).toMatch(/^---\nid: R-[0-9a-f]{8}\ntype: cell\ntitle: "Basquin fit"\ntags: \["fatigue"\]\n/);
    expect(text).toContain('anchor: {"cell":"fit","notebook":"analysis/fatigue-sn-fit.ipynb","run":2}');
    expect(text).toContain("b = −0.088.");
    expect(text).toContain("```python\n");
  });

  test("Cancel makes no note", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 3).focus();
    await cellMenu(page, 3, "Make a note…");
    await page.getByRole("dialog", { name: "New note" }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(cell(page, 3).getByRole("status").filter({ hasText: "Note created" })).toHaveCount(0);
  });

  test("a figure is kept as a file with its hash, and a note of it embeds the file where it is", async ({ page, app }) => {
    await open(page, app);
    // The actions of an output show on the selected cell, and under the pointer.
    await cell(page, 3).focus();
    const actions = cell(page, 3).getByRole("group", { name: "Actions for this figure" });
    await actions.getByRole("button", { name: "Keep" }).click();
    await expect(actions.getByRole("status")).toHaveText("Kept");
    await expect(actions.getByRole("button", { name: "Keep" })).toHaveCount(0);
    // The file is in the project, next to a sidecar that says what it is and where it came from.
    const file = "fatigue-sn-fit-cell-3-output-2.svg";
    expect(existsSync(project(app, `.kinquiria/kept-outputs/files/${file}`))).toBe(true);
    const sidecar = JSON.parse(readFileSync(layoutPath(app.fixture.projectDir, "keptOutputRecords", `${file}.artifact.json`), "utf8"));
    expect(sidecar).toMatchObject({ kind: "figure", mime: "image/svg+xml", source: { notebook: "analysis/fatigue-sn-fit.ipynb", cellId: "fit", output: 1 } });
    expect(sidecar.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    await actions.getByRole("button", { name: "Make a note" }).click();
    const dialog = page.getByRole("dialog", { name: "New note" });
    await expect(dialog).toContainText("The figure is kept with it.");
    await dialog.getByLabel("Title").fill("S–N figure");
    await dialog.getByRole("button", { name: "Create note" }).click();
    // The line sits under the figure it was made from, inside its output.
    await expect(cell(page, 3).getByLabel("Output of cell 3").getByRole("status").filter({ hasText: "Note created: S–N figure" })).toBeVisible();
    const note = readFileSync(project(app, layoutRelative("notes", "s-n-figure.md")), "utf8");
    expect(note).toContain("type: figure");
    expect(note).toContain(`"artifact":".kinquiria/kept-outputs/files/${file}"`);
    expect(note).toContain(`(${posix.relative(layoutRelative("notes"), layoutRelative("keptOutputs", file))})`);
  });

  test("a figure that changed since it was kept says so, and the new one can be kept too", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 3).focus();
    const output = cell(page, 3).getByLabel("Output of cell 3");
    await output.getByRole("button", { name: "Keep", exact: true }).click();
    await expect(output.getByText("Kept", { exact: true })).toBeVisible();
    // Another figure in its place, from another run.
    const path = project(app, "analysis/fatigue-sn-fit.ipynb");
    const text = readFileSync(path, "utf8");
    writeFileSync(path, text.replace(/<svg /, '<svg data-other=\\"1\\" '));
    await expect(output.getByText("The output changed since you kept it.")).toBeVisible({ timeout: 10_000 });
    await output.getByRole("button", { name: "Keep this one too" }).click();
    await expect(output.getByText("The output changed since you kept it.")).toHaveCount(0);
  });

  test("a reference is made from the menu of a figure, with the kept file as its source (ADR-0063)", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 3).locator(".plot").click({ button: "right" });
    await choose(page, "Make a reference…");
    const dialog = page.getByRole("dialog", { name: "Make a reference from this figure" });
    await expect(dialog).toContainText("becomes a reference in Notes");
    await dialog.getByLabel("Title").fill("S–N curve of the coupons");
    await dialog.getByRole("button", { name: "Create reference" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Reference created: S–N curve of the coupons" })).toBeVisible();
    const text = readFileSync(project(app, layoutRelative("notes", "s-n-curve-of-the-coupons.md")), "utf8");
    expect(text).toMatch(/^---\nid: R-[0-9a-f]{8}\ntype: figure\ntitle: "S–N curve of the coupons"\n/);
    expect(text).toContain('"artifact":".kinquiria/kept-outputs/files/fatigue-sn-fit-cell-3-output-2.svg"');
    expect(text).toMatch(/"hash":"sha256:[0-9a-f]{64}"/);
  });

  test("keeping from a notebook with changes saves it first", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 2).focus();
    await page.keyboard.press("Enter");
    await expect(cell(page, 2).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.type("x = 1");
    await expect(page.locator(".mod-dot")).toHaveCount(1);
    await cell(page, 3).focus();
    const actions = cell(page, 3).getByRole("group", { name: "Actions for this figure" });
    await actions.getByRole("button", { name: "Keep" }).click();
    await expect(actions.getByRole("status")).toHaveText("Kept");
    await expect(page.locator(".mod-dot")).toHaveCount(0);
  });
});
