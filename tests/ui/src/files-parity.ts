import { answerWith } from "./answer.ts";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, TINY_PNG } from "./library-app.ts";
import { field } from "./fits-fixture.ts";
import { clamp, specimen } from "./mesh-fixture.ts";
import { adhesin, binders } from "./molecule-fixture.ts";
import { samplePdf } from "./manuscript-build-fake.ts";
import { keepVersions } from "./manuscript-parity.ts";

/** The first rows of files.html as files-table.js has them (columns: coupon_id … temp_c); an empty cell is shown as NA. */
const SHOWN = [
  "BJ-B2-07,B2,61.5,0.1,0,interface,23.1",
  "BJ-B2-11,B2,58.0,0.1,0,,",
  "BJ-B1-03,B1,60.0,0.1,4870,interface,23.0",
  "BJ-B2-02,B2,56.0,0.1,9320,interface,23.2",
  "BJ-B3-01,B3,54.0,0.1,15610,interface,22.9",
  "BJ-B1-05,B1,52.0,0.1,22940,cohesive,23.0",
  "BJ-B2-05,B2,50.0,0.1,38400,interface,23.1",
  "BJ-B3-06,B3,48.0,0.1,61250,interface,23.3",
  "BJ-B3-04,B3,46.0,0.1,97800,cohesive,23.3",
  "BJ-B1-02,B1,44.0,0.1,154300,interface,23.0",
  "BJ-B1-04,B1,42.0,0.1,301900,interface,23.1",
  "BJ-B3-10,B3,40.0,0.1,389100,substrate,23.4",
  "BJ-B1-01,B1,38.0,0.1,523400,cohesive,22.9",
  "BJ-B2-09,B2,36.0,0.1,1204000,substrate,23.2",
];

/** 48 rows and 7 columns, made by the rule of files-table.js: 4 cells are empty. */
export function couponsCsv(): string {
  const rows = [...SHOWN];
  for (let i = 0; rows.length < 48; i++) {
    const batch = (i % 3) + 1;
    const stress = 55.5 - ((i * 7) % 34) * 0.55;
    const cycles = Math.round(9200 * Math.exp((56 - stress) * 0.235) * (0.75 + ((i * 37) % 11) / 20));
    const mode = ["interface", "interface", "cohesive", "interface", "substrate"][i % 5];
    const temp = i === 9 || i === 20 ? "" : (22.9 + ((i * 5) % 7) / 10).toFixed(1);
    rows.push(`BJ-B${batch}-${String(12 + i).padStart(2, "0")},B${batch},${stress.toFixed(1)},0.1,${cycles},${mode},${temp}`);
  }
  return `coupon_id,batch,stress_max_mpa,r_ratio,cycles,failure_mode,temp_c\n${rows.join("\n")}\n`;
}

/** The 19 lines of files-text.html's batch-notes.txt. */
export const BATCH_NOTES = [
  "batch-notes.txt",
  "Blade fatigue study: coupon batches",
  "",
  "B1  cast 2026-03-02, resin lot R-4417, cured 16 h at 23 C",
  "B2  cast 2026-03-09, resin lot R-4417, cured 16 h at 23 C",
  "B3  cast 2026-03-16, resin lot R-4502 (new lot), cured 16 h at 23 C",
  "",
  "Surface preparation",
  "  grit blast, acetone wipe, bond within 30 min",
  "  B2 coupons 07 and 11 were bonded after 50 min: aborted at load-up",
  "",
  "Test frame",
  "  servo-hydraulic, 25 kN cell, R = 0.1, 5 Hz",
  "  grips re-aligned before B2; alignment check sheet in figures/setup.png",
  "",
  "Open questions",
  "  - is the resin lot change visible in the B3 scatter?",
  "  - re-test BJ-B2-07 and BJ-B2-11 or leave them out of the fit?",
  "  - humidity was not logged for B1",
  "",
].join("\n");

/** A log above the 2 MB edit limit: 41 872 lines, 3.4 MB, as files-text.html's too-large state. */
export function rawLog(): string {
  const lines: string[] = [];
  for (let cycle = 1; cycle <= 41_872; cycle++)
    lines.push(
      `2026-03-18T09:41:${String(7 + Math.floor(cycle / 4) % 50).padStart(2, "0")}Z  frame1  cycle=${String(cycle).padStart(6, "0")}  load_kn=${(10 + (cycle % 5) / 100).toFixed(2)}  disp_mm=${(0.311 + (cycle % 4) / 1000).toFixed(3)}  ${"-".repeat(5)}`,
    );
  return `${lines.join("\n")}\n`;
}

/** docs/protocol.md of files-text.js. */
const PROTOCOL = `# Test protocol

For bonded coupons under variable-amplitude loading.

## Before the test

1. Measure the thickness of each coupon.
2. Bond within **30 min** of the wipe.
3. Align the grips and keep the check sheet.

## Loads

| Block | Cycles | Peak, MPa |
| ----- | ------ | --------- |
| A     | 5 000  | 38        |
| B     | 1 200  | 46        |

Stop when stiffness falls below *80 %* of the first cycle.
`;

/** figures/sn-curve.svg: the drawing of files-media.html#image, with colours of its own as a file has. */
const SN_CURVE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420" color="#1a1a1a" font-family="sans-serif"><path d="M70 30v330h540" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M90 60C170 190 300 262 590 318" fill="none" stroke="currentColor" stroke-width="2"/>${Array.from({ length: 24 }, (_, i) => {
  const t = i / 23;
  return `<circle cx="${95 + t * 480}" cy="${(68 + 255 * (1 - Math.exp(-2.6 * t)) * 1.06 + ((i * 37) % 23) - 11).toFixed(0)}" r="4" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
}).join("")}<text x="340" y="396" text-anchor="middle" font-size="14">Cycles to failure</text></svg>`;

