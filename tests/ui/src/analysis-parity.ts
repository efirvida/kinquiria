import { proposePackages } from "../../../packages/harness/dist/index.js";
import { rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Locator, type Page } from "@playwright/test";
import { answerComputers } from "./computers-parity.ts";
import type { AgentScript, LibraryApp } from "./library-app.ts";
import { FIT_PATH, SCRIPT_PATH, seedNotebookKeysParity, seedNotebookOutputParity, seedNotebookParity, startNotebookParity } from "./notebook-parity.ts";

/** The states of notebook.html (its address after `#`; `keys-dialog` is `#keys`) that the application can reach. */
export const NOTEBOOK_STATES = [
  "agent", "ask", "ask-edit", "variables", "details", "complete", "help", "running", "stopped", "conflict", "restart", "restart-run", "restart-clear", "shutdown", "job", "note", "keys-dialog", "blank", "no-environment",
  "menu-new", "menu-run", "menu-add", "menu-where", "menu-more", "menu-cell", "menu-document", "rename",
] as const;
/** The states of analysis.html that the application can reach. */
export const SCRIPT_STATES = ["menu-new", "menu-run", "menu-where", "menu-more", "restart", "restart-run", "shutdown", "arguments", "runs", "job", "jobs", "job-cluster", "job-colab", "job-ssh", "job-stays", "jobs-cluster", "note", "variables", "agent", "ask", "ask-edit", "ask-moved", "ask-new"] as const;
/** The states of environments.html that the application can reach. */
export const ENVIRONMENT_STATES = ["details", "add", "adding", "new", "installing", "offline", "failed", "no-pixi"] as const;

const NOTEBOOK = `analysis/fatigue-sn-fit.ipynb`;
const BOOTSTRAP = [
  "# 95 % interval of b: 1000 resamples of the 46 valid coupons",
  "x, y = logN.to_numpy(), logS.to_numpy()",
  "idx = np.random.default_rng(7).integers(0, len(x), (1000, len(x)))",
  "slopes = [np.polyfit(x[i], y[i], 1)[0] for i in idx]",
  "np.percentile(slopes, [2.5, 97.5]).round(3)",
].join("\n");
/** What the agent asks in the tab of the notebook: to run the cell it wrote, or to change another. */
export const ASK_RUN = { kind: "run", notebook: NOTEBOOK, cell: "cell 5", after: BOOTSTRAP } as const;
export const ASK_EDIT = {
  kind: "edit",
  notebook: NOTEBOOK,
  cell: "cell 5",
  before: BOOTSTRAP,
  after: BOOTSTRAP.replace("1000 resamples", "2000 resamples").replace("(1000, len", "(2000, len"),
} as const;

/** What the agent asks in the tab of the script. */
export const ASK_RUN_SCRIPT = { kind: "run", notebook: SCRIPT_PATH, cell: "fit_sn.py", after: "# the whole file", script: { lines: 21 } } as const;
export const ASK_EDIT_SCRIPT = {
  kind: "edit",
  notebook: SCRIPT_PATH,
  cell: "line 13",
  before: "b, logA = np.polyfit(logN, logS, 1)",
  after: "(b, logA), cov = np.polyfit(logN, logS, 1, cov=True)",
  script: { lines: 21, from: 13, to: 13 },
} as const;

/** A script the agent suggested, which is not in the project. */
export const ASK_NEW_SCRIPT = {
  kind: "run",
  notebook: "analysis/interval.py",
  cell: "interval.py",
  after: 'import numpy as np\nimport pandas as pd\n\ncoupons = pd.read_csv("data/coupons.csv")\nprint(np.log10(coupons["cycles"]).describe())',
  script: { lines: 5, fresh: true },
} as const;
export const ASK_MOVED_SCRIPT = { ...ASK_EDIT_SCRIPT, moved: true } as const;

/** What it asks of a folder of another computer: it is asked about each time. */
export const askThere = (there: { readonly folder: string; readonly computer: string; readonly path: string }) =>
  ({
    cell: {
      kind: "run",
      notebook: "fatigue-sn-fit.ipynb",
      cell: "cell 3",
      after: 'valid = coupons[coupons["cycles"] > 0]   # drops the 2 aborted tests\nlogN = np.log10(valid["cycles"])\nlogS = np.log10(valid["stress_max_mpa"])\nb, logA = np.polyfit(logN, logS, 1)',
      there,
    },
    line: { ...ASK_EDIT_SCRIPT, notebook: "scripts/fit_sn.py", there },
  }) as const;
