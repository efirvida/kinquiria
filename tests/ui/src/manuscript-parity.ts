import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import type { LibraryApp } from "./library-app.ts";
import { installFakeLtex } from "../../../packages/workbench-server/test-fixtures/install-fake-ltex.mjs";
// The server's own test support writes kept outputs, references and a ledger as the notebook and a review do.
import { proposeChange } from "../../../packages/harness/dist/index.js";
import { admit, tamper } from "../../../packages/workbench-server/dist/kq-test-ledger.js";
import { keepFigure, keepPassage, keepTable, png } from "../../../packages/workbench-server/dist/kq-test-support.js";
import { layoutPath, layoutRelative } from "@kinquiria/workbench-server";

const FOLDER = "manuscript";

/** The states of files-manuscript.html: the dock tab it opens on, and the open completion (#complete). */
export type FilesManuscriptState = "proposals" | "complete" | "comments" | "build" | "agent";

const RESULTS = String.raw`\section{Results}
Across 48 coupons the mean life to failure rose to 231\,400 cycles.
`;
const METHODS = String.raw`\section{Methods}
Forty-eight bonded coupons were tested under variable-amplitude loading.
`;
const REFS = `@article{okafor2023,
  author = {Okafor, J.},
  title = {Spectrum loading of bonded joints},
  year = {2023}
}
`;

/**
 * The sample project of files-manuscript.html: sections beside main.tex and a bibliography, main.tex named as the
 * project's main manuscript (`locations.manuscript`), and one agent proposal waiting (the mockup draws one). The fixture's
 * second proposal is the stale one the mockup has no state for, so it is rejected here. main.tex itself is left as the
 * fixture wrote it: a proposal is made against its bytes, and an edit would make it stale.
 */
/** The states of the status bar's grammar item (files-manuscript.html draws `found`; files-manuscript-grammar.html, an agent draft, the rest). */
export type GrammarParityState = "found" | "clean" | "checking" | "not-installed" | "stopped";
/** What the item is called in each state, and its role. */
export const GRAMMAR_ITEM: Record<GrammarParityState, { role: "button" | "link"; name: string }> = {
  found: { role: "button", name: "3 grammar" },
  clean: { role: "button", name: "0 grammar" },
  checking: { role: "button", name: "grammar: checking" },
  "not-installed": { role: "link", name: "grammar: not installed" },
  stopped: { role: "button", name: "grammar: stopped" },
};
export async function seedManuscriptParity(app: LibraryApp, grammar: GrammarParityState = "found"): Promise<void> {
  // The stand-in LTeX+ is what makes the item the state the page draws: three words reported ("3 grammar"), none ("0 grammar"),
  // one that never answers (checking), none installed, or one that dies at start (stopped).
  const args = { found: ["--flag", "cumulative", "--flag", "damage", "--flag", "coupons"], clean: [], checking: ["--never-start"], "not-installed": undefined, stopped: ["--die-at-start"] }[grammar];
  if (args !== undefined) installFakeLtex(join(dirname(app.fixture.registry), "tools", "ltex-plus"), { args });
  const folder = join(app.fixture.projectDir, FOLDER);
  await mkdir(join(folder, "sections"), { recursive: true });
  await writeFile(join(folder, "sections", "results.tex"), RESULTS);
  await writeFile(join(folder, "sections", "methods.tex"), METHODS);
  await writeFile(join(folder, "refs.bib"), REFS);
  const descriptor = join(app.fixture.projectDir, ".kinquiria", "project.yaml");
  const yaml = await readFile(descriptor, "utf8");
  // The derived project.yaml names the manuscript folder; the researcher's main manuscript is a file (ADR-0025 decision 3).
  const named = yaml.replace(/(\n {2}manuscript:\n {4}path: )manuscript\n/, `$1${FOLDER}/main.tex\n`);
  if (named === yaml) throw new Error(`the fixture's project.yaml has changed shape:\n${yaml}`);
  await writeFile(descriptor, named);
  const { proposals } = (await app.call("manuscript.proposals", { path: `${FOLDER}/main.tex` })) as {
    proposals: { id: string; status: string; inputsChanged?: boolean }[];
  };
  for (const proposal of proposals.filter((item) => item.status === "stale" || item.inputsChanged))
    await app.call("manuscript.decide", { proposalId: proposal.id, decision: "reject", confirmed: true });
}