const code = (source: string, text?: string) => ({
  cell_type: "code",
  metadata: {},
  execution_count: 1,
  source,
  outputs: text === undefined ? [] : [{ output_type: "stream", name: "stdout", text }],
});
/** notebooks/fatigue-sn-fit.ipynb: the cells files-media.html#notebook draws. */
const NOTEBOOK = JSON.stringify({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: {},
  cells: [
    { cell_type: "markdown", metadata: {}, source: "# Fatigue S–N fit" },
    code('df = pd.read_csv("data/coupons.csv")\ndf = df[df.cycles > 0]\nlen(df)', "46"),
    code("fit = basquin(df.stress_max_mpa, df.cycles)\nfit.summary()", "slope      -0.071  ± 0.004\nintercept   2.05   ± 0.02\nn = 46"),
  ],
});

/** docs/fatigue-models.canvas: the four cards files-media.html#map draws. */
const CANVAS = JSON.stringify({
  nodes: [
    { id: "a", type: "text", x: 0, y: 30, width: 190, height: 62, text: "Crack initiation sites" },
    { id: "b", type: "text", x: 330, y: 0, width: 190, height: 62, text: "[[ref:thesis:okonkwo2019]]" },
    { id: "c", type: "text", x: 330, y: 170, width: 190, height: 82, text: "Mean life is longer under spectrum loading" },
    { id: "d", type: "text", x: 0, y: 190, width: 190, height: 62, text: "Does the resin lot matter?" },
  ],
  edges: [
    { id: "e1", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left" },
    { id: "e2", fromNode: "a", toNode: "c", fromSide: "right", toSide: "left" },
    { id: "e3", fromNode: "b", toNode: "c", fromSide: "bottom", toSide: "top" },
  ],
});

/** What data/strain-field.h5 holds: the tables of files-media.html#dataset, those of #dataset-axes, or those of a journey. */
type StrainField = "two" | "group" | "axes" | "more";
const strain = new Map<StrainField, Promise<Buffer>>();
/**
 * data/strain-field.h5 with the numbers and the attributes files-media.html draws. `more` adds what a journey needs and
 * the mockup does not draw: tables of texts, of records, of four axes, one value, nothing, and a kind that is not shown.
 */
export function strainField(holds: StrainField = "two"): Promise<Buffer> {
  const write = async (): Promise<Buffer> => {
    const h5 = await import("h5wasm");
    const { FS } = await h5.ready;
    const name = `/strain-field-${holds}.h5`;
    const file = new h5.File(name, "w");
    const run = file.create_group("run", true);
    const values = new Float64Array(12_000 * 48);
    for (let row = 0; row < 12_000; row++)
      for (let column = 0; column < 48; column++) values[row * 48 + column] = Number((0.0012 + row * 0.00031 + column * 0.00007).toFixed(5));
    const field = run.create_dataset({ name: "strain", data: values, shape: [12_000, 48], chunks: [1000, 48], compression: 4, track_order: true });
    field.create_attribute("units", "mm/mm");
    field.create_attribute("gauge length", 25);
    if (holds === "group") {
      file.create_attribute("made by", "camera 2");
      run.create_attribute("specimen", "B2-07");
      run.create_attribute("load ratio", 0.1);
      run.create_attribute("frequency, Hz", 5);
    }
    run.create_dataset({ name: "time", data: Float64Array.from({ length: 12_000 }, (_, at) => at / 100), chunks: [12_000], compression: 4 });
    if (holds !== "two" && holds !== "group") {
      // Each image is the one before with 1 more in every place.
      const images = new Float32Array(40 * 256 * 256);
      for (let at = 0; at < images.length; at++)
        images[at] = Math.floor(at / 65_536) + Number((0.0012 + (Math.floor(at / 256) % 256) * 0.00031 + (at % 256) * 0.00007).toFixed(5));
      run.create_dataset({ name: "images", data: images, shape: [40, 256, 256], chunks: [1, 256, 256], compression: 1 });
    }
    if (holds === "more") {
      file.create_dataset({ name: "gauges", data: ["root", "mid-span", "tip"] });
      const where = file.create_dataset({ name: "where", data: run.create_reference() });
      where.create_attribute("points to", run.create_reference());
      file.create_dataset({ name: "stack", data: Int32Array.from({ length: 2 * 3 * 4 * 5 }, (_, at) => at), shape: [2, 3, 4, 5] });
      file.create_dataset({ name: "area", data: 3.5 });
      file.create_dataset({ name: "later", data: new Float64Array(0), shape: [0, 3] });
      file.create_dataset({ name: "coupons", data: new Map<string, unknown>([["id", new Int32Array([1, 2, 3])], ["load", new Float64Array([0.1, 0.2, 0.3])]]) });
    }
    file.close();
    const bytes = Buffer.from(FS.readFile(name));
    FS.unlink(name);
    return bytes;
  };
  let made = strain.get(holds);
  if (made === undefined) {
    made = write();
    strain.set(holds, made);
  }
  return made;
}

/** The sample project of files-shell.js, in a git repository with the five changes its tree marks. */
export async function seedFilesProject(app: LibraryApp, large = false): Promise<void> {
  const project = app.fixture.projectDir;
  const put = async (path: string, content: string | Buffer) => {
    await mkdir(dirname(join(project, path)), { recursive: true });
    await writeFile(join(project, path), content);
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd: project,
      stdio: "ignore",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
    });
  await put("data/coupons.csv", "coupon_id\n");
  await put("data/batch-notes.txt", BATCH_NOTES);
  await put("data/raw-log.txt", large ? rawLog() : "log\n");
  await put("data/bench-run-01.mp4", Buffer.alloc(48_200, 1));
  await put("data/frame-hum.wav", Buffer.alloc(6100, 1));
  await put("data/frame-log.bin", Buffer.alloc(212_000, 0));
  await put("data/strain-field.h5", await strainField());
  await put("docs/protocol.md", PROTOCOL);
  await put("docs/iso-9664.pdf", samplePdf());
  await put("docs/fatigue-models.canvas", CANVAS);
  await put("figures/setup.png", Buffer.from(TINY_PNG, "base64"));
  await put("figures/fractograph-b2-07.png", Buffer.from(TINY_PNG, "base64"));
  await put("notebooks/fatigue-sn-fit.ipynb", "{}\n");
  await put("notebooks/coupon-cleaning.ipynb", NOTEBOOK);
  await put("main.tex", "\\documentclass{article}\nFailure initiated at the adhesive interface in 41 of 46 coupons.\n");
  for (const name of ["abstract", "methods", "results"]) await put(`sections/${name}.tex`, `\\section{${name}}\n`);
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  await put("data/coupons.csv", couponsCsv());
  await put("data/spectrum-blocks.csv", "block,cycles\nA,5000\nB,1200\n");
  await put("figures/sn-curve.svg", SN_CURVE);
  await put("notebooks/fatigue-sn-fit.ipynb", NOTEBOOK);
  await put("sections/results.tex", "\\section{Results}\nthe crack followed the interface in batch B2\n");
  if (large) {
    const lines = couponsCsv().trimEnd().split("\n");
    const rows = Array.from({ length: 1300 }, () => lines.slice(1)).flat();
    await put("data/coupons.csv", `${[lines[0], ...rows].join("\n")}\n`);
  }
}