type AskedThere = ReturnType<typeof askThere>;

/** One turn of the notebook's agent: a question, an answer and, with `offer`, the confirmation it asks for (ADR-0052). */
export const notebookAgent = (offer?: typeof ASK_RUN | typeof ASK_EDIT | typeof ASK_RUN_SCRIPT | typeof ASK_EDIT_SCRIPT | typeof ASK_MOVED_SCRIPT | typeof ASK_NEW_SCRIPT | AskedThere[keyof AskedThere], answer: unknown = { ok: true }): AgentScript =>
  ({
    version: 1,
    steps: [
      { action: "prompt", text: "*" },
      { action: "event", event: { type: "turn_start" } },
      { action: "event", event: { type: "text", text: "The fit gives b = −0.088 but no interval. I wrote a cell, which resamples the 46 coupons 1000 times and gives one. It has not run." } },
      ...(offer === undefined
        ? []
        : [{ action: "dialog", request: { kind: "confirm", title: `${offer.kind === "run" ? "Run" : "Edit"} ${offer.cell} of ${offer.notebook}?`, message: offer.after, remember: offer }, answer }]),
      { action: "event", event: { type: "turn_end" } },
    ],
  }) as AgentScript;

export const cellsOf = (page: Page): Locator => page.getByRole("main").getByRole("region", { name: /^(Code|Text|Plain text) cell/ });
export const dock = (page: Page): Locator => page.getByRole("complementary", { name: "Dock" });

/** Opens a notebook of the side list, by its name. */
export async function openNotebook(page: Page, name = "fatigue-sn-fit"): Promise<void> {
  await page.getByRole("list", { name: "Notebooks", exact: true }).getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("main", { name: `Notebook ${name}` })).toBeVisible();
}

/** Opens a script of the side list, by its name. */
export async function openScript(page: Page, name = "fit_sn.py"): Promise<void> {
  await page.getByRole("list", { name: "Scripts", exact: true }).getByRole("link", { name, exact: true }).click();
  // The box Monaco writes in has no width of its own, so it is there and not "visible".
  await expect(page.getByRole("main", { name: "Script" }).getByRole("textbox", { name, exact: true })).toBeAttached();
}
export const consoleOf = (page: Page): Locator => page.getByRole("region", { name: "Console", exact: true });
/** Waits until what runs in the console has ended. */
export const settled = (page: Page): Promise<void> => expect(page.getByRole("toolbar", { name: "Run" }).getByRole("button", { name: "Stop", exact: true })).toBeDisabled();

/** The agent's tab of a place with one question asked. */
export async function askInDock(page: Page, text = "How sure is the slope b?"): Promise<void> {
  await dock(page).getByRole("tab", { name: /^Agent/ }).click();
  await dock(page).getByRole("textbox", { name: "Ask the agent" }).fill(text);
  await dock(page).getByRole("button", { name: "Send" }).click();
}

/** Runs `act` with the idle limit of a kernel (30 minutes) shortened to a moment: the server runs in this process, and its timers with it. */
export async function withShortIdle(act: () => Promise<void>): Promise<void> {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => real(run, ms === 1_800_000 ? 150 : ms, ...(rest as []))) as typeof setTimeout;
  try {
    await act();
  } finally {
    globalThis.setTimeout = real;
  }
}

/** The three jobs of analysis.html#jobs: one that runs, one that finished and one that reached its limit. */
async function seedJobs(app: LibraryApp): Promise<void> {
  const folder = layoutPath(app.fixture.projectDir, "jobs");
  await mkdir(folder, { recursive: true });
  const file = join(app.fixture.projectDir, SCRIPT_PATH);
  const text = await readFile(file, "utf8");
  const files = [1, 2, 3].map((batch) => ({ path: `data/sweep-B${batch}.csv`, bytes: 800_000 }));
  const ended = [
    { id: "J-00000001", name: "Fatigue sweep, B1 to B3", state: "finished", seconds: 8040, cpuSeconds: 7740, peakRssKb: 1_171_875, files, printed: "B1: 46 coupons\nB2: 44 coupons\nB3: 45 coupons\n" },
    { id: "J-00000002", name: "Mesh of the scarf joint", state: "limit", seconds: 7200, cpuSeconds: 7080, peakRssKb: 3_027_343, files: files.slice(0, 2), printed: "level 1: 12 400 elements\nlevel 2: 48 900 elements\n" },
  ];
  for (const [at, { printed, ...job }] of ended.entries())
    await writeFile(join(folder, `${job.id}.json`), JSON.stringify({ job: { ...job, path: SCRIPT_PATH, at: new Date(Date.now() - (at + 1) * 86_400_000).toISOString(), maxSeconds: 7200 }, outputs: [{ output_type: "stream", name: "stdout", text: printed }] }));
  // The one that runs has this text; the page then shows the script as it was.
  await writeFile(file, "# WAIT\n");
  const { id } = (await app.call("jobs.start", { path: SCRIPT_PATH, name: "Bootstrap of the interval", maxSeconds: 7200, graceSeconds: 60 })) as { id: string };
  await expect.poll(async () => ((await app.call("jobs.read", { id })) as { outputs: unknown[] }).outputs.length).toBe(1);
  await writeFile(file, text);
}

