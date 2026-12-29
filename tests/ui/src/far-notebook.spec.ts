import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { cellsOf, dock } from "./analysis-parity.ts";
import { farTree } from "./far-folder-parity.ts";
import { choose, dialog, FAR_FOLDERS, main, NAME, study } from "./far-folder-steps.ts";
import { type LibraryApp, test } from "./library-app.ts";

/**
 * A notebook in a folder of another computer (ADR-0108, decision 14; notebook.html#far), with a real kernel that the stand-in
 * cluster starts from its queue.
 */
const python = process.env.KINQUIRIA_PYTHON ?? "python3";
const KERNEL = spawnSync(python, ["-c", "import ipykernel, jupyter_client"]).status === 0;
test.use({ environments: true, clock: "real" });
test.skip(!FAR_FOLDERS || !KERNEL, "the stand-in cluster is of Linux, with the server of SFTP and a Python that has ipykernel");

const code = (id: string, source: string) => ({ cell_type: "code", id, metadata: {}, execution_count: null, outputs: [], source: [source] });
const FORCES = { cells: [code("a", "import os\nx = 21"), code("b", "print(os.path.basename(os.getcwd()), x * 2)")], metadata: { language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5 };

async function openForces(page: Page, app: LibraryApp, before: string): Promise<string> {
  const there = await study(page, app, before);
  writeFileSync(join(there, "forces.ipynb"), JSON.stringify(FORCES));
  await choose(page);
  await farTree(page, "forces.ipynb").click();
  await expect(cellsOf(page)).toHaveCount(2);
  return there;
}
const jobs = (app: LibraryApp) => {
  const folder = join(app.cluster, "scratch", "kq");
  return existsSync(folder) ? readdirSync(folder).filter((name) => name.startsWith("J-")) : [];
};
async function start(page: Page): Promise<void> {
  const asked = dialog(page, `Start Python on ${NAME}`);
  await asked.getByRole("combobox", { name: "Queue" }).selectOption("cpu");
  await asked.getByRole("button", { name: "Start and run" }).click();
  await expect(asked).toHaveCount(0);
}
const whereIs = (page: Page, text: string) => main(page).getByRole("button", { name: `${NAME} · ${text}` });

test("a notebook of a folder of there runs from the queue, keeps what it printed there, and gives its place back", async ({ page, app }) => {
  const there = await openForces(page, app, `export PATH=${dirname(python)}:$PATH`);
  const hold = join(app.cluster, "hold");
  writeFileSync(hold, "");
  await expect(whereIs(page, "not started")).toBeVisible();
  // Not now: nothing is asked of the queue, and nothing ran.
  await main(page).getByRole("button", { name: "Run all" }).click();
  await dialog(page, `Start Python on ${NAME}`).getByRole("button", { name: "Cancel" }).click();
  await expect(whereIs(page, "not started")).toBeVisible();
  expect(jobs(app)).toEqual([]);
  await main(page).getByRole("button", { name: "Run all" }).click();
  await start(page);
  await expect(whereIs(page, "waits")).toBeVisible();
  await expect(main(page).getByText(`Python waits for its turn on ${NAME}`)).toBeVisible();
  await expect(main(page).getByText("Others with more priority go first.")).toBeVisible();
  rmSync(hold);
  await expect(cellsOf(page).nth(1).getByText("joint 42")).toBeVisible({ timeout: 30_000 });
  await expect(whereIs(page, "idle")).toBeVisible();
  await expect(dock(page).getByRole("row", { name: /^x int/ })).toBeVisible();
  // The outputs are in the file of there.
  await expect.poll(() => readFileSync(join(there, "forces.ipynb"), "utf8")).toContain("joint 42");
  // It is still the same session after the window was closed and opened, and after the project was looked at.
  await page.reload();
  await farTree(page, "forces.ipynb").click();
  await expect(whereIs(page, "idle")).toBeVisible();
  await expect(cellsOf(page).nth(1).getByText("joint 42")).toBeVisible();
  await expect(dock(page).getByRole("row", { name: /^x int/ })).toBeVisible();
  // A second start asks for nothing: it was kept for the folder.
  await whereIs(page, "idle").click();
  await page.getByRole("menuitem", { name: "Restart…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Restart", exact: true }).click();
  await cellsOf(page).first().getByRole("button", { name: "Run cell" }).click();
  await expect(cellsOf(page).first()).toHaveAccessibleName(/run 1/, { timeout: 30_000 });
  await whereIs(page, "idle").click();
  await page.getByRole("menuitem", { name: "Stop and give its place back…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^(Stop|Shut down)/ }).click();
  await expect(whereIs(page, "stopped")).toBeVisible();
  await expect.poll(() => jobs(app), { timeout: 20_000 }).toEqual([]);
});

test("a run that waits can be given up, and a Python with no ipykernel says how to add it", async ({ page, app }) => {
  // A Python that finds nothing that was added to it.
  const bare = join(app.cluster, "bare");
  expect(spawnSync(python, ["-m", "venv", "--without-pip", bare]).status).toBe(0);
  await openForces(page, app, `export PATH=${join(bare, "bin")}:$PATH`);
  const hold = join(app.cluster, "hold");
  writeFileSync(hold, "");
  const first = cellsOf(page).first();
  await first.click();
  await first.getByRole("button", { name: "Run cell" }).click();
  await start(page);
  await main(page).getByRole("button", { name: "Do not wait" }).click();
  await expect.poll(() => jobs(app), { timeout: 20_000 }).toEqual([]);
  await expect(main(page).getByText("Python waits for its turn")).toHaveCount(0);
  rmSync(hold);
  await first.getByRole("button", { name: "Run cell" }).click();
  await expect(main(page).getByText("python3 -m pip install --user ipykernel")).toBeVisible({ timeout: 30_000 });
  await main(page).getByRole("button", { name: "Open a terminal" }).click();
  await expect(page.locator(".xterm")).toBeVisible();
});