/** scarf-joints/, the package of files-media.html#package: one file changed since it was made and one is missing. */
export const packageOf = (whole: boolean) => async (_page: Page, app: LibraryApp): Promise<void> => {
  const folder = join(app.fixture.projectDir, "scarf-joints");
  const made: Record<string, string> = whole
    ? { "scarf.csv": "joint,cycles\nS01,8000\n", "residuals.csv": "joint,residual\n", "README.md": "# Fatigue of joints\n\n", "sn-scarf.csv": "stress,cycles\n40,90000000\n\n", "fit.py": "print('the scarf fit')\n\n" }
    : { "README.md": "# Fatigue of joints\n\n", "fit.py": "print('the scarf fit')\n\n" };
  const file = (name: string, description?: string) => ({
    "@id": name,
    "@type": "File",
    name,
    ...(description === undefined ? {} : { description }),
    contentSize: String(made[name]?.length),
    sha256: createHash("sha256").update(made[name] ?? "").digest("hex"),
  });
  const step = (id: string, result: string, more: object = {}) => ({ "@id": id, "@type": "CreateAction", instrument: { "@id": "fit.py" }, result: { "@id": result }, endTime: "2026-11-12T12:00:00+00:00", ...more });
  const graph = [
    { "@id": "ro-crate-metadata.json", "@type": "CreativeWork", about: { "@id": "./" } },
    ...(whole
      ? [
          { "@id": "./", "@type": "Dataset", name: "Fatigue of scarf joints: data and code", description: "Lives of 48 scarf joints under constant amplitude, the script that fits them and the figures that come out.", datePublished: "2026-11-14T12:00:00+00:00", license: { "@id": "https://creativecommons.org/licenses/by/4.0/" }, identifier: "https://doi.org/10.5555/joints.48", author: [{ "@id": "#ingrid" }, { "@id": "#tomas" }] },
          { "@id": "https://creativecommons.org/licenses/by/4.0/", "@type": "CreativeWork", name: "Creative Commons Attribution 4.0 International" },
          { "@id": "#ingrid", "@type": "Person", name: "Ingrid Solberg" },
          { "@id": "#tomas", "@type": "Person", name: "Tomás Ferreira" },
          file("scarf.csv", "Lives of the 48 joints"),
          file("residuals.csv"),
          file("README.md"),
          file("sn-scarf.csv"),
          file("fit.py", "The fit"),
          { "@id": "#numpy", "@type": "SoftwareApplication", name: "numpy", softwareVersion: "2.4.1" },
          { "@id": "#pandas", "@type": "SoftwareApplication", name: "pandas", softwareVersion: "3.0.2" },
          step("#run-1", "sn-scarf.csv", { object: { "@id": "scarf.csv" } }),
          step("#run-2", "residuals.csv"),
        ]
      : []),
  ];
  await mkdir(folder, { recursive: true });
  for (const [name, text] of Object.entries(made))
    if (name !== "residuals.csv") await writeFile(join(folder, name), name === "scarf.csv" ? `${text}S02,9100\n` : text);
  await writeFile(join(folder, "ro-crate-metadata.json"), JSON.stringify({ "@graph": graph }));
  // It is no change of today: the tree marks nothing in it.
  for (const args of [["add", "scarf-joints"], ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "a package", "--", "scarf-joints"]])
    execFileSync("git", args, { cwd: app.fixture.projectDir, stdio: "ignore", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
};
const openPackage = (page: Page) => openFiles(page, "scarf-joints/ro-crate-metadata.json", "data/coupons.csv", "scarf-joints/ro-crate-metadata.json");

/** A full disk, as the server would say it, for the one request that writes a file: the stand-in of the #save-failed state. */
export async function stubFullDisk(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string };
    if (body.method !== "files.write") return route.fallback();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ id: body.id, ok: false, error: { code: "io", message: "The disk is full. Free some space, then save again." } }),
    });
  });
}

/** The desktop host answers `project.session`; the web build has no such host, so these screens get a stand-in that names the open project. */
export async function stubDesktopSession(page: Page, projectDir: string, name: string): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string };
    if (body.method !== "project.session") return route.fallback();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ id: body.id, ok: true, result: { active: { path: projectDir, name }, recent: [], last: null, error: null } }),
    });
  });
}

