import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, openApp, test, watch } from "./library-app.ts";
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

const CELL = /^(Code|Markdown|Raw) cell/;
const cell = (page: Page, n: number) => page.getByRole("region", { name: CELL }).nth(n - 1);

test.describe("working in a notebook", () => {
  test.use({ kernel });

  test("Ctrl+Enter runs the cell where it is, Shift+Enter goes on to the next, and at the end adds one", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(3);
    // From the cell itself, without opening its editor.
    await cell(page, 2).focus();
    await page.keyboard.press("Control+Enter");
    await expect(cell(page, 2).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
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

  test("a code cell shows its line numbers, read and edited", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    const source = cell(page, 3);
    await expect(source.locator("pre.src .ln")).toHaveText(["1", "2", "3"].slice(0, await source.locator("pre.src .line").count()));
    await source.focus();
    await page.keyboard.press("Enter");
    await expect(source.locator(".line-numbers").first()).toHaveText("1");
    // The numbers are the editor's, not text to copy.
    await expect(source.locator("pre.src")).toHaveCount(0);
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

  test("the dock lists the kernel's variables, looks at one, and keeps the Agent, Review and Claim tabs", async ({ page, app }) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/notebook");
    const tabs = page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab");
    await expect(tabs).toHaveText(["Variables", "Agent", "Review", "Claim"]);
    await expect(page.getByRole("tab", { name: "Variables" })).toHaveAttribute("aria-selected", "true");
    const table = page.getByRole("table", { name: "Variables in the kernel" });
    await expect(table.locator("tbody tr")).toHaveCount(3);
    await expect(table.getByRole("row", { name: /coupons DataFrame 48 × 7/ })).toBeVisible();
    await expect(table.getByRole("row", { name: /b float64 -0\.0878 8 B/ })).toBeVisible();
    // The search narrows the list.
    await page.getByRole("searchbox", { name: "Search variables" }).fill("lab");
    await expect(table.locator("tbody tr")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search variables" }).fill("");
    // A look at one: the first rows of a frame, or the text of a value.
    await table.getByRole("row", { name: /coupons/ }).click();
    const look = page.getByRole("table", { name: "First rows of coupons" });
    await expect(look.getByRole("columnheader", { name: "coupon_id" })).toBeVisible();
    await expect(look.getByRole("cell", { name: "BJ-B1-01" })).toBeVisible();
    await table.getByRole("row", { name: /label/ }).click();
    await expect(page.getByRole("heading", { name: "label" })).toBeVisible();
    await tabs.filter({ hasText: "Review" }).click();
    await expect(page.getByRole("tabpanel", { name: "Review" })).toContainText("not yet available");
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });
});

test.describe("making notes and keeping outputs", () => {
  test.use({ kernel });

  async function open(page: Page, app: Parameters<typeof openApp>[1]) {
    await seedNotebookParity(app);
    await openApp(page, app, "#/notebook");
    await page.getByRole("tree", { name: "Notebooks", exact: true }).getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(5);
  }
  const project = (app: { fixture: { projectDir: string } }, path: string) => join(app.fixture.projectDir, path);

  test("a note from a cell is a Markdown file that names the notebook, the cell and the run, with the code", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 3).focus();
    await cell(page, 3).getByRole("button", { name: "Make a note from this cell" }).click();
    const dialog = page.getByRole("group", { name: "Make a note from this cell" });
    await expect(dialog.getByLabel("Title")).toHaveValue("fatigue-sn-fit, cell 3");
    await expect(dialog.locator("code")).toHaveText("notes/fatigue-sn-fit-cell-3.md");
    await dialog.getByLabel("Title").fill("Basquin fit");
    await dialog.getByLabel("Note").fill("b = −0.088.");
    await dialog.getByPlaceholder("Add a tag").fill("fatigue");
    await page.keyboard.press("Enter");
    await expect(dialog.getByText("fatigue", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Create note" }).click();
    // The mockup's line: the title as a link, where it lives, its file, and Open note.
    const saved = page.getByRole("status").filter({ hasText: "Created Basquin fit in Notes" });
    await expect(saved).toContainText(`, ${layoutRelative("notes", "basquin-fit.md")}.`);
    await expect(saved.getByRole("link", { name: "Basquin fit" })).toBeVisible();
    await expect(saved.getByRole("link", { name: "Open note" })).toBeVisible();
    expect(existsSync(project(app, "notes")), "no notes folder at the project's root").toBe(false);
    const text = readFileSync(project(app, layoutRelative("notes", "basquin-fit.md")), "utf8");
    expect(text).toMatch(/^---\nid: R-[0-9a-f]{8}\ntype: cell\ntitle: "Basquin fit"\ntags: \["fatigue"\]\n/);
    expect(text).toContain('anchor: {"cell":"fit","notebook":"analysis/fatigue-sn-fit.ipynb","run":2}');
    expect(text).toContain("b = −0.088.");
    expect(text).toContain("```python\nvalid = coupons[");
  });

  test("a free note has no anchor, and Cancel makes nothing", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 3).focus();
    await cell(page, 3).getByRole("button", { name: "Make a note from this cell" }).click();
    await page.getByRole("group", { name: "Make a note from this cell" }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("group", { name: "Make a note from this cell" })).toHaveCount(0);
    await cell(page, 3).getByRole("button", { name: "Make a note from this cell" }).click();
    const dialog = page.getByRole("group", { name: "Make a note from this cell" });
    await dialog.getByRole("combobox", { name: "Where it lives" }).selectOption("free");
    await dialog.getByLabel("Title").fill("A free thought");
    await dialog.getByRole("button", { name: "Create note" }).click();
    await expect(page.getByRole("status").filter({ hasText: layoutRelative("notes", "a-free-thought.md") })).toBeVisible();
    expect(readFileSync(project(app, layoutRelative("notes", "a-free-thought.md")), "utf8")).toMatch(/\ntype: note\n[\s\S]*\nanchor: \{\}\n/);
  });

  test("a figure is kept as a file with its hash, shows where it came from, and a note embeds it where it is", async ({ page, app }) => {
    await open(page, app);
    const figure = cell(page, 3);
    const captured = figure.getByRole("group", { name: "Outputs captured with this run" });
    const keep = captured.getByRole("button", { name: /^Keep as artifact: fatigue-sn-fit-cell-3-output-2\.svg$/ });
    await expect(keep).toBeEnabled();
    await expect(captured.locator(".captured-hash").first()).toHaveText(/^[0-9a-f]{8}$/);
    await keep.click();
    const kept = figure.getByRole("group", { name: "Kept as artifact: fatigue-sn-fit-cell-3-output-2.svg" });
    await expect(kept).toBeVisible();
    await expect(figure.getByRole("status").filter({ hasText: "Kept fatigue-sn-fit-cell-3-output-2.svg as an artifact." })).toBeVisible();
    await expect(kept.locator(".captured-hash")).toHaveText(/^[0-9a-f]{8}$/);
    // The file is in the project, next to a sidecar that says what it is and where it came from.
    expect(existsSync(project(app, "artifacts/fatigue-sn-fit-cell-3-output-2.svg"))).toBe(true);
    const sidecar = JSON.parse(readFileSync(layoutPath(app.fixture.projectDir, "keptOutputRecords", "fatigue-sn-fit-cell-3-output-2.svg.artifact.json"), "utf8"));
    expect(sidecar).toMatchObject({ kind: "figure", mime: "image/svg+xml", source: { notebook: "analysis/fatigue-sn-fit.ipynb", cellId: "fit", output: 1 } });
    expect(sidecar.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    // It is no longer offered, and a note from the figure embeds the kept file.
    await expect(keep).toHaveCount(0);
    await figure.getByRole("button", { name: "Make a note from this figure" }).click();
    await page.getByRole("group", { name: "Make a note from this figure" }).getByRole("button", { name: "Create note" }).click();
    // The line sits under the figure it was made from, inside its output.
    await expect(figure.getByRole("group", { name: /^Output of cell/ }).getByRole("status").filter({ hasText: layoutRelative("notes", "fatigue-sn-fit-cell-3-figure.md") })).toBeVisible();
    const note = readFileSync(project(app, layoutRelative("notes", "fatigue-sn-fit-cell-3-figure.md")), "utf8");
    expect(note).toContain("type: figure");
    expect(note).toContain('"artifact":"artifacts/fatigue-sn-fit-cell-3-output-2.svg"');
    expect(note).toContain(`![fatigue-sn-fit, cell 3 figure](${posix.relative(layoutRelative("notes"), layoutRelative("keptOutputs", "fatigue-sn-fit-cell-3-output-2.svg"))})`);
  });

  test("a reference is made from a kept figure only, with its source, and lives in Notes (ADR-0063)", async ({ page, app }) => {
    await open(page, app);
    const figure = cell(page, 3);
    const make = figure.getByRole("button", { name: "Make a reference from this figure" });
    // Not kept yet: drawn, and says why.
    await expect(make).toHaveAttribute("aria-disabled", "true");
    await expect(make).toHaveAttribute("title", /needs the output kept as an artifact first/);
    await figure.getByRole("button", { name: /^Keep as artifact: fatigue-sn-fit-cell-3-output-2\.svg$/ }).click();
    await expect(make).not.toHaveAttribute("aria-disabled", "true");
    // Cancel makes nothing.
    await make.click();
    const dialog = page.getByRole("group", { name: "Make a reference from this figure" });
    await expect(dialog).toContainText("becomes a reference in Notes");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await make.click();
    await expect(dialog.getByLabel("Source")).toHaveValue(/^fatigue-sn-fit-cell-3-output-2\.svg · .*[0-9a-f]{8}$/);
    await expect(dialog.getByLabel("Source")).toHaveAttribute("readonly", "");
    await dialog.getByLabel("Title").fill("S–N curve of the coupons");
    await dialog.getByRole("button", { name: "Create reference" }).click();
    const saved = page.getByRole("status").filter({ hasText: "Created S–N curve of the coupons in Notes" });
    await expect(saved).toBeVisible();
    await expect(saved.getByRole("link", { name: "Open reference" })).toBeVisible();
    // A note with no words of the person's, anchored on the kept file: a figure reference.
    const text = readFileSync(project(app, layoutRelative("notes", "s-n-curve-of-the-coupons.md")), "utf8");
    expect(text).toMatch(/^---\nid: R-[0-9a-f]{8}\ntype: figure\ntitle: "S–N curve of the coupons"\n/);
    expect(text).toContain('"artifact":"artifacts/fatigue-sn-fit-cell-3-output-2.svg"');
    expect(text).toMatch(/"hash":"sha256:[0-9a-f]{64}"/);
  });

  test("an unsaved notebook cannot keep an output, and says why", async ({ page, app }) => {
    await open(page, app);
    await cell(page, 2).focus();
    await page.keyboard.press("Enter");
    await expect(cell(page, 2).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.type("x = 1");
    const keep = cell(page, 3).getByRole("button", { name: /^Keep as artifact:/ });
    await expect(keep).toHaveAttribute("aria-disabled", "true");
    await expect(keep).toHaveAttribute("title", /save the notebook first/);
    await page.keyboard.press("Control+s");
    await expect(cell(page, 3).getByRole("button", { name: /^Keep as artifact:/ })).toHaveAttribute("title", /^Keep /);
  });
});
