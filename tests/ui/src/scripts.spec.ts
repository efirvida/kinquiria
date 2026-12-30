import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Locator, type Page } from "@playwright/test";
import { ASK_RUN_SCRIPT, askInDock, consoleOf, dock, menu, notebookAgent, openNotebook, openScript, seedAnalysis, settled } from "./analysis-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { choose, closeMark, unsavedMark } from "./notebook-cells.ts";
import { SCRIPT_PATH } from "./notebook-parity.ts";

/**
 * What a person does with a script in Analysis (ADR-0073; analysis.html), with a kernel that is a real process and stands in for Python
 * (fake-python.ts): write, run the file, a block, lines, use the console, look at the results, and never lose text.
 */
test.use({ environments: true });

const file = (app: LibraryApp, path = SCRIPT_PATH) => join(app.fixture.projectDir, path);
const onDisk = (app: LibraryApp, path = SCRIPT_PATH) => readFileSync(file(app, path), "utf8");
const output = (page: Page): Locator => page.getByRole("log", { name: "Console output" });
const ran = (page: Page): Locator => output(page).locator(".an-run");
const editor = (page: Page, name = "fit_sn.py"): Locator => page.getByRole("main").getByRole("textbox", { name, exact: true });
const runButton = (page: Page): Locator => page.getByRole("toolbar", { name: "Run" }).getByRole("button", { name: "Run", exact: true });
const typeIn = async (page: Page, text: string) => {
  await consoleOf(page).getByRole("textbox", { name: "Type Python and press Enter" }).fill(text);
  await page.keyboard.press("Enter");
};
/** Puts this text in the place of the script's, as a person does. */
async function write(page: Page, text: string, name = "fit_sn.py") {
  await editor(page, name).focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}
/** Puts the caret at the start of a line. */
async function toLine(page: Page, line: number) {
  await editor(page).focus();
  await page.keyboard.press("Control+Home");
  for (let at = 1; at < line; at++) await page.keyboard.press("ArrowDown");
}
async function open(page: Page, app: LibraryApp, text?: string) {
  await seedAnalysis(app, "script");
  if (text !== undefined) writeFileSync(file(app), text);
  await openApp(page, app, "#/notebook");
  await openScript(page);
  await expect(page.getByRole("toolbar", { name: "Run" })).toContainText("fatigue-fe · idle");
}

