import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openScript } from "./analysis-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { CELL, cellAt, cellMenu, outputAt, toolbar } from "./notebook-cells.ts";

/**
 * Notebooks and a script in a real Python kernel (ADR-0015, ADR-0064): what the stand-ins of the other specs only imitate. It needs a
 * Python with ipykernel, the one KINQUIRIA_PYTHON names or `python3`; without it every test says so and is skipped. The figure
 * needs matplotlib too, and the table pandas.
 */
const python = process.env.KINQUIRIA_PYTHON ?? "python3";
const has = (module: string) => spawnSync(python, ["-I", "-c", `import ${module}`]).status === 0;
const ready = has("ipykernel") && has("jupyter_client");

test.describe("a real Python kernel", { tag: "@real" }, () => {
  test.skip(!ready, `no ipykernel in ${python}: set KINQUIRIA_PYTHON to a Python that has it`);
  test.use({ python });

  const file = (app: LibraryApp) => join(app.fixture.projectDir, app.fixture.notebook);
  const stored = (app: LibraryApp) => JSON.parse(readFileSync(file(app), "utf8")) as { cells: { outputs: { output_type: string; text?: string[] }[]; metadata: { kinquiria?: { run?: { files?: { entries: { path: string }[] } } } } }[] };
  const open = async (page: Page, app: LibraryApp, ...sources: string[]) => {
    writeFileSync(file(app), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: sources.map((source, at) => ({ cell_type: "code", id: `c${at}`, metadata: {}, execution_count: null, source: [source], outputs: [] })) }));
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(sources.length);
  };
  const run = (page: Page, n: number) => cellAt(page, n).getByRole("button", { name: "Run cell" }).first().click();
  /** The first run starts the kernel, which takes seconds. */
  const slow = { timeout: 60_000 };
  const variables = (page: Page) => page.getByRole("table", { name: "Variables" });

  test("runs, shows the variables and what one holds, and keeps the files the cell read", async ({ page, app }) => {
    writeFileSync(join(app.fixture.projectDir, "loads.csv"), "a,b\n1,2\n");
    await open(page, app, "slope = 6 * 7\nrows = open('loads.csv').read().splitlines()\nprint('slope', slope)", "slope + 1");
    await run(page, 1);
    await expect(outputAt(page, 1)).toContainText("slope 42", slow);
    const row = variables(page).getByRole("row", { name: /^slope int 42/ });
    await expect(row).toBeVisible(slow);
    await variables(page).getByRole("row", { name: /^rows/ }).click();
    await expect(page.getByRole("region", { name: "The selected variable" })).toContainText("['a,b', '1,2']");
    await run(page, 2);
    await expect(outputAt(page, 2)).toContainText("43", slow);
    await expect.poll(() => stored(app).cells[0]?.metadata.kinquiria?.run?.files?.entries.map((entry) => entry.path)).toEqual(["loads.csv"]);
  });

  test("an error says its line, the button goes to it, and the variables of before are still there", async ({ page, app }) => {
    await open(page, app, "kept = 1\nprint('before')\nkept / 0", "print('kept is', kept)");
    await run(page, 1);
    await expect(outputAt(page, 1)).toContainText("ZeroDivisionError: division by zero", slow);
    await expect(outputAt(page, 1)).toContainText("at line 3 of this cell");
    await outputAt(page, 1).getByRole("button", { name: "Go to line 3" }).click();
    await expect(cellAt(page, 1).getByRole("textbox", { name: "Python source" })).toBeFocused();
    await run(page, 2);
    await expect(outputAt(page, 2)).toContainText("kept is 1", slow);
  });

  test("a cell that does not end is interrupted, and a restart empties the kernel", async ({ page, app }) => {
    await open(page, app, "import time\nheld = 5\nprint('started', flush=True)\ntime.sleep(300)", "print(held)");
    await run(page, 1);
    await expect(outputAt(page, 1)).toContainText("started", slow);
    await toolbar(page).getByRole("button", { name: "Interrupt kernel" }).click();
    await expect(toolbar(page)).toContainText("idle", slow);
    await run(page, 2);
    await expect(outputAt(page, 2)).toContainText("5", slow);
    await toolbar(page).getByRole("button", { name: "Restart kernel" }).click();
    await page.getByRole("alertdialog", { name: "Restart the kernel?" }).getByRole("button", { name: "Restart", exact: true }).click();
    await expect(page.getByText("No variables yet. Run a cell to make some.")).toBeVisible(slow);
    await run(page, 2);
    await expect(outputAt(page, 2)).toContainText("NameError: name 'held' is not defined", slow);
  });

  test("a figure of matplotlib is drawn and kept as a file of the project", async ({ page, app }) => {
    test.skip(!has("matplotlib"), `no matplotlib in ${python}`);
    await open(page, app, "import matplotlib.pyplot as plt\nplt.plot([1, 2, 3], [3, 1, 2])\nplt.show()");
    await run(page, 1);
    const figure = outputAt(page, 1).locator("img.nb-image");
    await expect(figure).toBeVisible(slow);
    expect(await figure.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(200);
    await outputAt(page, 1).getByRole("button", { name: "Keep", exact: true }).click();
    await expect(outputAt(page, 1).locator(".kept-label")).toBeVisible();
    const { artifacts } = (await app.call("notebook.artifacts", { path: app.fixture.notebook })) as { artifacts: { file: string; intact: boolean }[] };
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]?.intact).toBe(true);
    const name = artifacts[0]!.file.split("/").at(-1)!;
    const found = readdirSync(app.fixture.projectDir, { recursive: true }).map(String).find((path) => path.endsWith(name));
    expect(found, `${artifacts[0]!.file} in the project`).toBeDefined();
    expect(readFileSync(join(app.fixture.projectDir, found!)).subarray(1, 4).toString()).toBe("PNG");
  });

  test("a table of pandas is a table, and an HTML page with its own code is drawn apart", async ({ page, app }) => {
    test.skip(!has("pandas"), `no pandas in ${python}`);
    await open(page, app, "import pandas as pd\npd.DataFrame({'cycles': [12000, 48000]})", "from IPython.display import HTML\nHTML('<p id=\"n\"></p><script>document.getElementById(\"n\").textContent = 6 * 7</script>')");
    await run(page, 1);
    await expect(outputAt(page, 1).getByRole("table", { name: "Table of cell 1" })).toContainText("48000", slow);
    await run(page, 2);
    await expect(outputAt(page, 2).frameLocator("iframe").locator("#n")).toHaveText("42", slow);
  });

  test("a long output scrolls in its own box, and is hidden and shown again", async ({ page, app }) => {
    await open(page, app, "for step in range(400):\n    print('step', step)");
    await run(page, 1);
    const box = outputAt(page, 1).getByLabel("Long output of cell 1");
    await expect(box).toContainText("step 399", slow);
    expect(await box.evaluate((element) => element.scrollHeight > element.clientHeight + 100)).toBe(true);
    await expect(outputAt(page, 1)).toContainText("385 more lines.");
    await cellMenu(page, 1, "Output", "Hide or show");
    await expect(box).toBeHidden();
    await cellMenu(page, 1, "Output", "Hide or show");
    await expect(box).toBeVisible();
  });

  test("a script of Analysis runs in a console of the same Python", async ({ page, app }) => {
    writeFileSync(join(app.fixture.projectDir, "analysis", "fit.py"), "slope = 2\nprint('slope', slope)\n");
    await openApp(page, app, "#/notebook");
    await openScript(page, "fit.py");
    await page.getByRole("toolbar", { name: "Run" }).getByRole("button", { name: "Run", exact: true }).click();
    await expect(page.getByRole("log", { name: "Console output" })).toContainText("slope 2", slow);
    await expect(variables(page).getByRole("row", { name: /^slope int 2/ })).toBeVisible(slow);
  });
});
