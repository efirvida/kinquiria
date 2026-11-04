import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { fakeKernel, type LibraryApp, openApp, test } from "./library-app.ts";
import { seedNotebookParity } from "./notebook-parity.ts";

/**
 * The notebook's keyboard is JupyterLab 4's (ADR-0064 decisions 1 and 2): command mode and edit mode, the keys of
 * command mode on one cell or on a selection, undo of cell operations, a clipboard shared by the open notebooks,
 * Alt+Enter, Tab that completes or indents and Escape as the way out. The ids B2, B3… are the behaviours observed
 * in JupyterLab 4.6.5 (docs/research/jupyterlab-notebook-ux-inventory.md §5). Results are read from the saved file:
 * what the person sees is what Ctrl+S writes.
 */
const kernel = {
  ...fakeKernel,
  async complete(source: string, cursor: number) {
    const typed = /[\w]*$/.exec(source.slice(0, cursor))?.[0] ?? "";
    const all = [
      { name: "polyfit", kind: "function", detail: "(x, y, deg)" },
      { name: "polyval", kind: "function", detail: "(p, x)" },
    ];
    return { from: cursor - typed.length, completions: all.filter((item) => item.name.startsWith(typed)) };
  },
};
test.use({ kernel });

const CELL = /^(Code|Markdown|Raw) cell/;
const cells = (page: Page) => page.getByRole("region", { name: CELL });
const cell = (page: Page, n: number): Locator => cells(page).nth(n - 1);
const selected = (page: Page) => page.locator(".cell.is-selected");
const unsaved = (page: Page) => page.getByRole("img", { name: "Unsaved changes" });
const file = (app: LibraryApp) => join(app.fixture.projectDir, app.fixture.notebook);
type Cell = Record<string, unknown> & { cell_type: string; source: string | string[] };
const disk = (app: LibraryApp) => JSON.parse(readFileSync(file(app), "utf8")) as { cells: Cell[]; metadata: object };
const text = (c: Cell) => [c.source].flat().join("");
const lines = (source: string): string[] => source.match(/[^\n]*\n|[^\n]+/g) ?? [];
const save = async (page: Page) => {
  await page.keyboard.press("ControlOrMeta+s");
  await expect(unsaved(page)).toHaveCount(0);
};
/** What Ctrl+S wrote: the cells' sources, in order. */
const sources = async (page: Page, app: LibraryApp) => {
  await save(page);
  return disk(app).cells.map(text);
};
const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};

const md = (id: string, source: string): Cell => ({ cell_type: "markdown", id, metadata: {}, source: lines(source) });
const code = (id: string, source: string, count: number | null = null, extra: Record<string, unknown> = {}): Cell => ({
  cell_type: "code",
  id,
  execution_count: count,
  metadata: {},
  outputs: count === null ? [] : [{ output_type: "stream", name: "stdout", text: ["one\n"] }],
  source: lines(source),
  ...extra,
});

/** Puts these cells in the project's notebook before the app opens it. */
function seed(app: LibraryApp, list: Cell[]) {
  const current = disk(app);
  writeFileSync(file(app), `${JSON.stringify({ ...current, nbformat: 4, nbformat_minor: 5, cells: list }, null, 1)}\n`);
}
const FIVE = (): Cell[] => [
  md("t", "# Title"),
  code("a", "a = 1", 1),
  code("b", "b = 2"),
  code("c", "c = 3"),
  md("e", "tail"),
];
async function start(page: Page, app: LibraryApp, list: Cell[] = FIVE()) {
  seed(app, list);
  await openApp(page, app, "#/notebook");
  await expect(cells(page)).toHaveCount(list.length);
}

test.describe("command mode and edit mode (B2)", () => {
  test("Enter edits, Escape and Ctrl+M leave to command mode on the same cell, a double click edits", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await expect(cell(page, 3)).toHaveAccessibleName(/selected$/);
    await page.keyboard.press("Enter");
    const editor = cell(page, 3).getByRole("textbox", { name: "Python source" });
    await expect(editor).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(cell(page, 3)).toBeFocused();
    await expect(cell(page, 3).locator(".cm-content")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(editor).toBeFocused();
    await page.keyboard.press("Control+m");
    await expect(cell(page, 3)).toBeFocused();
    // The pointer: a double click opens the editor and the cell is the selection.
    await cell(page, 4).locator("pre.src").dblclick();
    await expect(cell(page, 4).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await expect(cell(page, 4)).toHaveAccessibleName(/selected$/);
    await expect(cell(page, 3)).not.toHaveAccessibleName(/selected$/);
  });

  test("a text selection does not trap the keyboard: Escape leaves the editor", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter", "ControlOrMeta+a", "Escape");
    await expect(cell(page, 3)).toBeFocused();
    // Command mode again: J moves on.
    await page.keyboard.press("j");
    await expect(cell(page, 4)).toBeFocused();
  });
});