test.describe("writing and running", () => {
  test("Ctrl+Alt+N makes a script to write in; F5 saves it and runs it", async ({ page, app }) => {
    await open(page, app);
    await page.keyboard.press("Control+Alt+n");
    await expect(page.getByRole("tab", { name: "Untitled.py", selected: true })).toBeVisible();
    await expect(editor(page, "Untitled.py")).toBeFocused();
    await page.keyboard.insertText("x = 1");
    await expect(unsavedMark(page)).toHaveCount(1);
    await page.keyboard.press("F5");
    await expect(ran(page)).toContainText("Untitled.py");
    await expect(output(page).locator("pre")).toHaveText("ok");
    await expect(unsavedMark(page)).toHaveCount(0);
    const { scripts } = (await app.call("scripts.list", {})) as { scripts: { path: string }[] };
    const made = scripts.find((one) => one.path.endsWith("Untitled.py"));
    expect(onDisk(app, made?.path)).toBe("x = 1");
  });

  test("a block, a block and on to the next, a line, and a selection run by their keys", async ({ page, app }) => {
    await open(page, app);
    await toLine(page, 13);
    await page.keyboard.press("Control+Enter");
    await expect(ran(page)).toHaveText([/fit_sn\.py, lines 10 to 15/]);
    await expect(output(page)).toContainText("b = -0.088");
    await page.keyboard.press("Shift+Enter");
    await expect(ran(page)).toHaveCount(2);
    // The caret went on to the next block, which is the one that runs now.
    await page.keyboard.press("Control+Enter");
    await expect(ran(page).nth(2)).toContainText("fit_sn.py, lines 17 to 21");
    await toLine(page, 11);
    await page.keyboard.press("F9");
    await page.keyboard.press("F9");
    await expect(ran(page).nth(3)).toContainText("fit_sn.py, line 11");
    await expect(ran(page).nth(4)).toContainText("fit_sn.py, line 12");
    await toLine(page, 7);
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("F9");
    await expect(ran(page).nth(5)).toContainText("fit_sn.py, lines 7 to 8");
    await settled(page);
  });

  test("Tab and Shift+Tab ask the console's kernel about names", async ({ page, app }) => {
    await open(page, app, "x = 1\n");
    await runButton(page).click();
    await expect(output(page)).toContainText("ok");
    await write(page, "np.polyfit(");
    await page.keyboard.press("Shift+Tab");
    const help = page.getByRole("note", { name: "Help on np.polyfit" });
    await expect(help).toContainText("Least squares polynomial fit.");
    await expect(help).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(help).toHaveCount(0);
    // The list may open by itself at a name, and then Tab accepts what it offers: it is written again until Tab is what opens it.
    await expect(async () => {
      await write(page, "np.poly(");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      await expect(page.locator(".suggest-widget .monaco-list-row").first()).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15_000 });
  });

  test("Arguments and folder are kept for the file and given to it", async ({ page, app }) => {
    await open(page, app, "ARGV\n");
    await menu(page, "Ways to run", "Arguments and folder…");
    const dialog = page.getByRole("dialog", { name: "Arguments and folder" });
    await expect(dialog.getByRole("textbox", { name: "Folder it runs in" })).toHaveValue("the project folder");
    await dialog.getByRole("textbox", { name: "Arguments" }).fill('--batch "B 1');
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await dialog.getByRole("textbox", { name: "Arguments" }).fill('--batch "B 1"');
    await dialog.getByRole("textbox", { name: "Folder it runs in" }).fill("analysis");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);
    await runButton(page).click();
    await expect(output(page)).toContainText('{"args":["--batch","B 1"],"folder":"analysis"}');
    await menu(page, "Ways to run", "Arguments and folder…");
    await expect(dialog.getByRole("textbox", { name: "Folder it runs in" })).toHaveValue("analysis");
  });
});

test.describe("the console", () => {
  test("runs what is typed, brings it back with the arrows, answers input() and clears", async ({ page, app }) => {
    await open(page, app);
    await typeIn(page, 'valid["batch"].value_counts()');
    await expect(output(page)).toContainText("dtype: int64");
    await typeIn(page, 'name = input("Operator initials: ")');
    const answer = output(page).getByRole("textbox");
    await answer.fill("EF");
    await answer.press("Enter");
    await expect(output(page)).toContainText("got EF");
    const line = consoleOf(page).getByRole("textbox", { name: "Type Python and press Enter" });
    await line.fill("draft");
    await line.press("ArrowUp");
    await expect(line).toHaveValue('name = input("Operator initials: ")');
    await line.press("ArrowUp");
    await expect(line).toHaveValue('valid["batch"].value_counts()');
    await line.press("ArrowDown");
    await line.press("ArrowDown");
    await expect(line).toHaveValue("draft");
    await consoleOf(page).getByRole("button", { name: "Clear" }).click();
    await expect(output(page)).toBeEmpty();
  });

  test("Stop ends what runs and what waits; the status bar says it meanwhile", async ({ page, app }) => {
    await open(page, app, "# WAIT\n");
    await runButton(page).click();
    await expect(output(page)).toContainText("waiting");
    await typeIn(page, "after = 1");
    const status = page.getByRole("contentinfo", { name: "Status bar" });
    await expect(status).toContainText("fit_sn.py is running, 1 is waiting");
    await expect(page.getByRole("toolbar", { name: "Run" })).toContainText("fatigue-fe · running");
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await settled(page);
    await expect(status).not.toContainText("running");
    await expect(ran(page).first()).toContainText("stopped");
  });

  test("leaving Analysis while it runs loses nothing of the console", async ({ page, app }) => {
    await open(page, app, "# WAIT\n");
    await runButton(page).click();
    await expect(output(page)).toContainText("waiting");
    await page.getByRole("link", { name: "Files" }).click();
    await page.getByRole("link", { name: "Analysis" }).click();
    await expect(output(page)).toContainText("waiting");
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await settled(page);
  });

  test("a script can have a console of its own, and go back to the shared one", async ({ page, app }) => {
    await open(page, app);
    await typeIn(page, "a = 1");
    await expect(ran(page)).toHaveCount(1);
    await menu(page, "Where this runs", "New console");
    await expect(output(page)).toBeEmpty();
    await menu(page, "Where this runs");
    await choose(page, "Use another console", "Console 1");
    await expect(ran(page)).toHaveCount(1);
  });
});