/** The states of notebook-first-use.html of a project that brings its environment. */
export const CARRIED_STATES = ["carried", "carried-near", "carried-other", "carried-bad"] as const;

/** A project received with the environment `fatigue-fe`, made for one system, of `total` packages. */
export async function bringEnvironment(app: LibraryApp, how: { platform?: string; from?: string; total?: number } = {}): Promise<void> {
  const { platform = `linux-${process.arch === "arm64" ? "aarch64" : "64"}`, from = "https://conda.anaconda.org/conda-forge", total = 172 } = how;
  const folder = layoutPath(app.fixture.projectDir, "environmentCopy");
  await mkdir(folder, { recursive: true });
  const packages = Array.from({ length: total }, (_, at) => `${from}/noarch/package-${at}-1.0-h1_0.conda`);
  await writeFile(join(folder, "pixi.toml"), `[workspace]\nchannels = ["conda-forge"]\nname = "fatigue-fe"\nplatforms = ["${platform}"]\nversion = "0.1.0"\n\n[tasks]\n\n[dependencies]\nipykernel = ">=7.4.0,<8"\npython = "3.12.*"\npandas = ">=3.1.2,<4"\nmatplotlib = ">=3.11.2,<4"\n`);
  await writeFile(join(folder, "pixi.lock"), `version: 7\nenvironments:\n  default:\n    packages:\n      ${platform}:\n${packages.map((one) => `      - conda: ${one}\n`).join("")}packages:\n${packages.map((one) => `- conda: ${one}\n`).join("")}`);
  await writeFile(layoutPath(app.fixture.projectDir, "environment"), JSON.stringify({ default: "fatigue-fe" }));
}

/** Before the page opens: the project of the state. */
export async function seedAnalysis(app: LibraryApp, screen: string): Promise<void> {
  if (screen.startsWith("environments")) {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    const by = { model: "test-model", now: () => new Date(Date.now() - 6 * 60_000) };
    proposePackages(app.fixture.projectDir, { packages: ["meshio"], reason: "It reads the `.msh` files in `data/`." }, by);
    proposePackages(app.fixture.projectDir, { packages: ["r-desolve"], reason: "The notebook `ode-sweep` needs it.", environment: "ode", language: "r" }, by);
    if (screen === "environments no-pixi") rmSync(app.pixiPath);
    return;
  }
  if (screen.startsWith("script")) {
    await seedNotebookParity(app);
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    if (screen === "script jobs" || screen === "script jobs-cluster") await seedJobs(app);
    return;
  }
  if (screen === "notebook output") {
    await seedNotebookOutputParity(app);
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    return;
  }
  if (screen === "notebook keys") await seedNotebookKeysParity(app);
  else await seedNotebookParity(app);
  // Keeping an output needs no kernel: the figure of cell 2 is kept with or without an environment.
  if (screen === "notebook no-environment") await app.call("notebook.keepOutput", { path: FIT_PATH, cellIndex: 2, output: 1 });
  if (screen.startsWith("notebook carried")) {
    // The one of this computer was made for something else; the project then arrives with its own.
    if (screen === "notebook carried-other") await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: false });
    await bringEnvironment(app, screen === "notebook carried-near" ? { platform: "osx-arm64" } : screen === "notebook carried-bad" ? { from: "https://example.org/conda-forge" } : {});
    return;
  }
  if (screen === "notebook first-use" || screen === "notebook no-environment") return;
  const start = () => startNotebookParity(app, screen === "notebook keys" ? { keep: false } : {});
  if (screen === "notebook running") {
    // The kernel holds its variables first; then the cell becomes one that goes on until it is interrupted.
    await start();
    const file = join(app.fixture.projectDir, FIT_PATH);
    await writeFile(file, (await readFile(file, "utf8")).replace("# drops the 2 aborted tests", "# WAIT"));
    return;
  }
  if (screen !== "notebook stopped") return start();
  await withShortIdle(async () => {
    await start().catch(() => undefined);
    await expect.poll(async () => ((await app.call("notebook.read", { path: FIT_PATH })) as { kernel: { stoppedAfterSeconds?: number } }).kernel.stoppedAfterSeconds).toBe(1800);
  });
}

