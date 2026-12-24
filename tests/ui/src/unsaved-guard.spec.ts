import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, type ElectronApplication, expect, type Page } from "@playwright/test";
import { makeProjectFolder, root } from "./fixtures.ts";
import type { Kernel, NbOutput } from "@kinquiria/workbench-server";
import { openApp, test } from "./library-app.ts";
import { openEditor } from "./notebook-cells.ts";
import { seedNotebookParity } from "./notebook-parity.ts";

// ADR-0066 settlement 4 for every kind of document (T3.1): a text file, a notebook and a map with unsaved edits are never dropped
// silently, by leaving their view, by switching project or by closing the window. One guard, one dialog (files-close-unsaved.html).

/** A kernel whose `GATE` cells print, then wait for the test to let them end (as notebook-tabs.spec.ts has it). */
let release: () => void = () => undefined;
const gated: Kernel = {
  language: "python",
  async *run(source, signal) {
    const stream = (text: string): NbOutput => ({ output_type: "stream", name: "stdout", text });
    yield stream("started\n");
    if (source.includes("GATE"))
      await new Promise<void>((resolve) => {
        release = resolve;
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
    yield stream("finished\n");
  },
};
test.use({ kernel: gated });

/** The mark of a notebook's tab; a map says it in its bar. */
const unsaved = (page: Page) => page.locator(".tab .mod-dot").or(page.getByText(/^Not saved/));
const ask = (page: Page) => page.getByRole("alertdialog");
const cell = (page: Page) => page.getByRole("region", { name: /^Code cell/ }).first();
const NOTEBOOK = "analysis/study.ipynb";
const MAP = "maps/study.canvas";

/** Types at the end of the first code cell, as a person does. */
async function typeInNotebook(page: Page, text: string) {
  const editor = await openEditor(cell(page));
  await expect(editor).toBeFocused();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
  await expect(unsaved(page).first()).toBeVisible();
}
/** Adds a group to the open map: an edit that is not saved. */
async function editMap(page: Page) {
  const groups = await page.locator(".react-flow__node-group").count();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Group", exact: true }).click();
  await expect(page.locator(".react-flow__node-group")).toHaveCount(groups + 1);
  await expect(unsaved(page)).toBeVisible();
}

// --- Leaving the view for another one on the rail, in the browser ---

test("leaving Analysis for another activity and coming back keeps the open notebook and its unsaved cells", async ({ page, app }) => {
  await seedNotebookParity(app);
  await openApp(page, app, "#/notebook");
  await expect(cell(page)).toBeVisible();
  await typeInNotebook(page, "\n# KEPT");
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page.getByRole("tablist", { name: "Open files" })).toHaveCount(0);
  await page.getByRole("link", { name: "Analysis", exact: true }).click();
  await expect(page.getByRole("tablist", { name: "Open files" }).locator(".mod-dot")).toBeVisible();
  await expect(page.getByText("# KEPT")).toBeVisible();
  const disk = readFileSync(join(app.fixture.projectDir, "analysis", "coupon-cleaning.ipynb"), "utf8");
  expect(disk).not.toContain("# KEPT");
});

test("a run still going when the Analysis place is left goes on, and its outputs are there when the view is shown again", async ({ page, app }) => {
  await seedNotebookParity(app);
  await openApp(page, app, "#/notebook");
  const second = page.getByRole("region", { name: /^(Code|Text|Plain text) cell/ }).nth(1);
  const editor = await openEditor(second);
  await expect(editor).toBeFocused();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n# GATE");
  await second.getByRole("button", { name: "Run cell" }).first().click();
  await expect(page.getByRole("button", { name: "Interrupt kernel" })).toBeEnabled();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  release();
  await page.getByRole("link", { name: "Analysis", exact: true }).click();
  await expect(page.getByLabel("Output of cell 2")).toContainText("finished");
  await expect(page.getByRole("button", { name: "Interrupt kernel" })).toBeDisabled();
});

test("leaving Maps for another activity and coming back keeps the open map and its unsaved edit", async ({ page, app }) => {
  await openApp(page, app, "#/map");
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  const nodes = await page.locator(".react-flow__node").count();
  await editMap(page);
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("link", { name: "Notes", exact: true }).click();
  await page.getByRole("tree", { name: "Maps", exact: true }).getByRole("treeitem", { name: "fatigue" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(nodes + 1);
  await expect(unsaved(page)).toBeVisible();
});

// --- The desktop: switching project and closing the window, in the real app (Electron, headless) ---

const appDir = `${root}packages/workbench-app`;
const executablePath: string = createRequire(`${appDir}/package.json`)("electron");

const NOTEBOOK_JSON = {
  cells: [{ cell_type: "code", id: "one", metadata: {}, execution_count: null, source: ["x = 1"], outputs: [] }],
  metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } },
  nbformat: 4,
  nbformat_minor: 5,
};
const MAP_JSON = { nodes: [{ id: "a", type: "text", text: "Hello", x: 0, y: 0, width: 200, height: 80 }], edges: [] };

interface Desktop {
  app: ElectronApplication;
  page: Page;
  projectDir: string;
  dir: string;
}

async function launch(): Promise<Desktop> {
  const dir = await mkdtemp(join(tmpdir(), "wb-unsaved-guard-"));
  const projectDir = makeProjectFolder(join(dir, "study"));
  mkdirSync(join(projectDir, "analysis"), { recursive: true });
  mkdirSync(join(projectDir, "maps"), { recursive: true });
  writeFileSync(join(projectDir, "notes.txt"), "notes line\n");
  writeFileSync(join(projectDir, NOTEBOOK), JSON.stringify(NOTEBOOK_JSON));
  writeFileSync(join(projectDir, MAP), JSON.stringify(MAP_JSON));
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^ANTHROPIC|^OPENAI|^GEMINI|^WORKBENCH_|^KINQUIRIA_HOME)/i.test(key)) continue;
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  const app = await electron.launch({
    executablePath,
    args: [appDir, "--project", projectDir, ...(process.platform === "linux" ? ["--ozone-platform=headless"] : [])],
    env: { ...env, HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "config"), XDG_CACHE_HOME: join(dir, "cache"), XDG_DATA_HOME: join(dir, "data"), KINQUIRIA_HOME: join(dir, "global"), WORKBENCH_TEST: "1", WORKBENCH_REGISTRY: join(dir, "global", "libraries.json"), ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900));
  await expect(page.getByRole("navigation", { name: "Activities" })).toBeVisible({ timeout: 30_000 });
  return { app, page, projectDir, dir };
}
const closeWindow = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
const alive = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
const go = (page: Page, route: string) => page.evaluate((hash) => { location.hash = hash; }, route);
/** The notebook view, with the offer to create an environment (this machine has no pixi) put aside. */
async function openNotebooks(page: Page) {
  await go(page, "#/notebook");
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(cell(page)).toBeVisible();
}
const switchProject = (page: Page) => page.getByTitle("Switch project", { exact: true }).click();
const chooser = (page: Page) => page.getByRole("heading", { name: "Choose a project" });