test.describe("errors", () => {
  test("an error of the file, and of some of its lines, leads to its line", async ({ page, app }) => {
    await open(page, app, "a = 1\n\n# %% Check\nb = 2\nraise ValueError()\n");
    await runButton(page).click();
    await expect(output(page)).toContainText("at line 5 of fit_sn.py");
    await output(page).getByRole("button", { name: "Go to line 5" }).click();
    await page.keyboard.insertText("X");
    await page.keyboard.press("Control+z");
    await consoleOf(page).getByRole("button", { name: "Clear" }).click();
    await expect(output(page)).toHaveText("");
    await toLine(page, 4);
    await page.keyboard.press("Control+Enter");
    await expect(output(page)).toContainText("at line 5 of fit_sn.py");
    await page.keyboard.press("Control+Home");
    await output(page).getByRole("button", { name: "Go to line 5" }).click();
    await editor(page).focus();
    await page.keyboard.insertText("# ");
    await page.keyboard.press("Control+s");
    await expect.poll(() => onDisk(app).split("\n")[4]).toBe("# raise ValueError()");
  });

  test.describe("with an agent", () => {
    test.use({ agent: { version: 1, steps: [] } });
    test("a module that is missing leads to Environments, and the agent can be asked", async ({ page, app }) => {
      await open(page, app, "import meshio\n");
      await runButton(page).click();
      await expect(output(page).getByRole("link", { name: "Add meshio to fatigue-fe…" })).toBeVisible();
      await typeIn(page, "raise");
      await output(page).getByRole("button", { name: "Ask the agent to fix it" }).click();
      await expect(dock(page).getByRole("textbox", { name: "Ask the agent" })).toHaveValue("Fix the error of what I ran in the console.");
    });
  });
});

