import { execFileSync } from "node:child_process";
import { accessSync, appendFileSync, constants, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { binOf, fakeLatexmk, PAGES, release, samplePdf, started, stubTimeout } from "./manuscript-build-fake.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { KEPT_FIGURE, openManuscriptParity, seedKeptFigure, seedManuscriptParity, seedUnresolvedParity } from "./manuscript-parity.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

/**
 * T4.1: `manuscript.build` is real, and the manuscript viewer shows what came of it. This machine has no latexmk or Tectonic, so a
 * fake `latexmk` is put on the server's PATH: it writes a small valid PDF and exits 0, or prints a LaTeX error and exits 1.
 * T4.1b: the states files-manuscript-build.html draws (#failed, #timeout, #unavailable, #building, #built) are built from the server's own
 * answers. With T41_SHOTS set, the app is photographed beside that page, in both themes, into .playwright-mcp/t41b/.
 */

/** files-manuscript.html draws "5 changed" in the status bar: a git project with that many changes. */
function seedChanges(dir: string): void {
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      stdio: "ignore",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
    });
  const notes = ["batch-notes.txt", "spectrum-notes.txt", "results-notes.txt"];
  for (const name of notes) writeFileSync(join(dir, name), "first\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  for (const name of notes) appendFileSync(join(dir, name), "second\n");
  for (const name of ["sn-curve.txt", "fractograph-notes.txt"]) writeFileSync(join(dir, name), "new\n");
}

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const bar = (page: Page) => page.getByRole("contentinfo", { name: "Status bar" });
const pane = (page: Page) => page.getByRole("region", { name: "PDF preview" });

async function open(page: Page, app: LibraryApp, theme: string): Promise<void> {
  await seedManuscriptParity(app);
  seedChanges(app.fixture.projectDir);
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
  await openApp(page, app, "#/files");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
  await openManuscriptParity(page, "build");
  await card(page).waitFor();
}

const buildButton = (page: Page) => dock(page).getByRole("button", { name: /^Build PDF/ });
const card = (page: Page) => dock(page).getByRole("article", { name: "Last build" });

test("a build that worked shows the mockup's build line, the status item and the PDF in the pane", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await expect(dock(page).getByText("No build yet")).toBeVisible();
  await buildButton(page).click();

  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(card(page).locator(".build-line")).toHaveText(/^Last build: latexmk, \d+\.\d\ss$/);
  await expect(card(page).locator(".build-line .i")).toHaveClass(/is-on/);
  await expect(card(page).getByText(`main.pdf · ${PAGES} pages`)).toBeVisible();

  const item = bar(page).getByRole("button", { name: /^build ✓ \d+\.\d\ss$/ });
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute("title", /^Last build: latexmk, \d+\.\d\ss$/);
  await expect(page.getByRole("button", { name: "Build", exact: true })).toHaveAttribute("title", "Build PDF (latexmk)");

  // The built PDF is the Reader's own page column: a canvas per drawn page, the page count in the head and in the scroll area's name.
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).getByText(`page 1 of ${PAGES}`, { exact: true })).toBeVisible();
  await expect(pane(page).getByLabel(`PDF page 1 of ${PAGES}`)).toBeVisible();
  await expect(pane(page).getByText("main.pdf", { exact: true })).toBeVisible();
  await expect(pane(page).getByText("Out of date")).toHaveCount(0);

  if (process.env.T41_SHOTS) await photograph(page, info.project.name, "built");
});