export const treeOf = (page: Page) => page.getByRole("tree", { name: "Project files" });
/** A row of the tree by its name; the marks and tags at its end are part of the accessible name. */
export const treeRow = (page: Page, name: string) =>
  treeOf(page).getByRole("treeitem", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: |$)`) });
/** The three first files of data/, selected. */
const threeRows = async (page: Page) => {
  await treeRow(page, "batch-notes.txt").click();
  await treeRow(page, "coupons.csv").click({ modifiers: ["ControlOrMeta"] });
  await treeRow(page, "spectrum-blocks.csv").click({ modifiers: ["ControlOrMeta"] });
};
/** Opens files from the tree, unfolding their folders; the last one is the one being read. */
/** What the mockup says of the columns of the table. */
const describeCoupons = (app: LibraryApp) =>
  app.call("columns.save", {
    path: "data/coupons.csv",
    columns: [
      { name: "coupon_id", what: "Name of the coupon: batch and number", unit: "" },
      { name: "stress_max_mpa", what: "Peak stress of each cycle over the bonded area", unit: "MPa" },
      { name: "cycles", what: "Cycles to failure; 0 is a coupon that broke in the grips", unit: "" },
      { name: "temp_c", what: "Temperature of the room when the test began", unit: "°C" },
    ],
  });
export async function openFiles(page: Page, ...paths: string[]): Promise<void> {
  for (const path of paths) {
    const parts = path.split("/");
    const name = parts.pop() as string;
    for (const folder of parts) {
      const row = treeRow(page, folder);
      if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
    }
    await treeRow(page, name).click();
    await fileTab(page, name).and(page.locator("[aria-selected=true]")).waitFor();
  }
}
/** The "×" of a tab and its dot are part of its name. */
export const fileTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "Open files" }).locator(".tab").filter({ hasText: name });

export const cell = (page: Page, row: number, col: number) => page.locator(`.grid-wrap [data-cell="${row},${col}"]`);
export const head = (page: Page, name: string) => page.locator(".grid-wrap thead th[data-col]").filter({ hasText: name });
/** Chooses a row of the open menu, and one of its submenu when `sub` names it. */
export async function choose(page: Page, label: string, sub?: string): Promise<void> {
  const row = (within: string, name: string) => page.locator(`${within} .menu-item`).filter({ has: page.locator(".grow").getByText(name, { exact: true }) }).first();
  await row(".fx-menu:not(.is-sub)", label).click();
  if (sub !== undefined) await row(".fx-menu.is-sub", sub).click();
}
export async function orderByCycles(page: Page): Promise<void> {
  await head(page, "cycles").click({ button: "right" });
  await choose(page, "Order", "Smallest first");
  await page.locator(".viewer-foot").getByText("ordered by").waitFor();
}
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** files.html as it is drawn: a cell was changed, and the rows are ordered by cycles. */
async function openTable(page: Page): Promise<void> {
  await openFiles(page, "data/coupons.csv", "figures/setup.png", "data/coupons.csv");
  await cell(page, 2, 2).click();
  await page.keyboard.type("60.5");
  await page.keyboard.press("Enter");
  await fileTab(page, "coupons.csv").locator(".mod-dot").waitFor();
  await orderByCycles(page);
  await cell(page, 2, 2).click();
}
/** Two versions of the notes, one with a name; what is on screen has one space more. */
const versionsOfNotes = (app: LibraryApp) =>
  keepVersions(app, async (history, ago) => {
    const path = "data/batch-notes.txt";
    const bytes = Buffer.from(BATCH_NOTES);
    ago(1, 16, 5);
    await history.wrote(path, undefined, Buffer.from(BATCH_NOTES.replace("5 Hz", "4 Hz")), "you");
    ago(1, 18, 40);
    await history.name([{ path, bytes }], { name: "First campaign" });
    ago(0, 0, 20);
    await history.wrote(path, undefined, bytes, "you");
  });
const dockTab = (page: Page, name: string) => page.getByRole("complementary", { name: "Dock" }).getByRole("tab", { name });
/** files-text.html as it is drawn: the notes have text that is not saved, and the caret is on line 13. */
async function openNotes(page: Page): Promise<void> {
  await openFiles(page, "data/batch-notes.txt", "data/coupons.csv", "data/batch-notes.txt");
  await writeInNotes(page);
}
async function beside(page: Page): Promise<void> {
  await openNotes(page);
  const docs = treeRow(page, "docs");
  if ((await docs.getAttribute("aria-expanded")) === "false") await docs.click();
  await treeRow(page, "protocol.md").focus();
  await page.keyboard.press("Control+Enter");
  await page.getByRole("region", { name: "Files on the right" }).getByRole("textbox", { name: "protocol.md as a page" }).waitFor();
}
async function writeInNotes(page: Page): Promise<void> {
  const editor = page.getByRole("textbox", { name: "batch-notes.txt", exact: true });
  await editor.waitFor({ state: "attached" });
  await editor.focus();
  await page.keyboard.press("Control+Home");
  for (let line = 0; line < 12; line++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.type(" ");
  await fileTab(page, "batch-notes.txt").locator(".mod-dot").waitFor();
}
const changedOutside = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "The file changed outside the application" }).waitFor({ timeout: 15_000 });
const openMedia = (path: string) => async (page: Page) => {
  await openFiles(page, path, "data/coupons.csv", path);
};
/** One of the two meshes, drawn: its colours come after its form. */
const openMesh = (name: string) => async (page: Page) => {
  await openMedia(`data/${name}`)(page);
  await page.getByRole("main", { name: "File viewer" }).getByRole("img", { name: `${name} in 3D` }).waitFor();
  if (name === "specimen.vtu") await page.locator(".drawn-ramp").waitFor();
  await page.waitForTimeout(300);
};
const meshes = async (_: Page, app: LibraryApp) => {
  const data = join(app.fixture.projectDir, "data");
  writeFileSync(join(data, "specimen.vtu"), specimen());
  writeFileSync(join(data, "clamp.stl"), clamp());
};
const openMolecule = (name: string) => async (page: Page) => {
  await openMedia(`data/${name}`)(page);
  const main = page.getByRole("main", { name: "File viewer" });
  await main.getByLabel("Shown as").waitFor();
  await page.waitForTimeout(300);
};
const molecules = async (_: Page, app: LibraryApp) => {
  const data = join(app.fixture.projectDir, "data");
  writeFileSync(join(data, "adhesin.pdb"), adhesin());
  writeFileSync(join(data, "binders.sdf"), binders());
};
const openFits = async (page: Page) => {
  await openMedia("data/m31-field.fits")(page);
  await page.getByRole("textbox", { name: "Darkest" }).waitFor();
  await page.waitForTimeout(300);
};
const stars = async (_: Page, app: LibraryApp) => writeFileSync(join(app.fixture.projectDir, "data/m31-field.fits"), field());
export const more = (page: Page, name: string) => button(page, name).click();
const agentTab = (page: Page) => page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab", { name: "Agent" }).click();

interface FilesScreen {
  readonly screen: string;
  readonly mockup: "files.html" | "files-text.html" | "files-media.html";
  readonly mockupHash: string;
  /** The files over the edit limit are written: they take a moment, so only the states that show them ask for them. */
  readonly large?: boolean;
  /** What the server or the desktop host answers in this state, before the page opens. */
  prepare?(page: Page, app: LibraryApp): Promise<void>;
  /** The state, reached the way a person reaches it. */
  open(page: Page, app: LibraryApp): Promise<void>;
}

/** A kept result is not in the tree: the same table, told as one. The journey of `kept-files.spec.ts` opens a real one. */
const openTold = (told: object) => async (page: Page) => {
  await page.route("**/rpc", async (route) => {
    const asked = route.request().postDataJSON();
    if (asked.method !== "files.read2" || asked.params.path !== "data/coupons.csv") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.result, told);
    return route.fulfill({ response, json: body });
  });
  await openFiles(page, "data/coupons.csv", "figures/setup.png", "data/coupons.csv");
  await orderByCycles(page);
};
const openKept = openTold({ kept: true, limit: { editable: false, reason: "This is a kept result: it stays as it was kept." } });
const openOriginal = (changed: boolean) =>
  openTold({ original: { at: "2026-12-03T09:00:00.000Z", changed }, limit: { editable: false, reason: "This file is kept as it came: it is not changed." } });

const table = (state: string, act: FilesScreen["open"], more: Partial<FilesScreen> = {}): FilesScreen => ({
  screen: `files table ${state}`,
  mockup: "files.html",
  mockupHash: `#${state}`,
  open: async (page, app) => {
    await openTable(page);
    await act(page, app);
  },
  ...more,
});
/** Chooses in the panel of the chart: its kind, or the column of one of its axes. */
export const axis = async (page: Page, name: string, choice: string) =>
  void (await page.getByRole("region", { name: "Chart" }).getByRole("combobox", { name, exact: true }).selectOption({ label: choice }));