/**
 * Opens fatigue-sn-fit beside fit_sn.py, as the mockups have them: the first notebook of the project opens by itself, and is closed.
 */
export async function openFitAlone(page: Page): Promise<void> {
  await openScript(page);
  await openNotebook(page);
  const first = page.getByRole("tab", { name: /^coupon-cleaning/ });
  if ((await first.count()) > 0) await first.locator(".tab-close").click();
  await expect(first).toHaveCount(0);
}

/** From the page as it opens to a state of analysis.html: fit_sn.py ran, a line was typed in the console, and the caret is in the fit. */
export async function driveScript(page: Page, state: string): Promise<void> {
  if (state === "job-colab") await answerComputers(page, "colab");
  if (state === "job-ssh") await answerComputers(page, "ssh");
  if (state === "job-stays") await answerComputers(page, "stays");
  if (state.endsWith("-cluster")) await answerComputers(page, state === "jobs-cluster" ? "script" : "rest");
  await openFitAlone(page);
  await page.getByRole("tab", { name: "fit_sn.py" }).click();
  await openScript(page);
  const run = page.getByRole("toolbar", { name: "Run" }).getByRole("button", { name: "Run", exact: true });
  // Two runs, and the first one is cleared from the console: its plot stays, so the last one is the second.
  await run.click();
  await expect(dock(page).getByText("1 of 1")).toBeVisible();
  await settled(page);
  await consoleOf(page).getByRole("button", { name: "Clear" }).click();
  await expect(page.getByRole("log", { name: "Console output" })).toBeEmpty();
  await run.click();
  await expect(dock(page).getByText("2 of 2")).toBeVisible();
  await settled(page);
  await consoleOf(page).getByRole("textbox").fill('valid["batch"].value_counts()');
  await page.keyboard.press("Enter");
  await expect(page.getByRole("log", { name: "Console output" })).toContainText("dtype: int64");
  await settled(page);
  await page.getByRole("textbox", { name: "fit_sn.py" }).press("Control+Home");
  for (let line = 1; line < 13; line++) await page.keyboard.press("ArrowDown");
  await expect(page.locator(".an-is-cell").first()).toBeVisible();
  if (state === "agent" || state.startsWith("ask")) {
    await askInDock(page, "What does line 13 do?");
    await expect(state === "agent" ? dock(page).getByText("It has not run.") : dock(page).getByRole("group", { name: /^(Run|Change|Add) / })).toBeVisible();
  } else if (state === "variables") {
    await dock(page).getByRole("row", { name: /^coupons/ }).click();
    await expect(dock(page).getByRole("table", { name: "First rows of coupons" })).toBeVisible();
  } else if (state === "note") await dock(page).getByRole("button", { name: "Make a note" }).click();
  else if (state === "restart") await menu(page, "Where this runs", "Restart…");
  else if (state === "shutdown") await menu(page, "Where this runs", "Stop and free the memory…");
  else if (state === "restart-run") await menu(page, "Ways to run", "Run the file from a clean start…");
  else if (state === "arguments") await menu(page, "Ways to run", "Arguments and folder…");
  else if (state === "job" || state === "job-stays") await menu(page, "Ways to run", "Run as a job…");
  else if (state === "job-cluster" || state === "job-colab" || state === "job-ssh") {
    await menu(page, "Ways to run", "Run as a job…");
    await page.getByRole("combobox", { name: "Where it runs" }).selectOption({ "job-colab": "Google Colab", "job-ssh": "lab-tower" }[state as string] ?? "campus-cluster");
    if (state === "job-colab") await page.getByRole("combobox", { name: "Machine" }).selectOption("CPU");
    await expect(page.getByRole("button", { name: "Send the job" })).toBeEnabled();
  } else if (state === "jobs-cluster") {
    await expect(dock(page).getByRole("article")).toHaveCount(4);
    await dock(page).getByRole("article").first().scrollIntoViewIfNeeded();
  } else if (state === "jobs") {
    await expect(dock(page).getByRole("article")).toHaveCount(3);
    await dock(page).getByRole("article").last().scrollIntoViewIfNeeded();
  } else if (state === "runs") {
    await menu(page, "More", "Runs of this file…");
    await expect(page.getByRole("table", { name: "Runs" }).locator("tbody tr").first()).toBeVisible();
  } else if (state.startsWith("menu-")) await menu(page, { new: "New", run: "Ways to run", where: "Where this runs", more: "More" }[state.slice(5)]!);
}