/**
 * The state files-manuscript.html draws, reached the way a person reaches it: main.tex, sections/results.tex (with an
 * unsaved edit) and refs.bib are open and main.tex is the one being read; then the dock tab, or for #complete the caret
 * after the `\cite{` of the introduction, which opens the list of citations.
 */
export async function openManuscriptParity(page: Page, state: FilesManuscriptState, grammar?: GrammarParityState): Promise<void> {
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^manuscript( |$)/ }).click();
  await tree.getByRole("treeitem", { name: /^sections( |$)/ }).click();
  await tree.getByRole("treeitem", { name: /^results\.tex/ }).click();
  const results = page.getByRole("textbox", { name: "results.tex source" });
  await results.waitFor({ state: "attached" });
  await results.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% ");
  await page.getByRole("tab", { name: /^results\.tex/ }).locator(".mod-dot").waitFor();
  await tree.getByRole("treeitem", { name: /^refs\.bib/ }).click();
  await page.getByRole("tab", { name: /^refs\.bib/ }).waitFor();
  await tree.getByRole("treeitem", { name: /^main\.tex/ }).click();
  const source = page.getByRole("textbox", { name: "main.tex source" });
  await source.waitFor({ state: "attached" });
  const dock = page.getByRole("complementary", { name: "Dock" });
  await dock.getByRole("tab", { name: "Proposals" }).waitFor();
  // The grammar item of the status bar is the state's ("3 grammar" for the mockup's own) once the stand-in LTeX+ has answered; a spec that
  // did not install one (`seedManuscriptParity` does) has nothing to wait for.
  if (grammar !== undefined)
    await page.getByRole("contentinfo", { name: "Status bar" }).getByRole(GRAMMAR_ITEM[grammar].role, { name: GRAMMAR_ITEM[grammar].name }).waitFor({ timeout: 30_000 });
  if (state === "complete") {
    // The caret goes just after the `\cite{` of line 8 ("Joints fail by cumulative damage \cite{adaptive}.").
    await source.focus();
    // Go to line 8 (the editor's own Ctrl+G), then walk the caret along it: lines wrap, so Up and Down would move by row.
    await page.keyboard.press("Control+G");
    await page.keyboard.type("8");
    await page.keyboard.press("Enter");
    const bar = page.getByRole("contentinfo", { name: "Status bar" });
    await bar.getByRole("button", { name: /^Ln 8, Col \d+$/ }).waitFor();
    await page.keyboard.press("Home");
    // One key at a time, until the status bar says the caret is just after `\cite{` (column 40).
    for (let step = 0; step < 60; step++) {
      const text = await bar.getByRole("button", { name: /^Ln \d+, Col \d+$/ }).innerText();
      const column = Number(/Col (\d+)/.exec(text)?.[1]);
      if (text.startsWith("Ln 8,") && column >= 40) break;
      await page.keyboard.press(text.startsWith("Ln 8,") ? "ArrowRight" : "Home");
    }
    await page.getByRole("listbox", { name: "Citations from the library" }).waitFor();
  } else if (state !== "proposals") {
    await dock.getByRole("tab", { name: state === "comments" ? "Comments" : state === "build" ? "Build" : "Agent" }).click();
  }
}

/** A 16 by 16 grey PNG: what a notebook kept as the figure of a run. */
const KEPT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAAAAAA6mKC9AAAAD0lEQVR4nGOIQgMMI1sAANPRWgG3CDJXAAAAAElFTkSuQmCC",
  "base64",
);
export const KEPT_FIGURE = { id: "R-1a2b3c4d", file: "fatigue-cell-3-output-1.png", title: "Fatigue life of the coupons" } as const;

