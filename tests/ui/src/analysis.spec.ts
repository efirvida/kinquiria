import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { ASK_RUN, askInDock, dock, menu, notebookAgent, openNotebook, seedAnalysis } from "./analysis-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { cellAt, cellMenu, choose, outputAt, toolbar, unsavedMark } from "./notebook-cells.ts";
import { FIT_PATH } from "./notebook-parity.ts";

/**
 * What a person does in Analysis with a kernel that is a real process (the interpreter of the fake pixi, fake-python.ts): the kernel's life,
 * help, long outputs, a missing package, the details of a run, the plots, and the agent's cells and questions (notebook.html).
 */
test.use({ environments: true });

async function open(page: Page, app: LibraryApp, screen = "notebook") {
  await seedAnalysis(app, screen);
  await openApp(page, app, "#/notebook");
  await openNotebook(page);
}
const kernel = async (app: LibraryApp) => ((await app.call("notebook.read", { path: FIT_PATH })) as { kernel: { running?: boolean; environment?: string } }).kernel;
/** Puts this text in the place of a cell's, as a person does. */
async function write(page: Page, n: number, text: string) {
  await cellAt(page, n).focus();
  await page.keyboard.press("Enter");
  await expect(cellAt(page, n).getByRole("textbox", { name: "Python source" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

test.describe("the kernel's life", () => {
  test("a kernel that stopped by itself says so in the notebook, and Run all starts it again", async ({ page, app }) => {
    await open(page, app, "notebook stopped");
    const notice = page.getByRole("region", { name: "About this notebook" });
    await expect(notice).toContainText("The kernel stopped after 30 minutes without use");
    await expect(toolbar(page)).toContainText("fatigue-fe · stopped");
    await expect(dock(page).getByText("The kernel is stopped, so it holds no variables.")).toBeVisible();
    await notice.getByRole("button", { name: "Run all" }).click();
    await expect(notice).toHaveCount(0);
    await expect(outputAt(page, 2)).toContainText("ok");
    await expect(toolbar(page)).toContainText("fatigue-fe · idle");
  });

  test("Stop and free the memory asks, and the next run starts the kernel again", async ({ page, app }) => {
    await open(page, app);
    await expect(dock(page).getByRole("table", { name: "Variables" })).toBeVisible();
    await menu(page, "Where this runs", "Stop and free the memory…");
    const ask = page.getByRole("alertdialog", { name: "Stop the kernel?" });
    await expect(ask).toContainText("It starts again by itself with the next run.");
    await ask.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(toolbar(page)).toContainText("fatigue-fe · stopped");
    // The person stopped it: no notice explains it.
    await expect(page.getByRole("region", { name: "About this notebook" })).toHaveCount(0);
    expect((await kernel(app)).running).toBe(false);
    await cellAt(page, 2).getByRole("button", { name: "Run cell" }).click();
    await expect(toolbar(page)).toContainText("fatigue-fe · idle");
  });

  test("another environment is used after the running kernel stops", async ({ page, app }) => {
    await app.call("environments.create", { name: "stats", packages: ["python"], makeDefault: false });
    await open(page, app);
    await menu(page, "Where this runs");
    await choose(page, "Use another environment", "stats");
    await page.getByRole("alertdialog", { name: "Stop the kernel?" }).getByRole("button", { name: "Stop", exact: true }).click();
    await expect(toolbar(page)).toContainText("stats");
    expect((await kernel(app)).environment).toBe("stats");
  });
});

test.describe("writing", () => {
  test("Shift+Tab after a name shows its help; Escape closes it and then leaves the cell", async ({ page, app }) => {
    await open(page, app);
    await write(page, 3, "np.polyfit(");
    await page.keyboard.press("Shift+Tab");
    const help = cellAt(page, 3).getByRole("note", { name: "Help on np.polyfit" });
    await expect(help).toContainText("Least squares polynomial fit.");
    await expect(help).toBeInViewport({ ratio: 0.95 });
    await page.keyboard.press("Escape");
    await expect(help).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(cellAt(page, 3)).toBeFocused();
  });

  test("a cell whose text changed since it ran says so", async ({ page, app }) => {
    await open(page, app);
    await write(page, 2, "a = 1");
    await page.keyboard.press("Control+Enter");
    await expect(outputAt(page, 2)).toContainText("ok");
    await expect(cellAt(page, 2).getByText("changed since")).toHaveCount(0);
    await write(page, 2, "a = 2");
    await expect(cellAt(page, 2).getByText("changed since")).toBeVisible();
  });

  test("Ctrl+Shift+H lists the commands and their keys, and finds one", async ({ page, app }) => {
    await open(page, app);
    await page.keyboard.press("Control+Shift+h");
    const dialog = page.getByRole("dialog", { name: "Help" });
    await expect(dialog.getByRole("searchbox", { name: "Find a command" })).toBeFocused();
    await page.keyboard.type("merge");
    await expect(dialog.locator("dt")).toHaveText(["Merge the selected cells", "Merge with the one above", "Merge with the one below"]);
    await page.keyboard.type("xyz");
    await expect(dialog.getByText("No command matches.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
  });

  test("the menus change a cell's kind, and split and merge", async ({ page, app }) => {
    await open(page, app);
    await cellAt(page, 5).focus();
    await write(page, 5, "x = 1\ny = 2");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("End");
    await cellMenu(page, 5, "Merge and split", "Split at the cursor");
    await expect(page.getByRole("region", { name: /^Code cell/ })).toHaveCount(5);
    await page.keyboard.press("Escape");
    await cellMenu(page, 6, "Merge and split", "Merge with the one above");
    await expect(page.getByRole("region", { name: /^Code cell/ })).toHaveCount(4);
    await cellMenu(page, 5, "Change to", "Plain text");
    await expect(cellAt(page, 5)).toHaveAccessibleName(/^Plain text cell/);
    await cellMenu(page, 5, "Edit", "Undo");
    await expect(cellAt(page, 5)).toHaveAccessibleName(/^Code cell 5/);
  });
});

test.describe("what a run leaves", () => {
  test("a long output is a box that scrolls; Shift+O shows it whole", async ({ page, app }) => {
    await open(page, app);
    await write(page, 2, "LONG");
    await page.keyboard.press("Control+Enter");
    const box = outputAt(page, 2).getByLabel("Long output of cell 2");
    await expect(box).toBeVisible();
    await expect(outputAt(page, 2)).toContainText("more lines.");
    expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true);
    await cellAt(page, 2).focus();
    await page.keyboard.press("Shift+o");
    await expect(box).toHaveCount(0);
    await expect(outputAt(page, 2)).toContainText("step 40");
  });

  test("a module that is missing leads to Environments, with the question to add it open", async ({ page, app }) => {
    await open(page, app);
    await write(page, 2, "import meshio");
    await page.keyboard.press("Control+Enter");
    await outputAt(page, 2).getByRole("link", { name: "Add meshio to fatigue-fe…" }).click();
    const ask = page.getByRole("main", { name: "Environment fatigue-fe" }).getByRole("group", { name: "Add meshio to fatigue-fe?" });
    await ask.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("table", { name: "Installed packages" }).getByRole("row", { name: /^meshio/ })).toBeVisible();
  });

  test("the time of a run opens its details, also from the menu", async ({ page, app }) => {
    await open(page, app);
    const details = cellAt(page, 3).getByRole("group", { name: "Run details of cell 3" });
    await cellAt(page, 3).getByRole("button", { name: /Run details$/ }).click();
    await expect(details).toContainText("fatigue-fe, Python 3.12.4, packages e7f3a91c");
    await expect(details).toContainText("residuals.csv");
    // What the cell wrote is a table, so a copy of it is kept as it is now, once it is there to be read.
    mkdirSync(join(app.fixture.projectDir, "notebooks"), { recursive: true });
    for (const folder of ["", "notebooks"]) writeFileSync(join(app.fixture.projectDir, folder, "residuals.csv"), "joint,residual\nS01,0.2\n");
    await details.getByRole("button", { name: /^Keep .*residuals\.csv$/ }).click();
    await expect(details.getByRole("status")).toHaveText("Kept");
    await cellAt(page, 3).focus();
    await cellMenu(page, 3, "Output", "Run details");
    await expect(details).toHaveCount(0);
  });

  test("a table is copied as data and a text as text", async ({ page, app, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, app);
    await cellAt(page, 2).getByRole("table").click({ button: "right" });
    await choose(page, "Copy as data");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("BJ-B1-01\tB1\t38.0");
  });

  test("Plots in the dock takes the person to the cell of the figure", async ({ page, app }) => {
    await open(page, app);
    await cellAt(page, 1).focus();
    await dock(page).getByText("Plots", { exact: true }).click();
    await dock(page).getByRole("list", { name: "Plots" }).getByRole("link").first().click();
    await expect(cellAt(page, 3)).toBeFocused();
    await expect(page.locator(".plot").first()).toBeInViewport();
  });
});

test.describe("the agent in a notebook", () => {
  test.use({ agent: { version: 1, steps: [] } });
  test("Discard takes the agent's cell away and Undo brings it back", async ({ page, app }) => {
    await open(page, app);
    const count = await page.getByRole("region", { name: /^Code cell/ }).count();
    await cellAt(page, 5).getByRole("button", { name: "Discard" }).click();
    await expect(page.getByRole("region", { name: /^Code cell/ })).toHaveCount(count - 1);
    await expect(unsavedMark(page)).toHaveCount(1);
    const line = page.getByRole("status").filter({ hasText: "Cell discarded." });
    await expect(line.getByRole("button", { name: "Undo" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(cellAt(page, 5)).toHaveAccessibleName(/written by the agent, not run/);
  });

  test("Ask the agent writes the question about the cell, and sends nothing by itself", async ({ page, app }) => {
    await open(page, app);
    await outputAt(page, 4).getByRole("button", { name: "Ask the agent to fix it" }).click();
    const box = dock(page).getByRole("textbox", { name: "Ask the agent" });
    await expect(box).toBeFocused();
    await expect(box).not.toHaveValue("");
    await expect(dock(page).getByText("Cell 4 of fatigue-sn-fit")).toBeVisible();
    await expect(dock(page).locator(".msg-user")).toHaveCount(0);
  });

  test.describe("when it asks to run its cell", () => {
    test.use({ agent: notebookAgent(ASK_RUN, { approved: true, remember: { scope: "notebook" } }) });

    test("the question is in its tab with the code, the cell it is about is shown, and the answer can be remembered", async ({ page, app }) => {
      await open(page, app);
      await cellAt(page, 1).focus();
      await askInDock(page);
      const card = dock(page).getByRole("group", { name: "Run cell 5 of fatigue-sn-fit?" });
      await expect(card.getByLabel("The code that would run")).toContainText("slopes = [np.polyfit(x[i], y[i], 1)[0] for i in idx]");
      await expect(cellAt(page, 5)).toHaveAccessibleName(/selected$/);
      // While it asks, the cell's own buttons wait for the answer.
      await expect(cellAt(page, 5).getByRole("button", { name: "Discard" })).toHaveCount(0);
      await card.getByRole("checkbox").check();
      await card.getByRole("button", { name: "Allow" }).click();
      await expect(card).toHaveCount(0);
    });
  });
});

test("a notebook changed by another program while it has changes here asks which to keep, and cells wait", async ({ page, app }) => {
  await open(page, app);
  await write(page, 2, "a = 1");
  const path = join(app.fixture.projectDir, FIT_PATH);
  writeFileSync(path, readFileSync(path, "utf8").replace("Batches B1–B3", "Batches B1 to B3"));
  const notice = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
  await expect(notice).toContainText("Cells do not run until you choose.");
  await expect(toolbar(page).getByRole("button", { name: "Run all" })).toBeDisabled();
  await notice.getByRole("button", { name: "Reload theirs" }).click();
  await expect(cellAt(page, 1)).toContainText("Batches B1 to B3");
  await expect(cellAt(page, 2)).toContainText("import pandas");
  await expect(toolbar(page).getByRole("button", { name: "Run all" })).toBeEnabled();
});
