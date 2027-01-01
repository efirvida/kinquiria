import { accessSync, constants, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { button, fileTab, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { binOf, fakeLatexmk, release, samplePdf, started } from "./manuscript-build-fake.ts";
import { buildState, caret, changeOutside, openPaper, openState, panel, saved, seedKeptFigure, seedManuscript, source, statusBar } from "./manuscript-parity.ts";

/**
 * Building the PDF of a manuscript (files-manuscript.html, ADR-0071 decisions 1 to 8): it builds by itself after a pause, one build
 * at a time, and everything about it is in one state in the header, its menu and the panel under the text. The stand-in `latexmk`
 * writes a small PDF or fails with a LaTeX log; the last three tests use the LaTeX of this computer.
 */
const pane = (page: Page) => page.getByRole("region", { name: "PDF preview" });
const row = (page: Page, name: RegExp | string) => panel(page).getByRole("button", { name });

/** How many builds the application asked for. */
function countBuilds(page: Page): { readonly count: number } {
  const seen = { count: 0 };
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc") && request.postDataJSON()?.method === "manuscript.build") seen.count++;
  });
  return seen;
}
const inMenu = async (page: Page, name: string, role: "menuitem" | "menuitemcheckbox" = "menuitem") => {
  await buildState(page).click();
  await page.getByRole(role, { name }).click();
};

test("a pause after typing saves the open files and builds once; while the person types nothing is built", async ({ page, app }) => {
  await openState(page, app, "built");
  const builds = countBuilds(page);
  await openFiles(page, "sections/results.tex");
  await page.getByRole("textbox", { name: "results.tex source" }).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% in the part ");
  await fileTab(page, "main.tex").click();
  await caret(page, 18);
  for (let word = 0; word < 5; word++) {
    await page.keyboard.type("% word ");
    await page.waitForTimeout(700);
  }
  expect(builds.count).toBe(0);
  await expect(buildState(page)).toHaveText("Builds when you pause");
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
  expect(builds.count).toBe(1);
  expect(saved(app)).toContain("% word % word");
  expect(readFileSync(join(app.fixture.projectDir, "sections/results.tex"), "utf8")).toContain("% in the part");
  await expect(page.getByRole("tablist", { name: "Open files" }).locator(".mod-dot")).toHaveCount(0);
  // Nothing changed since: nothing more is built.
  await page.waitForTimeout(4000);
  expect(builds.count).toBe(1);
});

test("a change during a build starts exactly one more, and going to another file stops nothing", async ({ page, app }) => {
  await openState(page, app, "built");
  const builds = countBuilds(page);
  await fakeLatexmk(app, "held");
  await page.keyboard.press("Control+Alt+b");
  await started(app);
  await expect(buildState(page)).toHaveText("Building…");
  await expect(pane(page).getByRole("status").first()).toHaveText("A new PDF is being built. This is the last one.");
  await caret(page, 18);
  await page.keyboard.type("% one more ");
  await openFiles(page, "sections/results.tex");
  await page.waitForTimeout(3500);
  expect(builds.count).toBe(1);
  await release(app);
  await expect.poll(() => builds.count, { timeout: 15_000 }).toBe(2);
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
  await page.waitForTimeout(3500);
  expect(builds.count).toBe(2);
  expect(saved(app)).toContain("% one more");
});

test("with automatic builds off nothing is built until the person asks, and the project remembers it", async ({ page, app }) => {
  await openState(page, app, "off");
  const builds = countBuilds(page);
  await page.waitForTimeout(3500);
  expect(builds.count).toBe(0);
  await expect(buildState(page)).toHaveAttribute("title", /^Automatic builds are off\. The PDF shows the text of \d\d:\d\d\.$/);
  await expect(pane(page).getByRole("status").first()).toHaveText("This PDF is older than the text.");
  await inMenu(page, "Build now");
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
  expect(builds.count).toBe(1);
  await page.reload();
  await openFiles(page, "main.tex");
  await buildState(page).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Build automatically" })).toHaveAttribute("aria-checked", "false");
});

