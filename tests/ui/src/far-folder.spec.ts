import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { seedAnalysis } from "./analysis-parity.ts";
import { farTree, place } from "./far-folder-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * Analysis in a folder of another computer (ADR-0108, decision 14; analysis-folder.html), against the stand-in cluster, whose files
 * are given by the real server of SFTP of this computer.
 */
test.use({ environments: true, clock: "real" });
const SFTP = ["/usr/libexec/openssh", "/usr/lib/openssh", "/usr/lib/ssh", "/usr/libexec"].some((folder) => existsSync(join(folder, "sftp-server")));
test.skip(process.platform !== "linux" || !SFTP, "the stand-in cluster is of Linux, with the server of SFTP");

const NAME = "campus-cluster";
const main = (page: Page) => page.getByRole("main");
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name }));

/** A study that lives there, and the application in Analysis. */
async function study(page: Page, app: LibraryApp): Promise<string> {
  await seedAnalysis(app, "script");
  const there = join(app.cluster, "home", "joint");
  mkdirSync(join(there, "scripts"), { recursive: true });
  writeFileSync(join(there, "scripts", "mesh.slurm"), "#!/bin/bash\n#SBATCH -p cpu\n");
  writeFileSync(join(there, "fit_sn.py"), "print('there')\n");
  await app.call("computers.add", { service: "ssh", name: NAME, folder: join(app.cluster, "scratch", "kq"), before: "" });
  await openApp(page, app, "#/notebook");
  return there;
}
async function choose(page: Page): Promise<void> {
  await place(page, "A folder of another computer…");
  const asked = dialog(page, "Work in a folder of another computer");
  await asked.getByRole("button", { name: "joint", exact: true }).click();
  await expect(asked.getByRole("textbox", { name: "Folder" })).toHaveValue(/\/joint$/);
  await asked.getByRole("button", { name: "Open this folder" }).click();
  await expect(asked).toHaveCount(0);
  await expect(farTree(page, "scripts")).toBeVisible();
}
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
  await choose(page);
  await farTree(page, "fit_sn.py").click();
  await type(page, "mine");
  writeFileSync(join(there, "fit_sn.py"), "print('another')\n");
  await page.keyboard.press("Control+s");
  const card = main(page).getByRole("alert");
  await expect(card).toContainText("The file changed outside the application");
  expect(readFileSync(join(there, "fit_sn.py"), "utf8")).toBe("print('another')\n");
  await card.getByRole("button", { name: "Compare" }).click();
  await expect(main(page).getByText("print('another')").first()).toBeVisible();
  // The text that is not saved stays while the person is in the project.
  await place(page, "This project");
  await place(page, /^joint/);
  await expect(main(page).getByText("mine").first()).toBeVisible();
  await place(page, "Take joint out of the list…");
  await expect(page.getByRole("dialog").or(page.getByRole("alertdialog"))).toContainText("fit_sn.py");
  await page.getByRole("button", { name: "Cancel" }).click();
  await card.getByRole("button", { name: "Keep mine" }).click();
  await expect.poll(() => readFileSync(join(there, "fit_sn.py"), "utf8")).toContain("mine");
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
  writeFileSync(join(there, "scripts", "wait.sh"), "echo begun; sleep 60\n");
  writeFileSync(join(there, "scripts", "mesh.slurm"), "#!/bin/bash\n#SBATCH -p closed\n");
  await choose(page);
  await farTree(page, "scripts").click();
  await farTree(page, "wait.sh").click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runs = page.getByRole("region", { name: "Runs" });
  await expect(runs.getByLabel("What it printed")).toHaveText("begun");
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
