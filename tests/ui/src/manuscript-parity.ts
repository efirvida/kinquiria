import { layoutPath } from "@kinquiria/workbench-server";
import { randomUUID } from "node:crypto";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { layoutRelative } from "@kinquiria/workbench-server";
import { expect, type Locator, type Page } from "@playwright/test";
import { anchorOf } from "../../../packages/formats/dist/index.js";
import { annotatedPdf } from "../../../packages/harness/dist/pdf-notes-test-support.js";
import { attachRun, createSystematic, proposeChange, recordRun, suggestChange } from "../../../packages/harness/dist/index.js";
import { createHistory } from "../../../packages/workbench-server/dist/history.js";
import { packReview } from "../../../packages/workbench-server/dist/review-file.js";
import { admit, tamper } from "../../../packages/workbench-server/dist/kq-test-ledger.js";
import { keepFigure, keepPassage, keepTable, png } from "../../../packages/workbench-server/dist/kq-test-support.js";
import { answerWith } from "./answer.ts";
import { importBibliography } from "./bibliography-seed.ts";
import { button, choose, fileTab, openFiles, seedFilesProject } from "./files-parity.ts";
import { changeItsData } from "./ledger-parity.ts";
import { type LibraryApp, openApp } from "./library-app.ts";
import { type BuildParityState, driveBuild, fakeLatexmk, samplePdf, UNRESOLVED_LINES } from "./manuscript-build-fake.ts";
import { installFakePandoc } from "../../../packages/workbench-server/dist/pandoc-fake.js";
import { installFakeLtex } from "../../../packages/workbench-server/test-fixtures/install-fake-ltex.mjs";

/** main.tex of files-manuscript.html: its lines 7 to 33 are the page's, and the six before them are what such a file starts with. */
export const PAPER = [
  "\\documentclass{article}",
  "\\usepackage{amsmath}",
  "\\usepackage{graphicx}",
  "",
  "\\input{kq-generated/references}",
  "",
  "\\title{Fatigue life of bonded composite joints under variable-amplitude loading}",
  "\\author{M. Alvarez \\and J. Okafor \\and L. Brandt}",
  "",
  "\\begin{document}",
  "\\maketitle",
  "",
  "\\begin{abstract}",
  "Bonded glass-fibre joints see variable-amplitude loading in service, yet design rules rely on constant-amplitude tests. % TODO: cite the spectrum standard",
  "Across 48 coupons the mean life to failure rose to \\kqvalue{C-004/mean} cycles, markedly longer than the baseline layup.",
  "These results shows that the layup is robust.",
  "\\end{abstract}",
  "",
  "\\section{Introduction}\\label{sec:intro}",
  "Cumulative fatigue damage is commonly modelled as a linear sum over load blocks~\\cite{okonkwo2019}.",
  "\\begin{equation}\\label{eq:miner}",
  "  D = \\sum_{i=1}^{k} \\frac{n_i}{N_i} \\le 1,",
  "\\end{equation}",
  "where $n_i$ is the number of cycles at stress range $\\Delta\\sigma_i$ and $N_i$ is the life at that range (Figure~\\ref{fig:life}).",
  "",
  "\\begin{figure}[t]",
  "  \\centering",
  "  \\kqfigure[width=.9\\linewidth]{R-3f9a1c72}",
  "  \\caption{Cycles to failure by batch.}\\label{fig:life}",
  "\\end{figure}",
  "",
  "\\input{sections/methods}",
  "\\input{sections/results}",
  "\\bibliography{refs}",
  "\\end{document}",
  "",
];
const RESULTS = "\\section{Results}\\label{sec:results}\nthe crack followed the interface in batch B2\n\\begin{table}\n  \\caption{Fit}\\label{tab:fit}\n\\end{table}\n";

const REFS = `@article{okonkwo2019,
  author = {Okonkwo, Adaeze and Lindqvist, Per and Haas, Marta},
  title = {Variable-amplitude fatigue of bonded glass-fibre joints},
  journal = {International Journal of Fatigue},
  year = {2019}
}
@article{haverkamp2018,
  author = {Haverkamp, Jan},
  title = {Block loading of thick adhesive joints},
  journal = {Composite Structures},
  year = {2018}
}
`;

/** What the spelling checker does: it finds three mistakes, none, never answers, is not installed, or dies each time it starts. */
export type GrammarParityState = "found" | "clean" | "checking" | "missing" | "stopped";
/** The stand-in LTeX+ of the state; `flagged` are the words it reports. */
export function installGrammar(app: LibraryApp, state: GrammarParityState): void {
  const args = {
    found: [],
    clean: [],
    checking: ["--never-start"],
    missing: undefined,
    stopped: ["--die-at-start"],
  }[state];
  if (args !== undefined) installFakeLtex(join(dirname(app.fixture.registry), "tools", "ltex-plus"), { args });
}

/** The project of files-manuscript.html: that of files-shell.js, with the paper, its library, its accepted claim and what was kept for it. */
const FIT = "batch,b,A,R²\nB1,-0.081,118.2,0.87\nB2,-0.092,131.0,0.90\nB3,-0.090,127.4,0.88\n";
export const CHART_TABLE = "R-4c81d9a0";
/** A table read from a figure of a paper, with how sure each value is. */
export function keepChartTable(h: Parameters<typeof keepTable>[0]): void {
  keepTable(h, {
    id: CHART_TABLE,
    file: "stress-against-cycles.csv",
    title: "Stress against cycles, reference joints",
    csv: "Cycles,±,Stress (MPa),±\n100000,2.1 %,41.2,0.3\n1000000,2.1 %,33.5,0.3\n10000000,2.2 %,27.9,0.3\n",
    chart: { chart: "data/charts/wang2022-figure-5.chart.json", figure: "Figure 5", work: "Wang and Li 2022" },
  });
}
/** Tables that say what stands beside their numbers: a unit, an error and the cases; an interval of a level nobody wrote. */
export function keepSaidTables(h: Parameters<typeof keepTable>[0]): void {
  keepTable(h, { id: "R-90be2d17", file: "strength-by-batch.csv", title: "Strength by batch", csv: "batch,Strength (MPa),SE,n\nB1,40.1,0.9,16\nB2,41.7,0.8,16\nB3,39.8,1.1,14\n" });
  keepTable(h, { id: "R-2f6a81c3", file: "slope-of-the-fit.csv", title: "Slope of the fit", csv: "term,estimate,low,high\nslope,-0.090,-0.097,-0.083\nintercept,125.5,118.9,132.1\n" });
}
/** The cell that made the figure of the page gives another one, and the person keeps it. */
export const keepNewerFigure = (app: LibraryApp): void =>
  void keepFigure({ fixture: app.fixture } as unknown as Parameters<typeof keepFigure>[0], { id: "R-5e71b0d3", file: "cycles-by-batch-2.png", bytes: png(96, 120), title: "Cycles to failure by batch", createdAt: "2026-12-05T10:00:00.000Z" });
