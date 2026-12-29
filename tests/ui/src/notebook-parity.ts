import { readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import type { LibraryApp } from "./library-app.ts";

const lines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+/g) ?? [];
const COLUMNS = ["coupon_id", "batch", "stress_max_mpa", "r_ratio", "cycles", "failure_mode", "temp_c"];
const ROWS = [
  ["BJ-B1-01", "B1", "38.0", "0.1", "523400", "cohesive", "22.9"],
  ["BJ-B1-02", "B1", "44.0", "0.1", "154300", "interface", "23.0"],
  ["BJ-B1-03", "B1", "60.0", "0.1", "4870", "interface", "23.0"],
  ["BJ-B1-04", "B1", "42.0", "0.1", "301900", "interface", "23.1"],
  ["BJ-B1-05", "B1", "52.0", "0.1", "22940", "cohesive", "23.0"],
];
/** What pandas writes for `coupons.head()`: an index column with an empty header, then the columns. */
const DATAFRAME = `<table border="1" class="dataframe"><thead><tr style="text-align: right;"><th></th>${COLUMNS.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${ROWS.map((row, i) => `<tr><th>${i}</th>${row.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
/** The figure that notebook.html draws, with its own title: 46 coupons and the line of the fit. */
const SN_PLOT = readFileSync(join(root, "docs/design/mockups/notebook.html"), "utf8")
  .match(/<svg viewBox="0 0 540 250"[\s\S]*?<\/svg>/)![0]
  .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="250" font-family="sans-serif" font-size="11" fill="#444" stroke-width="1" ')
  .replaceAll('class="grid"', 'stroke="#ddd"').replaceAll('class="frame"', 'stroke="#888"').replaceAll('class="band"', 'fill="#0b665c" fill-opacity="0.12"')
  .replaceAll('class="fit"', 'stroke="#0b665c" stroke-width="2"').replaceAll('class="pt"', 'fill="none" stroke="#333"').replaceAll(/class="axis(-title)?"/g, "");

/** The notebook of the mockup, from the project folder. */
export const FIT_PATH = "analysis/fatigue-sn-fit.ipynb";

/** What a run left with its cell (ADR-0043), today at that hour. */
const record = (hour: number, minute: number, wallSeconds: number, cpuSeconds: number, megabytes: number, entries: object[] = []) => {
  const at = new Date();
  at.setHours(hour, minute, 0, 0);
  return { kinquiria: { run: { wallSeconds, cpuSeconds, peakRssKb: megabytes * 1024, environment: "fatigue-fe", python: "3.12.4", lockfile: "e7f3a91c", at: at.toISOString(), files: { via: "python-audit-hook", entries } } } };
};
const read = (path: string) => ({ path, role: "read", bytes: 3174, mtime: "2026-12-18T09:14:02Z" });
const written = (path: string) => ({ path, role: "written", bytes: 412, mtime: "2026-12-18T09:31:40Z" });

const md = (id: string, text: string) => ({ cell_type: "markdown", id, metadata: {}, source: lines(text) });
const code = (id: string, count: number | null, text: string, outputs: object[] = [], metadata: object = {}) => ({ cell_type: "code", id, metadata, execution_count: count, source: lines(text), outputs });
const notebook = (cells: object[]) => ({
  cells,
  metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } },
  nbformat: 4,
  nbformat_minor: 5,
});

