import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { farTree, place } from "./far-folder-parity.ts";
import { choose, dialog, FAR_FOLDERS, main, NAME, study } from "./far-folder-steps.ts";
import { openApp, test } from "./library-app.ts";

/**
 * Analysis in a folder of another computer (ADR-0108, decision 14; analysis-folder.html), against the stand-in cluster, whose files
 * are given by the real server of SFTP of this computer.
 */
test.use({ environments: true, clock: "real" });
test.skip(!FAR_FOLDERS, "the stand-in cluster is of Linux, with the server of SFTP");

async function type(page: Page, text: string): Promise<void> {
  await main(page).locator(".monaco-editor .view-line").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
}

test("a folder of a cluster is chosen, and its files are opened, changed and saved there", async ({ page, app }) => {
  const there = await study(page, app);
  const own = join(app.fixture.projectDir, "fit_sn.py");
  writeFileSync(own, "print('here')\n");
  await choose(page);
  await farTree(page, "scripts").click();
  await farTree(page, "mesh.slurm").click();
  await type(page, "srun true");
  await expect(main(page).getByRole("button", { name: "Save" })).toBeVisible();
  await page.keyboard.press("Control+s");
  await expect(main(page).getByRole("button", { name: "Save" })).toHaveCount(0);
  expect(readFileSync(join(there, "scripts", "mesh.slurm"), "utf8")).toBe("#!/bin/bash\n#SBATCH -p cpu\nsrun true");
  // The file of the project that is called the same is another one.
  await farTree(page, "fit_sn.py").click();
  await expect(main(page).getByText("print('there')")).toBeVisible();
  await type(page, "# more");
  await page.keyboard.press("Control+s");
  await expect.poll(() => readFileSync(join(there, "fit_sn.py"), "utf8")).toContain("# more");
  expect(readFileSync(own, "utf8")).toBe("print('here')\n");
  // It is where the person left it when the application opens again, and the project is one step away.
  await page.reload();
  await expect(farTree(page, "scripts")).toBeVisible();
  await place(page, "This project");
  await expect(farTree(page, "scripts")).toHaveCount(0);
  await expect(main(page).getByText("print('there')")).toHaveCount(0);
});

test("files are made, renamed and deleted there", async ({ page, app }) => {
  const there = await study(page, app);
  await choose(page);
  await farTree(page, "scripts").click({ button: "right" });
  await page.getByRole("menuitem", { name: "New file…" }).click();
  await page.getByRole("textbox", { name: "New file in scripts/" }).fill("run.slurm");
  await page.keyboard.press("Enter");
  await expect(main(page).getByRole("tab", { name: "run.slurm" })).toBeVisible();
  expect(existsSync(join(there, "scripts", "run.slurm"))).toBe(true);
  await farTree(page, "run.slurm").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  await page.getByRole("textbox", { name: "Rename run.slurm" }).fill("sweep.slurm");
  await page.keyboard.press("Enter");
  await farTree(page, "sweep.slurm").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByRole("textbox", { name: "Rename sweep-copy.slurm" })).toHaveValue("sweep-copy.slurm");
  await page.keyboard.press("Escape");
  expect(existsSync(join(there, "scripts", "sweep-copy.slurm"))).toBe(true);
  await expect(main(page).getByRole("tab", { name: "sweep.slurm" })).toBeVisible();
  expect(existsSync(join(there, "scripts", "run.slurm"))).toBe(false);
  await farTree(page, "sweep.slurm").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await expect(dialog(page, "Delete sweep.slurm?")).toContainText(`It is deleted on ${NAME}, for good.`);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(farTree(page, "sweep.slurm")).toHaveCount(0);
  await expect(main(page).getByText("Choose a file in the list")).toBeVisible();
  expect(existsSync(join(there, "scripts", "sweep.slurm"))).toBe(false);
});