export async function seedManuscript(
  app: LibraryApp,
  options: { grammar?: GrammarParityState; defined?: boolean; proposals?: boolean; unresolved?: boolean; ownBib?: boolean; translated?: "waits" | "accepted"; chart?: boolean; lemma?: boolean; own?: "kept" | "newer" | "old-data" | "changed" | "estimate" } = {},
): Promise<void> {
  const project = app.fixture.projectDir;
  await seedFilesProject(app);
  installGrammar(app, options.grammar ?? "found");
  const paper = options.defined === false ? PAPER.map((line) => (line === PAPER[4] ? "" : line)) : PAPER;
  const lines = options.unresolved
    ? paper.flatMap((line) => (line === "\\input{sections/methods}" ? [...UNRESOLVED_LINES, line] : [line]))
    : paper;
  // The stand-in checker finds one mistake in the page's text; `clean` is the text without it.
  let text = lines.join("\n");
  if (options.lemma) text = text.replace(PAPER.slice(20, 23).join("\n"), LEMMA);
  const h = { fixture: app.fixture } as unknown as Parameters<typeof keepFigure>[0];
  const { path: fit } = keepTable(h, { id: "R-6a2fd1b8", file: "basquin-fit.csv", title: "Basquin fit by batch", csv: FIT });
  if (options.chart || options.own === "estimate") keepChartTable(h);
  if (options.chart) keepSaidTables(h);
  // A number of a table in the text, where the paper has one of a claim.
  if (options.own !== undefined) {
    const { entity } = (await app.call(
      "manuscript.value.keep",
      options.own === "estimate" ? { result: CHART_TABLE, row: 0, column: 2 } : { result: "R-6a2fd1b8", row: 1, column: 1 },
    )) as { entity: string };
    text = text.replace("\\kqvalue{C-004/mean}", `\\kqvalue{${entity}/value}`);
    if (options.own === "changed") await writeFile(fit, FIT.replace("0.081", "0.082"));
    if (options.own === "old-data") changeItsData(app);
    if (options.own === "newer")
      keepTable(h, { id: "R-7b30e2c9", file: "basquin-fit-2.csv", title: "Basquin fit by batch", csv: FIT.replace("-0.092", "-0.094"), createdAt: "2026-12-05T10:00:00.000Z" });
  }
  await writeFile(join(project, "main.tex"), options.grammar === "clean" ? text.replace("results shows", "results show") : options.translated ? text.replace(PAPER[19] as string, OWN_LINE) : text);
  if (options.ownBib) await writeFile(join(project, "refs.bib"), "% written by hand\n");
  await writeFile(join(project, "sections", "results.tex"), RESULTS);
  const descriptor = join(project, ".kinquiria", "project.yaml");
  const yaml = await readFile(descriptor, "utf8");
  const named = yaml.replace(/(\n {2}manuscript:\n {4}path: )manuscript\n/, "$1main.tex\n");
  if (named === yaml) throw new Error(`the fixture's project.yaml has changed shape:\n${yaml}`);
  await writeFile(descriptor, named);
  const bib = join(dirname(app.fixture.registry), "library.bib");
  await writeFile(bib, REFS);
  const { sourceIds } = await importBibliography(app, bib);
  await rm(bib);
  await app.call("library.attachFile", {
    libraryId: "thesis",
    sourceId: sourceIds[0] as string,
    path: join(project, "docs", "iso-9664.pdf"),
  });
  await admit(app.fixture.thesisRoot, [
    {
      kind: "claim",
      id: "C-004",
      dir: "claims",
      fields: {
        text: "Mean fatigue life of the adhesive joints is above the baseline layup by at least 30 % under variable-amplitude loading.",
        mean: 231400,
        n: 48,
      },
    },
  ]);
  keepFigure(h, { id: "R-3f9a1c72", file: "cycles-by-batch.png", bytes: png(96, 200), title: "Cycles to failure by batch" });
  const changed = keepFigure(h, { id: "R-8b04d6e1", file: "residuals.png", bytes: png(48, 90), title: "Residuals against fitted life" });
  await writeFile(changed.path, png(48, 91));
  keepPassage(h, { id: "R-b7d2e905", source: "thesis:S-0001", page: 7, title: "Stiffness loss once the load ratio drifts" });
  if (options.proposals !== false) await reviewPaper(app);
  if (options.translated !== undefined) await translateInPaper(app, options.translated === "accepted");
}

/** Line 20 as a person wrote it in Spanish, and the agent's suggestion to put it in English. */
export const OWN_LINE = "El daño acumulado por fatiga se modela como una suma lineal de los bloques de carga~\\cite{okonkwo2019}.";
export async function translateInPaper(app: LibraryApp, accepted: boolean): Promise<void> {
  const english = PAPER[19] as string;
  const { proposal } = await proposeChange(
    { ...replacing(app, OWN_LINE, english), rationale: "“Bloque de carga” is “load block”, as in the rest of the text.", language: "en" },
    { now: () => new Date("2026-10-18T10:00:00Z") },
  );
  if (accepted) await app.call("manuscript.decide", { proposalId: proposal.id, decision: "accept", confirmed: true });
}

/** The place of some words of the paper, as a comment or a suggestion holds it. */
export function placeInPaper(app: LibraryApp, words: string) {
  const text = saved(app);
  const at = text.indexOf(words);
  if (at < 0) throw new Error(`the paper has no "${words}"`);
  return anchorOf(text, at, at + words.length);
}
/** A replacement of some words of the paper: what `proposeChange` and `suggestChange` take. */
const replacing = (app: LibraryApp, quote: string, replacement: string) => {
  return {
    workspace: app.fixture.projectDir,
    proposalsRoot: layoutRelative("proposals"),
    target: "main.tex",
    change: { type: "replace" as const, quote, prefix: "", suffix: "", replacement },
    anchor: placeInPaper(app, quote),
  };
};

export interface SeededComment {
  readonly by: string;
  readonly words: string;
  readonly text: string;
  readonly about?: string;
  readonly at?: string;
  readonly answers?: readonly { readonly by: string; readonly text: string }[];
  readonly resolved?: boolean;
  /** Its words are in the text no more. */
  readonly lost?: boolean;
}
/** A comment of somebody else on the paper, as their copy of the project keeps it. */
export function seedComment(app: LibraryApp, comment: SeededComment): string {
  const id = `C-${randomUUID()}`;
  const at = comment.at ?? "2026-10-20T10:00:00.000Z";
  const folder = join(app.fixture.projectDir, layoutRelative("comments"));
  mkdirSync(folder, { recursive: true });
  const { words } = comment;
  const record = {
    schemaVersion: 1,
    kind: "manuscript-comment",
    id,
    path: "main.tex",
    anchor: comment.lost
      ? { exact: words, prefix: "In the first draft, ", suffix: " for all of them.", start: 400 }
      : placeInPaper(app, words),
    words,
    about: comment.about ?? "comment",
    by: `human:${comment.by}`,
    at,
    text: comment.text,
    answers: (comment.answers ?? []).map(({ by, text }) => ({ id: `A-${randomUUID()}`, by: `human:${by}`, at, text })),
    ...(comment.resolved ? { resolved: { by: `human:${comment.by}`, at } } : {}),
  };
  writeFileSync(join(folder, `${id}.json`), `${JSON.stringify(record, null, 2)}\n`);
  return id;
}