test.describe("moving and selecting (B3, B4)", () => {
  test("arrows and J K move the active cell; the ends hold", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 1).focus();
    await page.keyboard.press("ArrowDown");
    await expect(cell(page, 2)).toBeFocused();
    await expect(selected(page)).toHaveCount(1);
    await press(page, "j", "j");
    await expect(cell(page, 4)).toBeFocused();
    await press(page, "k", "ArrowUp");
    await expect(cell(page, 2)).toBeFocused();
    await press(page, "ArrowUp", "ArrowUp", "k");
    await expect(cell(page, 1)).toBeFocused();
    await expect(selected(page)).toHaveCount(1);
    await expect(cell(page, 1)).toHaveAccessibleName("Markdown cell, selected");
  });

  test("Shift+↓ ×2 selects three cells, Shift+↑ shrinks, Escape keeps them, Ctrl+A selects all", async ({ page, app }, info) => {
    await start(page, app);
    await cell(page, 2).focus();
    await press(page, "Shift+ArrowDown", "Shift+ArrowDown");
    await expect(selected(page)).toHaveCount(3);
    await expect(cell(page, 2)).toHaveAccessibleName(/selected$/);
    await expect(cell(page, 4)).toHaveAccessibleName(/selected$/);
    await expect(cell(page, 4)).toBeFocused();
    await expect(cell(page, 5)).not.toHaveAccessibleName(/selected$/);
    // Only the active cell carries the cell tools.
    await expect(page.getByRole("toolbar", { name: "Cell actions" })).toHaveCount(1);
    mkdirSync("/tmp/kbd-shots", { recursive: true });
    await page.locator(".nb").screenshot({ path: `/tmp/kbd-shots/${info.project.name}-app-selection.png` });
    await page.keyboard.press("Shift+ArrowUp");
    await expect(selected(page)).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(selected(page)).toHaveCount(2);
    // The active cell is the bottom one: Shift+K shrinks from it, Shift+J grows it again.
    await press(page, "Shift+K");
    await expect(selected(page)).toHaveCount(1);
    await press(page, "Shift+J");
    await expect(selected(page)).toHaveCount(2);
    await page.keyboard.press("ControlOrMeta+a");
    await expect(selected(page)).toHaveCount(5);
    // Moving collapses the range to the neighbour.
    await page.keyboard.press("j");
    await expect(selected(page)).toHaveCount(1);
  });

  test("Shift+End selects to the bottom; Shift+click on a cell selects the range from the active one", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await page.keyboard.press("Shift+End");
    await expect(selected(page)).toHaveCount(3);
    await cell(page, 1).focus();
    await cell(page, 4).locator(".cell-gutter").click({ modifiers: ["Shift"], position: { x: 4, y: 4 } });
    await expect(selected(page)).toHaveCount(4);
    await expect(cell(page, 1)).toBeFocused();
    // A plain click on another cell replaces the selection.
    await cell(page, 5).click({ position: { x: 40, y: 4 } });
    await expect(selected(page)).toHaveCount(1);
  });
});