test("#failed: a build that exits with LaTeX errors says why in the panel, lists the error lines and the log, and the pane has no PDF", async ({ page, app }, info) => {
  await fakeLatexmk(app, "failed");
  await open(page, app, info.project.name);
  await buildButton(page).click();

  await expect(dock(page).getByText("Failed", { exact: true })).toBeVisible();
  const notice = card(page).getByRole("alert");
  await expect(notice).toContainText("The build failed");
  await expect(notice).toContainText("latexmk stopped with exit status 1. No new PDF was made. Fix the errors below, then build again.");
  await expect(card(page).locator(".build-meta").first()).toHaveText(/^Tool: latexmk · \d+\.\d\ss$/);
  // The error lines are the server's, as given; `file:line` is the mockup's code.
  const errors = card(page).getByRole("list", { name: "Errors found in the log" });
  await expect(errors.getByRole("listitem")).toHaveCount(3);
  await expect(errors.getByRole("listitem").nth(0)).toHaveText("./main.tex:12 Undefined control sequence.");
  await expect(errors.getByRole("listitem").nth(0).locator("code")).toHaveText("./main.tex:12");
  await expect(errors.getByRole("listitem").nth(1).locator("code")).toHaveText("! Undefined control sequence. l.12 \\oops");
  const log = card(page).getByRole("region", { name: "Build log. Scrollable." });
  await expect(log).toContainText("This is pdfTeX (a stand-in latexmk for the tests)");
  // Short log: the start was not cut, so nothing says it was.
  await expect(card(page).getByText(/start of the log was cut/)).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "Build PDF again" })).toBeVisible();

  const item = bar(page).getByRole("button", { name: "build ✗ failed" });
  await expect(item).toHaveAttribute("title", "Last build failed: latexmk stopped with exit status 1. Open the Build panel for the log.");
  await expect(item).toHaveCSS("font-weight", "600");
  await expect(page.getByRole("button", { name: "Build", exact: true })).toHaveAttribute("title", "Build PDF (latexmk)");

  // No PDF was ever made beside main.tex: the pane says so.
  await expect(pane(page).getByLabel("No PDF")).toBeVisible();
  await expect(pane(page).getByRole("heading", { name: "No PDF yet" })).toBeVisible();
  await expect(pane(page).locator(".pane-head .chip", { hasText: "No PDF" })).toBeVisible();
  await expect(pane(page).locator("canvas")).toHaveCount(0);
});

test("#failed with a log longer than the server keeps: the log says its start was cut, and is a scrollable region", async ({ page, app }, info) => {
  await fakeLatexmk(app, "long");
  await open(page, app, info.project.name);
  await buildButton(page).click();
  await expect(dock(page).getByText("Failed", { exact: true })).toBeVisible();
  await expect(card(page).getByText("The start of the log was cut. This shows the last 256\u00a0KiB.")).toBeVisible();
  const log = card(page).getByRole("region", { name: "Build log, last 256 KiB. Scrollable." });
  await expect(log).toBeVisible();
  await expect(log).toContainText("[...] (start of the log cut)");
  // The errors printed last are still in what is kept.
  await expect(log).toContainText("Missing $ inserted.");
  expect(await log.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(log).toHaveAttribute("tabindex", "0");
});

test("#failed after a good build: the PDF beside main.tex stays, marked Out of date, with the note", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await buildButton(page).click();
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).getByText("Synced to line")).toBeVisible();

  await fakeLatexmk(app, "long");
  await buildButton(page).click();
  await expect(dock(page).getByText("Failed", { exact: true })).toBeVisible();
  await expect(pane(page).locator(".pane-head .chip", { hasText: "Out of date" })).toHaveAttribute("title", "This PDF does not show the current source");
  await expect(pane(page).getByRole("status")).toHaveText("The last build failed. This is the PDF from the last successful build, so it does not show your latest changes.");
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).getByText(`page 1 of ${PAGES}`, { exact: true })).toBeVisible();
  await expect(pane(page).getByText("Synced to line")).toHaveCount(0);
  await expect(pane(page).getByLabel("No PDF")).toHaveCount(0);
  if (process.env.T41_SHOTS) await photograph(page, info.project.name, "failed");
});

test("#unavailable: with no LaTeX environment on the PATH the panel, the pane, the status bar and the button say so before anything is pressed, and the link opens the Settings page", async ({ page, app }, info) => {
  await open(page, app, info.project.name);

  await expect(dock(page).getByText("Unavailable", { exact: true })).toBeVisible();
  const notice = card(page).getByRole("alert");
  await expect(notice).toContainText("No LaTeX environment is set up");
  await expect(notice).toContainText("Building needs a LaTeX environment, and none was found on this computer. Set one up in Settings: you choose which, and nothing is downloaded until you confirm.");
  // The draft page has the link and no Build PDF in this state.
  await expect(card(page).getByRole("button", { name: "Build PDF" })).toHaveCount(0);
  const link = card(page).getByRole("link", { name: "Set up LaTeX" });
  await expect(link).toBeVisible();

  const item = bar(page).getByRole("button", { name: "build unavailable" });
  await expect(item).toHaveAttribute("title", "Cannot build: no LaTeX environment is set up. Open Settings to set one up.");
  await expect(page.getByRole("button", { name: "Build", exact: true })).toHaveAttribute("title", "Build PDF (needs a LaTeX environment: set one up in Settings)");
  await expect(pane(page).getByLabel("No PDF")).toBeVisible();
  await expect(pane(page).getByText("A PDF needs a LaTeX environment, and none is set up. The build panel has the action.")).toBeVisible();
  if (process.env.T41_SHOTS) await photograph(page, info.project.name, "unavailable");

  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Editor and LaTeX" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No LaTeX environment found" })).toBeVisible();
});