/** What the page's agent suggests: a sentence after line 15, and a rewording that takes a number. */
export async function proposeForPaper(app: LibraryApp): Promise<void> {
  const quote = "longer than the baseline layup.";
  await proposeChange(
    {
      ...replacing(app, quote, `${quote}\nFailure initiated at the adhesive interface in 41 of 48 coupons.`),
      rationale: "Rests on claim C-007.",
      asked: "say how many failed at the interface",
    },
    { now: () => new Date("2026-10-19T10:00:00Z") },
  );
  await proposeChange({
    ...replacing(app, "the layup is robust", "the layup is robust in 9 of 10 joints"),
    rationale: "",
  });
}
/** The review of the page: the agent's suggestions, a person's, two open conversations, one that lost its place and a resolved one. */
async function reviewPaper(app: LibraryApp): Promise<void> {
  await proposeForPaper(app);
  suggestChange(replacing(app, "markedly", "substantially"), {
    author: "human:Tomás Herrera",
    now: () => new Date("2026-10-20T10:00:00Z"),
  });
  seedComment(app, {
    by: "Priya Nair",
    words: "constant-amplitude tests",
    text: "Can we cite the spectrum standard here? Reviewers will ask which one.",
    answers: [{ by: "Tomás Herrera", text: "Fair. I will add the reference to the library." }],
  });
  seedComment(app, {
    by: "Ines Karlsson",
    words: "48 coupons",
    about: "question",
    text: "Table 2 lists 46 valid specimens. Is this count before or after exclusions?",
    at: "2026-10-20T11:00:00.000Z",
  });
  seedComment(app, {
    by: "Priya Nair",
    words: saved(app).includes(OWN_LINE) ? "El daño acumulado por fatiga" : "Cumulative fatigue damage",
    text: "Say whose rule this is.",
    resolved: true,
  });
  seedComment(app, {
    by: "Tomás Herrera",
    words: "the baseline layup shows a wide scatter band",
    text: "Show the scatter as a range, not just the mean.",
    at: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
    lost: true,
  });
}

export const source = (page: Page) => page.getByRole("textbox", { name: "main.tex source" });
export const buildState = (page: Page) => page.locator(".fx-head .fx-state");
export const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
export const panel = (page: Page) => page.getByRole("region", { name: "Problems" });
export const statusBar = (page: Page) => page.getByRole("contentinfo", { name: "Status bar" });

/** main.tex open beside results.tex, built once so that its PDF is there, with the caret on line 15 as the page has it. */
export async function openPaper(page: Page, options: { built?: boolean; grammar?: GrammarParityState | undefined } = {}): Promise<void> {
  await openFiles(page, "main.tex", "sections/results.tex", "main.tex");
  await source(page).waitFor({ state: "attached" });
  await caret(page, 15);
  if (options.built !== false) {
    await page.keyboard.press("Control+Alt+b");
    await expect(buildState(page)).toHaveText(/^(PDF up to date|Built, \d+ not found)$/, { timeout: 20_000 });
    await expect(page.getByRole("region", { name: "PDF preview" }).locator("canvas[data-drawn]").first()).toBeVisible({ timeout: 20_000 });
  }
  if ((options.grammar ?? "found") === "found")
    await expect(statusBar(page).getByRole("button", { name: /in spelling and grammar$/ })).toBeVisible({ timeout: 30_000 });
}

/** The caret at a place of the text, by the editor's own Ctrl+G. */
export async function caret(page: Page, line: number, column = 1): Promise<void> {
  await source(page).focus();
  await page.keyboard.press("Control+g");
  await page.locator(".quick-input-widget input").first().waitFor();
  await page.keyboard.type(`${line}:${column}`);
  await page.keyboard.press("Enter");
  await expect(statusBar(page).getByTitle("Place in the text and kind of file")).toHaveText(new RegExp(`^Ln ${line}, Col ${column} `));
}

/** A place of the drawn text, by the words in it. */
export const words = (page: Page, text: string) => page.locator(".ms-source .view-line span").filter({ hasText: text }).last();

async function menuOn(page: Page, line: number, text: string): Promise<void> {
  await caret(page, line);
  await words(page, text).click({ button: "right" });
  await page.getByRole("menu").first().waitFor();
}
/** The caret in the reference to `fig:life` of line 24. */
export const onReference = (page: Page) => caret(page, 24, (PAPER[23] as string).indexOf("fig:life") + 2);
/** F2 on that reference: the field of the files asks for the label's new name. */
async function renameLabel(page: Page): Promise<Locator> {
  await onReference(page);
  await page.keyboard.press("F2");
  const field = page.getByRole("textbox", { name: "Rename fig:life" });
  await field.waitFor();
  return field;
}
async function insertBy(page: Page, label: string): Promise<void> {
  await words(page, "is the number of cycles").click({ button: "right" });
  await choose(page, "Insert", label);
  await page.getByRole("dialog").getByRole("option").first().waitFor();
}

interface ManuscriptScreen {
  readonly screen: string;
  readonly mockup: "files-manuscript.html" | "manuscript-history.html";
  readonly mockupHash: string;
  readonly seed?: Parameters<typeof seedManuscript>[1];
  /** There is no LaTeX on the computer. */
  readonly noTool?: boolean;
  open(page: Page, app: LibraryApp): Promise<void>;
}
const exportTex = async (page: Page) => {
  await button(page, "Submit and share").click();
  await choose(page, "Export", "One .tex for the journal…");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Choose the folder…" })).toBeEnabled();
};
/** The program that writes Word documents, where the application keeps its own. */
export const installWord = (app: LibraryApp) => installFakePandoc(join(dirname(app.fixture.registry), "tools", "pandoc"));
const exportWord = async (page: Page, app?: LibraryApp) => {
  if (app !== undefined) installWord(app);
  await button(page, "Submit and share").click();
  await choose(page, "Export", "Word document…");
  const make = page.getByRole("dialog").getByRole("button", { name: "Export…" });
  if (app === undefined) await button(page, "Download Pandoc…").waitFor();
  else await expect(make).toBeEnabled();
  return make;
};
const makeTalk = async (page: Page) => {
  await button(page, "Submit and share").click();
  await choose(page, "Export", "Slides or a poster…");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Make it" })).toBeEnabled();
};
const state = (
  name: string,
  act: ManuscriptScreen["open"],
  more: Partial<ManuscriptScreen> & { readonly paper?: Parameters<typeof openPaper>[1] } = {},
): ManuscriptScreen => {
  const { paper, ...rest } = more;
  return {
    screen: `files manuscript ${name}`,
    mockup: "files-manuscript.html",
    mockupHash: `#${name}`,
    open: async (page, app) => {
      await openPaper(page, { ...paper, grammar: rest.seed?.grammar });
      await act(page, app);
    },
    ...rest,
  };
};
const nothing = async () => {};
const details = (page: Page) => dock(page).getByRole("tab", { name: "Details" }).click();
const build = (name: BuildParityState): ManuscriptScreen =>
  state(name, (page, app) => driveBuild(page, app, name), {
    ...(name === "unavailable" ? { noTool: true } : {}),
    ...(name === "unresolved" ? { seed: { unresolved: true } } : name === "notes" ? { seed: { ownBib: true } } : {}),
    ...(name === "unavailable" || name === "timeout" ? { paper: { built: false } } : {}),
  });