test("what another program changed there is not overwritten, and nothing is lost on leaving", async ({ page, app }) => {
  const there = await study(page, app);
  writeFileSync(join(there, "notes.txt"), "notes\n");
  await choose(page);
  await farTree(page, "notes.txt").click();
  await type(page, "mine");
  writeFileSync(join(there, "notes.txt"), "another line\n");
  await page.keyboard.press("Control+s");
  const card = main(page).getByRole("alert");
  await expect(card).toContainText("The file changed outside the application");
  expect(readFileSync(join(there, "notes.txt"), "utf8")).toBe("another line\n");
  await card.getByRole("button", { name: "Compare" }).click();
  await expect(main(page).getByText("another line").first()).toBeVisible();
  // The text that is not saved stays while the person is in the project.
  await place(page, "This project");
  await place(page, /^joint/);
  await expect(main(page).getByText("mine").first()).toBeVisible();
  await place(page, "Take joint out of the list…");
  await expect(page.getByRole("dialog").or(page.getByRole("alertdialog"))).toContainText("notes.txt");
  await page.getByRole("button", { name: "Cancel" }).click();
  await card.getByRole("button", { name: "Keep mine" }).click();
  await expect.poll(() => readFileSync(join(there, "notes.txt"), "utf8")).toContain("mine");
});