async function inDesktop(info: { project: { name: string } }, body: (desktop: Desktop) => Promise<void>) {
  test.skip(info.project.name === "dark", "one launch is enough for the process behaviour; the dialog is compared in both themes by the parity gate");
  const desktop = await launch();
  try {
    await body(desktop);
  } finally {
    await desktop.app.close().catch(() => undefined);
    chmodSync(desktop.projectDir, 0o755);
    await rm(desktop.dir, { recursive: true, force: true });
  }
}

const notebookDisk = (projectDir: string) => readFileSync(join(projectDir, NOTEBOOK), "utf8");
const mapNodes = (projectDir: string): number => JSON.parse(readFileSync(join(projectDir, MAP), "utf8")).nodes.length;

test("a text file unsaved: going to another view by a rail link does not make the window close forget it", { tag: "@real" }, async ({}, info) => {
  await inDesktop(info, async ({ app, page, projectDir }) => {
    await go(page, "#/files");
    await page.getByRole("tree", { name: "Project files" }).getByRole("treeitem", { name: /^notes\.txt/ }).click();
    await page.getByRole("textbox", { name: "notes.txt", exact: true }).focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("T");
    await expect(page.getByRole("tab", { name: /^notes\.txt/ }).locator(".mod-dot")).toBeVisible();
    // The rail link changes the page's address inside the same page: main must not take that for a reload.
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
    await closeWindow(app);
    await expect(ask(page)).toHaveAccessibleName("Save changes to notes.txt?");
    expect(await alive(app)).toBe(1);
    await ask(page).getByRole("button", { name: "Cancel" }).click();
    expect(readFileSync(join(projectDir, "notes.txt"), "utf8")).toBe("notes line\n");
    // Don’t save lets the window go, and writes nothing.
    await closeWindow(app);
    const ended = app.waitForEvent("close");
    // The window goes while the click is still being reported: that is the answer working.
    await ask(page).getByRole("button", { name: "Don’t save" }).click().catch(() => undefined);
    await ended;
    expect(readFileSync(join(projectDir, "notes.txt"), "utf8")).toBe("notes line\n");
  });
});