test("#building: while a build runs the panel, the status bar and the buttons say so, and the build then ends well", async ({ page, app }, info) => {
  await fakeLatexmk(app, "held");
  await open(page, app, info.project.name);
  await buildButton(page).click();

  await expect(dock(page).getByText("Building", { exact: true })).toBeVisible();
  await expect(card(page).getByRole("status")).toHaveText("Building…");
  await expect(card(page).getByText("The PDF is replaced only when the build ends well.")).toBeVisible();
  await expect(card(page).getByText("main.tex is already being built. Build PDF is available again when this build ends.")).toBeVisible();
  const button = card(page).getByRole("button", { name: "Build PDF" });
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAttribute("title", "main.tex is already being built");
  const toolbar = page.getByRole("button", { name: "Build", exact: true });
  await expect(toolbar).toHaveAttribute("aria-disabled", "true");
  await expect(toolbar).toHaveAttribute("title", "main.tex is already being built");
  await expect(bar(page).getByRole("button", { name: "building…" })).toHaveAttribute("title", "Building main.pdf");
  // No PDF beside main.tex yet: the pane has nothing of an older build to keep.
  await expect(pane(page).locator("canvas")).toHaveCount(0);

  await release(app);
  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(bar(page).getByRole("button", { name: /^build ✓/ })).toBeVisible();
});

test("#building with an older PDF beside main.tex: the PDF stays, marked Out of date, until the new one is ready", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await buildButton(page).click();
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });

  await fakeLatexmk(app, "held");
  await buildButton(page).click();
  await expect(dock(page).getByText("Building", { exact: true })).toBeVisible();
  await expect(pane(page).getByRole("status")).toHaveText("A new PDF is being built. Until it is ready, this is the PDF from the last successful build.");
  await expect(pane(page).locator(".pane-head .chip", { hasText: "Out of date" })).toBeVisible();
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  // The running build is known to be latexmk from the last answer.
  await expect(card(page).getByRole("status")).toHaveText("Building with latexmk…");
  await expect(bar(page).getByRole("button", { name: "building…" })).toHaveAttribute("title", "Building main.pdf with latexmk");
  if (process.env.T41_SHOTS) await photograph(page, info.project.name, "building");

  await release(app);
  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(pane(page).getByText("Out of date")).toHaveCount(0);
  await expect(pane(page).getByText("Synced to line")).toBeVisible();
});

