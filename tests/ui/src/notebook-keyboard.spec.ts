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
    await expect(cell(page, 3).locator(".ed-monaco.is-cell .view-lines")).toHaveCount(0);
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
    await expect(cell(page, 4).locator(".ed-monaco.is-cell .view-lines")).toHaveCount(0);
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
    await press(page, "Enter");
    await expect(cell(page, 3).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await press(page, "Tab");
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
      .poll(async () => (await sources(page, app))[2])
      .toBe("b = 2zzz    ");
    await page.keyboard.press("Escape");
    await expect(cell(page, 3)).toBeFocused();
  });

  test("a selection is indented by Tab as a block", async ({ page, app }) => {
    await start(page, app, [code("m", "x = 1\ny = 2")]);
    await cell(page, 1).focus();
    await press(page, "Enter");
    await expect(cell(page, 1).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await press(page, "ControlOrMeta+a", "Tab");
    expect((await sources(page, app))[0]).toBe("    x = 1\n    y = 2");
  });

  test("Tab asks the kernel after a name and takes what it offers; Tab again accepts", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter");
    await expect(cell(page, 3).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await press(page, "End");
    await page.keyboard.type("\nnp.poly");
    const options = cell(page, 3).locator(".suggest-widget .monaco-list-row");
    await expect(options).toHaveCount(2);
    // Escape closes the list and stays in the cell; Tab asks again.
    await press(page, "Escape");
    await expect(options).toHaveCount(0);
    await expect(cell(page, 3).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await press(page, "Tab");
    await expect(options).toHaveCount(2);
    await press(page, "Tab");
    expect((await sources(page, app))[2]).toBe("b = 2\nnp.polyfit");
  });

  test("Ctrl+/ comments and uncomments the line", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter");
    await expect(cell(page, 3).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await press(page, "ControlOrMeta+/");
    expect((await sources(page, app))[2]).toBe("# b = 2");
    await press(page, "ControlOrMeta+/");
    expect((await sources(page, app))[2]).toBe("b = 2");
  });

  test("Ctrl+Shift+- splits the cell at the cursor; the new cell is edited and Z undoes the split", async ({ page, app }) => {
    await start(page, app, [code("s", "x = 1\ny = 2", 4)]);
    await cell(page, 1).focus();
    await press(page, "Enter");
    await expect(cell(page, 1).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await press(page, "ControlOrMeta+Home", "End", "Control+Shift+Minus");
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
    await expect(cell(page, 3).locator(".line-numbers")).toHaveCount(0);
    await press(page, "Escape", "Shift+l");
    await expect(numbers.first()).toBeVisible();
    await press(page, "Enter");
    await expect(cell(page, 3).locator(".line-numbers").first()).toBeVisible();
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

/** The methods the page calls on the server, in order, with their parameters. */
function rpc(page: Page): { method: string; params: Record<string, unknown> }[] {
  const seen: { method: string; params: Record<string, unknown> }[] = [];
  page.on("request", (request) => {
    if (!request.url().endsWith("/rpc") || request.method() !== "POST") return;
    try {
      const body = JSON.parse(request.postData() ?? "{}") as { method?: string; params?: Record<string, unknown> };
      if (body.method?.startsWith("notebook.")) seen.push({ method: body.method, params: body.params ?? {} });
    } catch {
      /* not a call */
    }
  });
  return seen;
}

test.describe("0 0 restarts the kernel after a confirmation (§3.4, B14)", () => {
  test("one 0 waits; 0 0 asks; Cancel and the corner Close do nothing; Restart (also Enter) calls notebook.restart and the focus returns to the cell", async ({ page, app }) => {
    const seen = rpc(page);
    await start(page, app);
    const restarts = () => seen.filter((call) => call.method === "notebook.restart").length;
    const dialog = page.getByRole("alertdialog", { name: "Restart the kernel?" });
    await cell(page, 3).focus();
    await page.keyboard.press("0");
    await expect(dialog).toHaveCount(0);
    await page.waitForTimeout(1100);
    await page.keyboard.press("0");
    await expect(dialog).toHaveCount(0);
    // 0 0: the question, and the words JupyterLab's dialog has (B14).
    await press(page, "0", "0");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("All variables will be lost");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(cell(page, 3)).toBeFocused();
    await press(page, "0", "0");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
    expect(restarts()).toBe(0);
    // Restart is the default button: Enter confirms.
    await press(page, "0", "0");
    await expect(dialog.getByRole("button", { name: "Restart" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect.poll(restarts).toBe(1);
    expect(seen.find((call) => call.method === "notebook.restart")?.params).toEqual({ path: app.fixture.notebook });
    await expect(cell(page, 3)).toBeFocused();
    // And the button. While the kernel restarts the toolbar's Restart is disabled and so is the key; it is ready again when that ends.
    await expect(page.getByRole("toolbar", { name: "Notebook actions" }).getByRole("button", { name: "Restart kernel" })).not.toHaveAttribute("aria-disabled", "true");
    await press(page, "0", "0");
    await dialog.getByRole("button", { name: "Restart", exact: true }).click();
    await expect.poll(restarts).toBe(2);
  });

  test("in edit mode a 0 is a character: typing 00 in a cell never asks", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter");
    await expect(cell(page, 3).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.type("00");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await press(page, "Escape");
    expect((await sources(page, app))[2]).toContain("00");
  });

  test("the toolbar's Restart still acts at once, as before (no dialog)", async ({ page, app }) => {
    const seen = rpc(page);
    await start(page, app);
    await page.getByRole("toolbar", { name: "Notebook actions" }).getByRole("button", { name: "Restart kernel" }).click();
    await expect.poll(() => seen.filter((call) => call.method === "notebook.restart").length).toBe(1);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });
});

test.describe("O hides and shows the outputs (B21, §3.3)", () => {
  const output = (page: Page, n: number) => cell(page, n).getByRole("group", { name: `Output of cell ${n}` });
  const hiddenLine = (page: Page, n: number) => cell(page, n).getByRole("button", { name: `Show the output of cell ${n}` });

  test("O hides the output of the selected cell, Z brings it back, the file keeps the outputs and the jupyter flag", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 2).focus();
    await expect(output(page, 2)).toContainText("one");
    await page.keyboard.press("o");
    await expect(output(page, 2)).toHaveCount(0);
    await expect(hiddenLine(page, 2)).toBeVisible();
    await expect(cell(page, 2)).toBeFocused();
    await save(page);
    const written = disk(app).cells[1] as Cell & { outputs: unknown[]; metadata: Record<string, unknown> };
    expect(written.metadata.jupyter).toEqual({ outputs_hidden: true });
    expect(written.outputs).toHaveLength(1);
    await page.keyboard.press("z");
    await expect(output(page, 2)).toContainText("one");
    await save(page);
    expect((disk(app).cells[1] as Cell & { metadata: object }).metadata).toEqual({});
    await press(page, "o", "o");
    await expect(output(page, 2)).toContainText("one");
  });

  test("the line stands in for the output and shows it again; a file written by JupyterLab opens with it hidden", async ({ page, app }) => {
    const list = FIVE();
    list[1] = code("a", "a = 1", 1, { metadata: { jupyter: { outputs_hidden: true } } });
    await start(page, app, list);
    await expect(output(page, 2)).toHaveCount(0);
    await expect(cell(page, 2)).toContainText("1 output hidden");
    await hiddenLine(page, 2).click();
    await expect(output(page, 2)).toContainText("one");
    await expect(cell(page, 2)).toHaveAccessibleName(/selected$/);
  });

  test("on a selection every code cell with an output is hidden; a second press shows them all; Shift+O is not taken", async ({ page, app }) => {
    const list = FIVE();
    list[3] = code("c", "c = 3", 2);
    await start(page, app, list);
    await cell(page, 2).focus();
    await press(page, "Shift+ArrowDown", "Shift+ArrowDown", "o");
    await expect(output(page, 2)).toHaveCount(0);
    await expect(output(page, 4)).toHaveCount(0);
    await press(page, "o");
    await expect(output(page, 2)).toBeVisible();
    await expect(output(page, 4)).toBeVisible();
    await press(page, "Shift+o");
    await expect(output(page, 2)).toBeVisible();
  });

  test("running a cell shows its outputs again", async ({ page, app }) => {
    await start(page, app);
    await cell(page, 3).focus();
    await press(page, "Enter");
    await page.keyboard.insertText("print(1)");
    await press(page, "Escape");
    await cell(page, 2).focus();
    await press(page, "o");
    await expect(output(page, 2)).toHaveCount(0);
    await press(page, "Control+Enter");
    await expect(output(page, 2)).toBeVisible();
  });
});

test.describe("headings collapse with ← and → (B20, §3.2)", () => {
  const OUTLINE = (): Cell[] => [
    md("hA", "# A"),
    code("a1", "a1 = 1", 1),
    md("hA1", "## A.1"),
    code("a2", "a2 = 2"),
    md("hB", "# B"),
    code("b1", "b1 = 3"),
  ];
  const toggle = (page: Page, n: number, name: "Collapse section" | "Expand section") => cell(page, n).getByRole("button", { name });

  test("← collapses the heading under the cursor: the cells under it go, the heading says how many, ↑ ↓ skip them", async ({ page, app }) => {
    await start(page, app, OUTLINE());
    await cell(page, 1).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(cells(page)).toHaveCount(3);
    await expect(cells(page).first()).toContainText("3 cells hidden");
    await expect(toggle(page, 1, "Expand section")).toHaveAttribute("aria-expanded", "false");
    await expect(cell(page, 1)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(cell(page, 2)).toContainText("B");
    await expect(cell(page, 2)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(cell(page, 1)).toBeFocused();
    // Shift+↓ takes the next cell that is shown, not the hidden one.
    await page.keyboard.press("Shift+ArrowDown");
    await expect(selected(page)).toHaveCount(2);
    // The file agrees with JupyterLab's own key.
    await save(page);
    expect((disk(app).cells[0] as Cell & { metadata: object }).metadata).toEqual({ heading_collapsed: true });
    expect(disk(app).cells).toHaveLength(6);
  });

  test("→ expands it; on a cell ← goes to the heading above, → to the next heading; the chevron does the same as the keys", async ({ page, app }) => {
    await start(page, app, OUTLINE());
    await cell(page, 4).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(cell(page, 3)).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(cells(page)).toHaveCount(5);
    await expect(cells(page).nth(2)).toContainText("1 cell hidden");
    await page.keyboard.press("ArrowRight");
    await expect(cells(page)).toHaveCount(6);
    await cell(page, 2).focus();
    await page.keyboard.press("ArrowRight");
    await expect(cell(page, 3)).toBeFocused();
    // The chevron: it shows on the selected heading, and always on a collapsed one.
    await cell(page, 1).focus();
    await expect(toggle(page, 5, "Collapse section")).toHaveCount(0);
    await toggle(page, 1, "Collapse section").click();
    await expect(cells(page)).toHaveCount(3);
    await expect(cell(page, 1)).toHaveAccessibleName(/selected$/);
    await toggle(page, 1, "Expand section").click();
    await expect(cells(page)).toHaveCount(6);
  });

  test("a file with heading_collapsed (written by JupyterLab) opens collapsed", async ({ page, app }) => {
    const list = OUTLINE();
    list[0] = { ...md("hA", "# A"), metadata: { heading_collapsed: true } };
    seed(app, list);
    await openApp(page, app, "#/notebook");
    await expect(cells(page)).toHaveCount(3);
    await expect(toggle(page, 1, "Expand section")).toBeVisible();
  });

  test("a new cell below a collapsed heading is shown: the section opens, and the cell is where B puts it", async ({ page, app }) => {
    const list = OUTLINE();
    list[0] = { ...md("hA", "# A"), metadata: { heading_collapsed: true } };
    seed(app, list);
    await openApp(page, app, "#/notebook");
    await expect(cells(page)).toHaveCount(3);
    await cell(page, 1).focus();
    await press(page, "b");
    await expect(cells(page)).toHaveCount(7);
    await expect(cell(page, 5)).toHaveAccessibleName(/selected$/);
    expect(await sources(page, app)).toEqual(["# A", "a1 = 1", "## A.1", "a2 = 2", "", "# B", "b1 = 3"]);
  });

  test("a collapsed section is one thing: D D deletes it whole and Z brings it back, Ctrl+Shift+↓ moves it whole", async ({ page, app }) => {
    const list = OUTLINE();
    list[0] = { ...md("hA", "# A"), metadata: { heading_collapsed: true } };
    seed(app, list);
    await openApp(page, app, "#/notebook");
    await expect(cells(page)).toHaveCount(3);
    await cell(page, 1).focus();
    await press(page, "d", "d");
    await expect(cells(page)).toHaveCount(2);
    expect(await sources(page, app)).toEqual(["# B", "b1 = 3"]);
    await press(page, "z");
    await expect(cells(page)).toHaveCount(3);
    expect(await sources(page, app)).toEqual(["# A", "a1 = 1", "## A.1", "a2 = 2", "# B", "b1 = 3"]);
    // Move the collapsed section down past the next heading, whole.
    await cell(page, 1).focus();
    await press(page, "Control+Shift+ArrowDown");
    expect(await sources(page, app)).toEqual(["# B", "# A", "a1 = 1", "## A.1", "a2 = 2", "b1 = 3"]);
    // b1 now follows A's section with no heading after it, so A hides it too: B and A are what is shown.
    await expect(cells(page)).toHaveCount(2);
  });

  test("Z undoes a collapse and Shift+Z does it again", async ({ page, app }) => {
    await start(page, app, OUTLINE());
    await cell(page, 1).focus();
    await press(page, "ArrowLeft");
    await expect(cells(page)).toHaveCount(3);
    await press(page, "z");
    await expect(cells(page)).toHaveCount(6);
    await save(page);
    expect((disk(app).cells[0] as Cell & { metadata: object }).metadata).toEqual({});
    await press(page, "Shift+z");
    await expect(cells(page)).toHaveCount(3);
  });

  test("Run all still runs the hidden cells, in order", async ({ page, app }) => {
    const seen = rpc(page);
    const list = OUTLINE();
    list[0] = { ...md("hA", "# A"), metadata: { heading_collapsed: true } };
    seed(app, list);
    await openApp(page, app, "#/notebook");
    await expect(cells(page)).toHaveCount(3);
    await page.getByRole("toolbar", { name: "Notebook actions" }).getByRole("button", { name: "Run all", exact: true }).click();
    await expect.poll(() => seen.filter((call) => call.method === "notebook.run").length).toBe(3);
    expect(seen.filter((call) => call.method === "notebook.run").map((call) => call.params.cellId)).toEqual(["a1", "a2", "b1"]);
  });

  test("Shift+Enter on a collapsed heading runs the code under it and moves to the next cell that is shown", async ({ page, app }) => {
    const seen = rpc(page);
    const list = OUTLINE();
    list[0] = { ...md("hA", "# A"), metadata: { heading_collapsed: true } };
    seed(app, list);
    await openApp(page, app, "#/notebook");
    await cell(page, 1).focus();
    await press(page, "Shift+Enter");
    await expect.poll(() => seen.filter((call) => call.method === "notebook.run").length).toBe(2);
    await expect(cell(page, 2)).toBeFocused();
  });
});

test.describe("Ctrl+Shift+← and Ctrl+Shift+→ collapse and expand every heading (§3.2)", () => {
  const OUTLINE = (): Cell[] => [
    md("hA", "# A"),
    code("a1", "a1 = 1", 1),
    md("hA1", "## A.1"),
    code("a2", "a2 = 2"),
    md("hB", "# B"),
    code("b1", "b1 = 3"),
  ];
  test("collapse all leaves the headings, expand all brings every cell back, Z undoes each, the file keeps JupyterLab's key", async ({ page, app }) => {
    await start(page, app, OUTLINE());
    await cell(page, 4).focus();
    await press(page, "Control+Shift+ArrowLeft");
    await expect(cells(page)).toHaveCount(2);
    await expect(cell(page, 1)).toContainText("3 cells hidden");
    await expect(cell(page, 1)).toBeFocused();
    await save(page);
    expect(disk(app).cells.map((c) => (c.metadata as { heading_collapsed?: boolean }).heading_collapsed === true)).toEqual([true, false, true, false, true, false]);
    await press(page, "Control+Shift+ArrowRight");
    await expect(cells(page)).toHaveCount(6);
    await press(page, "z");
    await expect(cells(page)).toHaveCount(2);
    await press(page, "z");
    await expect(cells(page)).toHaveCount(6);
    await press(page, "Shift+z");
    await expect(cells(page)).toHaveCount(2);
  });
  test("in edit mode the keys are the editor's: nothing collapses", async ({ page, app }) => {
    await start(page, app, OUTLINE());
    await cell(page, 2).focus();
    await press(page, "Enter");
    await expect(cell(page, 2).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await press(page, "Control+Shift+ArrowLeft");
    await expect(cells(page)).toHaveCount(6);
  });
});

test.describe("Shift+R draws a Markdown cell beside its source (§3.3)", () => {
  test("the source is on the left, the cell as it reads on the right; again, and it is as before; the file is untouched", async ({ page, app }) => {
    await start(page, app, [md("m", "The fit leaves out the **aborted** tests."), code("a", "a = 1")]);
    await cell(page, 1).focus();
    await expect(cell(page, 1).getByLabel("Markdown source")).toHaveCount(0);
    await press(page, "Shift+r");
    const source = cell(page, 1).getByLabel("Markdown source");
    await expect(source).toContainText("The fit leaves out the **aborted** tests.");
    await expect(cell(page, 1).locator("strong")).toHaveText("aborted");
    const a = await source.boundingBox();
    const b = await cell(page, 1).locator(".md").boundingBox();
    expect(a && b && a.x + a.width <= b.x + 1 && Math.abs(a.y - b.y) < 12).toBe(true);
    await expect(unsaved(page)).toHaveCount(0);
    // R alone is still "raw"; on a code cell Shift+R changes nothing.
    await cell(page, 2).focus();
    await press(page, "Shift+r");
    await expect(cells(page).nth(1).getByLabel("Markdown source")).toHaveCount(0);
    await cell(page, 1).focus();
    await press(page, "Shift+r");
    await expect(cell(page, 1).getByLabel("Markdown source")).toHaveCount(0);
    await expect(cell(page, 1).locator("strong")).toHaveText("aborted");
  });
  test("a cell being edited shows the source field and the cell as it reads, side by side", async ({ page, app }) => {
    await start(page, app, [md("m", "plain text")]);
    await cell(page, 1).focus();
    await press(page, "Shift+r", "Enter");
    const field = cell(page, 1).getByRole("textbox", { name: "Markdown source" });
    await expect(field).toBeFocused();
    await page.keyboard.type(" **bold**");
    await expect(cell(page, 1).locator("strong")).toHaveText("bold");
  });
});

test.describe("Restart and run all, Restart and clear outputs (§3.4)", () => {
  const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Notebook actions" });
  const WITH_OUTPUT = (): Cell[] => [code("a", "a = 1", 1), md("n", "note"), code("b", "b = 2", 2)];
  test("Restart and run all asks in its own words, then restarts and runs every code cell in order", async ({ page, app }) => {
    const seen = rpc(page);
    await start(page, app, WITH_OUTPUT());
    const dialog = page.getByRole("alertdialog", { name: "Restart the kernel and run all cells?" });
    await toolbar(page).getByRole("button", { name: "Restart and run all" }).click();
    await expect(dialog).toContainText("and run all cells? All variables will be lost.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    expect(seen.filter((call) => call.method === "notebook.restart")).toHaveLength(0);
    await toolbar(page).getByRole("button", { name: "Restart and run all" }).click();
    await dialog.getByRole("button", { name: "Restart and run all" }).click();
    await expect.poll(() => seen.filter((call) => call.method === "notebook.run").map((c) => c.params.cellId)).toEqual(["a", "b"]);
    const order = seen.map((call) => call.method).filter((m) => m === "notebook.restart" || m === "notebook.run");
    expect(order).toEqual(["notebook.restart", "notebook.run", "notebook.run"]);
  });
  test("Restart and clear outputs asks, restarts, and empties every output", async ({ page, app }) => {
    const seen = rpc(page);
    await start(page, app, WITH_OUTPUT());
    await expect(cell(page, 1).getByRole("group", { name: "Output of cell 1" })).toBeVisible();
    await toolbar(page).getByRole("button", { name: "Restart and clear outputs" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Restart the kernel and clear all outputs?" });
    await expect(dialog).toContainText("and clear all outputs? All variables will be lost.");
    await dialog.getByRole("button", { name: "Restart and clear outputs" }).click();
    await expect.poll(() => seen.filter((call) => call.method === "notebook.restart").length).toBe(1);
    await expect(page.getByRole("group", { name: /^Output of cell/ })).toHaveCount(0);
    await save(page);
    expect(disk(app).cells.every((c) => ((c as Cell & { outputs?: unknown[] }).outputs ?? []).length === 0)).toBe(true);
  });
  test("Do not ask me again: remembered in the configuration, 0 0 and the toolbar then act at once; Settings forgets it", async ({ page, app }) => {
    const seen = rpc(page);
    await start(page, app, WITH_OUTPUT());
    const restarts = () => seen.filter((call) => call.method === "notebook.restart").length;
    await toolbar(page).getByRole("button", { name: "Restart and run all" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Restart the kernel and run all cells?" });
    const box = dialog.getByRole("checkbox", { name: "Do not ask me again" });
    await expect(box).not.toBeChecked();
    await box.check();
    await dialog.getByRole("button", { name: "Restart and run all" }).click();
    await expect.poll(restarts).toBe(1);
    await expect.poll(async () => ((await app.call("notebook.permissions.list", {})) as { permissions: { kind: string; scope: string }[] }).permissions).toEqual([
      expect.objectContaining({ kind: "restart", scope: "everywhere" }),
    ]);
    await cell(page, 1).focus();
    await press(page, "0", "0");
    await expect.poll(restarts).toBe(2);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await toolbar(page).getByRole("button", { name: "Restart and clear outputs" }).click();
    await expect.poll(restarts).toBe(3);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    // Settings lists it next to the other remembered permissions, and Forget makes the question come back.
    await openApp(page, app, "#/settings/tools");
    await page.getByRole("button", { name: "Forget: restart the kernel everywhere", exact: true }).click();
    await expect(page.getByText("Nothing remembered", { exact: true })).toBeVisible();
    await openApp(page, app, "#/notebook");
    await expect(cells(page)).toHaveCount(3);
    await cell(page, 1).focus();
    await press(page, "0", "0");
    await expect(page.getByRole("alertdialog", { name: "Restart the kernel?" })).toBeVisible();
  });
});