/** An equation and the theorem that proves it, as the mockup has them; the tests of the server make each standing. */
const THEOREMS = [
  {
    path: "proofs/miner.lean",
    name: "sum_le_one",
    states: "(hN : ∀ i ∈ s, 0 < N i) (hn : ∀ i ∈ s, n i ≤ w i * N i) (hw : ∑ i ∈ s, w i = 1) :\ndamage s n N ≤ 1",
    terms: ["def damage (s : Finset ℕ) (n N : ℕ → ℝ) : ℝ :=\n  ∑ i ∈ s, n i / N i"],
  },
  {
    path: "proofs/fatigue.lean",
    name: "damage_eqStress",
    states: "(hC : 0 < C) (hm : 0 < m) (hN : 0 < ∑ i ∈ s, n i) :\n(∑ i ∈ s, n i) / life C m (eqStress s n σ m) = damage s n σ C m",
    terms: [],
  },
];
const equation = (
  name: string,
  { tie = {}, theorems = THEOREMS, act }: { tie?: object | null; theorems?: readonly object[]; act(page: Page): Promise<void> },
): ManuscriptScreen => ({
  ...state(name, act),
  open: async (page) => {
    const now = PAPER.slice(20, 23).join("\n");
    const at = new Date(new Date().getFullYear(), 6, 24, 12).toISOString();
    const one = { ...THEOREMS[0], label: "eq:miner", equation: now, now, file: "main.tex", line: 21, state: "proved", lean: "4.37.1", by: "Eduardo Firvida", at, ...tie };
    await answerWith(page, (method) =>
      method === "proofs.ties" ? { ties: tie === null ? [] : [one] } : method === "proofs.list" ? { theorems } : undefined,
    );
    await openPaper(page, {});
    await act(page);
  },
});
/** A lemma where the equation is: the lines of the text are the same. */
const LEMMA = "\\begin{lemma}\\label{lem:miner}\n  With no block over its share of the life, the damage of the joint is at most 1.\n\\end{lemma}";
const statement = (name: string, tie: object | null, act: (page: Page) => Promise<void>): ManuscriptScreen => ({
  ...equation(name, { tie: tie && { label: "lem:miner", equation: LEMMA, now: LEMMA, statement: true }, act }),
  seed: { lemma: true },
});
const pressEquation = async (page: Page) => {
  await words(page, "eq:miner").click();
  await button(page, "Untie them").waitFor();
};
const tieDialog = async (page: Page) => {
  await menuOn(page, 21, "eq:miner");
  await choose(page, "Tie it to a theorem…");
  await page.getByRole("dialog").waitFor();
};