test("a source of the library that is corrected makes the PDF out of date, and it is built again with the same text", async ({ page, app }) => {
  await openState(page, app, "built");
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
  const builds = countBuilds(page);
  const { path } = await app.call("library.libraries", {}) as { path: { id: string }[] };
  const cited = (await Promise.all(path.map(({ id }) => app.call("library.sources", { libraryId: id, limit: 100 }) as Promise<{ rows: { qualifiedRef: string; citeKey?: string }[] }>)))
    .flatMap(({ rows }) => rows)
    .find(({ citeKey }) => citeKey === "okonkwo2019");
  expect(cited, "the paper cites a source of the library").toBeDefined();
  await app.call("library.source.edit", { qualifiedRef: cited?.qualifiedRef, fields: { title: "A title that was corrected" } });
  // Nobody typed: the build starts by itself, once, and the bibliography beside the text has the correction.
  await expect.poll(() => builds.count, { timeout: 15_000 }).toBe(1);
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
  expect(readFileSync(join(app.fixture.projectDir, "refs.bib"), "utf8")).toContain("A title that was corrected");
  await page.waitForTimeout(5000);
  expect(builds.count).toBe(1);
});

test("a failed build keeps the last PDF, is not repeated by itself, and each problem goes to its place", async ({ page, app }) => {
  await openState(page, app, "failed");
  const builds = countBuilds(page);
  await expect(pane(page).getByRole("status").first()).toHaveText("The last build failed. This PDF does not show your latest changes.");
  await expect(pane(page).locator("canvas[data-drawn]").first()).toBeVisible();
  await expect(panel(page).getByRole("tab", { name: "Build" })).toHaveAttribute("aria-selected", "true");
  await expect(panel(page).locator(".fx-row")).toHaveText([/main\.tex:24Unknown command \\meanlife/, /sections\/methods\.tex:17File coupon-setup\.pdf not found/, /sections\/results\.tex:8A \$ is missing/]);
  await row(page, /Unknown command/).click();
  await expect(statusBar(page).getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 24,/);
  // The other one is in another file: it opens there, and the panel stays.
  await row(page, /A \$ is missing/).click();
  await expect(fileTab(page, "results.tex")).toHaveAttribute("aria-selected", "true");
  await fileTab(page, "main.tex").click();
  await page.waitForTimeout(3500);
  expect(builds.count).toBe(0);
  await fakeLatexmk(app, "built");
  if ((await panel(page).count()) === 0) await inMenu(page, "Problems and log");
  await panel(page).getByRole("button", { name: "Build again" }).click();
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
  await expect(panel(page).getByText("No problems found.")).toBeVisible();
});

test("the panel is worked by the keyboard: the arrows go along its tabs, and Escape closes it and returns to the header", async ({ page, app }) => {
  await openState(page, app, "failed");
  const tabs = panel(page).getByRole("tablist", { name: "Problems" });
  await tabs.getByRole("tab", { name: "Build" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "Writing" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(panel(page).getByText("The end of the log.")).toBeVisible();
  await expect(panel(page).locator("pre")).toContainText("Latexmk: Errors, so I did not complete making targets");
  await panel(page).getByRole("button", { name: "Open the whole log" }).click();
  await expect(panel(page).getByText("The whole log.")).toBeVisible();
  await expect(panel(page).locator("pre")).toContainText("This is pdfTeX");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(buildState(page)).toBeFocused();
});

test("a log longer than what is kept says that its start is missing", async ({ page, app }) => {
  await openState(page, app, "built");
  await fakeLatexmk(app, "long");
  await page.keyboard.press("Control+Alt+b");
  await expect(buildState(page)).toHaveText("Build failed, 3 problems", { timeout: 20_000 });
  await inMenu(page, "Problems and log");
  await panel(page).getByRole("tab", { name: "Log" }).click();
  await panel(page).getByRole("button", { name: "Open the whole log" }).click();
  await expect(panel(page).getByText("The last 256 KiB of the log. What came before was not kept.")).toBeVisible();
});

test("a build the server stopped says for how long it ran, and shows the end of the log", async ({ page, app }) => {
  await openState(page, app, "timeout");
  await expect(buildState(page)).toHaveAttribute("title", "It was stopped after 300 s and made no PDF. Look at the end of the log for a step that repeats.");
  await expect(pane(page).getByRole("heading", { name: "No PDF yet" })).toBeVisible();
  await expect(pane(page)).toContainText("The build took too long and was stopped before it made a PDF.");
  await panel(page).getByRole("tab", { name: "Log" }).click();
  await expect(panel(page).locator("pre")).toContainText("Run number 3 of rule 'pdflatex'");
});

test("a file that changed outside pauses the builds until a version is chosen, and then it builds", async ({ page, app }) => {
  await openState(page, app, "conflict");
  const builds = countBuilds(page);
  await page.waitForTimeout(3500);
  expect(builds.count).toBe(0);
  await expect(pane(page).getByRole("status").first()).toHaveText("Nothing is built until you choose a version.");
  await button(page, "Keep mine").click();
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
  expect(builds.count).toBe(1);
  expect(saved(app)).not.toContain("% changed outside");
});

test("a change made outside to a file with nothing unsaved is taken and built", async ({ page, app }) => {
  await openState(page, app, "built");
  const builds = countBuilds(page);
  changeOutside(app);
  await expect.poll(() => builds.count, { timeout: 15_000 }).toBe(1);
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 15_000 });
});