test("a second Build refused while one runs shows what #building draws, and ends with the build", async ({ page, app }, info) => {
  await fakeLatexmk(app, "held");
  await open(page, app, info.project.name);
  // A build started elsewhere (another window, the agent) holds main.tex; this viewer's request is refused.
  const first = app.call("manuscript.build", { path: "manuscript/main.tex" });
  await started(app);
  await expect(app.call("manuscript.build", { path: "manuscript/main.tex" })).rejects.toThrow(/already being built/);

  await buildButton(page).click();
  await expect(dock(page).getByText("Building", { exact: true })).toBeVisible();
  await expect(card(page).getByText("main.tex is already being built. Build PDF is available again when this build ends.")).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Build PDF" })).toHaveAttribute("aria-disabled", "true");
  await expect(dock(page).getByText("Failed", { exact: true })).toHaveCount(0);

  await release(app);
  await first;
  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("#timeout: a build the server stopped after its time limit says so in the panel, with the server's reason, and the pane has no PDF", async ({ page, app }, info) => {
  // The server's limit is five minutes and is not an option of the server a test starts, so the answer is the server's own shape
  // (`manuscript.build`, cause "timeout", the reason its service words) put on the wire by the test.
  await fakeLatexmk(app, "built");
  await stubTimeout(page, true);
  await open(page, app, info.project.name);
  await buildButton(page).click();

  await expect(dock(page).getByText("Timed out", { exact: true })).toBeVisible();
  const notice = card(page).getByRole("alert");
  await expect(notice).toContainText("The build took too long");
  await expect(notice).toContainText("latexmk was stopped after the time limit and made no PDF. Look at the end of the log for a step that repeats, then build again.");
  await expect(card(page).locator(".build-meta").first()).toHaveText("Tool: latexmk · 300.0\u00a0s");
  await expect(card(page).getByText("No error lines were found in the log.")).toBeVisible();
  await expect(card(page).getByText("The start of the log was cut. This shows the last 256\u00a0KiB.")).toBeVisible();
  await expect(card(page).getByRole("list", { name: "Errors found in the log" })).toHaveCount(0);
  await expect(card(page).getByRole("region", { name: "Build log, last 256 KiB. Scrollable." })).toContainText("Run number 3 of rule 'pdflatex'");
  const item = bar(page).getByRole("button", { name: "build ✗ timed out" });
  await expect(item).toHaveAttribute("title", "Last build timed out: latexmk was stopped after the time limit. Open the Build panel for the log.");
  await expect(pane(page).getByLabel("No PDF")).toBeVisible();
  await expect(pane(page).getByText("The build was stopped before it made a PDF. The build panel says why.")).toBeVisible();
  if (process.env.T41_SHOTS) await photograph(page, info.project.name, "timeout");
});

test("no build in this session, a PDF beside main.tex: the pane opens it, with no build time claimed and no note", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  writeFileSync(join(app.fixture.projectDir, "manuscript", "main.pdf"), samplePdf());
  await open(page, app, info.project.name);
  await expect(dock(page).getByText("No build yet")).toBeVisible();
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).getByText(`page 1 of ${PAGES}`, { exact: true })).toBeVisible();
  await expect(pane(page).getByText("Out of date")).toHaveCount(0);
  await expect(pane(page).getByRole("status")).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: "no build yet" })).toBeVisible();
});

test("no build and no PDF beside main.tex: the pane says there is none yet", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await expect(pane(page).getByText("No PDF yet. Build asks the server to compile main.tex.")).toBeVisible();
  await expect(pane(page).locator("canvas")).toHaveCount(0);
});

/** Where a program is on this machine's own PATH, or `undefined`. */
function onMachine(name: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Not in this directory.
    }
  }
  return undefined;
}
const realTools = onMachine("pdflatex") && onMachine("bibtex") ? undefined : "pdflatex and bibtex are not installed on this machine";

test("a real build with this machine's own pdflatex and bibtex: no fake on the PATH, the citation resolved, the PDF in the pane", { tag: "@real" }, async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  test.setTimeout(120_000);
  // The server's PATH is one directory: the real programs are linked into it (no stand-in `latexmk` is written).
  const bin = binOf(app);
  mkdirSync(bin, { recursive: true });
  for (const name of ["pdflatex", "bibtex"]) symlinkSync(onMachine(name) as string, join(bin, name));
  await open(page, app, info.project.name);
  // The sample project's own refs.bib is a person's file (no mark), which the build never overwrites: take it away.
  rmSync(join(app.fixture.projectDir, "manuscript", "refs.bib"));
  await expect(dock(page).getByText("No build yet")).toBeVisible();
  await buildButton(page).click();

  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(card(page).locator(".build-line")).toHaveText(/^Last build: pdflatex, \d+\.\d\ss$/);
  await expect(card(page).getByText(/^main\.pdf · \d+ pages?$/)).toBeVisible();
  await expect(bar(page).getByRole("button", { name: /^build ✓ \d+\.\d\ss$/ })).toHaveAttribute("title", /^Last build: pdflatex, \d+\.\d s$/);
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).getByText(/^page 1 of \d+$/)).toBeVisible();
  await expect(pane(page).getByText("Out of date")).toHaveCount(0);
  // What the build wrote and what the PDF came to hold: the generated bibliography, with the journal.
  expect(readFileSync(join(app.fixture.projectDir, "manuscript", "refs.bib"), "utf8")).toMatch(/@article\{adaptive,[\s\S]*journal = \{Journal of Meshes\}/);
});