test.describe("results", () => {
  test("plots go back and forth, are kept, and become a note", async ({ page, app }) => {
    await open(page, app);
    await runButton(page).click();
    await expect(dock(page).getByText("1 of 1")).toBeVisible();
    await expect(dock(page).getByRole("table", { name: "Variables" })).toBeVisible();
    await runButton(page).click();
    await expect(dock(page).getByText("2 of 2")).toBeVisible();
    // Dark ink on nothing: the figure has a light ground under it in both themes.
    await expect(dock(page).locator("figure.plot")).toHaveClass(/needs-light/);
    await expect(dock(page).locator("figure.plot")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await dock(page).getByRole("button", { name: "Previous plot" }).click();
    await expect(dock(page).getByText("1 of 2")).toBeVisible();
    await dock(page).getByRole("button", { name: "Keep", exact: true }).click();
    await expect(dock(page).getByText("Kept")).toBeVisible();
    await dock(page).getByRole("button", { name: "Next plot" }).click();
    await dock(page).getByRole("button", { name: "Make a note" }).click();
    const dialog = page.getByRole("dialog", { name: "New note" });
    await expect(dialog).toContainText(/About the plot of fit_sn\.py, run at \d+:\d+\. The plot is kept with it\./);
    await dialog.getByRole("textbox", { name: "Title" }).fill("The S-N curve");
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(dock(page).getByText("Kept")).toBeVisible();
    const notes = layoutPath(app.fixture.projectDir, "notes");
    expect(readdirSync(notes).map((name) => readFileSync(join(notes, name), "utf8")).join("\n")).toContain("The S-N curve");
  });

  test("a clean start asks when variables would be lost, and the runs of the file say which one it was", async ({ page, app }) => {
    await open(page, app);
    // There is nothing to lose yet: it runs at once.
    await menu(page, "Ways to run", "Run the file from a clean start…");
    await expect(output(page)).toContainText("b = -0.088");
    await settled(page);
    await menu(page, "Ways to run", "Run the file from a clean start…");
    const ask = page.getByRole("alertdialog", { name: "Restart and run the file?" });
    await expect(ask).toContainText("The 6 variables of the console are lost. Then the file runs from the first line.");
    await ask.getByRole("button", { name: "Restart and run" }).click();
    await expect(ran(page)).toHaveCount(2);
    await settled(page);
    await runButton(page).click();
    await expect(ran(page)).toHaveCount(3);
    await settled(page);
    await menu(page, "More", "Runs of this file…");
    const runs = page.getByRole("dialog", { name: "Runs of fit_sn.py" }).getByRole("table", { name: "Runs" }).locator("tbody tr");
    await expect(runs).toHaveText([/The file(?!,).*Finished/, /The file, clean start.*Finished/, /The file, clean start.*Finished/]);
  });
});

test.describe("one text", () => {
  test("a script open in Files and in Analysis is one text, and only the last tab asks", async ({ page, app }) => {
    await open(page, app, "a = 1\n");
    await write(page, "a = 2\n");
    await menu(page, "More", "Show in Files");
    const viewer = page.getByRole("main", { name: "File viewer" });
    await expect(viewer.getByText("a = 2")).toBeVisible();
    await viewer.getByRole("textbox", { name: "fit_sn.py" }).focus();
    await page.keyboard.press("Control+Home");
    await page.keyboard.insertText("b = 3\n");
    // Analysis still has it: closing the tab here loses nothing, so it does not ask.
    await viewer.getByRole("tab", { name: /^fit_sn\.py/ }).press("Delete");
    await expect(viewer.getByRole("tab", { name: /^fit_sn\.py/ })).toHaveCount(0);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await page.getByRole("link", { name: "Analysis" }).click();
    await expect(page.getByRole("main").getByText("b = 3")).toBeVisible();
    await closeMark(page, "fit_sn.py").click();
    const ask = page.getByRole("alertdialog", { name: "Save changes to fit_sn.py?" });
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("tab", { name: /^fit_sn\.py/ })).toBeVisible();
    await closeMark(page, "fit_sn.py").click();
    await ask.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("tab", { name: /^fit_sn\.py/ })).toHaveCount(0);
    expect(onDisk(app)).toBe("b = 3\na = 2\n");
  });

  test("a file changed outside does not run over the person's text until they choose", async ({ page, app }) => {
    await open(page, app, "a = 1\n");
    await write(page, "mine = 1\n");
    writeFileSync(file(app), "theirs = 1\n");
    const notice = page.getByRole("region", { name: "About this script" }).or(page.getByRole("alert", { name: "About this script" }));
    await expect(notice).toContainText("The file does not run until you choose.");
    await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();
    await notice.getByRole("button", { name: "Keep mine (overwrite)" }).click();
    await expect.poll(() => onDisk(app)).toBe("mine = 1\n");
    await expect(notice).toHaveCount(0);
    // A clean text takes the other version by itself.
    writeFileSync(file(app), "theirs = 2\n");
    await expect(page.getByRole("main").getByText("theirs = 2")).toBeVisible();
  });

  test("Files opens a script in Analysis; a copy as a notebook opens beside it", async ({ page, app }) => {
    await seedAnalysis(app, "script");
    await openApp(page, app, "#/files");
    const tree = page.getByRole("tree");
    await tree.getByRole("treeitem", { name: "analysis" }).click();
    await tree.getByRole("treeitem", { name: "fit_sn.py" }).click();
    await page.getByRole("button", { name: "Open in Analysis" }).click();
    await page.getByRole("alertdialog", { name: "Open in Analysis?" }).getByRole("button", { name: "Open in Analysis" }).click();
    await expect(page.getByRole("tab", { name: "fit_sn.py", selected: true })).toBeVisible();
    await menu(page, "More", "Copy as a notebook");
    await expect(page.getByRole("main", { name: "Notebook fit_sn" })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Code cell/ })).toHaveCount(4);
    // The tabs of both kinds come back after a reload, in their order.
    await page.reload();
    await expect(page.getByRole("tablist", { name: "Open files" }).getByRole("tab")).toHaveText([/fit_sn\.py/, /fit_sn\.ipynb/]);
  });
});