/** Its last cell is the agent's. */
export const FIT = notebook([
  md("intro", "## S–N fit, bonded single-lap coupons\n\nBatches B1–B3, load ratio *R* = 0.1, room temperature. Tests that were aborted before any damage was recorded (`cycles = 0`) are left out of the fit and kept in the file.\n"),
  code(
    "load",
    1,
    'import pandas as pd\nimport numpy as np\n\ncoupons = pd.read_csv("data/coupons.csv")\nprint(coupons.shape)\ncoupons.head()',
    [
      { output_type: "stream", name: "stdout", text: ["(48, 7)\n"] },
      { output_type: "execute_result", execution_count: 1, metadata: {}, data: { "text/plain": lines("   coupon_id batch ..."), "text/html": lines(DATAFRAME) } },
    ],
    record(11, 2, 0.3, 0.2, 96, [read("data/coupons.csv")]),
  ),
  code(
    "fit",
    2,
    'valid = coupons[coupons["cycles"] > 0]   # drops the 2 aborted tests\nlogN = np.log10(valid["cycles"])\nlogS = np.log10(valid["stress_max_mpa"])\nb, logA = np.polyfit(logN, logS, 1)      # Basquin: S = A * N**b\nr2 = np.corrcoef(logN, logS)[0, 1] ** 2\nprint(f"b = {b:.3f}  A = {10**logA:.1f} MPa  R² = {r2:.3f}")\nn = np.logspace(3.2, 6.4)\nax = valid.plot.scatter("cycles", "stress_max_mpa", loglog=True)\nax.plot(n, 10**logA * n**b, color="k")',
    [
      { output_type: "stream", name: "stdout", text: ["b = -0.088  A = 125.9 MPa  R² = 0.883\n"] },
      { output_type: "display_data", metadata: {}, data: { "image/svg+xml": lines(SN_PLOT), "text/plain": ["S–N curve of 46 coupons, log–log"] } },
    ],
    record(11, 31, 1.2, 1.1, 212, [written("fit-params.json"), written("residuals.csv"), written("sn-curve.svg")]),
  ),
  code(
    "batches",
    3,
    '# Batch B4 was tested later. It joins once its file exists.\nBATCHES = ["B1", "B2", "B3", "B4"]\n\nframes = []\nfor batch in BATCHES:\n    path = f"data/coupons_{batch.lower()}.csv"\n    if batch == "B4":\n        print("B4 requested:", path)\n        # the lab export that writes this file has not run yet\n        frames.append(pd.read_csv(path))',
    [
      { output_type: "stream", name: "stdout", text: ["B4 requested: data/coupons_b4.csv\n"] },
      {
        output_type: "error",
        ename: "FileNotFoundError",
        evalue: "no such file: 'data/coupons_b4.csv'",
        traceback: ["FileNotFoundError                         Traceback (most recent call last)", "Cell In[3], line 10", "FileNotFoundError: no such file: 'data/coupons_b4.csv'"],
      },
    ],
    record(11, 33, 0.4, 0.2, 84, [{ path: "data/coupons_b4.csv", role: "read" }]),
  ),
  code(
    "bootstrap",
    null,
    "# 95 % interval of b: 1000 resamples of the 46 valid coupons\nx, y = logN.to_numpy(), logS.to_numpy()\nidx = np.random.default_rng(7).integers(0, len(x), (1000, len(x)))\nslopes = [np.polyfit(x[i], y[i], 1)[0] for i in idx]\nnp.percentile(slopes, [2.5, 97.5]).round(3)",
    [],
    { kinquiria: { origin: "agent" } },
  ),
]);
const CLEANING = notebook([md("c1", "# Coupon cleaning\n\nDrop the aborted tests.\n"), code("c2", null, 'coupons = pd.read_csv("data/coupons.csv")')]);

/**
 * Add only the data the Notebooks mockup draws (notebook.html): `fatigue-sn-fit.ipynb` with its
 * Markdown cell, its table result, its figure and its cell written by the agent, and
 * `coupon-cleaning.ipynb`, in place of the standard project's one notebook. Call from the parity test only.
 */