test("a real build of a manuscript that uses \\kqfigure on a kept notebook figure: the copy and its sidecar are made, the PDF is in the pane", { tag: "@real" }, async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  test.setTimeout(120_000);
  const bin = binOf(app);
  mkdirSync(bin, { recursive: true });
  for (const name of ["pdflatex", "bibtex"]) symlinkSync(onMachine(name) as string, join(bin, name));
  await seedKeptFigure(app);
  const main = join(app.fixture.projectDir, "manuscript", "main.tex");
  writeFileSync(
    main,
    [
      "\\documentclass{article}",
      "\\usepackage{graphicx}",
      "\\input{kq-generated/references}",
      "\\begin{document}",
      "Results.",
      "\\begin{figure}",
      `\\kqfigure[width=.4\\linewidth]{${KEPT_FIGURE.id}}`,
      `\\caption{\\kqcaption{${KEPT_FIGURE.id}}}`,
      "\\end{figure}",
      "\\end{document}",
      "",
    ].join("\n"),
  );
  await open(page, app, info.project.name);
  await buildButton(page).click();

  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(card(page).locator(".build-line")).toHaveText(/^Last build: pdflatex, \d+\.\d\ss$/);
  await expect(card(page).getByText(/^main\.pdf · \d+ pages?$/)).toBeVisible();
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).getByText("Out of date")).toHaveCount(0);
  // What the build made beside the manuscript: the copy of the kept figure, with the sidecar that says where it came from.
  const copy = join(app.fixture.projectDir, "manuscript", "kq-generated", "figures", `${KEPT_FIGURE.id}.png`);
  expect(readFileSync(copy).length).toBeGreaterThan(0);
  expect(JSON.parse(readFileSync(`${copy}.kq.json`, "utf8")).source).toBe(`artifacts/${KEPT_FIGURE.file}`);
});

const WRITES = "refs.bib is written by the build from the Library, and kq-generated/ from your references and the Ledger.";

test("#built says what the build writes: refs.bib from the Library, kq-generated/ from the references and the Ledger", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await buildButton(page).click();
  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(card(page).getByText(WRITES)).toBeVisible();
  await expect(card(page).getByText(/gs-values/)).toHaveCount(0);
  await expect(card(page).getByRole("heading", { name: /^Not resolved/ })).toHaveCount(0);
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(card(page).getByText(`main.pdf · ${PAGES} pages`)).toBeVisible();
  await expect(pane(page).locator(".pdf-note")).toHaveCount(0);
  if (process.env.M5_SHOTS) await photograph(page, info.project.name, "built", "m5");
});

const BLOCKED = /^A refs\.bib that the application did not generate is beside the manuscript, so it was left as it is and the bibliography was not written\./;

test("a build with a note and nothing unresolved keeps the built state and adds the Notes group, where #built-unresolved draws it", async ({ page, app }, info) => {
  // The sample project's refs.bib is a person's file: the build leaves it alone and says so. Nothing is unresolved.
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await buildButton(page).click();
  await expect(dock(page).locator(".dock-head .chip")).toHaveText("Succeeded");
  await expect(card(page).getByText(WRITES)).toBeVisible();
  const notes = card(page).getByRole("region", { name: "Notes (1)" });
  await expect(notes.getByRole("heading", { level: 4, name: "Notes (1)" })).toBeVisible();
  await expect(notes.getByRole("listitem")).toHaveText([BLOCKED]);
  await expect(notes.locator("ul.build-errors")).not.toHaveClass(/is-warn/);
  // Nothing else of #built-unresolved: no warning notice, no count, no other group, no note in the pane, the plain status item.
  await expect(card(page).getByRole("status")).toHaveCount(0);
  await expect(card(page).getByRole("heading", { name: /^Not resolved/ })).toHaveCount(0);
  await expect(card(page).getByRole("region", { name: /^(Citations|References)/ })).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "Build PDF" })).toHaveClass(/btn-primary/);
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).locator(".pdf-note")).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: /^build ✓ \d+\.\d\ss$/ })).toBeVisible();
  // Order of the card: the build line, the file, the sentence, the Notes group, then the button.
  const order = await card(page).locator(".build-line, .meta, section, .card-actions").evaluateAll((els) => els.map((e) => e.className || e.tagName));
  expect(order.at(-2)).toBe("SECTION");
  expect(order.at(-1)).toBe("card-actions");
});