export const chartMode = (page: Page) =>
  page.getByRole("group", { name: "Show as" }).getByRole("button", { name: "Chart" }).click();
const chart = (state: string, act: (page: Page) => Promise<void>): FilesScreen =>
  table(state === "" ? "chart" : `chart-${state}`, async (page) => {
    await chartMode(page);
    // The axes of the mockup: the life across, as a fatigue chart is read.
    await axis(page, "X", "cycles");
    await axis(page, "Y", "stress_max_mpa");
    await act(page);
  });
const text = (state: string, open: FilesScreen["open"], more: Partial<FilesScreen> = {}): FilesScreen => ({
  screen: `files text ${state}`,
  mockup: "files-text.html",
  mockupHash: `#${state}`,
  open,
  ...more,
});
const media = (state: string, open: FilesScreen["open"], more: Partial<FilesScreen> = {}): FilesScreen => ({
  screen: `files media ${state}`,
  mockup: "files-media.html",
  mockupHash: `#${state}`,
  open,
  ...more,
});
/** What files-shell.js draws on every page, on the page of the notes. */
const shell = (state: string, act: FilesScreen["open"], more: Partial<FilesScreen> = {}): FilesScreen => ({
  screen: `files ${state}`,
  mockup: "files-text.html",
  mockupHash: `#${state}`,
  open: async (page, app) => {
    await openNotes(page);
    await act(page, app);
  },
  ...more,
});
const protocol = (mode?: string) => async (page: Page) => {
  await openFiles(page, "docs/protocol.md", "data/coupons.csv", "docs/protocol.md");
  await page.getByRole("textbox", { name: "protocol.md as a page" }).waitFor();
  if (mode !== undefined) await page.getByRole("group", { name: "Show as" }).getByRole("button", { name: mode }).click();
};
/** The protocol with a link and a formula under it. */
const withFormula = async (_: Page, app: LibraryApp) => {
  const file = join(app.fixture.projectDir, "docs", "protocol.md");
  writeFileSync(
    file,
    `${readFileSync(file, "utf8").trimEnd()}\n\nThe peak load comes from [the last campaign](notes/campaign.md).\n\n$$\nS = A N^{b}\n$$\n`,
  );
};
const nameField = (page: Page) => page.locator(".fx-name input");