test("a notebook with unsaved cells: switching project asks; Cancel keeps it, Save all saves it and then the list opens", { tag: "@real" }, async ({}, info) => {
  await inDesktop(info, async ({ page, projectDir }) => {
    await openNotebooks(page);
    await typeInNotebook(page, "\ny = 2");
    await switchProject(page);
    await expect(ask(page)).toHaveAccessibleName("Save changes to study.ipynb?");
    await ask(page).getByRole("button", { name: "Cancel" }).click();
    await expect(chooser(page)).toHaveCount(0);
    await expect(unsaved(page).first()).toBeVisible();
    expect(notebookDisk(projectDir)).not.toContain("y = 2");
    // Another view shown: the question is the same, and Save writes the notebook.
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await switchProject(page);
    await expect(ask(page)).toHaveAccessibleName("Save changes to study.ipynb?");
    await ask(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(chooser(page)).toBeVisible();
    expect(notebookDisk(projectDir)).toContain("y = 2");
  });
});

test("a notebook with unsaved cells: closing the window is held and asks; Save writes it and the window goes", { tag: "@real" }, async ({}, info) => {
  await inDesktop(info, async ({ app, page, projectDir }) => {
    await openNotebooks(page);
    await typeInNotebook(page, "\ny = 2");
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await closeWindow(app);
    await expect(ask(page)).toHaveAccessibleName("Save changes to study.ipynb?");
    expect(await alive(app)).toBe(1);
    await ask(page).getByRole("button", { name: "Cancel" }).click();
    expect(notebookDisk(projectDir)).not.toContain("y = 2");
    await closeWindow(app);
    const ended = app.waitForEvent("close");
    await ask(page).getByRole("button", { name: "Save", exact: true }).click();
    await ended;
    expect(notebookDisk(projectDir)).toContain("y = 2");
  });
});

test("a map with unsaved edits: switching project asks; Cancel keeps it, Save saves it and then the list opens", { tag: "@real" }, async ({}, info) => {
  await inDesktop(info, async ({ page, projectDir }) => {
    await go(page, "#/map");
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    await editMap(page);
    await switchProject(page);
    await expect(ask(page)).toHaveAccessibleName("Save changes to study.canvas?");
    await ask(page).getByRole("button", { name: "Cancel" }).click();
    await expect(chooser(page)).toHaveCount(0);
    await expect(unsaved(page)).toBeVisible();
    expect(mapNodes(projectDir)).toBe(1);
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await switchProject(page);
    await expect(ask(page)).toHaveAccessibleName("Save changes to study.canvas?");
    await ask(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(chooser(page)).toBeVisible();
    expect(mapNodes(projectDir)).toBe(2);
  });
});

test("a map with unsaved edits: closing the window is held and asks; Save writes it and the window goes", { tag: "@real" }, async ({}, info) => {
  await inDesktop(info, async ({ app, page, projectDir }) => {
    await go(page, "#/map");
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    await editMap(page);
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await closeWindow(app);
    await expect(ask(page)).toHaveAccessibleName("Save changes to study.canvas?");
    expect(await alive(app)).toBe(1);
    await ask(page).getByRole("button", { name: "Cancel" }).click();
    expect(mapNodes(projectDir)).toBe(1);
    await closeWindow(app);
    const ended = app.waitForEvent("close");
    await ask(page).getByRole("button", { name: "Save", exact: true }).click();
    await ended;
    expect(mapNodes(projectDir)).toBe(2);
  });
});

test("a text file, a notebook and a map unsaved together are one question that lists all three (#many)", { tag: "@real" }, async ({}, info) => {
  await inDesktop(info, async ({ app, page, projectDir }) => {
    await go(page, "#/files");
    await page.getByRole("tree", { name: "Project files" }).getByRole("treeitem", { name: /^notes\.txt/ }).click();
    await page.getByRole("textbox", { name: "notes.txt", exact: true }).focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("T");
    await expect(page.getByRole("tab", { name: /^notes\.txt/ }).locator(".mod-dot")).toBeVisible();
    await openNotebooks(page);
    await typeInNotebook(page, "\ny = 2");
    await go(page, "#/map");
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    await editMap(page);
    await page.getByRole("link", { name: "Library", exact: true }).click();

    await switchProject(page);
    const dialog = ask(page);
    await expect(dialog).toHaveAccessibleName("3 files have changes that are not saved");
    await expect(dialog.getByRole("list", { name: "Files with unsaved changes" }).getByRole("listitem")).toHaveText(["notes.txt", NOTEBOOK, MAP]);
    await expect(dialog.getByRole("button")).toHaveText(["", "Don’t save", "Cancel", "Save all"]);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // A save that fails in one of them: the question stays, names that one, and nothing is dropped.
    chmodSync(join(projectDir, "maps"), 0o555);
    try {
      await closeWindow(app);
      await ask(page).getByRole("button", { name: "Save all" }).click();
      await expect(ask(page)).toHaveAccessibleName("study.canvas was not saved");
      expect(await alive(app)).toBe(1);
      expect(readFileSync(join(projectDir, "notes.txt"), "utf8")).toContain("T");
      expect(readFileSync(join(projectDir, NOTEBOOK), "utf8")).toContain("y = 2");
      await ask(page).getByRole("button", { name: "Cancel" }).click();
    } finally {
      chmodSync(join(projectDir, "maps"), 0o755);
    }
    // The two that were saved are no longer asked about: only the map is left, in the form for one.
    await closeWindow(app);
    await expect(ask(page)).toHaveAccessibleName("Save changes to study.canvas?");
    const ended = app.waitForEvent("close");
    await ask(page).getByRole("button", { name: "Save", exact: true }).click();
    await ended;
    expect(JSON.parse(readFileSync(join(projectDir, MAP), "utf8")).nodes).toHaveLength(2);
  });
});
