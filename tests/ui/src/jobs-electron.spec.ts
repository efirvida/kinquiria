import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { layoutPath } from "@kinquiria/workbench-server";
import { dock, menu, openScript } from "./analysis-parity.ts";
import { makeProjectFolder } from "./fixtures.ts";
import { captureWindow, chooseNativeFolder, launchStartup, startupPage } from "./startup-electron.ts";

/**
 * A job lives as long as the application (ADR-0053): closing the window, or leaving the project, with one running asks first
 * (analysis.html#leave), and then the job has a moment to save. In the real application, with a real Python.
 */
const python = process.env.KINQUIRIA_PYTHON ?? "python3";
const ready = spawnSync(python, ["-I", "-c", "import ipykernel, jupyter_client"]).status === 0;

test("closing the application with a job running asks first, and the job saves what it has", { tag: "@real" }, async ({}, info) => {
  test.skip(!ready, `no ipykernel in ${python}: set KINQUIRIA_PYTHON to a Python that has it`);
  test.setTimeout(180_000);
  const dir = await mkdtemp(join(tmpdir(), "wb-jobs-"));
  const project = makeProjectFolder(join(dir, "study"));
  mkdirSync(join(project, "analysis"), { recursive: true });
  writeFileSync(join(project, "analysis", "fit_sn.py"), 'import time\nprint("going", flush=True)\ntry:\n    time.sleep(600)\nexcept KeyboardInterrupt:\n    open("half.txt", "w").write("half")\n');
  const app = await launchStartup(dir, join(dir, "global", "libraries.json"), undefined, { KINQUIRIA_PYTHON_KERNEL: "host", KINQUIRIA_PYTHON: python });
  const closeWindow = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  try {
    await chooseNativeFolder(app, project);
    const page = await startupPage(app, info.project.name);
    await page.getByRole("button", { name: "Open project…" }).click();
    await expect(page.getByRole("navigation", { name: "Activities" })).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => { location.hash = "#/notebook"; });
    await openScript(page);
    await menu(page, "Ways to run", "Run as a job…");
    const making = page.getByRole("dialog", { name: "Run fit_sn.py as a job" });
    await making.getByRole("textbox", { name: "Name" }).fill("Bootstrap of the interval");
    await making.getByRole("button", { name: "Start the job" }).click();
    const job = dock(page).getByRole("article", { name: "Bootstrap of the interval" });
    await job.getByText("What it printed").click();
    await expect(job.locator("pre")).toHaveText("going", { timeout: 60_000 });

    const ask = page.getByRole("alertdialog", { name: "Close with a job running?" });
    await page.getByTitle("Switch project", { exact: true }).click();
    await expect(ask).toContainText("“Bootstrap of the interval” is stopped when the project closes.");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("heading", { name: "Switch project" })).toHaveCount(0);

    await closeWindow();
    await expect(ask).toBeVisible();
    if (process.env.PARITY_SHOTS !== undefined) await captureWindow(app, join(process.env.PARITY_SHOTS, `jobs-leave-app-${info.project.name}.png`));
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(job).toContainText("running");
    expect(existsSync(join(project, "half.txt"))).toBe(false);

    await closeWindow();
    const ended = app.waitForEvent("close");
    // The window can be gone before the press is over.
    await ask.getByRole("button", { name: "Stop it and close" }).click().catch(() => undefined);
    await ended;
    expect(readFileSync(join(project, "half.txt"), "utf8")).toBe("half");
    expect(existsSync(layoutPath(project, "jobs"))).toBe(true);
  } finally {
    await app.close().catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});