/** Rests the pointer on the figure of line 28 until its card says `what`: a text that is still scrolling takes the card away. */
async function rest(page: Page, what: Locator): Promise<void> {
  await expect(async () => {
    await page.mouse.move(0, 0);
    await words(page, "R-3f9a1c72").hover();
    await what.waitFor({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
}

/** Selects words of a line with the keyboard, as a person does. */
export async function selectWords(page: Page, line: number, what: string): Promise<void> {
  const text = PAPER[line - 1] ?? "";
  const at = text.indexOf(what);
  if (at < 0) throw new Error(`line ${line} has no "${what}"`);
  await caret(page, line, at + 1);
  await page.keyboard.down("Shift");
  for (const _ of what) await page.keyboard.press("ArrowRight");
  await page.keyboard.up("Shift");
}
/** A new comment on the sentence that the page comments on. */
async function composeOn(page: Page, key = "m"): Promise<void> {
  await selectWords(page, 16, "These results shows that the layup is robust");
  await page.keyboard.press(`Control+Alt+${key}`);
  await expect(dock(page).getByRole("textbox", { name: "Comment" })).toBeFocused();
}
export async function suggestInstead(page: Page): Promise<void> {
  await button(page, "More for this manuscript").click();
  await page.getByRole("menuitemcheckbox", { name: "Suggest instead of editing" }).click();
  await page.getByRole("main").getByRole("button", { name: "Suggesting" }).waitFor();
  await page.mouse.move(0, 0);
}

/** The Versions tab, with what changed since a version that has a name (manuscript-history.html; ADR-0086). */
export async function compareWith(page: Page, version = "Sent to Priya"): Promise<void> {
  await dock(page).getByRole("tab", { name: "Versions" }).click();
  await dock(page).getByRole("listitem").filter({ hasText: version }).getByRole("button").first().click();
  await expect(page.getByText(`What changed since ${version}`)).toBeVisible();
}
/** Who the person is, said in Settings before the paper is opened. */
const signed = (app: LibraryApp, value: string) => app.call("settings.set", { scope: "user", key: "person.name", value });
const readyToSend = async (app: LibraryApp) => {
  await signed(app, "M. Alvarez");
  seedComment(app, { by: "Priya Nair", words: "constant-amplitude tests", text: "Which ones?" });
  seedComment(app, { by: "Ines Karlsson", words: "48 coupons", text: "Table 2 lists 46." });
};
const versions = (name: string, act: ManuscriptScreen["open"], old = false, before?: (app: LibraryApp) => Promise<unknown>): ManuscriptScreen => ({
  screen: `manuscript versions ${name}`,
  mockup: "manuscript-history.html",
  mockupHash: `#${name}`,
  seed: { proposals: false },
  open: async (page, app) => {
    await seedVersions(app, { old });
    await before?.(app);
    await openPaper(page);
    await act(page, app);
  },
});

const received = (name: string, act: ManuscriptScreen["open"]): ManuscriptScreen => ({
  ...versions(name, act),
  open: async (page, app) => {
    await signed(app, "Priya Nair");
    await seedReceived(app);
    // The copy brings its PDF; there is nothing to build in it.
    writeFileSync(join(app.fixture.projectDir, "main.pdf"), samplePdf());
    await openPaper(page, { built: false });
    await button(page, "Give it back…").waitFor();
    await dock(page).getByRole("tab", { name: "Review" }).click();
    await act(page, app);
  },
});
/** The paper as a copy that M. Alvarez sent, with what the person has said of it so far. */
export async function seedReceived(app: LibraryApp, said = true): Promise<void> {
  const file = join(app.fixture.projectDir, layoutRelative("reviewCopy"));
  mkdirSync(join(file, ".."), { recursive: true });
  await writeFile(
    file,
    JSON.stringify({
      schemaVersion: 1,
      id: "K-00000000-0001",
      from: "M. Alvarez",
      at: "2026-12-23T09:00:00.000Z",
      ask: "Please look at the results first.",
      main: "main.tex",
      files: ["main.tex", "sections/results.tex"],
    }),
  );
  if (!said) return;
  const text = saved(app);
  const on = (words: string) => anchorOf(text, text.indexOf(words), text.indexOf(words) + words.length);
  await app.call("manuscript.suggest", {
    path: "main.tex",
    suggestions: [{ change: { quote: "markedly", prefix: "", suffix: "", replacement: "1.4 times" }, anchor: on("markedly") }],
    withdrawn: [],
  });
  await app.call("manuscript.comment", {
    path: "main.tex",
    anchor: on("load blocks"),
    kind: "comment",
    text: "Can we cite the spectrum standard here? Reviewers will ask which one.",
  });
}
/** What Priya Nair gives back of a copy that was sent: a suggestion, a comment, and one on words that are gone. */
export async function seedReturned(app: LibraryApp): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  await signed(app, "M. Alvarez");
  const { id } = (await app.call("review.make", { path: "main.tex", comments: true })) as { id: string };
  await app.call("review.sent", { id });
  const text = saved(app);
  const on = (words: string) => anchorOf(text, text.indexOf(words), text.indexOf(words) + words.length);
  const at = "2026-10-24T10:00:00.000Z";
  const comment = (n: number, words: string, said: string, anchor = on(words)) => ({
    id: `C-0000000${n}-0000`,
    name: "Priya Nair",
    at,
    text: said,
    path: "main.tex",
    about: "comment" as const,
    words,
    anchor,
    answers: [],
  });
  const buffer = packReview({
    id,
    from: "Priya Nair",
    at,
    comments: [
      comment(1, "load blocks", "Can we cite the spectrum standard here? Reviewers will ask which one."),
      comment(2, "The coating is brittle.", "Compared with what?", {
        exact: "The coating is brittle.",
        prefix: "Nothing of this ",
        suffix: " is in the paper",
        start: 10,
      }),
    ],
    answers: [],
    suggestions: [
      {
        id: "P-00000001-0000",
        at,
        path: "main.tex",
        change: { quote: "markedly", prefix: "", suffix: "", replacement: "1.4 times" },
        anchor: on("markedly"),
      },
    ],
  });
  return { name: "main-review-priya-nair.kqreview", mimeType: "application/octet-stream", buffer };
}
/** The paper as a PDF with the notes of Ines Karlsson: on words of the text, on a figure, and on words that are not in it. */
export function annotatedPaper(): { name: string; mimeType: string; buffer: Buffer } {
  const author = "Ines Karlsson";
  const buffer = annotatedPdf([
    {
      lines: [
        [72, 700, "design rules rely on constant-amplitude tests."],
        [72, 686, "Across 48 coupons the mean life to failure rose to"],
        [72, 672, "231 400 cycles, markedly longer than the baseline layup."],
      ],
      notes: [{ on: "48 coupons", author, text: "Table 2 lists 46 valid specimens." }],
    },
    {
      lines: [[72, 300, "Figure 1: Life of the coupons."]],
      notes: [{ point: [300, 450], author, text: "The axis has no units." }],
    },
    { lines: [[72, 700, "median"]], notes: [{ on: "median", author, text: "Or the mean?" }] },
  ]);
  return { name: "main-review.pdf", mimeType: "application/pdf", buffer };
}
export const takeReview = async (page: Page, app: LibraryApp): Promise<void> => {
  await page.getByLabel("A review that came back").setInputFiles(await seedReturned(app));
  await page.getByText("The review of Priya Nair is in.").waitFor();
};

/** What the reviewers of the mockup wrote. */
export const REVIEWS = "Reviewer 1\n1. The number of coupons differs between the abstract and the methods.\n2. Please say why the spectrum was chosen.\n\nReviewer 2\nThe discussion does not mention the scatter of batch B2.";
/** The rules of the journal of the mockup, chosen in the last check. */
export async function chooseJournal(app: LibraryApp): Promise<void> {
  const { id: rules } = (await app.call("submission.rules.save", {
    name: "Composite Structures",
    source: "Guide for authors",
    takenOn: "2026-12-03",
    sections: [],
    statements: ["Use of generative AI"],
    formats: [],
  })) as { id: string };
  await app.call("submission.check", { path: "main.tex", rules });
}
export async function askFor(page: Page, row: "Write the letter to the editor…" | "Answer the reviewers…" | "Methods from the records…"): Promise<Locator> {
  await button(page, row === "Methods from the records…" ? "More for this manuscript" : "Submit and share").click();
  await choose(page, row);
  return page.getByRole("dialog");
}

/** Two searches, one of a systematic review, an environment and, from the fixture, the analysis that made the kept figure. */
export async function seedRecords(app: LibraryApp): Promise<void> {
  const workspace = app.fixture.projectDir;
  const search = (query: string, ts: string) =>
    recordRun(workspace, { ts, origin: "person", queries: [{ query, providers: ["openalex"], coverage: [{ provider: "openalex", status: "ok", returned: 200, total: 1214 }], works: [] }] });
  search("spectrum loading adhesive fatigue", "2026-12-03T12:00:00.000Z");
  const words = "“variable amplitude” AND “bonded joints”";
  const made = search(words, "2026-12-09T12:00:00.000Z");
  const criteria = [{ id: "I1", kind: "include", text: "It tests bonded joints under loads of variable amplitude" }] as const;
  const review = createSystematic(
    workspace,
    { name: "Load order in bonded joints", protocol: { question: "Does the order of the loads change the life?", criteria, fields: [], readers: "one", search: { query: words, providers: ["openalex"] } } } as never,
    { by: "person:test", now: new Date("2026-12-09T12:00:00.000Z") },
  );
  attachRun(workspace, review.id, made.id);
  await app.call("environments.create", { name: "fatigue-fe", packages: ["numpy"], makeDefault: true });
}

/** The states of files-manuscript.html the application has, by their address, and how a person reaches each one. */
export const MANUSCRIPT_SCREENS: readonly ManuscriptScreen[] = [
  versions("versions", (page) => compareWith(page)),
  versions("opened", async (page) => {
    await dock(page).getByRole("tab", { name: "Versions" }).click();
    await button(page, "More for Sent to Priya").click();
    await choose(page, "Open it in another tab");
    await page.getByRole("textbox", { name: "main.tex, read only" }).waitFor();
  }),
  versions("opened-deleted", async (page, app) => {
    await dock(page).getByRole("tab", { name: "Versions" }).click();
    await button(page, "More for Sent to Priya").click();
    await choose(page, "Open it in another tab");
    await button(page, "Open the text of now").waitFor();
    await page.getByRole("tablist", { name: "Open files" }).getByRole("tab").first().click({ button: "middle" });
    rmSync(join(app.fixture.projectDir, "main.tex"));
    await page.getByText("The file is not in the project any more").waitFor({ timeout: 15_000 });
  }),
  versions("named", async (page) => {
    await compareWith(page);
    await button(page, "Show all").click();
    await page.getByRole("menuitemradio", { name: "With a name" }).click();
  }),
  versions("name", async (page) => {
    await dock(page).getByRole("tab", { name: "Versions" }).click();
    await button(page, "Name this version…").click();
    await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Sent to the journal");
  }),
  versions("back", async (page) => {
    await compareWith(page);
    await button(page, "Go back to this version…").click();
  }),
  versions("space", async (page) => {
    await dock(page).getByRole("tab", { name: "Versions" }).click();
    await button(page, "Show all").click();
    await choose(page, "Space they use…");
    await expect(page.getByRole("dialog").getByRole("checkbox")).toBeEnabled();
  }, true),
  versions("send", async (page) => {
    await dock(page).getByRole("tab", { name: "Versions" }).click();
    await button(page, "Submit and share").click();
    await choose(page, "Send for review…");
    await page.getByRole("dialog").getByRole("textbox", { name: "What you ask of them" }).fill("Please look at the results first.");
    await page.getByRole("dialog").getByRole("list").waitFor();
  }, false, readyToSend),
  versions("send-pdf", async (page) => {
    await dock(page).getByRole("tab", { name: "Versions" }).click();
    await button(page, "Submit and share").click();
    await choose(page, "Send for review…");
    await page.getByRole("dialog").getByRole("radio", { name: /^A PDF, for anybody/ }).click();
    await page.getByRole("dialog").getByRole("list").waitFor();
  }, false, readyToSend),
  versions("returned", takeReview),
  versions("returned-pdf", async (page) => {
    await page.getByLabel("A review that came back").setInputFiles(annotatedPaper());
    await page.getByText("The notes of a PDF are in.").waitFor();
  }),
  received("received", nothing),
  received("give-back", async (page) => {
    await button(page, "Give it back…").click();
    await page.getByRole("dialog").getByRole("textbox", { name: "Your name" }).fill("Priya Nair");
  }),
  state("review", nothing),
  state("accepted", async (page) => {
    await dock(page).getByRole("article").first().getByRole("button", { name: "Accept" }).click();
    await dock(page).getByText("Accepted. It is in the text now.").waitFor();
    // An accepted suggestion is a change of the text: it is built like any other.
    await page.mouse.move(0, 0);
    await expect(buildState(page)).toHaveText("Builds when you pause");
    await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 20_000 });
  }),
  state("rejected", async (page) => {
    await dock(page).getByRole("article").first().getByRole("button", { name: "Reject" }).click();
    await dock(page).getByText("Rejected. The text did not change.").waitFor();
    await page.mouse.move(0, 0);
  }),
  state("stale", async (page, app) => {
    // Put in its place whole, as an editor does: a file that is read half written has no words of any suggestion.
    const whole = join(app.fixture.projectDir, "main.tex");
    await writeFile(`${whole}.new`, saved(app).replace("longer than the baseline layup.", "longer than the reference layup had."));
    await rename(`${whole}.new`, whole);
    // The build of the text before is up to date too, until the change is seen.
    await expect(buildState(page)).toHaveText("Builds when you pause");
    await dock(page).getByRole("article", { name: "A suggestion of the agent for an older text" }).click();
    await page.mouse.move(0, 0);
    await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 20_000 });
  }),
  state("blocked", async (page) => {
    await dock(page).getByText("1 blocked suggestion").click();
    await dock(page).getByRole("article", { name: "A blocked suggestion of the agent" }).click();
    await page.mouse.move(0, 0);
  }),
  state("lost", async (page) => dock(page).getByRole("article", { name: "Comment by Tomás Herrera, its place was lost" }).click()),
  state("resolved", async (page) => {
    await button(page, "Show all").click();
    await page.getByRole("menuitemradio", { name: "Resolved" }).click();
  }),
  state("comment", async (page) => composeOn(page)),
  state("comment-me", async (page) => composeOn(page, "n")),
  state("noted", async (page) => {
    await composeOn(page, "n");
    await page.keyboard.type("Ask Tomás which load level the 60 % is of.");
    await page.keyboard.press("Control+Enter");
    await dock(page).getByRole("article", { name: "Comment by You" }).waitFor();
  }),
  state("comment-empty", async (page) => {
    await composeOn(page);
    await dock(page).getByRole("article", { name: /^New comment/ }).getByRole("button", { name: "Comment" }).click();
  }),
  state("commented", async (page) => {
    await composeOn(page);
    await page.keyboard.type("Is this from claim C-004 or from the raw count?");
    await page.keyboard.press("Control+Enter");
    await dock(page).getByRole("article", { name: "Comment by You" }).waitFor();
    // Asked once, the first time a person writes with no name in Settings.
    await page.getByRole("dialog", { name: "How do you sign?" }).getByRole("button", { name: "Cancel" }).click();
  }),
  state("suggesting", suggestInstead),
  state("suggested", async (page) => {
    await suggestInstead(page);
    await selectWords(page, 14, "yet");
    await page.keyboard.type("but");
    await dock(page).getByRole("article", { name: "You suggest a change" }).click();
  }),
  state("agent", async (page) => dock(page).getByRole("tab", { name: "Agent" }).click()),
  state("details", details),
  state("claim", async (page) => {
    await words(page, "C-004/mean").click();
    await button(page, "Show the claim").click();
    await dock(page).locator(".claim-statement").waitFor();
  }),
  state("value", async (page) => {
    await words(page, "C-004/mean").click();
    await button(page, "Show the claim").waitFor();
  }),
  ...(["own", "newer", "old-data", "changed", "estimate"] as const).map((name) =>
    state(`value-${name}`, async (page) => {
      await words(page, "/value").click();
      await button(page, "Open the result").waitFor();
    }, { seed: { own: name === "own" ? "kept" : name } }),
  ),
  state("citation", async (page) => {
    const rests = [
      { id: "C-004", text: "The mean life to failure of the 48 coupons is 231 400 cycles.", states: {} },
      { id: "C-011", text: "Linear damage sums overestimate the life under spectrum loading.", states: {} },
    ];
    await answerWith(page, (method) => (method === "library.source.uses" ? { claims: rests, maps: [], manuscripts: [], passages: [] } : undefined));
    await words(page, "okonkwo2019").click();
    await button(page, "Open the PDF").waitFor();
  }),
  equation("equation", { act: pressEquation }),
  equation("equation-changed", { tie: { equation: "D = 1" }, act: pressEquation }),
  equation("equation-other", { tie: { state: "other" }, act: pressEquation }),
  equation("equation-gap", { tie: { state: "gap" }, act: pressEquation }),
  equation("equation-lost", { tie: { state: "lost" }, act: pressEquation }),
  equation("menu-equation", { act: (page) => menuOn(page, 21, "eq:miner") }),
  equation("menu-equation-free", { tie: null, act: (page) => menuOn(page, 21, "eq:miner") }),
  equation("tie", { tie: null, act: tieDialog }),
  statement("statement", {}, async (page) => {
    await words(page, "lem:miner").click();
    await button(page, "Untie them").waitFor();
  }),
  statement("tie-statement", null, async (page) => {
    await menuOn(page, 21, "lem:miner");
    await choose(page, "Tie it to a theorem…");
    await page.getByRole("dialog").waitFor();
  }),
  equation("tie-none", { tie: null, theorems: [], act: tieDialog }),
  state("complete", async (page) => {
    await caret(page, 20, 100);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.getByRole("listbox", { name: "Citations from the library" }).waitFor();
  }),
  state("complete-insert", async (page) => {
    await caret(page, 25);
    await page.keyboard.type("\\");
    await page.getByRole("listbox", { name: "Insert" }).waitFor();
  }),
  state("no-bar", async (page) => {
    await button(page, "More for this manuscript").click();
    await page.getByRole("menuitemcheckbox", { name: "Insert bar" }).click();
    await page.getByRole("toolbar", { name: "Insert from the project" }).waitFor({ state: "detached" });
    await page.mouse.move(0, 0);
  }),
  state("hover", async (page) => {
    await caret(page, 28);
    await rest(page, page.getByRole("tooltip").locator("img"));
  }),
  state("hover-lost", async (page, app) => {
    await writeFile(layoutPath(app.fixture.projectDir, "keptOutputs", "cycles-by-batch.png"), png(96, 90));
    await caret(page, 28);
    await rest(page, page.getByRole("tooltip").getByText("It changed since it was kept"));
  }),
  state("hover-newer", async (page, app) => {
    keepNewerFigure(app);
    await caret(page, 28);
    await rest(page, page.getByRole("tooltip").getByText("There is a newer one"));
  }),
  state("hover-old-data", async (page, app) => {
    changeItsData(app);
    await caret(page, 28);
    await rest(page, page.getByRole("tooltip").getByText("Made with an earlier version of data/coupons.csv"));
  }),
  state(
    "first-use",
    async (page) => {
      await caret(page, 24);
      await insertBy(page, "Figure…");
      await button(page, "Insert").click();
      await button(page, "OK").waitFor();
      await page.mouse.move(0, 0);
      await expect(buildState(page)).toHaveText("Builds when you pause");
      await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 20_000 });
    },
    { seed: { defined: false } },
  ),
  ...([["lacks", 3], ["lacks-one", 1], ["lacks-how", 3], ["not-loaded", 0]] as const).map(([name, count]) =>
    state(name, async (page) => {
      const files = [["siunitx.sty", 3], ["tikz-cd.sty", 4], ["minted.sty", 4]] as const;
      const answer = {
        files: files.slice(0, count).map(([file, line]) => ({ file, path: "main.tex", line })),
        notLoaded: count > 0 ? [] : [{ name: "\\toprule", package: "booktabs", path: "main.tex", line: 20 }],
        ...(count > 0 ? { command: "sudo dnf install 'tex(siunitx.sty)' 'tex(tikz-cd.sty)' 'tex(minted.sty)'" } : {}),
      };
      await answerWith(page, (method) => (method === "manuscript.lacks" ? answer : undefined));
      // It is asked for when a file of the manuscript is opened.
      const tabs = page.getByRole("tablist", { name: "Open files" });
      await tabs.getByRole("tab", { name: "results.tex" }).click();
      await tabs.getByRole("tab", { name: "main.tex" }).click();
      await button(page, "Not now").waitFor();
      if (name === "lacks-how") await button(page, "How to install").click();
    }),
  ),
  state("line-missing", async (page) => button(page, "Add the line").waitFor(), { seed: { defined: false } }),
  state("translate", async (page) => {
    await caret(page, 20);
    await page.getByRole("group", { name: "The agent suggests this paragraph in English" }).click();
    await page.mouse.move(0, 0);
  }, { seed: { translated: "waits" } }),
  state("translated", async (page) => {
    await menuOn(page, 20, "Cumulative");
    await page.getByRole("menuitem", { name: "Show the text you wrote" }).click();
    await dock(page).getByText("The text you wrote").waitFor();
  }, { seed: { translated: "accepted" } }),
  state("menu-translated", async (page) => menuOn(page, 20, "Cumulative"), { seed: { translated: "accepted" } }),
  state("menu-text", async (page) => menuOn(page, 14, "Bonded glass-fibre")),
  state("menu-value", async (page) => menuOn(page, 15, "C-004/mean")),
  state("menu-cite", async (page) => menuOn(page, 20, "okonkwo2019")),
  state("peek", async (page) => {
    await onReference(page);
    await page.keyboard.press("Alt+F12");
  }),
  state("menu-ref", async (page) => menuOn(page, 24, "fig:life")),
  state("rename-label", async (page) => {
    await renameLabel(page);
  }),
  state("rename-label-refused", async (page) => {
    const field = await renameLabel(page);
    await field.fill("sec:intro");
    await page.keyboard.press("Enter");
    await page.getByRole("alert").filter({ hasText: "is already a label" }).waitFor();
  }),
  state("menu-grammar", async (page) => menuOn(page, 16, "shows")),
  state("menu-more", async (page) => button(page, "More for this manuscript").click()),
  state("menu-share", async (page) => button(page, "Submit and share").click()),
  state("export-tex", exportTex),
  state("exported", async (page) => {
    await exportTex(page);
    await page.getByRole("dialog").getByRole("button", { name: "Choose the folder…" }).click();
    await page.getByRole("status").filter({ hasText: "The folder is" }).waitFor();
  }),
  state("export-word", async (page, app) => void (await exportWord(page, app))),
  state("export-word-get", async (page) => void (await exportWord(page))),
  state("exported-word", async (page, app) => {
    await (await exportWord(page, app)).click();
    await page.getByRole("status").filter({ hasText: "The Word document is" }).waitFor();
  }),
  state("talk", makeTalk),
  state("talk-no-results", makeTalk),
  ...(["methods", "methods-no-section", "methods-none"] as const).map((name) =>
    state(name, async (page, app) => {
      if (name !== "methods-none") await seedRecords(app);
      if (name === "methods") writeFileSync(join(app.fixture.projectDir, "sections", "methods.tex"), "\\section{Methods}\nWe tested 48 coupons.\n");
      // Without what was kept of the notebook, no analysis made a result.
      if (name === "methods-none") await rm(layoutPath(app.fixture.projectDir, "keptOutputRecords"), { recursive: true, force: true });
      const dialog = await askFor(page, "Methods from the records…");
      if (name === "methods-none") {
        await dialog.getByRole("button", { name: "Close", exact: true }).first().waitFor();
      } else await dialog.getByRole("checkbox", { name: "Programs" }).waitFor();
    }),
  ),
  state("letter", async (page, app) => {
    await chooseJournal(app);
    const dialog = await askFor(page, "Write the letter to the editor…");
    await expect(dialog.getByRole("textbox", { name: "Journal" })).toHaveValue("Composite Structures");
  }),
  state("letter-no-journal", async (page) => void (await askFor(page, "Write the letter to the editor…"))),
  ...(["answer", "answer-empty", "answer-no-version"] as const).map((name) =>
    state(name, async (page, app) => {
      if (name !== "answer-no-version") {
        await seedVersions(app);
        // The list of versions is read when the paper is opened.
        await page.reload();
        await openPaper(page);
      }
      const dialog = await askFor(page, "Answer the reviewers…");
      if (name !== "answer-empty") await dialog.getByRole("textbox", { name: "What the reviewers wrote" }).fill(REVIEWS);
    }),
  ),
  state("menu-build", async (page) => buildState(page).click()),
  ...(
    [
      ["citation", "Citation…"],
      ["passage", "Passage from a source…"],
      ["label", "Reference to a label…"],
      ["value", "Value…"],
      ["figure", "Figure…"],
      ["table", "Table…"],
    ] as const
  ).map(([kind, label]) => state(`insert-${kind}`, async (page) => (await caret(page, 24), await insertBy(page, label)), kind === "value" ? { seed: { chart: true } } : {})),
  state("insert-citations", async (page) => {
    await caret(page, 24);
    await insertBy(page, "Citation…");
    const rows = page.getByRole("dialog").getByRole("option");
    for (const n of [0, 1]) await rows.nth(n).locator(".pick-tick").click();
  }),
  state("insert-note", async (page, app) => {
    await app.call("notes.create", { title: "Crack initiation sites", text: "In 41 of 48 coupons the crack starts at the interface, within 2 mm of the edge of the overlap." });
    await caret(page, 24);
    await insertBy(page, "Note…");
  }),
  state("insert-passage-words", async (page) => {
    await caret(page, 24);
    await insertBy(page, "Passage from a source…");
    await page.getByRole("dialog").getByRole("checkbox", { name: "With its words, between quotation marks" }).check();
  }),
  ...(
    [
      ["table", "Basquin fit by batch"],
      ["cell", "Basquin fit by batch", "-0.092"],
      ["estimate", "Stress against cycles", "41.2"],
      ["unit", "Strength by batch", "41.7"],
      ["interval", "Slope of the fit", "-0.090"],
    ] as const
  ).map(([name, table, number]) =>
    state(`insert-value-${name}`, async (page) => {
      await caret(page, 24);
      await insertBy(page, "Value…");
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("option").filter({ hasText: table }).click();
      await dialog.getByRole("table").waitFor();
      if (number === undefined) return;
      await dialog.getByRole("button", { name: number, exact: true }).click();
      await dialog.getByRole("textbox", { name: "Unit" }).waitFor();
    }, { seed: { chart: true } }),
  ),
  state("insert-value-none", async (page, app) => {
    // The PDF of the page was made before: without the library its citations would not be found either.
    await app.call("library.path.save", { resolution: [], policies: {} });
    await caret(page, 24);
    await words(page, "is the number of cycles").click({ button: "right" });
    await choose(page, "Insert", "Value…");
    await page.getByRole("dialog").getByText("this project has no library").waitFor();
  }),
  ...(["built", "waiting", "building", "building-first", "failed", "lacks-package", "lacks-biber", "timeout", "unresolved", "notes", "off", "conflict", "unavailable", "log"] as const).map(build),
  state("compare", async (page, app) => {
    await driveBuild(page, app, "conflict");
    await page.getByRole("button", { name: "Compare", exact: true }).click();
    await page.getByRole("region", { name: "Compared with the other version" }).getByText("1 difference").waitFor();
  }),
  state("writing", async (page) => statusBar(page).getByRole("button", { name: /in spelling and grammar$/ }).click()),
  ...(["clean", "checking", "missing", "stopped"] as const).map((name) =>
    state(`writing-${name}`, nothing, { seed: { grammar: name } }),
  ),
];

