import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { Kernel, NbOutput } from "@kinquiria/workbench-server";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { openEditor, sourceOf } from "./notebook-cells.ts";
import { seedNotebookParity } from "./notebook-parity.ts";

/**
 * The open-notebooks tab bar and one document per tab (ADR-0050, ADR-0051): switching tabs loses nothing of
 * the others, a run goes on in its own notebook and saves there, closing with unsaved edits asks.
 * The project holds coupon-cleaning.ipynb (opens by itself, first by name) and fatigue-sn-fit.ipynb.
 */

const CLEANING = "coupon-cleaning.ipynb";
const FIT = "fatigue-sn-fit.ipynb";
const diskOf = (app: LibraryApp, name: string) =>
  readFileSync(join(app.fixture.projectDir, "analysis", name), "utf8");

/** A kernel whose `GATE` cells print, then wait for the test to let them end. */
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

const tabs = (page: Page) => page.getByRole("tablist", { name: "Open notebooks" });
const tab = (page: Page, name: string) => tabs(page).getByRole("tab", { name: new RegExp(`^${name.replace(".", "\\.")}`) });
const tree = (page: Page) => page.getByRole("tree", { name: "Notebooks", exact: true });
const unsaved = (page: Page) => page.getByRole("img", { name: "Unsaved changes" });

async function start(page: Page, app: LibraryApp) {
  await seedNotebookParity(app);
  await openApp(page, app, "#/notebook");
  await expect(tab(page, CLEANING)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(1)).toBeVisible();
}
async function openFit(page: Page) {
  await tree(page).getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
  await expect(tab(page, FIT)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("main", { name: "Notebook fatigue-sn-fit" })).toBeVisible();
}
async function typeIn(page: Page, text: string) {
  const source = await openEditor(page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(1));
  await expect(source).toBeFocused();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
}

test("opening a notebook from the list opens a tab, or shows the one already open", async ({ page, app }) => {
  await start(page, app);
  await expect(tabs(page).getByRole("tab")).toHaveCount(1);
  await openFit(page);
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await expect(tab(page, CLEANING)).toHaveAttribute("aria-selected", "false");
  await expect(page.getByRole("img", { name: `Close ${FIT}` })).toBeVisible();
  await tree(page).getByRole("treeitem", { name: /^coupon-cleaning/ }).click();
  await expect(tab(page, CLEANING)).toHaveAttribute("aria-selected", "true");
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await expect(page.getByRole("main", { name: "Notebook coupon-cleaning" })).toBeVisible();
});

test("an edit survives showing another tab, and the other notebook is not unsaved", async ({ page, app }) => {
  await start(page, app);
  await typeIn(page, "\n# MARK");
  await expect(unsaved(page)).toBeVisible();
  const before = diskOf(app, CLEANING);
  await openFit(page);
  // The mark is on the tab of the notebook that has changes, and on no other.
  await expect(tab(page, FIT).getByRole("img", { name: "Unsaved changes" })).toHaveCount(0);
  await expect(tab(page, CLEANING).getByRole("img", { name: "Unsaved changes" })).toBeVisible();
  await tab(page, CLEANING).click();
  await expect(page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(1).locator("pre.src, .ed-monaco.is-cell .view-lines")).toContainText("# MARK");
  await expect(unsaved(page)).toBeVisible();
  expect(diskOf(app, CLEANING)).toBe(before);
});

test("a run goes on in its own notebook while another is shown, and is saved there", async ({ page, app }) => {
  await start(page, app);
  await typeIn(page, "\n# GATE");
  await page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(1).getByRole("button", { name: "Run cell" }).first().click();
  await expect(page.getByRole("group", { name: "Output of cell 2" })).toContainText("started");
  const fit = diskOf(app, FIT);
  await openFit(page);
  // The run is not shown here: this notebook is not running.
  await expect(page.getByRole("button", { name: "Cancel run" })).toHaveCount(0);
  release();
  // The run ended while the other tab was shown: its outputs reach its own file, and nothing else is written.
  await expect.poll(() => diskOf(app, CLEANING)).toContain("finished");
  expect(diskOf(app, CLEANING)).toContain("# GATE");
  expect(diskOf(app, FIT)).toBe(fit);
  await tab(page, CLEANING).click();
  await expect(page.getByRole("group", { name: "Output of cell 2" })).toContainText("finished");
  await expect(unsaved(page)).toHaveCount(0);
});

test("a run still going shows its state when its tab is shown again", async ({ page, app }) => {
  await start(page, app);
  await typeIn(page, "\n# GATE");
  await page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(1).getByRole("button", { name: "Run cell" }).first().click();
  await expect(page.getByRole("button", { name: "Cancel run" })).toBeVisible();
  await openFit(page);
  await tab(page, CLEANING).click();
  await expect(page.getByRole("button", { name: "Cancel run" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Output of cell 2" })).toContainText("started");
  release();
  await expect(page.getByRole("group", { name: "Output of cell 2" })).toContainText("finished");
});

test("closing a tab with unsaved edits asks first; a clean one closes at once", async ({ page, app }) => {
  await start(page, app);
  await openFit(page);
  await tab(page, CLEANING).click();
  await typeIn(page, "\n# MARK");
  await expect(unsaved(page)).toBeVisible();
  const dialog = page.getByRole("alertdialog", { name: "Leave without saving?" });

  await page.getByRole("img", { name: `Close ${CLEANING}` }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tab(page, CLEANING)).toBeVisible();
  await expect(unsaved(page)).toBeVisible();

  await page.getByRole("img", { name: `Close ${CLEANING}` }).click();
  await dialog.getByRole("button", { name: "Discard changes" }).click();
  await expect(tab(page, CLEANING)).toHaveCount(0);
  // The other tab is shown now, with nothing unsaved.
  await expect(tab(page, FIT)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("main", { name: "Notebook fatigue-sn-fit" })).toBeVisible();
  expect(diskOf(app, CLEANING)).not.toContain("# MARK");

  // Reopened, the edit is gone.
  await tree(page).getByRole("treeitem", { name: /^coupon-cleaning/ }).click();
  await expect(page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(1).locator("pre.src, .ed-monaco.is-cell .view-lines")).not.toContainText("# MARK");

  // Nothing unsaved: it closes without asking, and the last tab closed leaves none shown.
  await page.getByRole("img", { name: `Close ${CLEANING}` }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("img", { name: `Close ${FIT}` }).click();
  await expect(tabs(page)).toHaveCount(0);
  await expect(page.getByText("Choose a notebook in the list to open it here.")).toBeVisible();
});

test("the tab bar is operable by keyboard", async ({ page, app }) => {
  await start(page, app);
  await openFit(page);
  const cleaning = tab(page, CLEANING);
  const fit = tab(page, FIT);
  // Only the selected tab is in the tab order.
  await expect(fit).toHaveAttribute("tabindex", "0");
  await expect(cleaning).toHaveAttribute("tabindex", "-1");
  await fit.focus();
  await page.keyboard.press("ArrowRight");
  await expect(cleaning).toBeFocused();
  await expect(cleaning).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("main", { name: "Notebook coupon-cleaning" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(fit).toBeFocused();
  await expect(fit).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(cleaning).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(fit).toBeFocused();
  // Delete closes the focused tab.
  await page.keyboard.press("Delete");
  await expect(fit).toHaveCount(0);
  await expect(cleaning).toHaveAttribute("aria-selected", "true");
});