test.describe("the agent", () => {
  test.use({ agent: notebookAgent(ASK_RUN_SCRIPT) });
  test("asks to run the script; allowing says that it runs", async ({ page, app }) => {
    await open(page, app);
    await openNotebook(page);
    await openScript(page);
    await askInDock(page, "Run it");
    const card = dock(page).getByRole("group", { name: "Run fit_sn.py?" });
    await expect(card).toContainText("It runs in the console, in fatigue-fe, with your own permissions.");
    await expect(card.getByRole("group", { name: "What would run" })).toHaveText("fit_sn.py, 21 lines");
    await card.getByRole("checkbox", { name: "Don’t ask again to run scripts" }).check();
    await expect(card.getByRole("combobox")).toHaveText(/in this script/);
    await card.getByRole("checkbox").uncheck();
    await card.getByRole("button", { name: "Allow" }).click();
    await expect(dock(page).getByText("Allowed. fit_sn.py is running.")).toBeVisible();
  });
});

test.describe("jobs", () => {
  const jobs = (page: Page): Locator => dock(page).getByRole("region", { name: "Jobs of this script" }).getByRole("article");
  const start = async (page: Page, name: string) => {
    await menu(page, "Ways to run", "Run as a job…");
    const dialog = page.getByRole("dialog", { name: "Run fit_sn.py as a job" });
    await dialog.getByRole("textbox", { name: "Name" }).fill(name);
    await dialog.getByRole("button", { name: "Start the job" }).click();
    await expect(dialog).toHaveCount(0);
  };

  test("a job runs what is on the screen while the console stays free, and opens the files it wrote", async ({ page, app }) => {
    await open(page, app);
    await write(page, "# WRITE data/one.csv\n# WRITE data/two.csv\n# WAIT\n");
    await start(page, "Long one");
    await expect(jobs(page)).toHaveCount(1);
    await expect(jobs(page)).toBeInViewport();
    await expect(jobs(page)).toContainText(/Long one.*running.*It stops at .* at the latest, in 2 h/);
    // It is among what runs in the application, and the console goes on.
    await page.getByRole("banner").getByRole("button", { name: /For you/ }).click();
    await expect(page.getByText("Job: Long one")).toBeVisible();
    await page.keyboard.press("Escape");
    await typeIn(page, "1 + 1");
    await expect(output(page).locator("pre")).toHaveText("ok");
    await jobs(page).getByText("What it printed").click();
    await expect(jobs(page).locator("pre")).toHaveText("waiting");

    await jobs(page).getByRole("button", { name: "Stop the job" }).click();
    await expect(jobs(page)).toContainText(/stopped.*You stopped it after .*What it had written is kept/);
    await jobs(page).getByRole("button", { name: "Open its files" }).click();
    await page.getByRole("menuitem", { name: /data\/two\.csv/ }).click();
    await expect(page.getByRole("tab", { name: /two\.csv/ })).toBeVisible();
  });

  test("one that ends says what it took, is in the runs of the file, and leaves the list when asked", async ({ page, app }) => {
    await open(page, app);
    await start(page, "Short one");
    await expect(jobs(page)).toContainText(/Short one.*finished/);
    await menu(page, "More", "Runs of this file…");
    const runs = page.getByRole("dialog", { name: "Runs of fit_sn.py" });
    await expect(runs.getByRole("table", { name: "Runs" }).locator("tbody tr")).toHaveText([/Job: Short one.*Finished/]);
    await runs.getByRole("button", { name: "Close" }).click();
    await jobs(page).getByRole("button", { name: "Take out of the list" }).click();
    await expect(jobs(page)).toHaveCount(0);
  });
});