test("a failed build with only a note shows the Notes group between the error lines and the log", async ({ page, app }, info) => {
  await fakeLatexmk(app, "failed");
  await open(page, app, info.project.name);
  await buildButton(page).click();
  await expect(dock(page).locator(".dock-head .chip")).toHaveText("Failed");
  const headings = await card(page).getByRole("heading").allTextContents();
  expect(headings).toEqual(["Errors found in the log", "Notes (1)", "Log"]);
  await expect(card(page).getByRole("region", { name: "Notes (1)" }).getByRole("listitem")).toHaveText([BLOCKED]);
  await expect(card(page).getByRole("heading", { name: /^Not resolved/ })).toHaveCount(0);
});

test("#built-unresolved: the chip, the notice, the three groups with their places, the PDF pane's note and the status item, from a real build with the stand-in latexmk", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await seedUnresolvedParity(app);
  await buildButton(page).click();

  await expect(dock(page).locator(".dock-head .chip")).toHaveText("Succeeded, 4 not resolved");
  await expect(card(page).locator(".build-line")).toHaveText(/^Last build: latexmk, \d+\.\d\ss$/);
  await expect(card(page).getByText(WRITES)).toBeVisible();
  const notice = card(page).getByRole("status");
  await expect(notice).toContainText("The build succeeded, but 4 things could not be resolved");
  await expect(notice).toContainText("Each one is marked in the PDF where it should appear. The list says which and why.");
  await expect(card(page).getByRole("heading", { level: 3, name: "Not resolved: 4" })).toBeVisible();

  const citations = card(page).getByRole("region", { name: "Citations (1)" });
  await expect(citations.getByRole("listitem")).toHaveText([/^manuscript\/main\.tex:\d+ haverkamp2019 matches no source in the library\.$/]);
  const references = card(page).getByRole("region", { name: "References (3)" });
  await expect(references.getByRole("listitem")).toHaveText([
    /^manuscript\/main\.tex:\d+ \\kqfigure\{R-8b04d6e1\}: .+\.$/,
    /^manuscript\/main\.tex:\d+ \\kqtable\{R-c52e7a90\}: .+\.$/,
    /^manuscript\/main\.tex:\d+ \\kqvalue\{C-009\/mean\}: .+\.$/,
  ]);
  await expect(references.getByRole("listitem").first().locator("code").first()).toHaveText(/^manuscript\/main\.tex:\d+$/);
  const notes = card(page).getByRole("region", { name: "Notes (1)" });
  await expect(notes.getByRole("listitem")).toHaveText([/^A refs\.bib that the application did not generate is beside the manuscript, so it was left as it is and the bibliography was not written\./]);
  await expect(card(page).getByRole("button", { name: "Build PDF" })).not.toHaveClass(/btn-primary/);

  const item = bar(page).getByRole("button", { name: "build ✓ 4 not resolved" });
  await expect(item).toHaveAttribute("title", /^Last build: latexmk, \d+\.\d s\. 4 things could not be resolved: 1 citation, 3 references\. Open the Build panel for the list\.$/);
  await expect(pane(page).locator(".pdf-note")).toHaveText("4 things could not be resolved. Where they should appear, this PDF has a ? for a citation or a boxed ?? for a reference. The build panel lists them.");
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(pane(page).getByText("Out of date")).toHaveCount(0);
  if (process.env.M5_SHOTS) await photograph(page, info.project.name, "built-unresolved", "m5");

  // The next build, with the three things put right, is the plain built state again.
  writeFileSync(join(app.fixture.projectDir, "manuscript", "main.tex"), "\\documentclass{article}\\begin{document}\\cite{adaptive}\\end{document}\n");
  await buildButton(page).click();
  await expect(dock(page).locator(".dock-head .chip")).toHaveText("Succeeded");
  await expect(card(page).getByRole("heading", { name: /^Not resolved/ })).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: /^build ✓ \d+\.\d\ss$/ })).toBeVisible();
});