/** fit_sn.py as analysis.html shows it. */
export const SCRIPT_PATH = "analysis/fit_sn.py";
export const SCRIPT = `"""S-N fit of the bonded coupons (Basquin)."""
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

# %% Load the coupons
coupons = pd.read_csv("data/coupons.csv")
valid = coupons[coupons["cycles"] > 0]

# %% Fit
logN = np.log10(valid["cycles"])
logS = np.log10(valid["stress_max_mpa"])
b, logA = np.polyfit(logN, logS, 1)
r2 = np.corrcoef(logN, logS)[0, 1] ** 2
print(f"b = {b:.3f}   A = {10**logA:.1f} MPa   R2 = {r2:.3f}")

# %% Plot
n = np.logspace(3.2, 6.4)
plt.loglog(valid["cycles"], valid["stress_max_mpa"], "o")
plt.loglog(n, 10**logA * n**b, "k-")
plt.xlabel("Cycles to failure")`;

export async function seedNotebookParity(app: LibraryApp): Promise<void> {
  const analysis = join(app.fixture.projectDir, "analysis");
  // The session in which the agent wrote its cell; an application with no agent has none.
  const made = (await app.call("agent.session.create", { kind: "research" }).catch(() => undefined)) as { sessionId: string } | undefined;
  if (made !== undefined) await app.call("agent.session.rename", { ...made, title: "Fatigue limit, GFRP laminate" });
  const written = new Date();
  written.setHours(11, 36, 0, 0);
  const fit = structuredClone(FIT) as { cells: { id?: string; metadata: object }[] };
  for (const cell of fit.cells) if (cell.id === "bootstrap") cell.metadata = { kinquiria: { origin: "agent", at: written.toISOString(), ...(made === undefined ? {} : { session: made.sessionId, turn: 1 }) } };
  await rm(join(analysis, "coupons.ipynb"), { force: true });
  await mkdir(analysis, { recursive: true });
  await writeFile(join(analysis, "fatigue-sn-fit.ipynb"), `${JSON.stringify(fit, null, 1)}\n`);
  await writeFile(join(analysis, "coupon-cleaning.ipynb"), `${JSON.stringify(CLEANING, null, 1)}\n`);
  await writeFile(join(analysis, "fit_sn.py"), SCRIPT);
}

/**
 * What notebook.html shows of a kernel at work: its environment made by the fake pixi, a kernel that holds the variables, and the figure of
 * cell 2 kept. The server runs the cell and the file stays as it was: outputs are the view's to write.
 */
export async function startNotebookParity(app: LibraryApp, { keep = true }: { keep?: boolean } = {}): Promise<void> {
  const path = FIT_PATH;
  await app.call("environments.create", { name: "fatigue-fe", packages: ["python", "jupyterlab"], makeDefault: true });
  if (keep) await app.call("notebook.keepOutput", { path, cellIndex: 2, output: 1 });
  await app.call("notebook.run", { path, cellId: "fit" });
  await expect.poll(async () => ((await app.call("notebook.variables", { path })) as { variables: unknown[] }).variables.length, { timeout: 20_000 }).toBeGreaterThan(0);
}

/** Puts one notebook in the place of fatigue-sn-fit.ipynb. */
const replaceFit = async (app: LibraryApp, cells: object[]) => {
  await seedNotebookParity(app);
  await writeFile(join(app.fixture.projectDir, "analysis", "fatigue-sn-fit.ipynb"), `${JSON.stringify(notebook(cells), null, 1)}\n`);
};

/** The notebook of notebook-keys.html: a folded heading with its two cells, the heading of the S–N fit, a code cell whose output is hidden and a text cell. */
export async function seedNotebookKeysParity(app: LibraryApp): Promise<void> {
  await replaceFit(app, [
    { ...md("prep", "## Data preparation"), metadata: { heading_collapsed: true } },
    code("p1", 1, 'coupons = pd.read_csv("data/coupons.csv")', [], record(11, 2, 0.3, 0.2, 96)),
    md("p2", "Two tests were aborted."),
    md("fit-head", "## S–N fit"),
    code(
      "fit",
      2,
      'b, logA = np.polyfit(logN, logS, 1)\nprint(f"b = {b:.3f}  R² = {r2:.3f}")',
      [{ output_type: "stream", name: "stdout", text: ["b = -0.088  R² = 0.883\n"] }],
      { ...record(11, 31, 1.2, 1.1, 212, [written("fit-params.json")]), jupyter: { outputs_hidden: true } },
    ),
    md("side", "The fit leaves out the **aborted** tests."),
  ]);
}