test.describe("cell operations (B16)", () => {
  test("B inserts below and A above, in command mode; the new cell is the selection", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await page.keyboard.press("b");
    await expect(cells(page)).toHaveCount(6);
    await expect(cell(page, 4)).toBeFocused();
    await expect(cell(page, 4).locator(".cm-content")).toHaveCount(0);
    await expect(unsaved(page)).toBeVisible();
    await page.keyboard.press("a");
    await expect(cells(page)).toHaveCount(7);
    await expect(cell(page, 4)).toBeFocused();
    expect(await sources(page, app)).toEqual(["# Title", "a = 1", "b = 2", "", "", "c = 3", "tail"]);
  });

  test("D D deletes, Z brings the cell back with its output, Shift+Z deletes it again", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 2).focus();
    await press(page, "d", "d");
    await expect(cells(page)).toHaveCount(4);
    await expect(cell(page, 2)).toBeFocused();
    await expect(unsaved(page)).toBeVisible();
    await page.keyboard.press("z");
    await expect(cells(page)).toHaveCount(5);
    await expect(cell(page, 2)).toBeFocused();
    await expect(cell(page, 2)).toHaveAccessibleName("Code cell, run 1, selected");
    await expect(cell(page, 2).getByRole("group", { name: "Output of cell 2" })).toContainText("one");
    await expect(unsaved(page), "back to the file").toHaveCount(0);
    await page.keyboard.press("Shift+z");
    await expect(cells(page)).toHaveCount(4);
    // One d is not a delete.
    await page.keyboard.press("d");
    await expect(cells(page)).toHaveCount(4);
    expect(await sources(page, app)).toEqual(["# Title", "b = 2", "c = 3", "tail"]);
  });

  test("D D on a selection deletes all of it, and the cell after it is selected", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 2).focus();
    await press(page, "Shift+ArrowDown", "d", "d");
    await expect(cells(page)).toHaveCount(3);
    await expect(cell(page, 2)).toBeFocused();
    await expect(cell(page, 2)).toHaveAccessibleName("Code cell, not run, selected");
    await page.keyboard.press("z");
    await expect(cells(page)).toHaveCount(5);
  });

  test("C V V pastes copies below, X V moves a cell, Shift+V pastes above; the pasted cell is the selection", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "c", "v", "v");
    await expect(cells(page)).toHaveCount(7);
    await expect(cell(page, 5)).toBeFocused();
    await expect(unsaved(page)).toBeVisible();
    await cell(page, 1).focus();
    await press(page, "x");
    await expect(cells(page)).toHaveCount(6);
    await cell(page, 6).focus();
    await press(page, "v");
    await expect(cells(page)).toHaveCount(7);
    await press(page, "Shift+V");
    await expect(cells(page)).toHaveCount(8);
    const out = await sources(page, app);
    expect(out).toEqual(["a = 1", "b = 2", "b = 2", "b = 2", "c = 3", "tail", "# Title", "# Title"]);
    expect(out.filter((s) => s === "b = 2")).toHaveLength(3);
    expect(out.filter((s) => s === "# Title")).toHaveLength(2);
    const ids = disk(app).cells.map((c) => c.id);
    expect(new Set(ids).size, "every cell has its own id").toBe(ids.length);
  });

  test("M, Y, R change the type of the selection; 1–6 set the heading level of Markdown cells only", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await page.keyboard.press("m");
    await expect(cell(page, 3)).toHaveAccessibleName("Markdown cell, selected");
    await page.keyboard.press("2");
    await page.keyboard.press("r");
    await expect(cell(page, 3)).toHaveAccessibleName("Raw cell, selected");
    await expect(cell(page, 3).locator("pre.src")).toContainText("## b = 2");
    await page.keyboard.press("y");
    await expect(cell(page, 3)).toHaveAccessibleName("Code cell, not run, selected");
    // A code cell ignores the number.
    await page.keyboard.press("3");
    await cell(page, 1).focus();
    await page.keyboard.press("4");
    await cell(page, 1).focus();
    await press(page, "Shift+ArrowDown", "Shift+ArrowDown", "m");
    const out = await sources(page, app);
    expect(out[0]).toBe("#### Title");
    expect(out[2]).toBe("## b = 2");
  });

  test("Shift+M merges the selected cells (or the cell with the one below), Z undoes it", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Shift+ArrowDown", "Shift+M");
    await expect(cells(page)).toHaveCount(4);
    await expect(cell(page, 3)).toBeFocused();
    await page.keyboard.press("z");
    await expect(cells(page)).toHaveCount(5);
    await cell(page, 2).focus();
    await page.keyboard.press("Shift+M");
    await expect(cells(page)).toHaveCount(4);
    expect(await sources(page, app)).toEqual(["# Title", "a = 1\n\nb = 2", "c = 3", "tail"]);
    // Ctrl+Backspace merges up; Ctrl+Shift+M merges down.
    await cell(page, 3).focus();
    await page.keyboard.press("ControlOrMeta+Backspace");
    await expect(cells(page)).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+Shift+m");
    await expect(cells(page)).toHaveCount(2);
  });

  test("Ctrl+Shift+↑ / ↓ move the selected cells; the selection goes with them", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 2).focus();
    await press(page, "Shift+ArrowDown", "ControlOrMeta+Shift+ArrowDown");
    await expect(selected(page)).toHaveCount(2);
    expect(await sources(page, app)).toEqual(["# Title", "c = 3", "a = 1", "b = 2", "tail"]);
    await page.keyboard.press("ControlOrMeta+Shift+ArrowUp");
    await page.keyboard.press("ControlOrMeta+Shift+ArrowUp");
    expect(await sources(page, app)).toEqual(["a = 1", "b = 2", "# Title", "c = 3", "tail"]);
    await page.keyboard.press("z");
    expect(await sources(page, app)).toEqual(["# Title", "a = 1", "b = 2", "c = 3", "tail"]);
  });

  test("Shift+A and Shift+B insert a heading cell and edit it", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await page.keyboard.press("Shift+b");
    await expect(cells(page)).toHaveCount(6);
    const note = cell(page, 4).getByRole("textbox", { name: "Markdown source" });
    await expect(note).toBeFocused();
    await page.keyboard.type("Part two");
    expect((await sources(page, app))[3]).toBe("# Part two");
  });

  test("a structural change marks the notebook unsaved; Ctrl+S writes it and clears the mark", async ({ page, app }) => {
    await start(page, app);
    await expect(unsaved(page)).toHaveCount(0);
    await cell(page, 4).focus();
    await press(page, "d", "d");
    await expect(unsaved(page)).toBeVisible();
    await page.keyboard.press("ControlOrMeta+s");
    await expect(unsaved(page)).toHaveCount(0);
    expect(disk(app).cells.map((c) => c.id)).toEqual(["t", "a", "b", "e"]);
  });
});