/** The application in a state of files-manuscript.html, with the project of that page. */
export async function openState(page: Page, app: LibraryApp, name: string, seed: ManuscriptScreen["seed"] = {}): Promise<void> {
  const screen = MANUSCRIPT_SCREENS.find((one) => one.mockupHash === `#${name}`);
  if (screen === undefined) throw new Error(`files-manuscript.html has no state #${name}`);
  await seedManuscript(app, { ...screen.seed, ...seed });
  if (!screen.noTool) await fakeLatexmk(app, "built");
  await openApp(page, app, "#/files");
  await screen.open(page, app);
}

/** One figure kept from a notebook, for a manuscript that uses it. */
export function seedKeptFigure(app: LibraryApp): { readonly id: string; readonly file: string } {
  const kept = { id: "R-1a2b3c4d", file: "fatigue-cell-3-output-1.png" };
  keepFigure({ fixture: app.fixture } as unknown as Parameters<typeof keepFigure>[0], { ...kept, bytes: png(48, 150), title: "Fatigue life of the coupons" });
  return kept;
}

/** The text in the editor, without its white space (a long line wraps, and Monaco draws no-break spaces) and without the numbers drawn beside their commands. */
export const typed = async (page: Page): Promise<string> =>
  (
    await page.locator(".monaco-editor .view-lines .view-line").evaluateAll((nodes) =>
      nodes
        .map((node) => {
          const line = node.cloneNode(true) as HTMLElement;
          for (const number of line.querySelectorAll(".ms-value-number")) number.remove();
          return { top: Number.parseFloat((node as HTMLElement).style.top), text: line.textContent ?? "" };
        })
        .sort((a, b) => a.top - b.top)
        .map((line) => line.text)
        .join(""),
    )
  ).replace(/[\s\u00a0]+/g, "");