/** The interactive figure of notebook-output.html, as a library writes it: a page with its drawing. */
const FIGURE_PAGE = `<svg viewBox='0 0 520 220' width='100%' style='max-width:520px;display:block' font-family='system-ui' font-size='11' fill='#444'><path d='M40 20v170h460' fill='none' stroke='#888'/><path d='M50 56 460 176' stroke='#1f77b4' stroke-width='2'/><circle cx='60' cy='60' r='4' fill='#d9622b'/><circle cx='110' cy='78' r='4' fill='#d9622b'/><circle cx='175' cy='92' r='4' fill='#d9622b'/><circle cx='230' cy='112' r='4' fill='#d9622b'/><circle cx='300' cy='128' r='4' fill='#d9622b'/><circle cx='370' cy='150' r='4' fill='#d9622b'/><circle cx='440' cy='168' r='4' fill='#d9622b'/><text x='270' y='210'>cycles to failure</text><text x='46' y='16'>stress amplitude, MPa</text></svg>`;
/** The notebook of notebook-output.html: a cell that asks, coloured text, a long output, formatted text, a module that is missing and a cell that did not run. */
export async function seedNotebookOutputParity(app: LibraryApp): Promise<void> {
  const text = (name: "stdout" | "stderr", value: string) => ({ output_type: "stream", name, text: lines(value) });
  await replaceFit(app, [
    code("ask", null, 'name = input("Operator initials: ")\nprint(f"batch logged by {name}")'),
    code("colour", 4, 'from tqdm import tqdm\nfor size in tqdm([2, 1, 0.5, 0.25]):\n    solve(size)\nprint("[green]B1[/] fitted", "[red]B4[/] file missing")', [
      text("stdout", "\u001b[32mB1\u001b[0m fitted \u001b[31mB4\u001b[0m file missing\n\u001b[1mfit\u001b[0m   \u001b[34mn = 46\u001b[0m   \u001b[4mR² = 0.883\u001b[0m\n"),
      text("stderr", "\u001b[1mWarning\u001b[0m  np.find_common_type is deprecated\n"),
    ], record(11, 50, 8.1, 7.9, 310)),
    code("long", 5, 'for step in range(40000):\n    print("step", step, "residual", relax())', [text("stdout", Array.from({ length: 40_000 }, (_, step) => `step ${String(step + 1).padStart(4)}   residual ${(0.4 * 0.93 ** (step + 1)).toFixed(4)}\n`).join(""))], record(11, 51, 31, 30, 120)),
    code("rich", 6, 'from IPython.display import Markdown\ndisplay(Markdown("**Basquin:** $S = A\\\\,N^b$ with *b* = -0.088"))\nfig.show()', [
      { output_type: "display_data", metadata: {}, data: { "text/markdown": ["**Basquin:** $S = A\\,N^b$ with *b* = -0.088"], "text/plain": ["<IPython.core.display.Markdown object>"] } },
      { output_type: "display_data", metadata: {}, data: { "text/html": [FIGURE_PAGE] } },
    ], record(11, 52, 0.3, 0.2, 131)),
    code("missing", 7, 'import meshio\nmesh = meshio.read("data/scarf.msh")', [
      { output_type: "error", ename: "ModuleNotFoundError", evalue: "No module named 'meshio'", traceback: ["ModuleNotFoundError                       Traceback (most recent call last)", "Cell In[7], line 1", "ModuleNotFoundError: No module named 'meshio'"] },
    ], record(11, 53, 0.1, 0.1, 131)),
    code("last", null, "solve(0.125)"),
  ]);
}