/**
 * One kept figure and the reference made from it (ADR-0062 decision 7, ADR-0063): `artifacts/<file>` with its
 * `<file>.artifact.json`, and `<notes folder>/<id>.md` holding the `figure` reference. Seeded by the tests that use `\kqfigure`
 * only: the Files tree of the parity pages does not have these folders.
 */
export async function seedKeptFigure(app: LibraryApp): Promise<void> {
  const hash = `sha256:${createHash("sha256").update(KEPT_PNG).digest("hex")}`;
  const dir = join(app.fixture.projectDir, "artifacts");
  await mkdir(dir, { recursive: true });
  await mkdir(layoutPath(app.fixture.projectDir, "notes"), { recursive: true });
  await writeFile(join(dir, KEPT_FIGURE.file), KEPT_PNG);
  await writeFile(
    join(dir, `${KEPT_FIGURE.file}.artifact.json`),
    `${JSON.stringify({
      schemaVersion: 1,
      name: KEPT_FIGURE.file.replace(/\.png$/, ""),
      file: KEPT_FIGURE.file,
      kind: "figure",
      mime: "image/png",
      bytes: KEPT_PNG.length,
      hash,
      createdAt: "2026-10-25T12:00:00.000Z",
      source: { notebook: "analysis/coupons.ipynb", cellIndex: 2, cellId: "c3", output: 0, executionCount: 7 },
    })}\n`,
  );
  const front = [
    "---",
    `id: ${KEPT_FIGURE.id}`,
    "type: figure",
    "created: 2026-10-25T12:00:00.000Z",
    `origin: ${JSON.stringify({ by: "person", actor: { id: "human:fixture" }, project: "fixture", from: "notebook" })}`,
    `title: ${JSON.stringify(KEPT_FIGURE.title)}`,
    `anchor: ${JSON.stringify({ artifact: `artifacts/${KEPT_FIGURE.file}`, hash, notebook: "analysis/coupons.ipynb", cell: "c3", run: 7, output: 0 })}`,
    "---",
    "",
  ].join("\n");
  await writeFile(layoutPath(app.fixture.projectDir, "notes", `${KEPT_FIGURE.id}.md`), front);
}

/**
 * What files-manuscript-build.html #built-unresolved lists: one citation no source answers to, three references the project does
 * not have (a figure, a table, a value), put at the end of main.tex. The one note is the build's own: the sample's refs.bib is a
 * person's file, so the build leaves it alone and says so. The build
 * finds them itself; nothing about them is stubbed.
 */
export const UNRESOLVED_LINES = [
  String.raw`\input{kq-generated/references}`,
  String.raw`Earlier work \cite{haverkamp2019} found the same.`,
  String.raw`\kqfigure{R-8b04d6e1}`,
  String.raw`\kqtable{R-c52e7a90}`,
  String.raw`\kqvalue{C-009/mean}`,
];
export async function seedUnresolvedParity(app: LibraryApp): Promise<void> {
  const main = join(app.fixture.projectDir, FOLDER, "main.tex");
  const text = await readFile(main, "utf8");
  const end = text.lastIndexOf("\\end{document}");
  if (end === -1) throw new Error("the fixture's main.tex has no \\end{document}");
  await writeFile(main, `${text.slice(0, end)}${UNRESOLVED_LINES.join("\n")}\n${text.slice(end)}`);
}

const SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64"><rect width="96" height="64" fill="#dde"/><path d="M8 56L40 24l16 16 32-32" stroke="#336" stroke-width="4" fill="none"/></svg>`,
);

/**
 * The references the pickers list (files-manuscript-references.html), as a project that has been worked in has them: kept figures
 * (a PNG, an SVG, one changed since it was kept, one whose file is gone), kept tables (one small, one too long), two admitted values
 * and a drifted one, and passages (with a page, with none, of a project file). It writes into `artifacts/`, `notes/` and a library's
 * ledger, never into the manuscript's folder, so no other parity screen sees it.
 */