test("a batch script is given to the queue as it is, and a line of the person is remembered", async ({ page, app }) => {
  const there = await study(page, app);
  mkdirSync(join(there, "logs"));
  writeFileSync(join(there, "scripts", "mesh.slurm"), "#!/bin/bash\n#SBATCH -J joint-mesh\n#SBATCH -p cpu\n#SBATCH -o logs/%x-%j.out\n");
  await choose(page);
  await farTree(page, "scripts").click();
  await farTree(page, "mesh.slurm").click();
  // What was written and not saved is what runs.
  await type(page, "echo level ${LEVEL:-1} in $(basename $PWD)");
  await page.keyboard.press("F5");
  const runs = page.getByRole("region", { name: "Runs" });
  await expect(runs.getByRole("article", { name: "mesh.slurm" })).toContainText("sbatch scripts/mesh.slurm");
  const settled = async (text: string) =>
    expect(async () => {
      await runs.getByRole("button", { name: "Ask now" }).click();
      await expect(runs.getByLabel("What it printed")).toHaveText(text, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
  await settled("level 1 in joint");
  await page.getByRole("button", { name: "Ways to run" }).click();
  await page.getByRole("menuitem", { name: "Run with…" }).click();
  const line = page.getByRole("textbox", { name: "The line to run" });
  await expect(line).toHaveValue("sbatch scripts/mesh.slurm");
  await line.fill("LEVEL=3 sbatch scripts/mesh.slurm");
  await page.keyboard.press("Enter");
  await expect(dialog(page, "Run with…")).toHaveCount(0);
  await settled("level 3 in joint");
  await expect(runs.getByRole("listitem")).toHaveCount(2);
  // It is the one of the file now, and what was run is still there after closing.
  await page.reload();
  await expect(runs.getByRole("listitem")).toHaveCount(2);
  await farTree(page, "scripts").click();
  await farTree(page, "mesh.slurm").click();
  await page.getByRole("button", { name: "Ways to run" }).click();
  await page.getByRole("menuitem", { name: "Run with…" }).click();
  await expect(line).toHaveValue("LEVEL=3 sbatch scripts/mesh.slurm");
});

test("a program that goes on is stopped, and what the queue does not take is said", async ({ page, app }) => {
  const there = await study(page, app);
  writeFileSync(join(there, "scripts", "wait.sh"), "echo begun > begun.log; echo begun; sleep 60\n");
  writeFileSync(join(there, "scripts", "mesh.slurm"), "#!/bin/bash\n#SBATCH -p closed\n");
  await choose(page);
  await farTree(page, "scripts").click();
  await farTree(page, "wait.sh").click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runs = page.getByRole("region", { name: "Runs" });
  await expect(runs.getByLabel("What it printed")).toHaveText("begun");
  await expect(farTree(page, "begun.log")).toBeVisible();
  await runs.getByRole("button", { name: "Stop…" }).click();
  await expect(dialog(page, "Stop wait.sh?")).toContainText("with all that it started");
  await page.getByRole("button", { name: "Stop it" }).click();
  await expect(runs.getByText("stopped", { exact: true })).toBeVisible();
  await runs.getByRole("button", { name: "Take out of the list" }).click();
  await expect(runs).toHaveCount(0);
  await farTree(page, "mesh.slurm").click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(runs.getByLabel("What it printed")).toContainText("Invalid account or account/partition");
  await expect(runs.getByText("failed", { exact: true })).toBeVisible();
});

test("modules are found, tried and kept, and what is run in the folder has them", async ({ page, app }) => {
  const there = await study(page, app);
  writeFileSync(join(there, "tools.sh"), "export TOOLS=ready\n");
  writeFileSync(join(there, "show.sh"), 'echo "with$LOADED, $TOOLS"\n');
  await choose(page);
  const button = page.getByRole("button", { name: /^Modules/ });
  await button.click();
  const asked = dialog(page, "Modules of joint");
  const list = asked.getByRole("list", { name: `Modules of ${NAME}` });
  await expect(list.getByRole("button")).toHaveCount(7);
  const find = asked.getByRole("searchbox", { name: "Find a module" });
  await find.fill("broken");
  await list.getByRole("button").click();
  await asked.getByRole("button", { name: "Try them" }).click();
  await expect(asked.getByRole("alert")).toContainText('unknown: "hdf5/1.8"');
  await asked.getByRole("button", { name: "Take broken/1.0 out" }).click();
  await find.fill("foam");
  await list.getByRole("button", { name: "openfoam/v2312" }).click();
  await asked.getByRole("textbox", { name: "Lines after them" }).fill("source tools.sh");
  await asked.getByRole("button", { name: "Try them" }).click();
  await expect(asked.getByText("This is loaded too: openmpi/4.1.4.")).toBeVisible();
  await asked.getByRole("button", { name: "Save" }).click();
  await expect(asked).toHaveCount(0);
  await expect(button).toHaveText(/Modules\s*1/);
  await farTree(page, "show.sh").click();
  await expect(main(page).locator(".monaco-editor")).toContainText("TOOLS");
  await page.keyboard.press("F5");
  await expect(main(page).getByRole("log")).toContainText("with openmpi/4.1.4 openfoam/v2312, ready");
});

test("a batch script is begun, and written with what the queue and the modules of there have", async ({ page, app }) => {
  const there = await study(page, app);
  await choose(page);
  await farTree(page, "fit_sn.py").focus();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "New batch script…" }).click();
  await page.getByRole("textbox", { name: "New batch script in joint/" }).fill("mesh 2");
  await page.keyboard.press("Enter");
  await expect(farTree(page, "mesh 2.slurm")).toBeVisible();
  const text = () => readFileSync(join(there, "mesh 2.slurm"), "utf8");
  expect(text()).toContain("#SBATCH --job-name=mesh-2\n#SBATCH --partition=cpu\n#SBATCH --time=01:00:00\n");
  const editor = main(page).locator(".monaco-editor").first();
  const offered = editor.locator(".suggest-widget .monaco-list-row");
  // The queue and the time are written again, each with what is offered.
  await editor.locator(".view-line").nth(2).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.type("#SBATCH --part");
  await expect(offered.first()).toContainText("--partition=");
  await page.keyboard.press("Enter");
  await expect(offered.filter({ hasText: "short" })).toContainText("up to 20 min");
  await page.keyboard.type("sho");
  await page.keyboard.press("Enter");
  // The hour of the script is more than that queue gives, and the pointer says so.
  const wrong = editor.locator(".squiggly-error");
  await expect(wrong).toHaveCount(1);
  await expect(async () => {
    await page.mouse.move(700, 700);
    await wrong.hover({ force: true });
    await expect(page.getByRole("tooltip")).toContainText("short gives 20 min at most.", { timeout: 1500 });
  }).toPass();
  await editor.locator(".view-line").nth(3).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.type("#SBATCH --time=");
  await expect(offered).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(wrong).toHaveCount(0);
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.type("module load openf");
  await expect(offered.first()).toContainText("openfoam/v2312");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+s");
  await expect.poll(text).toContain("#SBATCH --partition=short\n#SBATCH --time=00:20:00\n");
  expect(text()).toMatch(/module load openfoam\/v2312$/);

  // A script of the project is written with what was learnt there.
  writeFileSync(join(app.fixture.projectDir, "send.slurm"), "#!/bin/bash\n#SBATCH --partition=short\n#SBATCH --time=04:00:00\n");
  await openApp(page, app, "#/files");
  await page.getByRole("treeitem", { name: "send.slurm" }).click();
  await expect(page.locator(".monaco-editor .squiggly-error")).toHaveCount(1);
});

test("a terminal is opened in the folder, stays while the person is elsewhere, and is ended", async ({ page, app }) => {
  const there = await study(page, app);
  await choose(page);
  await farTree(page, "fit_sn.py").click();
  await type(page, "# more");
  await page.keyboard.press("Control+Backquote");
  const terminal = page.getByRole("textbox", { name: "Terminal in joint" });
  await expect(terminal).toBeFocused();
  const screen = page.locator(".tm .xterm-rows");
  // Ctrl+W takes a word away there, and does not close the file.
  await page.keyboard.type("echo in $(basename $PWD) wrong");
  await page.keyboard.press("Control+w");
  await page.keyboard.type("> made.txt; echo ma''de");
  await page.keyboard.press("Enter");
  await expect(screen).toContainText("made");
  await expect.poll(() => existsSync(join(there, "made.txt")) && readFileSync(join(there, "made.txt"), "utf8")).toBe("in joint\n");
  // What was made there is in the list by itself.
  await expect(farTree(page, "made.txt")).toBeVisible();
  await expect(main(page).getByRole("tab", { name: /fit_sn/ })).toBeVisible();
  // The same keys go back to what was in use, and again to the terminal.
  await page.keyboard.press("Control+Backquote");
  await expect(terminal).not.toBeFocused();
  await page.keyboard.type("!");
  await expect(main(page).getByText("# more!")).toBeVisible();
  await page.keyboard.press("Control+s");
  // It is the same one after the application is drawn again.
  await page.reload();
  await expect(farTree(page, "scripts")).toBeVisible();
  await page.keyboard.press("Control+Backquote");
  await expect(screen).toContainText("ma''de");
  await expect(terminal).toBeFocused();
  await page.keyboard.type("exit");
  await page.keyboard.press("Enter");
  await expect(page.getByText("The terminal ended.")).toBeVisible();
  await page.getByRole("button", { name: "Open it again" }).click();
  await expect(terminal).toBeFocused();
  await expect(screen).not.toContainText("ma''de");
  await page.getByRole("button", { name: "End the terminal" }).click();
  await expect(terminal).toHaveCount(0);
});

test("what is there is copied into the project with where it came from, and nothing of the project is written over", async ({ page, app }) => {
  const there = await study(page, app);
  mkdirSync(join(there, "logs"));
  writeFileSync(join(there, "forces.csv"), "time,thrust\n1,2184\n");
  writeFileSync(join(there, "logs", "mesh.out"), "level 1\n");
  await choose(page);
  const copy = async (name: string) => {
    await farTree(page, name).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy to the project…" }).click();
    return dialog(page, `Copy ${name} to the project`);
  };
  const folder = await copy("logs");
  await expect(folder).toContainText("1 file, 8 B");
  await folder.getByRole("button", { name: "Copy" }).click();
  await expect(main(page).getByText("Copied to data/joint/logs.")).toBeVisible();
  expect(readFileSync(join(app.fixture.projectDir, "data/joint/logs/mesh.out"), "utf8")).toBe("level 1\n");
  // Another file of the project with its name stays as it is, and another folder is chosen.
  mkdirSync(join(app.fixture.projectDir, "data/joint"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "data/joint/forces.csv"), "of the person\n");
  const one = await copy("forces.csv");
  await one.getByRole("button", { name: "Copy" }).click();
  await expect(one.getByRole("alert")).toContainText("data/joint/forces.csv is another file");
  await one.getByRole("textbox", { name: "Folder of the project" }).fill("results");
  await page.keyboard.press("Enter");
  await expect(main(page).getByText("Copied to results/forces.csv.")).toBeVisible();
  expect(readFileSync(join(app.fixture.projectDir, "data/joint/forces.csv"), "utf8")).toBe("of the person\n");
  await main(page).getByRole("link", { name: "Open it in the project" }).click();
  await expect(page.getByRole("tab", { name: "forces.csv" })).toBeVisible();
  await page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab", { name: "Details" }).click();
  await expect(page.getByText(`${NAME}, ${join(there, "forces.csv")}`)).toBeVisible();
});

test("a table, a picture and a chart of another computer are seen as in Files, and a cell is changed there", async ({ page, app }) => {
  const there = await study(page, app);
  const forces = join(there, "forces.csv");
  writeFileSync(forces, "time_s,thrust_kn\n0.0,2184\n0.5,2191\n1.0,2203\n");
  writeFileSync(join(there, "wake.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><path d="M0 0h40v30z"/></svg>');
  await choose(page);
  await farTree(page, "forces.csv").click();
  const grid = page.getByRole("grid", { name: "forces.csv" });
  await expect(grid.getByRole("gridcell", { name: "2191" })).toBeVisible();
  // A table is not run.
  await expect(main(page).getByRole("button", { name: /^Run/ })).toHaveCount(0);
  await grid.getByRole("gridcell", { name: "2191" }).dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("2195");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+s");
  await expect.poll(() => readFileSync(forces, "utf8")).toBe("time_s,thrust_kn\n0.0,2184\n0.5,2195\n1.0,2203\n");
  const modes = page.getByRole("group", { name: "Show as" });
  await modes.getByRole("button", { name: "Chart" }).click();
  await expect(page.getByRole("complementary", { name: "Dock" })).toBeVisible();
  await modes.getByRole("button", { name: "Text" }).click();
  await expect(main(page).getByText("0.5,2195")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Dock" })).toHaveCount(0);
  await farTree(page, "wake.svg").click();
  await expect(page.getByRole("img", { name: "wake.svg", exact: true })).toBeVisible();
  await expect(modes).toHaveCount(0);
});

test("a very large file stays there until it is asked for", async ({ page, app }) => {
  const there = await study(page, app);
  const row = `1,${"7".repeat(1020)}\n`;
  writeFileSync(join(there, "sweep.csv"), `step,value\n${row.repeat(52_000)}`);
  await choose(page);
  await farTree(page, "sweep.csv").click();
  await expect(main(page).getByText(`It stays on ${NAME} until you ask for it.`)).toBeVisible();
  await main(page).getByRole("button", { name: "Open it here" }).click();
  await expect(page.getByRole("grid", { name: "sweep.csv" })).toBeVisible({ timeout: 60_000 });
  await expect(main(page).getByText("52,000 rows")).toBeVisible();
});

test("a project that stays on this computer opens no other folder, and what is in one goes nowhere but here", async ({ page, app }) => {
  const there = await study(page, app);
  await choose(page);
  await farTree(page, "fit_sn.py").click();
  await expect(main(page).getByText("print('there')")).toBeVisible();
  await app.call("settings.set", { scope: "project", key: "computers.stay", value: true });
  await page.reload();
  await farTree(page, "fit_sn.py").click();
  await expect(main(page).getByText("print('there')")).toBeVisible();
  await page.locator(".an-place:not(.an-mods)").click();
  const menu = page.getByRole("menu", { name: "Where the analysis is" });
  await expect(menu.getByRole("menuitem", { name: "A folder of another computer…" })).toBeDisabled();
  await expect(menu.getByText("The settings of this project keep it on this computer.")).toBeVisible();
  await page.keyboard.press("Escape");
  await type(page, "# more");
  await page.keyboard.press("Control+s");
  await expect(main(page).getByText(/nothing of it goes to another computer/)).toBeVisible();
  expect(readFileSync(join(there, "fit_sn.py"), "utf8")).toBe("print('there')\n");
});

test("the page of a computer that was just added leads to a folder of it", async ({ page, app }) => {
  mkdirSync(join(app.cluster, "home", "joint", "scripts"), { recursive: true });
  // Analysis was seen before there was any computer.
  await openApp(page, app, "#/notebook");
  await app.call("computers.add", { service: "ssh", name: NAME, folder: join(app.cluster, "scratch", "kq"), before: "" });
  await page.evaluate(() => {
    location.hash = "#/computers";
  });
  await main(page).getByRole("button", { name: "Work in a folder there…" }).click();
  const asked = dialog(page, "Work in a folder of another computer");
  await expect(asked.getByRole("combobox", { name: "Computer" })).toHaveValue(NAME);
  // There is no folder for this work yet.
  await asked.getByRole("textbox", { name: "Folder" }).fill("~/joint/new/");
  await asked.getByRole("button", { name: "Open this folder" }).click();
  await expect(asked.getByRole("alert")).toContainText(`There is no such folder on ${NAME}.`);
  await asked.getByRole("button", { name: "Make this folder" }).click();
  await expect(asked.getByRole("textbox", { name: "Folder" })).toHaveValue(/\/joint\/new$/);
  expect(existsSync(join(app.cluster, "home", "joint", "new"))).toBe(true);
  await asked.getByRole("button", { name: "Folder above" }).click();
  await expect(asked.getByRole("textbox", { name: "Folder" })).toHaveValue(/\/joint$/);
  await asked.getByRole("button", { name: "Open this folder" }).click();
  await expect(farTree(page, "scripts")).toBeVisible();
  await expect(page).toHaveURL(/#\/notebook/);
});