/** Every screen of Files but the manuscript's, by page and state of the mockups. */
export const FILES_SCREENS: readonly FilesScreen[] = [
  { ...table("table", async () => {}), screen: "files" },
  table("edit", async (page) => page.keyboard.press("F2")),
  table("select", async (page) => {
    for (let n = 0; n < 5; n++) await page.keyboard.press("Shift+ArrowDown");
    for (let n = 0; n < 2; n++) await page.keyboard.press("Shift+ArrowRight");
  }),
  table("rename", async (page) => {
    await head(page, "failure_mode").dblclick();
    await page.getByRole("textbox", { name: "Name of the column" }).waitFor();
  }),
  table("filter", async (page) => {
    await head(page, "batch").click({ button: "right" });
    await choose(page, "Filter…");
    await page.getByRole("dialog", { name: "Filter batch" }).getByRole("checkbox", { name: /^B2/ }).uncheck();
    await page.getByRole("combobox", { name: "Show rows where batch" }).focus();
  }),
  table("filtered", async (page) => {
    await head(page, "batch").click({ button: "right" });
    await choose(page, "Filter…");
    const box = page.getByRole("dialog", { name: "Filter batch" });
    await box.getByRole("checkbox", { name: /^B1/ }).uncheck();
    await box.getByRole("checkbox", { name: /^B3/ }).uncheck();
    await box.getByRole("button", { name: "Filter", exact: true }).click();
    await head(page, "r_ratio").click({ button: "right" });
    await choose(page, "Hide column");
  }),
  {
    ...table("opening", async () => {}),
    open: async (page) => {
      await answerWith(page, (method, { path }) => (method === "files.read2" && path === "data/coupons.csv" ? new Promise(() => undefined) : undefined));
      await openFiles(page, "data/coupons.csv", "figures/setup.png", "data/coupons.csv");
      await expect(page.getByRole("status").filter({ hasText: "Opening coupons.csv…" })).toBeVisible();
    },
  },
  table("columns", async (page, app) => {
    await describeCoupons(app);
    await page.locator("#fx-columns > summary").click();
    await expect(page.locator("#fx-columns")).toContainText("4 of 7 described");
  }),
  table("columns-describe", async (page, app) => {
    await describeCoupons(app);
    await page.locator("#fx-columns > summary").click();
    await expect(page.locator("#fx-columns")).toContainText("4 of 7 described");
    await page.getByRole("button", { name: "Describe the columns…" }).click();
  }),
  table("find", async (page) => {
    await page.keyboard.press("Control+f");
    await page.getByRole("textbox", { name: "Find in cells" }).fill("B3");
  }),
  table("conflict", async (page, app) => {
    appendFileSync(join(app.fixture.projectDir, "data/coupons.csv"), "BJ-B3-17,B3,40.0,0.1,1400000,interface,23.2\n");
    await changedOutside(page);
  }),
  {
    ...table("too-large", async () => {}, { large: true }),
    open: async (page) => {
      await openFiles(page, "data/coupons.csv", "figures/setup.png", "data/coupons.csv");
      await orderByCycles(page);
    },
  },
  { ...table("kept", async () => {}), open: openKept },
  ...(["kept-delete", "kept-used"] as const).map((state) => ({
    ...table(state, async () => {}),
    open: async (page: Page) => {
      await openKept(page);
      const uses = state === "kept-delete" ? [] : [
        { kind: "claim", name: "C-004" }, { kind: "note", name: "Fit of the coupons" },
        { kind: "manuscript", name: "manuscript/main.tex", path: "manuscript/main.tex" },
      ];
      await page.route("**/rpc", (route) => {
        const asked = route.request().postDataJSON();
        return asked.method === "results.uses" ? route.fulfill({ json: { id: asked.id, ok: true, result: { uses } } }) : route.fallback();
      });
      await page.getByRole("button", { name: "Delete…" }).click();
      await expect(page.getByRole("alertdialog", { name: uses.length ? "coupons.csv is in use" : "Delete coupons.csv?" })).toBeVisible();
    },
  })),
  table("compare-came", async (page, app) => {
    const path = "data/coupons.csv";
    const file = join(app.fixture.projectDir, path);
    const now = readFileSync(file, "utf8");
    writeFileSync(file, now.replace("60.5", "61.5"));
    const { revision } = (await app.call("files.read2", { path })) as { revision: string };
    await app.call("files.write", { path, text: now, baseRevision: revision });
    await expect(async () => {
      await more(page, "More for this table");
      await choose(page, "Compare with", "The file as it came");
      await page.getByRole("region", { name: "Compared with the file as it came" }).getByText("1 difference").waitFor({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
  }),
  ...(["original", "original-changed"] as const).map((state) => ({
    ...table(state, async () => {}),
    open: async (page: Page) => {
      await openOriginal(state === "original-changed")(page);
      await page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab", { name: "Details" }).click();
      await page.getByRole("checkbox", { name: "Keep as it came" }).waitFor();
    },
  })),
  ...(["came-from", "came-changed"] as const).map((state) => ({
    ...table(state, async () => {}),
    open: async (page: Page) => {
      const at = new Date();
      at.setHours(9, 40, 0, 0);
      const came = { computer: "campus-cluster", path: "/home/blades/scarf-joint/coupons.csv", at: at.toISOString(), changed: state === "came-changed", line: "sbatch scripts/mesh_levels.slurm", number: "11482907", modules: ["openmpi/4.1.4", "python/3.12"] };
      await openTold({ came })(page);
      await page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab", { name: "Details" }).click();
      await page.getByText("Came from").waitFor();
    },
  })),
  table("compare", async (page, app) => {
    appendFileSync(join(app.fixture.projectDir, "data/coupons.csv"), "BJ-B3-17,B3,40.0,0.1,1400000,interface,23.2\n");
    await changedOutside(page);
    await button(page, "Compare").click();
    await page.getByRole("region", { name: "Compared with the other version" }).getByText("2 differences").waitFor();
  }),
  table("text", async (page) => page.getByRole("group", { name: "Show as" }).getByRole("button", { name: "Text" }).click()),
  chart("", async () => {}),
  chart("line", (page) => axis(page, "Kind", "Line")),
  chart("bars", (page) => axis(page, "Kind", "Bars")),
  chart("histogram", (page) => axis(page, "Kind", "Histogram")),
  chart("heat", (page) => axis(page, "Kind", "Heat map")),
  chart("3d", async (page) => {
    await axis(page, "X", "stress_max_mpa");
    await axis(page, "Y", "temp_c");
    await axis(page, "Z", "cycles");
  }),
  chart("numbers", async (page) => {
    await page.getByRole("button", { name: "More for this table" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Show the numbers" }).click();
    await page.keyboard.press("Escape");
    await page.locator("#chart-numbers").waitFor();
  }),
  chart("menu", (page) => page.getByRole("button", { name: "More for this table" }).click()),
  chart("surface", async (page) => {
    await axis(page, "Kind", "Surface");
    await axis(page, "Y", "temp_c");
    await axis(page, "Z", "cycles");
  }),
  chart("empty", (page) => axis(page, "Y", "Choose a column")),
  table("menu-cell", async (page) => cell(page, 2, 2).click({ button: "right" })),
  table("menu-row", async (page) => page.locator('.grid-wrap tbody tr[data-row="4"] > th').click({ button: "right" })),
  table("menu-column", async (page) => head(page, "cycles").click({ button: "right" })),
  table("menu-corner", async (page) => page.locator(".grid-wrap [data-corner]").click({ button: "right" })),
  table("menu-more", async (page) => more(page, "More for this table")),

  text("edit", openNotes),
  text("conflict", async (page, app) => {
    await openNotes(page);
    appendFileSync(join(app.fixture.projectDir, "data/batch-notes.txt"), "  - checked outside\n");
    await changedOutside(page);
  }),
  text("compare", async (page, app) => {
    await openNotes(page);
    appendFileSync(join(app.fixture.projectDir, "data/batch-notes.txt"), "  - checked outside\n");
    await changedOutside(page);
    await button(page, "Compare").click();
    await page.getByRole("region", { name: "Compared with the other version" }).getByText("2 differences").waitFor();
  }),
  text("versions", async (page, app) => {
    await versionsOfNotes(app);
    await openNotes(page);
    await dockTab(page, "Versions").click();
  }),
  text("version-compared", async (page, app) => {
    await versionsOfNotes(app);
    await openNotes(page);
    await dockTab(page, "Versions").click();
    await page.getByRole("listitem").filter({ hasText: "16:05" }).getByRole("button").first().click();
    await page.getByRole("region", { name: "Compared with its version “16:05”" }).getByText("1 difference").waitFor();
  }),
  text("split", beside),
  text("split-down", async (page) => {
    await openNotes(page);
    await openFiles(page, "docs/protocol.md");
    await fileTab(page, "protocol.md").click({ button: "right" });
    await choose(page, "Split", "Down");
    await fileTab(page, "protocol.md").first().click();
    await page.keyboard.press("Control+w");
    await fileTab(page, "batch-notes.txt").click();
    await page.getByRole("heading", { name: "Test protocol" }).click();
  }),
  text(
    "too-large",
    async (page) => {
      await openFiles(page, "data/raw-log.txt", "data/coupons.csv", "data/raw-log.txt");
      await page.getByRole("textbox", { name: "raw-log.txt, read only" }).waitFor({ state: "attached" });
    },
    { large: true },
  ),
  text(
    "rule",
    async (page) => {
      await openNotes(page);
      await page.getByRole("button", { name: "Change the rule…" }).waitFor();
    },
    { prepare: async (_, app) => void (await app.call("project.viewers.set", { glob: "*.txt", viewer: "lab-notebook" })) },
  ),
  text("markdown", protocol()),
  text("markdown-source", protocol("Source")),
  text("markdown-split", protocol("Both")),
  text("markdown-style", async (page) => {
    await protocol()(page);
    await page.getByRole("toolbar", { name: "Format" }).getByRole("button", { name: "Heading 1" }).click();
  }),
  text("markdown-table", async (page) => {
    await protocol()(page);
    await page.getByRole("cell", { name: "A", exact: true }).click({ button: "right" });
  }),
  text(
    "markdown-link",
    async (page) => {
      await protocol()(page);
      await page.getByRole("link", { name: "the last campaign" }).click();
      await page.keyboard.press("Control+k");
    },
    { prepare: withFormula },
  ),
  text(
    "markdown-formula",
    async (page) => {
      await protocol()(page);
      await page.getByRole("button", { name: "Formula", exact: true }).last().click();
    },
    { prepare: withFormula },
  ),
  text("markdown-find", async (page) => {
    await protocol()(page);
    await page.getByRole("textbox", { name: "protocol.md as a page" }).focus();
    await page.keyboard.press("Control+f");
    await page.keyboard.type("coupon");
  }),
  text("menu-text", async (page) => {
    await openNotes(page);
    await page.locator(".ed-monaco .view-line").nth(12).click({ button: "right" });
  }),
  text("menu-status", async (page) => {
    await openNotes(page);
    await page.getByTitle("Place in the text and kind of file").click();
  }),
  text("menu-more", async (page) => {
    await openNotes(page);
    await more(page, "More for this file");
  }),
  text("agent", async (page) => {
    await openNotes(page);
    await agentTab(page);
  }),

  shell("tree-menu", async (page) => treeRow(page, "batch-notes.txt").click({ button: "right" })),
  shell("several", threeRows),
  shell("several-menu", async (page) => {
    await threeRows(page);
    await treeRow(page, "batch-notes.txt").click({ button: "right" });
  }),
  shell("several-delete", async (page) => {
    await threeRows(page);
    await page.keyboard.press("Delete");
    await page.getByRole("alertdialog", { name: "Delete 3 items?" }).waitFor();
  }),
  shell("tab-menu", async (page) => fileTab(page, "batch-notes.txt").click({ button: "right" })),
  shell("new-file", async (page) => {
    await more(page, "New");
    await choose(page, "New file…");
    await nameField(page).fill("notes-b2.txt");
  }),
  shell("new-folder", async (page) => {
    await more(page, "New");
    await choose(page, "New folder…");
    await nameField(page).fill("photos");
  }),
  shell("new-manuscript", async (page) => {
    await more(page, "New");
    await choose(page, "New manuscript", "Article…");
    await nameField(page).waitFor();
  }),
  shell("new-figure", async (page) => {
    await more(page, "New");
    await choose(page, "New figure of several panels…");
    await nameField(page).waitFor();
  }),
  shell("new-error", async (page) => {
    await more(page, "New");
    await choose(page, "New file…");
    await nameField(page).fill("batch-notes.txt");
    await page.keyboard.press("Enter");
    await page.getByRole("alert").filter({ hasText: "already exists" }).waitFor();
  }),
  shell("rename", async (page) => {
    await treeRow(page, "batch-notes.txt").focus();
    await page.keyboard.press("F2");
    await nameField(page).waitFor();
  }),
  shell("rename-refused", async (page) => {
    await treeRow(page, "coupons.csv").focus();
    await page.keyboard.press("F2");
    await nameField(page).fill("spectrum-blocks.csv");
    await page.keyboard.press("Enter");
    await page.getByRole("alert").filter({ hasText: "already exists" }).waitFor();
  }),
  media("delete", async (page) => {
    await openMedia("data/bench-run-01.mp4")(page);
    await treeRow(page, "bench-run-01.mp4").focus();
    await page.keyboard.press("Delete");
    await page.getByRole("alertdialog", { name: "Delete bench-run-01.mp4?" }).waitFor();
  }),
  shell("delete-unsaved", async (page) => {
    await treeRow(page, "batch-notes.txt").focus();
    await page.keyboard.press("Delete");
    await page.getByRole("alertdialog", { name: "Delete batch-notes.txt?" }).waitFor();
  }),
  shell("delete-no-trash", async (page, app) => {
    app.trash.refuses = true;
    await treeRow(page, "batch-notes.txt").focus();
    await page.keyboard.press("Delete");
    const dialog = page.getByRole("alertdialog", { name: "Delete batch-notes.txt?" });
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
  }),
  shell("delete-folder", async (page) => {
    await treeRow(page, "notebooks").focus();
    await page.keyboard.press("Delete");
    await page.getByRole("alertdialog", { name: "Delete notebooks/?" }).waitFor();
  }),
  shell("delete-refused", async (page) => {
    await treeRow(page, "data").focus();
    await page.keyboard.press("Delete");
    const dialog = page.getByRole("alertdialog", { name: "Delete data/?" });
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
  }, { prepare: async (_, app) => void (await app.call("files.original", { path: "data/coupons.csv", keep: true })) }),
  shell("close", async (page) => {
    await page.keyboard.press("Control+w");
    await page.getByRole("alertdialog").waitFor();
  }),
  shell(
    "close-many",
    async (page) => {
      await fileTab(page, "coupons.csv").click();
      await cell(page, 2, 2).click();
      await page.keyboard.type("60.5");
      await page.keyboard.press("Enter");
      await fileTab(page, "coupons.csv").locator(".mod-dot").waitFor();
      await fileTab(page, "batch-notes.txt").click();
      await page.getByTitle("Switch project", { exact: true }).first().click();
      await page.getByRole("alertdialog").waitFor();
    },
  ),
  shell(
    "save-failed",
    async (page) => {
      await page.keyboard.press("Control+w");
      await page.getByRole("alertdialog").getByRole("button", { name: "Save", exact: true }).click();
      await page.getByRole("alertdialog", { name: "batch-notes.txt was not saved" }).waitFor();
    },
    { prepare: stubFullDisk },
  ),
  shell("replace-files", async (page) => {
    await page.keyboard.press("Control+Shift+f");
    await page.getByRole("searchbox", { name: "Search in files" }).fill("interface");
    await more(page, "Search options");
    await choose(page, "Only some files…");
    await page.getByRole("textbox", { name: "Only in these files" }).fill("*.tex, data/");
    await more(page, "Search options");
    await choose(page, "Replace in files…");
    await page.getByRole("textbox", { name: "Replace with" }).fill("interphase");
    await page.locator(".fx-hit ins").first().waitFor();
  }),
  shell("search-files", async (page) => {
    await page.keyboard.press("Control+Shift+f");
    await page.getByRole("searchbox", { name: "Search in files" }).fill("interface");
    await page.locator(".fx-hit").first().waitFor();
  }),

  media("video", openMedia("data/bench-run-01.mp4")),
  media("audio", openMedia("data/frame-hum.wav")),
  media("image", openMedia("figures/sn-curve.svg")),
  media("pdf", async (page) => {
    await openMedia("docs/iso-9664.pdf")(page);
    await page.locator(".pdf-gutter canvas").first().waitFor();
  }),
  media("notebook", openMedia("notebooks/fatigue-sn-fit.ipynb")),
  media("map", openMedia("docs/fatigue-models.canvas")),
  media(
    "package",
    async (page) => {
      await openPackage(page);
      await page.getByRole("main", { name: "File viewer" }).getByText("1 file is missing.").waitFor();
    },
    { prepare: packageOf(true) },
  ),
  media("package-problem", openPackage, { prepare: packageOf(false) }),
  media("dataset", async (page) => {
    await openMedia("data/strain-field.h5")(page);
    await page.getByRole("main", { name: "File viewer" }).locator(".stage-doc table").waitFor();
  }),
  media(
    "dataset-axes",
    async (page) => {
      await openMedia("data/strain-field.h5")(page);
      const main = page.getByRole("main", { name: "File viewer" });
      await main.locator(".data-tree").getByRole("button", { name: "run/images" }).click();
      await main.getByRole("table").waitFor();
      await main.getByLabel("Axis 1, of 40").waitFor();
      // The mouse is left where it shows nothing.
      await page.mouse.move(0, 0);
    },
    { prepare: async (_, app) => writeFile(join(app.fixture.projectDir, "data/strain-field.h5"), await strainField("axes")) },
  ),
  media(
    "dataset-group",
    async (page) => {
      await openMedia("data/strain-field.h5")(page);
      const main = page.getByRole("main", { name: "File viewer" });
      await main.locator(".data-tree").getByRole("button", { name: "run", exact: true }).click();
      await main.getByText("A group has no numbers of its own.").waitFor();
      await page.mouse.move(0, 0);
    },
    { prepare: async (_, app) => writeFile(join(app.fixture.projectDir, "data/strain-field.h5"), await strainField("group")) },
  ),
  media("mesh", openMesh("specimen.vtu"), { prepare: meshes }),
  media(
    "mesh-cut",
    async (page) => {
      await openMesh("specimen.vtu")(page);
      await page.getByLabel("Cutting plane").selectOption("Across x");
      await page.waitForTimeout(500);
    },
    { prepare: meshes },
  ),
  media("mesh-plain", openMesh("clamp.stl"), { prepare: meshes }),
  media(
    "menu-mesh",
    async (page) => {
      await openMesh("specimen.vtu")(page);
      await more(page, "More for this file");
    },
    { prepare: meshes },
  ),
  media("molecule", openMolecule("adhesin.pdb"), { prepare: molecules }),
  media("molecule-small", openMolecule("binders.sdf"), { prepare: molecules }),
  media(
    "menu-molecule",
    async (page) => {
      await openMolecule("adhesin.pdb")(page);
      await more(page, "More for this file");
    },
    { prepare: molecules },
  ),
  media("fits", openFits, { prepare: stars }),
  media(
    "fits-table",
    async (page) => {
      await openFits(page);
      await page.getByRole("main", { name: "File viewer" }).getByRole("button", { name: "STARS" }).click();
      await page.getByRole("table").waitFor();
    },
    { prepare: stars },
  ),
  media(
    "menu-fits",
    async (page) => {
      await openFits(page);
      await more(page, "More for this file");
    },
    { prepare: stars },
  ),
  media("binary", openMedia("data/frame-log.bin")),
  media("menu-more", async (page) => {
    await openMedia("notebooks/fatigue-sn-fit.ipynb")(page);
    await more(page, "More for this file");
  }),
  media("menu-image", async (page) => {
    await openMedia("figures/sn-curve.svg")(page);
    await more(page, "More for this file");
  }),
  media("leave-notebook", async (page) => {
    await openMedia("notebooks/fatigue-sn-fit.ipynb")(page);
    await button(page, "Open in Analysis").click();
    await page.getByRole("alertdialog", { name: "Open in Analysis?" }).waitFor();
  }),
  media("leave-map", async (page) => {
    await openMedia("docs/fatigue-models.canvas")(page);
    await button(page, "Open in Notes").click();
    await page.getByRole("alertdialog", { name: "Open in Notes?" }).waitFor();
  }),
];