/** From the page as it opens to the state the mockup draws, by the controls and keys a person uses. */
export async function driveNotebook(page: Page, app: LibraryApp, state: string): Promise<void> {
  if (state === "first-use" || state.startsWith("carried")) {
    await expect(page.getByRole("main", { name: "Create an environment" })).toBeVisible();
    return;
  }
  if (state === "no-environment") await page.getByRole("button", { name: "Not now" }).click();
  const cells = cellsOf(page);
  await openFitAlone(page);
  const main = page.getByRole("main");
  if (state === "output") {
    const more = cells.nth(0);
    await more.click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+Enter");
    await expect(more.getByRole("form", { name: "Input requested by cell 1" })).toBeVisible();
    await cells.nth(3).click({ position: { x: 5, y: 5 } });
    return;
  }
  if (state === "keys") {
    // Shift+R on the last text cell draws it beside its source; the heading of the S–N fit is the selected cell.
    await expect(cells).toHaveCount(4);
    await cells.nth(3).focus();
    await page.keyboard.press("Shift+r");
    await expect(cells.nth(3).getByLabel("Text source")).toBeVisible();
    await cells.nth(1).focus();
    return;
  }
  const second = cells.nth(2);
  await second.click({ position: { x: 5, y: 5 } });
  await expect(second).toHaveAccessibleName(/selected/);
  if (state === "" || state === "stopped" || state === "no-environment") return;
  if (state === "agent") {
    await askInDock(page);
    await expect(dock(page).getByText("It has not run.")).toBeVisible();
  } else if (state === "ask" || state === "ask-edit") {
    await askInDock(page);
    await expect(dock(page).getByRole("group", { name: /^(Run|Change) cell/ })).toBeVisible();
  } else if (state === "variables") {
    await dock(page).getByRole("row", { name: /^coupons/ }).click();
    await expect(dock(page).getByRole("table", { name: "First rows of coupons" })).toBeVisible();
  } else if (state === "details") {
    await second.getByRole("button", { name: /Run details$/ }).click();
    await expect(second.getByRole("group", { name: "Run details of cell 3" })).toBeVisible();
  } else if (state === "complete" || state === "help") {
    await page.keyboard.press("Enter");
    await expect(second.getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(state === "complete" ? "\nb, logA = np.poly" : "\nb, logA = np.polyfit(");
    if (state === "complete") await expect(second.locator(".suggest-widget .monaco-list-row").first()).toBeVisible();
    else {
      await page.keyboard.press("Shift+Tab");
      await expect(second.getByRole("note", { name: "Help on np.polyfit" })).toBeVisible();
    }
  } else if (state === "running") {
    await second.focus();
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Control+Enter");
    await expect(page.getByText("Cell 3 is running, 1 is waiting")).toBeVisible();
    await expect(second.getByText("waiting", { exact: true })).toBeVisible();
    // The mockup has the running cell selected, alone.
    await cellsOf(page).nth(2).focus();
  } else if (state === "conflict") {
    await second.focus();
    await page.keyboard.press("Enter");
    await expect(second.getByRole("textbox", { name: "Python source" })).toBeFocused();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await expect(page.locator(".tab .mod-dot")).toHaveCount(1);
    await page.keyboard.press("Escape");
    const file = join(app.fixture.projectDir, FIT_PATH);
    await writeFile(file, (await readFile(file, "utf8")).replace("Batches B1–B3", "Batches B1 to B3"));
    await page.keyboard.press("Control+s");
    await expect(main.getByRole("alert")).toContainText("The file changed outside the application");
  } else if (state === "restart") await main.getByRole("button", { name: "Restart kernel" }).click();
  else if (state === "restart-run") await menu(page, "Ways to run", "Restart and run all…");
  else if (state === "restart-clear") await menu(page, "Where this runs", "Restart and clear outputs…");
  else if (state === "shutdown") await menu(page, "Where this runs", "Stop and free the memory…");
  else if (state === "job") await menu(page, "Ways to run", "Run this cell as a job…");
  else if (state === "note") {
    await second.getByRole("button", { name: "Make a note" }).click();
    await expect(page.getByRole("dialog", { name: "New note" })).toBeVisible();
  } else if (state === "keys-dialog") await page.keyboard.press("Control+Shift+h");
  else if (state === "blank") {
    await menu(page, "New", "New notebook");
    await expect(page.getByRole("main", { name: "Notebook Untitled" })).toBeVisible();
    await expect(cellsOf(page).first().getByRole("textbox", { name: "Python source" })).toBeFocused();
  } else if (state === "menu-cell") await second.getByRole("button", { name: "Cell actions" }).click();
  else if (state === "menu-document" || state === "rename") {
    const row = page.getByRole("list", { name: "Notebooks", exact: true }).getByRole("link", { name: "fatigue-sn-fit" });
    if (state === "rename") await row.press("F2");
    else {
      const box = (await row.boundingBox())!;
      await row.click({ button: "right", position: { x: 24, y: box.height - 4 } });
    }
  } else if (state.startsWith("menu-")) await menu(page, { new: "New", run: "Ways to run", add: "Add a cell", where: "Where this runs", more: "More" }[state.slice(5)]!);
}

/** The button that opens each menu, by the name of its menu. */
const MENU_BUTTON: Record<string, (page: Page) => Locator> = {
  New: (page) => page.locator(".panel-head").getByRole("button", { name: "New" }),
  "Ways to run": (page) => page.getByRole("button", { name: "Ways to run" }),
  "Add a cell": (page) => page.getByRole("toolbar").getByRole("button", { name: "Cell", exact: true }),
  "Where this runs": (page) => page.getByRole("toolbar").locator('[title="Where this runs"]'),
  More: (page) => page.getByRole("toolbar").getByRole("button", { name: "More", exact: true }),
};

/** Opens a menu of the notebook and, when named, chooses a row of it. */
export async function menu(page: Page, name: string, row?: string): Promise<void> {
  await MENU_BUTTON[name]!(page).click();
  await expect(page.getByRole("menu").first()).toBeVisible();
  if (row !== undefined) await page.getByRole("menuitem", { name: new RegExp(`^${row}`) }).click();
}

export async function driveEnvironments(page: Page, app: LibraryApp, state: string): Promise<void> {
  const main = page.getByRole("main");
  await expect(page.getByRole("main", { name: "Environment fatigue-fe" })).toBeVisible();
  // It is pixi that lists the packages.
  if (state !== "no-pixi") await expect(main.getByRole("table", { name: "Installed packages" }).locator("tbody tr").first()).toBeVisible();
  if (state === "") return;
  if (state === "details") {
    await main.getByRole("tab", { name: "Details" }).click();
    return;
  }
  if (state === "add" || state === "adding") {
    await main.getByRole("searchbox").fill("meshio");
    await main.getByRole("button", { name: "Add meshio", exact: true }).click();
    const card = main.getByRole("group", { name: "Add meshio to fatigue-fe?" });
    await expect(card).toBeVisible();
    if (state === "add") return;
    app.pixi.delayMs = 60_000;
    await card.getByRole("button", { name: "Add", exact: true }).click();
    await expect(main.getByText(/^Adding meshio/)).toBeVisible();
    return;
  }
  await page.locator(".panel-head").getByRole("button", { name: "New environment" }).click();
  await expect(main.getByRole("textbox", { name: "Name" })).toBeVisible();
  if (state === "offline") await page.evaluate(() => { Object.defineProperty(navigator, "onLine", { get: () => false }); window.dispatchEvent(new Event("offline")); });
  if (state === "no-pixi") await expect(main.getByRole("heading", { name: "One more download, the first time" })).toBeVisible();
  // The suggestions are read by themselves; once pixi is slow they would come after the picture.
  if (state === "installing") await expect(page.getByRole("region", { name: "Suggestions" }).locator("summary", { hasText: "Details" })).toHaveCount(2);
  if (state === "installing") app.pixi.delayMs = 60_000;
  if (state === "failed") app.pixi.failAdd = "Cannot solve the request because of: No candidates were found for scipy 9.*.";
  if (state === "installing" || state === "failed") {
    await main.getByRole("button", { name: "Create" }).click();
    await expect(main.getByText(state === "failed" ? "The environment was not made" : /^Creating/).first()).toBeVisible();
  }
}
