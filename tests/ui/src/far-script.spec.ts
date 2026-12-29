import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { consoleOf, dock, menu } from "./analysis-parity.ts";
import { farTree } from "./far-folder-parity.ts";
import { choose, dialog, FAR_FOLDERS, jobs, main, NAME, start, study, whereIs } from "./far-folder-steps.ts";
import { test } from "./library-app.ts";

/**
 * The blocks of a script in a folder of another computer (ADR-0108, decision 14; analysis.html#far), with a real kernel that the
 * stand-in cluster starts from its queue.
 */
const python = process.env.KINQUIRIA_PYTHON ?? "python3";
const KERNEL = spawnSync(python, ["-c", "import ipykernel, jupyter_client"]).status === 0;
test.use({ environments: true, clock: "real" });
test.skip(!FAR_FOLDERS || !KERNEL, "the stand-in cluster is of Linux, with the server of SFTP and a Python that has ipykernel");

const FIT = "# %% Load\nimport os\nx = 21\n# %% Fit\nprint(os.path.basename(os.getcwd()), x * 2)\n";
const text = (page: Page, name: string) => page.getByRole("textbox", { name });

test("the blocks of a script of there run in one session, which the console and another script share", async ({ page, app }) => {
  const there = await study(page, app, `export PATH=${dirname(python)}:$PATH`);
  writeFileSync(join(there, "fit.py"), FIT);
  writeFileSync(join(there, "more.py"), "print('again', x + 1)\n");
  const hold = join(app.cluster, "hold");
  writeFileSync(hold, "");
  await choose(page);
  await farTree(page, "fit.py").click();
  await expect(whereIs(page, "not started")).toBeVisible();
  await text(page, "fit.py").press("Control+Home");
  // Not now: nothing is asked of the queue, and nothing ran.
  await page.keyboard.press("Shift+Enter");
  await dialog(page, `Start Python on ${NAME}`).getByRole("button", { name: "Cancel" }).click();
  expect(jobs(app)).toEqual([]);
  await expect(consoleOf(page).getByText("fit.py, lines")).toHaveCount(0);

  await text(page, "fit.py").press("Shift+Enter");
  await start(page);
  await expect(whereIs(page, "waits")).toBeVisible();
  await expect(main(page).getByText(`Python waits for its turn on ${NAME}`)).toBeVisible();
  rmSync(hold);
  await expect(dock(page).getByRole("row", { name: /^x int/ })).toBeVisible({ timeout: 30_000 });
  // The caret went on to the next block, which has what the first one made.
  await text(page, "fit.py").press("Control+Enter");
  await expect(consoleOf(page).getByText("joint 42")).toBeVisible();
  const typed = consoleOf(page).getByRole("textbox");
  await typed.fill("x = 30");
  await typed.press("Enter");
  await expect(dock(page).getByRole("row", { name: /^x int 30/ })).toBeVisible();

  // What is written is what runs, and another script is in the same session.
  await farTree(page, "more.py").click();
  await expect(consoleOf(page).getByText("joint 42")).toBeVisible();
  await text(page, "more.py").press("Control+End");
  await page.keyboard.type("print('new', x)");
  await menu(page, "Ways to run", "Run this block");
  await expect(consoleOf(page).getByText("again 31")).toBeVisible();
  await expect(consoleOf(page).getByText("new 30")).toBeVisible();
  expect(readFileSync(join(there, "more.py"), "utf8")).toContain("print('new', x)");
  expect(jobs(app)).toHaveLength(1);

  // It goes on after the window was closed and opened, with what it said.
  await page.reload();
  await farTree(page, "fit.py").click();
  await expect(whereIs(page, "idle")).toBeVisible();
  await expect(consoleOf(page).getByText("joint 42")).toBeVisible();
  await expect(dock(page).getByRole("row", { name: /^x int 30/ })).toBeVisible();
  await whereIs(page, "idle").click();
  await page.getByRole("menuitem", { name: "Stop and give its place back…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^(Stop|Shut down)/ }).click();
  await expect(whereIs(page, "stopped")).toBeVisible();
  await expect.poll(() => jobs(app), { timeout: 20_000 }).toEqual([]);
});

test("the whole script is a program of there, and what runs last is what is in front", async ({ page, app }) => {
  const there = await study(page, app, `export PATH=${dirname(python)}:$PATH`);
  writeFileSync(join(there, "fit.py"), FIT);
  await choose(page);
  await farTree(page, "fit.py").click();
  await expect(consoleOf(page)).toBeVisible();
  await text(page, "fit.py").press("F5");
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await expect(tab("Runs")).toHaveAttribute("aria-selected", "true");
  await expect(main(page).getByText("joint 42")).toBeVisible({ timeout: 30_000 });
  // No session was needed for it.
  expect(jobs(app)).toEqual([]);
  await expect(whereIs(page, "not started")).toBeVisible();
  await text(page, "fit.py").press("Control+Enter");
  await start(page);
  await expect(tab("Console")).toHaveAttribute("aria-selected", "true");
  await expect(consoleOf(page).getByText(/^fit\.py, line/)).toBeVisible();
});

test("a script that another program changed there does not run until the person chooses", async ({ page, app }) => {
  const there = await study(page, app);
  writeFileSync(join(there, "fit.py"), FIT);
  await choose(page);
  await farTree(page, "fit.py").click();
  await text(page, "fit.py").press("Control+Home");
  await page.keyboard.type("mine = 1");
  writeFileSync(join(there, "fit.py"), "theirs = 1\n");
  await page.keyboard.press("F5");
  const notice = main(page).getByRole("alert", { name: "About this script" });
  await expect(notice).toContainText("The file does not run until you choose.");
  await expect(main(page).getByRole("button", { name: "Run", exact: true })).toBeDisabled();
  expect(readFileSync(join(there, "fit.py"), "utf8")).toBe("theirs = 1\n");
  await notice.getByRole("button", { name: "Keep mine (overwrite)" }).click();
  await expect.poll(() => readFileSync(join(there, "fit.py"), "utf8")).toContain("mine = 1");
  await expect(main(page).getByRole("button", { name: "Run", exact: true })).toBeEnabled();
});

const DRAW = `from IPython.display import SVG, display
display(SVG('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><path d="M5 5L80 50" stroke="#333"/></svg>'))
`;

test("a plot of there is kept in the project with where it came from, and is in a note", async ({ page, app }) => {
  const there = await study(page, app, `export PATH=${dirname(python)}:$PATH`);
  writeFileSync(join(there, "draw.py"), DRAW);
  await choose(page);
  await farTree(page, "draw.py").click();
  await text(page, "draw.py").press("Control+Enter");
  await start(page);
  await dock(page).getByRole("button", { name: "Keep", exact: true }).click({ timeout: 30_000 });
  await expect(dock(page).getByText("Kept")).toBeVisible();
  const records = layoutPath(app.fixture.projectDir, "keptOutputRecords");
  const [record] = readdirSync(records).filter((name) => name.endsWith("draw-plot.svg.artifact.json"));
  expect(JSON.parse(readFileSync(join(records, record ?? ""), "utf8")).source.there).toEqual({ computer: NAME, folder: there, path: "draw.py" });
  await dock(page).getByRole("button", { name: "Make a note" }).click();
  const asked = page.getByRole("dialog");
  await asked.locator(".btn-primary").click();
  await expect(asked).toHaveCount(0);
  const notes = layoutPath(app.fixture.projectDir, "notes");
  await expect.poll(() => readdirSync(notes).filter((name) => name.startsWith("draw-py-plot-1"))).toHaveLength(1);
});