export async function seedReferencesParity(app: LibraryApp): Promise<void> {
  const h = { fixture: app.fixture } as unknown as Parameters<typeof keepFigure>[0];
  keepFigure(h, { id: "R-3f9a1c72", file: "cycles-by-batch.png", bytes: png(48, 150), title: "Cycles to failure by batch, B1–B3" });
  keepFigure(h, { id: "R-1d77f0a4", file: "sn-curve.svg", bytes: SVG, title: "S–N curve of 46 coupons, log–log" });
  const changed = keepFigure(h, { id: "R-8b04d6e1", file: "residuals.png", bytes: png(48, 90), title: "Residuals against fitted life" });
  await writeFile(changed.path, png(48, 91));
  const gone = keepFigure(h, { id: "R-c52e7a90", file: "thickness.png", title: "Coupon thickness before and after cleaning" });
  await rm(gone.path);
  keepTable(h, { id: "R-6a2fd1b8", file: "basquin-fit.csv", title: "Basquin fit parameters by batch", csv: "batch,b,sigma_f,n\nB1,-0.09,1020,16\nB2,-0.11,980,15\nB3,-0.10,1005,15\n" });
  keepTable(h, { id: "R-e83f5b60", file: "residuals.csv", title: "Residuals of the S–N fit", csv: `coupon,fitted,residual\n${Array.from({ length: 46 }, (_, i) => `C${i},${i},0.1`).join("\n")}\n` });
  const libraries = (await app.call("library.libraries", {})) as { path: { root?: string }[] };
  const root = libraries.path.find((entry) => entry.root !== undefined)?.root as string;
  const files = await admit(root, [
    { kind: "claim", id: "C-004", dir: "claims", fields: { mean: 231400, n: 48, sd: 58900 } },
    { kind: "claim", id: "C-007", dir: "claims", fields: { interface_count: 41 } },
  ]);
  tamper(files.get("C-007") as string, (record) => {
    record.interface_count = 42;
  });
  keepPassage(h, { id: "R-b7d2e905", source: "thesis:S-0001", page: 7, title: "Damage accumulation" });
  keepPassage(h, { id: "R-9e51c0d7", source: "thesis:S-0002", line: 4, title: "Block length" });
  keepPassage(h, { id: "R-5d3b8e24", file: "data/batch-notes.txt", title: "Regripping" });
}

/** The states of files-manuscript-references.html that this application draws, by their address. */
export const REFERENCES_STATES = [
  "picker-figure",
  "picker-table",
  "picker-value",
  "inserted-figure",
  "complete",
  "complete-value",
  "first-use",
  "line-missing",
] as const;
export type ReferencesState = (typeof REFERENCES_STATES)[number];

const PICKERS: Record<string, string> = {
  "picker-figure": "Figure from an artifact…",
  "picker-table": "Table from a run…",
  "picker-value": "Value from the ledger…",
};

/**
 * Saving the file changes its revision, and the agent proposal the fixture made against the old bytes goes stale, which the
 * mockup does not draw. The agent proposes the same change again against the saved file, and the stale one is rejected, as the
 * seed does at the start.
 */
async function renewProposal(page: Page, app: LibraryApp): Promise<void> {
  const path = `${FOLDER}/main.tex`;
  const list = async () =>
    ((await app.call("manuscript.proposals", { path })) as { proposals: { id: string; status: string; inputsChanged?: boolean }[] }).proposals;
  for (const proposal of (await list()).filter((item) => item.status === "stale" || item.inputsChanged))
    await app.call("manuscript.decide", { proposalId: proposal.id, decision: "reject", confirmed: true });
  await proposeChange({
    workspace: app.fixture.projectDir,
    proposalsRoot: layoutRelative("proposals"),
    target: path,
    change: { type: "replace", quote: "Joints fail", prefix: "", suffix: " by cumulative", replacement: "Bonded joints fail" },
    rationale: "Say which joints.",
  });
  // The dock reads the list again when the server announces the new proposal file.
  await page.getByRole("complementary", { name: "Dock" }).getByText("Stale: the file changed since it was proposed").waitFor({ state: "hidden" });
}

