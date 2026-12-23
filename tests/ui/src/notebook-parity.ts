import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
const PLAIN = ["(48, 7)"].join("\n");
const SN_PLOT = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 250"><title>S–N curve of 46 coupons, log–log</title><line x1="74" y1="40" x2="455" y2="173" stroke="#888" stroke-width="2"/></svg>';

const md = (id: string, text: string) => ({ cell_type: "markdown", id, metadata: {}, source: lines(text) });
const code = (id: string, count: number | null, text: string, outputs: object[] = [], metadata: object = {}) => ({ cell_type: "code", id, metadata, execution_count: count, source: lines(text), outputs });
const notebook = (cells: object[]) => ({
  cells,
  metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } },
  nbformat: 4,
  nbformat_minor: 5,
});

const FIT = notebook([
  md("intro", "# S–N fit, bonded single-lap coupons\n\nBatches B1–B3, load ratio *R* = 0.1, room temperature. Tests that were aborted before any damage was recorded (`cycles = 0`) are left out of the fit and kept in the file.\n"),
  code(
    "load",
    1,
    'import pandas as pd\nimport numpy as np\n\ncoupons = pd.read_csv("data/coupons.csv")\nprint(coupons.shape)\ncoupons.head()',
    [
      { output_type: "stream", name: "stdout", text: lines(`${PLAIN}\n`) },
      { output_type: "execute_result", execution_count: 1, metadata: {}, data: { "text/plain": lines("   coupon_id batch ..."), "text/html": lines(DATAFRAME) } },
    ],
  ),
  code(
    "fit",
    2,
    'valid = coupons[coupons["cycles"] > 0]            # drops the 2 aborted tests\nlogN, logS = np.log10(valid["cycles"]), np.log10(valid["stress_max_mpa"])\nb, logA = np.polyfit(logN, logS, 1)               # Basquin: S = A * N**b\nr2 = np.corrcoef(logN, logS)[0, 1] ** 2\nprint(f"b = {b:.3f}   A = {10**logA:.1f} MPa   R² = {r2:.3f}   n = {len(valid)}")',
    [
      { output_type: "stream", name: "stdout", text: ["b = -0.088   A = 125.9 MPa   R² = 0.883   n = 46\n"] },
      { output_type: "display_data", metadata: {}, data: { "image/svg+xml": lines(SN_PLOT), "text/plain": ["S–N curve of 46 coupons, log–log"] } },
    ],
  ),
  code(
    "batches",
    3,
    'import pandas as pd\n\n# Batch B4 was tested after the fit was frozen. It joins the fit once its file exists.\nBATCHES = ["B1", "B2", "B3", "B4"]\n\nframes = []\nfor batch in BATCHES:\n    path = f"data/coupons_{batch.lower()}.csv"\n    if batch == "B4":\n        print("B4 requested:", path)\n        # the lab export that writes this file has not run yet\n        frames.append(pd.read_csv(path))',
    [
      {
        output_type: "error",
        ename: "FileNotFoundError",
        evalue: "[Errno 2] No such file or directory: 'data/coupons_b4.csv'",
        traceback: ["---------------------------------------------------------------------------", "FileNotFoundError                         Traceback (most recent call last)", "Cell In[3], line 12", "FileNotFoundError: [Errno 2] No such file or directory: 'data/coupons_b4.csv'"],
      },
    ],
  ),
  code(
    "bootstrap",
    null,
    "# Bootstrap the 95 % interval of b: 1000 resamples of the 46 valid coupons\nx, y = logN.to_numpy(), logS.to_numpy()\nidx = np.random.default_rng(7).integers(0, len(x), (1000, len(x)))\nslopes = [np.polyfit(x[i], y[i], 1)[0] for i in idx]\nnp.percentile(slopes, [2.5, 97.5]).round(3)",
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
export async function seedNotebookParity(app: LibraryApp): Promise<void> {
  const analysis = join(app.fixture.projectDir, "analysis");
  await rm(join(analysis, "coupons.ipynb"), { force: true });
  await mkdir(analysis, { recursive: true });
  await writeFile(join(analysis, "fatigue-sn-fit.ipynb"), `${JSON.stringify(FIT, null, 1)}\n`);
  await writeFile(join(analysis, "coupon-cleaning.ipynb"), `${JSON.stringify(CLEANING, null, 1)}\n`);
}

/**
 * The notebook of notebook-dock.html: two code cells, the second being the one the person edits. The dock's mockup
 * draws no Markdown cell, no failed cell and no agent cell, so the project's notebook holds none either.
 */
export async function seedNotebookDockParity(app: LibraryApp): Promise<void> {
  const analysis = join(app.fixture.projectDir, "analysis");
  await rm(join(analysis, "coupons.ipynb"), { force: true });
  await mkdir(analysis, { recursive: true });
  const dock = notebook([
    code("load", 1, 'import pandas as pd\nimport numpy as np\n\ncoupons = pd.read_csv("data/coupons.csv")\ncoupons.head()', []),
    code(
      "fit",
      2,
      'valid = coupons[coupons["cycles"] > 0]\nlogN = np.log10(valid["cycles"])\nb, logA = np.polyfit(logN, logN, 1)',
      [{ output_type: "stream", name: "stdout", text: ["b = -0.088   A = 125.9 MPa   R² = 0.883   n = 46\n"] }],
    ),
  ]);
  await writeFile(join(analysis, "fatigue-sn-fit.ipynb"), `${JSON.stringify(dock, null, 1)}\n`);
}

/**
 * The notebook of notebook-keys.html: a collapsed heading with its two cells, the heading of the S–N fit, a code cell whose output is
 * hidden (`outputs_hidden`) and a Markdown cell. `coupon-cleaning.ipynb` is the other notebook of the side list, as in notebook.html.
 */
export async function seedNotebookKeysParity(app: LibraryApp): Promise<void> {
  await seedNotebookParity(app);
  const keys = notebook([
    { ...md("prep", "# Data preparation"), metadata: { heading_collapsed: true } },
    // The cell the agent wrote, not yet run, is under the collapsed heading: the side panel, the rail and the status bar count it.
    code("p1", null, 'coupons = pd.read_csv("data/coupons.csv")', [], { kinquiria: { origin: "agent" } }),
    md("p2", "Aborted tests are left out."),
    md("fit-head", "# S–N fit"),
    code(
      "fit",
      2,
      'b, logA = np.polyfit(logN, logS, 1)\nprint(f"b = {b:.3f}   R² = {r2:.3f}")',
      [{ output_type: "stream", name: "stdout", text: ["b = -0.088   R² = 0.883\n"] }],
      { jupyter: { outputs_hidden: true } },
    ),
    md("side", "The fit leaves out the **aborted** tests."),
  ]);
  await writeFile(join(app.fixture.projectDir, "analysis", "fatigue-sn-fit.ipynb"), `${JSON.stringify(keys, null, 1)}\n`);
}

/**
 * The notebook of notebook-run-files.html: three code cells, each with the run it stored (ADR-0043) and the files that run opened:
 * files read and written, none, and a file that was not there with the list cut. `coupon-cleaning.ipynb` is the other notebook of the side list.
 */
export async function seedNotebookRunFilesParity(app: LibraryApp): Promise<void> {
  await seedNotebookParity(app);
  const run = (wallSeconds: number, cpuSeconds: number, files: object, peakRssKb = 98304) => ({
    kinquiria: { run: { wallSeconds, cpuSeconds, peakRssKb, environment: "fatigue-fe · e7f3a91c", files } },
  });
  const via = "python-audit-hook";
  const files = notebook([
    md("intro", "# S–N fit, bonded single-lap coupons\n\nBatches B1–B3, load ratio *R* = 0.1, room temperature. Tests that were aborted before any damage was recorded (`cycles = 0`) are left out of the fit and kept in the file.\n"),
    code(
      "load",
      1,
      'coupons = pd.read_csv("data/coupons.csv")\ncoupons.describe().to_json("fit-params.json")',
      [{ output_type: "stream", name: "stdout", text: ["(48, 7)"] }],
      run(0.3, 0.2, { via, entries: [{ path: "data/coupons.csv", role: "read", bytes: 3174, mtime: "2026-12-18T09:14:02Z" }, { path: "fit-params.json", role: "written", bytes: 412, mtime: "2026-12-18T09:31:40Z" }] }),
    ),
    code("count", 2, "n = len(coupons)\nprint(n)", [{ output_type: "stream", name: "stdout", text: ["48"] }], run(0.1, 0.1, { via, entries: [] })),
    code(
      "batches",
      3,
      'for path in sorted(glob("data/*.csv")):\n    frames.append(pd.read_csv(path))\ntry:\n    pd.read_csv("data/coupons_b4.csv")\nexcept FileNotFoundError:\n    print("B4 is not there yet")',
      [{ output_type: "stream", name: "stdout", text: ["B4 is not there yet"] }],
      run(0.4, 0.2, { via, dropped: 27, entries: [{ path: "data/coupons.csv", role: "read", bytes: 3174, mtime: "2026-12-18T09:14:02Z" }, { path: "data/coupons_b3.csv", role: "read", bytes: 2867, mtime: "2026-12-17T16:02:11Z" }, { path: "data/coupons_b4.csv", role: "read" }] }, 86016),
    ),
  ]);
  await writeFile(join(app.fixture.projectDir, "analysis", "fatigue-sn-fit.ipynb"), `${JSON.stringify(files, null, 1)}\n`);
}