/** The paper on the disk. */
export const saved = (app: LibraryApp): string => readFileSync(join(app.fixture.projectDir, "main.tex"), "utf8");

/** A change of the open paper from outside the application. */
export const changeOutside = (app: LibraryApp, text = "% changed outside\n"): void =>
  appendFileSync(join(app.fixture.projectDir, "main.tex"), text);
/** Marks results.tex as the page draws it: open and not saved. */
export async function editResults(page: Page): Promise<void> {
  await fileTab(page, "results.tex").click();
  await page.getByRole("textbox", { name: "results.tex source" }).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% ");
  await fileTab(page, "main.tex").click();
}

const SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64"><rect width="96" height="64" fill="#dde"/><path d="M8 56L40 24l16 16 32-32" stroke="#336" stroke-width="4" fill="none"/></svg>`,
);

/**
 * The references the pickers list (files-manuscript-references.html), as a project that has been worked in has them: kept figures
 * (a PNG, an SVG, one changed since it was kept, one whose file is gone), kept tables (one small, one too long), two admitted values
 * and a drifted one, and passages (with a page, with none, of a project file). It writes into the kept files, the notes and a library's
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


type Ago = (days: number, hour: number, minute: number) => void;
/** Versions of texts of the project, by the application's own store: `ago` says when each is of. */
export async function keepVersions(app: LibraryApp, keep: (history: ReturnType<typeof createHistory>, ago: Ago, on: (at: Date) => void) => Promise<void>, now = new Date()): Promise<void> {
  let at = now;
  // Made apart and put in its place whole: the application is looking at the project while this writes.
  const apart = mkdtempSync(join(tmpdir(), "versions-"));
  const history = createHistory({ projectDir: apart, now: () => at, changed: () => {} });
  await keep(
    history,
    (days, hour, minute) => {
      // The browser of the tests is in UTC, wherever they run.
      at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days, hour, minute));
    },
    (day) => {
      at = day;
    },
  );
  await history.settled();
  cpSync(join(apart, layoutRelative("history")), join(app.fixture.projectDir, layoutRelative("history")), { recursive: true });
  await rm(apart, { recursive: true });
}