/**
 * The editor's context menu opened on the source, and its "Insert" submenu opened; the person has not yet chosen. By default the
 * menu is opened by a right click past the end of the last line (the caret goes to the end of the text, where Ctrl+End puts it);
 * with `atCaret` it is opened with the keyboard (Shift+F10) and the caret stays where the person put it.
 */
export async function openInsertSubmenu(page: Page, options: { atCaret?: boolean } = {}): Promise<void> {
  if (options.atCaret) {
    await page.getByRole("textbox", { name: /source$/ }).focus();
    await page.keyboard.press("Shift+F10");
  } else {
    const line = page.getByRole("region", { name: "LaTeX source" }).locator(".view-line").last();
    const box = await line.boundingBox();
    if (!box) throw new Error("the editor draws no line");
    await line.click({ button: "right", position: { x: box.width - 2, y: box.height / 2 } });
  }
  await page.getByRole("menu", { name: /^Editor, (selection|ledger value)$/ }).getByRole("menuitem", { name: "Insert" }).click();
}

/** Insert > `item` through the context menu, as the owner's pages draw it. */
export async function chooseInsert(page: Page, item: string, options: { atCaret?: boolean } = {}): Promise<void> {
  await openInsertSubmenu(page, options);
  const entry = page.getByRole("menuitem", { name: item });
  await entry.waitFor();
  await entry.click();
}

/** The mockup's manuscript already inputs the definitions: the person has typed the line after \\documentclass (the preamble is line 1 here). */
async function inputDefinitions(page: Page): Promise<void> {
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("End");
  await page.keyboard.type("\n\\input{kq-generated/references}");
  await page.keyboard.press("Control+End");
}

/**
 * Reaches a state of files-manuscript-references.html the way a person does, from main.tex open in the manuscript viewer: the
 * Insert menu, a picker, a choice made, `\kqfigure{` or `\kqvalue{` typed, or a macro typed with no line that inputs the definitions.
 */
export async function driveReferencesState(page: Page, app: LibraryApp, state: ReferencesState): Promise<void> {
  const source = page.getByRole("textbox", { name: "main.tex source" });
  const pane = page.getByRole("region", { name: "LaTeX source" });
  await source.focus();
  await page.keyboard.press("Control+End");
  if (state in PICKERS) {
    await chooseInsert(page, PICKERS[state] as string);
    await pane.getByRole("group").filter({ has: page.getByRole("combobox") }).waitFor();
  } else if (state === "inserted-figure" || state === "first-use") {
    // #inserted-figure is a manuscript that already inputs the definitions: the person has typed the line (the preamble is line 1 here).
    if (state === "inserted-figure") await inputDefinitions(page);
    await chooseInsert(page, PICKERS["picker-figure"] as string);
    await pane.getByRole("combobox").press("Enter");
  } else if (state === "complete") {
    await inputDefinitions(page);
    await page.keyboard.type("\n\\kqfigure{");
    await page.getByRole("listbox", { name: "Kept figures of the project" }).waitFor();
  } else if (state === "complete-value") {
    await inputDefinitions(page);
    await page.keyboard.type("\n\\kqvalue{C-0");
    await page.getByRole("listbox", { name: "Admitted values of the ledger" }).waitFor();
  } else if (state === "line-missing") {
    await page.keyboard.type("\n\\kqfigure{R-3f9a1c72}");
    await pane.getByText("The reference definitions are not input").waitFor();
  }
  // The mockup's file has nothing unsaved (Save is disabled, the tab has no dot): the person has saved what they wrote.
  if (["inserted-figure", "first-use", "complete", "complete-value", "line-missing"].includes(state)) {
    await page.keyboard.press("Control+s");
    await page.getByRole("button", { name: /^Save/ }).and(page.locator('[aria-disabled="true"]')).waitFor();
    await renewProposal(page, app);
  }
}