test.describe("one clipboard for every open notebook (B17)", () => {
  test("a cell copied in one notebook is pasted in another, which becomes unsaved", async ({ page, app }) => {
    await seedNotebookParity(app);
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("tab", { name: /^coupon-cleaning/ })).toHaveAttribute("aria-selected", "true");
    await expect(cells(page).nth(1)).toBeVisible();
    const source = await cell(page, 2).locator("pre.src").innerText();
    await cell(page, 2).focus();
    await page.keyboard.press("c");
    await page.getByRole("tree", { name: "Notebooks", exact: true }).getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
    await expect(page.getByRole("tab", { name: /^fatigue-sn-fit/ })).toHaveAttribute("aria-selected", "true");
    const before = await cells(page).count();
    await cell(page, 1).focus();
    await page.keyboard.press("v");
    await expect(cells(page)).toHaveCount(before + 1);
    await expect(cell(page, 2)).toBeFocused();
    await expect(cell(page, 2).locator("pre.src")).toHaveText(source);
    await expect(unsaved(page)).toBeVisible();
  });
});

test.describe("running (B5, B6)", () => {
  test("Shift+Enter on a selection runs all of it and goes past it; Ctrl+Enter keeps the selection", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Shift+ArrowDown", "ControlOrMeta+Enter");
    await expect(cell(page, 3).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(cell(page, 4).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(selected(page)).toHaveCount(2);
    await expect(cell(page, 4)).toBeFocused();
    await cell(page, 2).focus();
    await press(page, "Shift+ArrowDown", "Shift+Enter");
    await expect(cell(page, 2).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(cell(page, 3).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    // Past the last cell that ran, as the only selected cell.
    await expect(cell(page, 4)).toBeFocused();
    await expect(selected(page)).toHaveCount(1);
  });

  test("Alt+Enter runs the cell and adds a code cell below, in edit mode", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await page.keyboard.press("Alt+Enter");
    await expect(cell(page, 3).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(cells(page)).toHaveCount(6);
    await expect(cell(page, 4).getByRole("textbox", { name: "Python source" })).toBeFocused();
    // From the editor too.
    await page.keyboard.type("z = 0");
    await page.keyboard.press("Alt+Enter");
    await expect(cells(page)).toHaveCount(7);
    await expect(cell(page, 5).getByRole("textbox", { name: "Python source" })).toBeFocused();
  });

  test("I I interrupts the running cell, with no dialog", async ({ page, app }) => {
    await start(page, app, [code("w", "WAIT"), code("x", "x = 1")]);
    await cell(page, 1).focus();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(cell(page, 1).getByRole("status").filter({ hasText: "Running" })).toBeVisible();
    // Interrupt is possible once the run has its id; the toolbar's button says so.
    await expect(page.getByRole("toolbar", { name: "Notebook actions" }).getByRole("button", { name: "Interrupt kernel" })).toBeEnabled();
    await press(page, "i", "i");
    await expect(cell(page, 1).getByRole("status").filter({ hasText: /Cancelled|Stopped/ })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test.describe("the agent's cells (ADR-0052)", () => {
  const AGENT = { metadata: { kinquiria: { origin: "agent" } } };
  const list = () => [code("a", "a = 1"), code("g", "g = 2", null, AGENT), code("c", "c = 3")];

  test("running a selection leaves the agent's cell for its own Run; deleting it is allowed and undoable", async ({ page, app }) => {
    await start(page, app, list());
    await cell(page, 1).focus();
    await press(page, "Shift+End", "ControlOrMeta+Enter");
    await expect(cell(page, 1).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(cell(page, 3).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(cell(page, 2).getByRole("status")).toHaveCount(0);
    await expect(cell(page, 2).getByText("Written by the agent")).toBeVisible();
    await cell(page, 2).focus();
    await press(page, "d", "d");
    await expect(cells(page)).toHaveCount(2);
    await page.keyboard.press("z");
    await expect(cells(page)).toHaveCount(3);
    await expect(cell(page, 2).getByText("Written by the agent")).toBeVisible();
    await expect(cell(page, 2).getByRole("button", { name: "Run", exact: true })).toBeVisible();
  });

  test("merging the agent's cell into the person's keeps it the agent's, waiting for the person", async ({ page, app }) => {
    await start(page, app, list());
    await cell(page, 1).focus();
    await press(page, "Shift+ArrowDown", "Shift+M");
    await expect(cells(page)).toHaveCount(2);
    await expect(cell(page, 1).getByText("Written by the agent")).toBeVisible();
  });
});

test.describe("no scrolling the person did not ask for", () => {
  const MANY = () => Array.from({ length: 40 }, (_, i) => code(`k${i}`, `x${i} = ${i}`));
  const scrollTop = (page: Page) => page.locator(".nb-scroll").evaluate((el) => el.scrollTop);

  test("running does not move the view; moving the active cell scrolls only as far as it must", async ({ page, app }) => {
    await start(page, app, MANY());
    await cell(page, 1).focus();
    expect(await scrollTop(page)).toBe(0);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(cell(page, 1).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    expect(await scrollTop(page), "a run does not scroll").toBe(0);
    await press(page, "j", "j");
    expect(await scrollTop(page), "a neighbour in view does not scroll").toBe(0);
    for (let i = 0; i < 15; i++) await page.keyboard.press("j");
    await expect(cell(page, 18)).toBeFocused();
    const frame = (await page.locator(".nb-scroll").boundingBox())!;
    const box = (await cell(page, 18).boundingBox())!;
    expect(box.y + box.height, "the cell is in view").toBeLessThanOrEqual(frame.y + frame.height + 1);
    expect(frame.y + frame.height - (box.y + box.height), "nearest, not centred").toBeLessThan(40);
    // The person scrolls elsewhere; a run that ends there does not pull the view back.
    await page.keyboard.press("ControlOrMeta+Enter");
    await page.locator(".nb-scroll").evaluate((el) => el.scrollTo(0, 0));
    await expect(cell(page, 18).getByRole("status").filter({ hasText: "Succeeded" })).toBeAttached();
    expect(await scrollTop(page)).toBe(0);
  });
});

test.describe("the editor in edit mode (ADR-0064 decision 2)", () => {
  test("Tab indents and Shift+Tab dedents; Escape is the way out", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter", "Tab");
    await expect(cell(page, 3).getByRole("textbox", { name: "Python source" })).toBeFocused();
    expect((await sources(page, app))[2]).toBe("    b = 2");
    await press(page, "Shift+Tab");
    expect((await sources(page, app))[2]).toBe("b = 2");
    // Tab after a name the kernel knows nothing about indents to the next stop.
    await press(page, "End");
    await page.keyboard.type("zzz");
    await press(page, "Tab");
    await expect(cell(page, 3).getByRole("textbox", { name: "Python source" })).toBeFocused();
    // The kernel is asked first: the indentation comes with its answer.
    await expect
      .poll(() => cell(page, 3).locator(".cm-content").innerText())
      .toBe("b = 2zzz    ");
    expect((await sources(page, app))[2]).toBe("b = 2zzz    ");
    await page.keyboard.press("Escape");
    await expect(cell(page, 3)).toBeFocused();
  });

  test("a selection is indented by Tab as a block", async ({ page, app }) => {
    await start(page, app, [code("m", "x = 1\ny = 2")]);
    await cell(page, 1).focus();
    await press(page, "Enter", "ControlOrMeta+a", "Tab");
    expect((await sources(page, app))[0]).toBe("    x = 1\n    y = 2");
  });

  test("Tab asks the kernel after a name and takes what it offers; Tab again accepts", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter", "End");
    await page.keyboard.type("\nnp.poly");
    const options = cell(page, 3).locator(".cm-tooltip-autocomplete li");
    await expect(options).toHaveCount(2);
    // The list is closed by moving away; Tab asks again.
    await press(page, "ArrowLeft");
    await expect(options).toHaveCount(0);
    await press(page, "ArrowRight", "Tab");
    await expect(options).toHaveCount(2);
    // CodeMirror ignores a key in the first instants of a list; a person is slower.
    await page.waitForTimeout(150);
    await press(page, "Tab");
    expect((await sources(page, app))[2]).toBe("b = 2\nnp.polyfit");
  });

  test("Ctrl+/ comments and uncomments the line", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter", "ControlOrMeta+/");
    expect((await sources(page, app))[2]).toBe("# b = 2");
    await press(page, "ControlOrMeta+/");
    expect((await sources(page, app))[2]).toBe("b = 2");
  });

  test("Ctrl+Shift+- splits the cell at the cursor; the new cell is edited and Z undoes the split", async ({ page, app }) => {
    await start(page, app, [code("s", "x = 1\ny = 2", 4)]);
    await cell(page, 1).focus();
    await press(page, "Enter", "ControlOrMeta+Home", "End", "Control+Shift+Minus");
    await expect(cells(page)).toHaveCount(2);
    await expect(cell(page, 2).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.press("Escape");
    expect(await sources(page, app)).toEqual(["x = 1", "y = 2"]);
    await expect(cell(page, 1).getByRole("group", { name: "Output of cell 1" })).toContainText("one");
    await page.keyboard.press("z");
    await expect(cells(page)).toHaveCount(1);
    expect(await sources(page, app)).toEqual(["x = 1\ny = 2"]);
  });
});

test.describe("line numbers (Shift+L)", () => {
  test("they are on; Shift+L hides them in the read face and in editors, and brings them back", async ({ page, app }) => {
    await start(page, app);
    const numbers = cell(page, 2).locator("pre.src .ln");
    await expect(numbers.first()).toBeVisible();
    await cell(page, 3).focus();
    await page.keyboard.press("Shift+l");
    await expect(numbers.first()).toBeHidden();
    await press(page, "Enter");
    await expect(cell(page, 3).locator(".cm-lineNumbers")).toHaveCount(0);
    await press(page, "Escape", "Shift+l");
    await expect(numbers.first()).toBeVisible();
    await press(page, "Enter");
    await expect(cell(page, 3).locator(".cm-lineNumbers")).toHaveCount(1);
  });
});

test.describe("the mockup's selected cell", () => {
  test("the selected cells wear the mockup's selected style, in the app and in the mockup", async ({ page, app }, info) => {
    await start(page, app);
    await cell(page, 2).focus();
    await press(page, "Shift+ArrowDown");
    const bar = (cell: Locator) => cell.locator(".cell-main").evaluate((el) => getComputedStyle(el).borderLeftColor);
    const primary = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim());
    expect(primary).not.toBe("");
    const first = await bar(cell(page, 2));
    expect(first).toBe(await bar(cell(page, 3)));
    expect(first).not.toBe(await bar(cell(page, 4)));
    const shot = `/tmp/kbd-shots/${info.project.name}-app-selection-cells.png`;
    mkdirSync("/tmp/kbd-shots", { recursive: true });
    await page.locator(".nb").screenshot({ path: shot });
    // The mockup's own selected cell, same theme.
    await page.goto(`file://${join(root, "docs/design/mockups/notebook.html")}`);
    await page.evaluate((theme) => document.documentElement.setAttribute("data-theme", theme), info.project.name);
    const mock = page.locator(".cell.is-selected").first();
    await expect(mock).toBeVisible();
    expect(await bar(mock)).toBe(first);
    await mock.screenshot({ path: `/tmp/kbd-shots/${info.project.name}-mockup-selected.png` });
  });
});