/** The versions of manuscript-history.html: the paper as it was at each moment, by the application's own store. */
export async function seedVersions(app: LibraryApp, options: { now?: Date; old?: boolean } = {}): Promise<void> {
  const projectDir = app.fixture.projectDir;
  const text = saved(app);
  await keepVersions(
    app,
    async (history, ago, on) => {
  const first = text.replace("Across 48 coupons", "In our tests").replace("markedly ", "much ").replace("load blocks~", "the load blocks~");
  const sent = first.replace("service, yet", "service, but").replace("These results shows", "Our results shows");
  const files = (paper: string) => [
    { path: "main.tex", bytes: Buffer.from(paper) },
    { path: "sections/results.tex", bytes: readFileSync(join(projectDir, "sections", "results.tex")) },
  ];
  let before: Buffer | undefined;
  const write = async (paper: string, by?: "you" | "agent") => {
    const after = Buffer.from(paper);
    await history.wrote("main.tex", before, after, by);
    before = after;
  };
  if (options.old) {
    // Old for the clock of the test server too, which stands in October 2026.
    on(new Date(2026, 7, 10, 9));
    await write(sent.replace("rely on", "are based on"));
    on(new Date(2026, 7, 15, 9));
    await write(sent.replace("rely on", "follow"));
  }
  ago(7, 12, 30);
  await write(sent.replace("These results", "The results"));
  await history.name(files(sent), { name: "First full draft" });
  ago(1, 16, 5);
  await write(sent);
  ago(1, 18, 40);
  await history.name(files(first), { name: "Sent to Priya" });
  await write(first);
  ago(0, 0, 1);
  await history.name(files(first), { own: "before-agent" });
  await write(first.replace("much ", "markedly "), "agent");
  ago(0, 0, 20);
  await write(text);
    },
    options.now,
  );
}