test("what the build did not find is listed with its place and its reason, and the PDF says how it is marked", async ({ page, app }) => {
  await openState(page, app, "unresolved");
  await expect(pane(page).getByRole("status").first()).toHaveText("4 things were not found. Each one is marked ?? in this PDF.");
  await expect(panel(page).locator(".fx-row")).toHaveText([
    /^main\.tex:32Citation haverkamp2019 is not in the library$/,
    /^main\.tex:33Figure R-8b04d6e1 changed since it was kept$/,
    /^main\.tex:34Table R-c52e7a90: the project has no reference with this name$/,
    /^main\.tex:35Value C-009\/mean: there is no accepted claim C-009$/,
  ]);
  await row(page, /haverkamp2019/).click();
  await expect(statusBar(page).getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 32,/);
});

test("a bibliography the person wrote is left as it is, and the panel says so as a note, not as a problem", async ({ page, app }) => {
  await openState(page, app, "notes");
  await expect(buildState(page)).toHaveText("PDF up to date");
  await expect(panel(page).locator(".fx-row")).toHaveText([/^refs\.bibThis file was not made by the application/]);
  expect(readFileSync(join(app.fixture.projectDir, "refs.bib"), "utf8")).toBe("% written by hand\n");
});

test("the PDF is hidden and shown with its button, its keys and the menu of the build, which also saves it; hidden, it stays so", async ({ page, app }) => {
  await openState(page, app, "built");
  await expect(pane(page).locator(".ms-page")).toHaveText(/^1 of \d+$/);
  await inMenu(page, "Show the PDF", "menuitemcheckbox");
  await expect(pane(page)).toHaveCount(0);
  await inMenu(page, "Show the PDF", "menuitemcheckbox");
  await expect(pane(page).locator("canvas[data-drawn]").first()).toBeVisible();
  const toggle = page.getByRole("button", { name: "Show the PDF", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(pane(page)).toHaveCount(0);
  await page.reload();
  await page.evaluate(() => { location.hash = "#/manuscript"; });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(pane(page)).toHaveCount(0);
  // Hidden, it is saved too.
  await buildState(page).click();
  const [hidden] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Save the PDF as…" }).click()]);
  expect(hidden.suggestedFilename()).toBe("main.pdf");
  await page.keyboard.press("Control+Alt+v");
  await expect(pane(page).locator("canvas[data-drawn]").first()).toBeVisible();
  await buildState(page).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Save the PDF as…" }).click()]);
  expect(download.suggestedFilename()).toBe("main.pdf");
});

test("a PDF that is there from before is opened, and nothing is built only because the file was opened", async ({ page, app }) => {
  await seedManuscript(app);
  await fakeLatexmk(app, "built");
  writeFileSync(join(app.fixture.projectDir, "main.pdf"), samplePdf());
  const builds = countBuilds(page);
  await openApp(page, app, "#/files");
  await openPaper(page, { built: false });
  await expect(pane(page).locator("canvas[data-drawn]").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3500);
  expect(builds.count).toBe(0);
});

/** A program of this computer, by the PATH of the tests. */
const onMachine = (name: string): string | undefined =>
  (process.env.PATH ?? "").split(delimiter).map((dir) => join(dir, name)).find((candidate) => {
    try {
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
const missing = onMachine("pdflatex") && onMachine("bibtex") ? undefined : "pdflatex and bibtex are not installed on this machine";
/** The server's PATH is one directory: the real programs are linked into it, and there is no stand-in. */
function useRealLatex(app: LibraryApp): void {
  const bin = binOf(app);
  mkdirSync(bin, { recursive: true });
  for (const name of ["pdflatex", "bibtex"]) symlinkSync(onMachine(name) as string, join(bin, name));
}
const FILE = "manuscript/main.tex";
async function openReal(page: Page, app: LibraryApp, text?: readonly string[]) {
  useRealLatex(app);
  if (text) writeFileSync(join(app.fixture.projectDir, FILE), `${text.join("\n")}\n`);
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("documentclass");
}

test("with the LaTeX of this computer a pause builds the PDF, with its citation and its bibliography", { tag: "@real" }, async ({ page, app }) => {
  test.skip(missing !== undefined, missing);
  test.setTimeout(150_000);
  await openReal(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% ");
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 90_000 });
  await expect(buildState(page)).toHaveAttribute("title", /^Built just now with pdflatex in \d+\.\d s\. \d+ pages?\.$/);
  await expect(pane(page).locator("canvas[data-drawn]").first()).toBeVisible({ timeout: 20_000 });
  expect(readFileSync(join(app.fixture.projectDir, "manuscript/refs.bib"), "utf8")).toMatch(/@article\{adaptive,[\s\S]*journal = \{Journal of Meshes\}/);
});

test("with the LaTeX of this computer a kept figure is in the PDF, and its copy says where it came from", { tag: "@real" }, async ({ page, app }) => {
  test.skip(missing !== undefined, missing);
  test.setTimeout(150_000);
  const kept = seedKeptFigure(app);
  await openReal(page, app, ["\\documentclass{article}", "\\usepackage{graphicx}", "\\input{kq-generated/references}", "\\begin{document}", "Results.", "\\begin{figure}", `\\kqfigure[width=.4\\linewidth]{${kept.id}}`, `\\caption{\\kqcaption{${kept.id}}}`, "\\end{figure}", "\\end{document}"]);
  await page.keyboard.press("Control+Alt+b");
  await expect(buildState(page)).toHaveText("PDF up to date", { timeout: 90_000 });
  const copy = join(app.fixture.projectDir, "manuscript/kq-generated/figures", `${kept.id}.png`);
  expect(existsSync(copy)).toBe(true);
  expect(JSON.parse(readFileSync(`${copy}.kq.json`, "utf8")).source).toBe(`.kinquiria/kept-outputs/files/${kept.file}`);
});

test("with the LaTeX of this computer a reference nobody kept is a line of the panel", { tag: "@real" }, async ({ page, app }) => {
  test.skip(missing !== undefined, missing);
  test.setTimeout(150_000);
  await openReal(page, app, ["\\documentclass{article}", "\\usepackage{graphicx}", "\\input{kq-generated/references}", "\\begin{document}", "Results \\cite{adaptive}.", "\\begin{figure}", "\\kqfigure{R-00000000}", "\\end{figure}", "\\bibliographystyle{plain}", "\\bibliography{refs}", "\\end{document}"]);
  await page.keyboard.press("Control+Alt+b");
  await expect(buildState(page)).toHaveText("Built, 1 not found", { timeout: 90_000 });
  await inMenu(page, "Problems and log");
  await expect(panel(page).locator(".fx-row")).toHaveText([/^main\.tex:7Figure R-00000000: the project has no reference with this name$/]);
  await expect(pane(page).getByRole("status").first()).toHaveText("1 thing was not found. It is marked ?? in this PDF.");
});

test("the outline is of the whole manuscript: a heading of a part opens that file at its line", async ({ page, app }) => {
  await openState(page, app, "built");
  const outline = page.getByRole("list", { name: "Outline" });
  await outline.getByRole("button", { name: /Results/ }).click();
  await expect(fileTab(page, "results.tex")).toHaveAttribute("aria-selected", "true");
  await expect(statusBar(page).getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 1,/);
  // From the part, the outline still leads back to the main file.
  await outline.getByRole("button", { name: /Introduction/ }).click();
  await expect(fileTab(page, "main.tex")).toHaveAttribute("aria-selected", "true");
  await expect(statusBar(page).getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 19,/);
});