test("a failed build with unresolved items draws the same block between the error lines and the log, and the pane keeps its own note", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await buildButton(page).click();
  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible();
  await seedUnresolvedParity(app);
  await fakeLatexmk(app, "failed");
  await buildButton(page).click();

  await expect(dock(page).locator(".dock-head .chip")).toHaveText("Failed");
  await expect(card(page).getByRole("heading", { level: 3, name: "Not resolved: 4" })).toBeVisible();
  await expect(card(page).getByRole("region", { name: "Citations (1)" })).toBeVisible();
  await expect(card(page).getByRole("region", { name: "References (3)" })).toBeVisible();
  await expect(card(page).getByRole("region", { name: "Notes (1)" })).toBeVisible();
  // Order: the errors, the block, the log.
  const headings = await card(page).getByRole("heading", { level: 3 }).allTextContents();
  expect(headings).toEqual(["Errors found in the log", "Not resolved: 4", "Log"]);
  await expect(card(page).getByRole("status")).toHaveCount(0);
  await expect(card(page).getByText(WRITES)).toHaveCount(0);
  await expect(pane(page).getByRole("status")).toHaveText("The last build failed. This is the PDF from the last successful build, so it does not show your latest changes.");
  await expect(bar(page).getByRole("button", { name: "build ✗ failed" })).toBeVisible();
});

test("a real build with this machine's own pdflatex: an unknown reference is listed with its place and reason, and the PDF pane says what the marks are", { tag: "@real" }, async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  test.setTimeout(120_000);
  const bin = binOf(app);
  mkdirSync(bin, { recursive: true });
  for (const name of ["pdflatex", "bibtex"]) symlinkSync(onMachine(name) as string, join(bin, name));
  writeFileSync(
    join(app.fixture.projectDir, "manuscript", "main.tex"),
    ["\\documentclass{article}", "\\usepackage{graphicx}", "\\input{kq-generated/references}", "\\begin{document}", "Results \\cite{adaptive}.", "\\begin{figure}", "\\kqfigure{R-00000000}", "\\end{figure}", "\\end{document}", ""].join("\n"),
  );
  await open(page, app, info.project.name);
  rmSync(join(app.fixture.projectDir, "manuscript", "refs.bib"));
  await buildButton(page).click();

  await expect(dock(page).locator(".dock-head .chip")).toHaveText("Succeeded, 1 not resolved", { timeout: 90_000 });
  await expect(card(page).getByRole("status")).toContainText("The build succeeded, but 1 thing could not be resolved");
  await expect(card(page).getByRole("heading", { level: 3, name: "Not resolved: 1" })).toBeVisible();
  await expect(card(page).getByRole("region", { name: "Citations (1)" })).toHaveCount(0);
  const item = card(page).getByRole("region", { name: "References (1)" }).getByRole("listitem");
  await expect(item).toHaveText(/^manuscript\/main\.tex:7 \\kqfigure\{R-00000000\}: unknown reference\.$/);
  await expect(pane(page).locator(".pdf-note")).toHaveText("1 thing could not be resolved. Where it should appear, this PDF has a ? for a citation or a boxed ?? for a reference. The build panel lists it.");
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(bar(page).getByRole("button", { name: "build ✓ 1 not resolved" })).toBeVisible();
});

/** The app and the page that specifies it (files-manuscript-build.html at the state's address), one beside the other. */
async function photograph(page: Page, theme: string, state: string, folder = "t41b"): Promise<void> {
  const out = join(root, ".playwright-mcp", folder);
  // m5 keeps the disk small: JPEG, and only the side by side.
  const small = folder === "m5";
  const ext = small ? "jpg" : "png";
  const shot = (target: Page) => (small ? target.screenshot({ type: "jpeg", quality: 72 }) : target.screenshot());
  const mime = small ? "jpeg" : "png";
  mkdirSync(out, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  const app = await shot(page);
  if (!small) writeFileSync(join(out, `app-${state}-${theme}.png`), app);
  const hash = state;
  const server = await startServer();
  const context = await page.context().browser()!.newContext({ colorScheme: theme === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  try {
    await guardNetwork(context, server.origin, []);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/files-manuscript-build.html?theme=${theme}#${hash}`, { waitUntil: "networkidle" });
    await mockup.evaluate(() => document.fonts.ready);
    const mock = await shot(mockup);
    if (!small) writeFileSync(join(out, `mockup-${state}-${theme}.png`), mock);
    const both = await context.newPage();
    await both.setViewportSize({ width: 2880, height: 900 });
    await both.setContent(
      `<body style="margin:0;display:flex"><div style="width:1440px"><img src="data:image/${mime};base64,${mock.toString("base64")}" width="1440"></div><div style="width:1440px"><img src="data:image/${mime};base64,${app.toString("base64")}" width="1440"></div></body>`,
    );
    writeFileSync(join(out, `side-by-side-${state}-${theme}.${ext}`), await shot(both));
  } finally {
    await context.close();
    await server.close();
  }
}
