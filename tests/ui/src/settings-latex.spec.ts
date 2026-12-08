import { execFileSync } from "node:child_process";
import { accessSync, constants, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { binOf } from "./manuscript-build-fake.ts";
import { openManuscriptParity, seedManuscriptParity } from "./manuscript-parity.ts";

/**
 * M0 of Phase M: the Settings page "Editor and LaTeX" (settings-latex.html) tells what LaTeX this computer has, from the server's
 * own report (`manuscript.toolchain`). The server's PATH is one directory, `<temp>/bin`: this machine's real programs are linked
 * into it, or it is left empty. Nothing is fetched: the buttons that would fetch are drawn, unavailable, with their reason.
 */

const TOOLS = ["latexmk", "pdflatex", "xelatex", "lualatex", "bibtex", "biber"] as const;
const LABEL: Record<(typeof TOOLS)[number], string> = {
  latexmk: "latexmk",
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  lualatex: "LuaLaTeX",
  bibtex: "BibTeX",
  biber: "Biber",
};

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
const realTools = onMachine("pdflatex") ? undefined : "no LaTeX is installed on this machine";

/** Links this machine's real tools into the server's PATH; returns the names linked. */
function linkReal(app: LibraryApp, names: readonly string[] = TOOLS): string[] {
  const bin = binOf(app);
  mkdirSync(bin, { recursive: true });
  const linked: string[] = [];
  for (const name of names) {
    const path = onMachine(name);
    if (path === undefined) continue;
    symlinkSync(path, join(bin, name));
    linked.push(name);
  }
  return linked;
}

async function openPage(page: Page, app: LibraryApp, theme: string): Promise<void> {
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
  await openApp(page, app, "#/settings/latex");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
  await expect(page.getByRole("heading", { level: 1, name: "Editor and LaTeX" })).toBeVisible();
}
const section = (page: Page) => page.getByRole("region", { name: "LaTeX environment" });
const table = (page: Page) => page.getByRole("table", { name: "What it provides" });
const state = (page: Page) => page.locator("#lx-look");

test("with this machine's real tools on the PATH the page names the distribution and its year, and the table is what is installed", async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  const linked = linkReal(app);
  const year = /TeX Live (\d{4})/.exec(execFileSync(onMachine("pdflatex") as string, ["--version"], { encoding: "utf8" }))?.[1];
  await openPage(page, app, info.project.name);

  await expect(section(page).getByRole("heading", { level: 3, name: year === undefined ? "LaTeX found" : `TeX Live ${year} found` })).toBeVisible();
  await expect(section(page).getByText("In use for builds")).toBeVisible();
  const facts = section(page).locator(".facts");
  await expect(facts.locator("div").nth(0)).toContainText(year === undefined ? "LaTeX" : `TeX Live ${year}`);
  // Found at is the folder the build's tool was found in: the server's one PATH directory.
  await expect(facts.locator("div").nth(1).locator(".mono")).toHaveText(binOf(app));
  await expect(facts.locator("div").nth(2)).toContainText("Your system");
  await expect(facts.locator("div").nth(3)).toContainText("Yes");

  await expect(table(page).getByRole("columnheader")).toHaveText(["Tool", "What it does", "State"]);
  for (const name of TOOLS) {
    const row = table(page).getByRole("row", { name: new RegExp(`^${LABEL[name]} `) });
    await expect(row.locator(".st")).toHaveText(linked.includes(name) ? "Found" : "Not found");
  }
  // The sentence under the table says what is missing on this machine, and nothing else.
  if (!linked.includes("latexmk")) await expect(page.getByText(/^latexmk was not found, so a build runs the engine/)).toBeVisible();
  if (!linked.includes("biber")) await expect(page.getByText(/Biber was not found: a document that uses biblatex with Biber cannot be built until Biber is installed\./)).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Who looks after this environment" })).toContainText("This environment belongs to your system.");
  // Nothing is claimed that the server does not have: the options to set up are for the state with none.
  await expect(page.getByRole("list", { name: "LaTeX environments you can set up" })).toHaveCount(0);
});

test("the engine for builds is saved in the project and the next build uses it", async ({ page, app }, info) => {
  test.skip(realTools !== undefined || onMachine("xelatex") === undefined, "pdflatex and xelatex are not both installed on this machine");
  test.setTimeout(120_000);
  const linked = linkReal(app, ["pdflatex", "xelatex"]);
  expect(linked).toEqual(["pdflatex", "xelatex"]);
  await openPage(page, app, info.project.name);

  const engine = page.getByRole("combobox", { name: "Engine for builds" });
  await expect(engine).toHaveValue("pdflatex");
  // An engine that is not installed cannot be chosen.
  await expect(engine.locator("option", { hasText: "LuaLaTeX" })).toBeDisabled();
  await engine.selectOption("xelatex");
  const settings = join(app.fixture.projectDir, ".workbench", "settings.json");
  await expect.poll(() => (JSON.parse(readFileSync(settings, "utf8")) as { values: Record<string, string> }).values["manuscript.engine"]).toBe("xelatex");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Engine for builds" })).toHaveValue("xelatex");
  // The project's own setting, not the user's: no overridden mark and no scope bar here, as the draft page has none.
  await expect(page.getByRole("group", { name: "Scope of these settings" })).toHaveCount(0);

  // `manuscript.build` with no engine in the request and none in the manuscript's first lines takes the stored one.
  writeFileSync(join(app.fixture.projectDir, "manuscript", "main.tex"), "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n");
  const built = (await app.call("manuscript.build", { path: "manuscript/main.tex" })) as { status: string; tool?: string };
  expect(built).toMatchObject({ status: "built", tool: "xelatex" });
});

test("with an empty PATH the page offers the four ways to set LaTeX up; the two the application would fetch are unavailable, and nothing is fetched", async ({ page, app }, info) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await openPage(page, app, info.project.name);

  await expect(section(page).getByRole("heading", { level: 3, name: "No LaTeX environment found" })).toBeVisible();
  await expect(section(page).getByText("A PDF cannot be built yet")).toBeVisible();
  await expect(section(page).getByText("Choose one to set up. Tectonic is the default: it is small, and it fetches the packages a document needs when it builds, so the first builds need the network.")).toBeVisible();
  const choices = page.getByRole("list", { name: "LaTeX environments you can set up" });
  await expect(choices.getByRole("listitem")).toHaveCount(4);
  await expect(choices.getByRole("listitem").nth(0)).toContainText("Tectonic");
  await expect(choices.getByRole("listitem").nth(0)).toContainText("Default");
  await expect(choices.getByRole("listitem").nth(1)).toContainText("TinyTeX");
  await expect(choices.getByRole("listitem").nth(2)).toContainText("TeX Live, the full distribution");
  await expect(choices.getByRole("listitem").nth(3)).toContainText("MiKTeX");
  // The sizes in the draft are sample data: the application does not know them, so it prints none.
  await expect(choices).not.toContainText(/\d\s?(MB|GB)/);

  for (const name of ["Set up Tectonic…", "Set up TinyTeX…"]) {
    const button = choices.getByRole("button", { name });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAttribute("title", /^Not yet available: .*cannot download or install/);
    await button.click({ force: true });
  }
  // The grammar section is drawn, with its action unavailable too.
  const grammar = page.getByRole("region", { name: "Grammar and spelling" });
  await expect(grammar.getByRole("heading", { level: 3, name: "LTeX+ is not installed" })).toBeVisible();
  const ltex = grammar.getByRole("button", { name: "Set up LTeX+…" });
  await expect(ltex).toHaveAttribute("aria-disabled", "true");
  await expect(ltex).toHaveAttribute("title", /^Not yet available: /);
  await ltex.click({ force: true });
  // Nothing was asked of the network, and nothing of a download.
  expect(requests.filter((url) => !url.startsWith(app.origin))).toEqual([]);
  expect(requests.filter((url) => /download|github/i.test(url))).toEqual([]);
});

test("Show the steps shows the system installer's steps for TeX Live and MiKTeX, and Back returns to the choices", async ({ page, app }, info) => {
  await openPage(page, app, info.project.name);
  const choices = page.getByRole("list", { name: "LaTeX environments you can set up" });
  await choices.getByRole("listitem").nth(3).getByRole("button", { name: "Show the steps…" }).click();

  const heading = section(page).getByRole("heading", { level: 3, name: "Install TeX Live or MiKTeX with your system" });
  await expect(heading).toBeFocused();
  await expect(section(page).getByText("These steps need administrator rights. The application does not run them and does not ask for your password.")).toBeVisible();
  await expect(section(page).locator(".lx-cmd")).toHaveText(["sudo dnf install texlive-scheme-full", "sudo apt install texlive-full"]);
  await expect(section(page).getByRole("link", { name: "miktex.org/download" })).toHaveAttribute("href", "https://miktex.org/download");
  await expect(section(page).getByText("Come back to this window. The application looks again when the window gets the focus, or you can press Look again.")).toBeVisible();
  await expect(section(page).getByText("If it finds LaTeX, it says which one it found and uses it.")).toBeVisible();
  // The head's Look again is for the other states: in the steps the card has its own.
  await expect(section(page).getByRole("button", { name: "Look again" })).toHaveCount(1);

  await section(page).getByRole("button", { name: "Back to the choices" }).click();
  await expect(section(page).getByRole("heading", { level: 3, name: "No LaTeX environment found" })).toBeFocused();
  await expect(choices).toBeVisible();

  // Look again from the steps, with nothing installed, returns to the choices.
  await choices.getByRole("listitem").nth(2).getByRole("button", { name: "Show the steps…" }).click();
  await section(page).getByRole("button", { name: "Look again" }).click();
  await expect(section(page).getByRole("heading", { level: 3, name: "No LaTeX environment found" })).toBeVisible();
});

test("Look again finds a tool that was installed since, and says so; so does the window getting the focus", async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  await openPage(page, app, info.project.name);
  await expect(section(page).getByRole("heading", { level: 3, name: "No LaTeX environment found" })).toBeVisible();
  // Still nothing: the line says so.
  await section(page).getByRole("button", { name: "Look again" }).click();
  await expect(state(page)).toHaveText("Looked again: no LaTeX environment found.");

  const bin = binOf(app);
  symlinkSync(onMachine("pdflatex") as string, join(bin, "pdflatex"));
  await section(page).getByRole("button", { name: "Look again" }).click();
  await expect(section(page).getByRole("heading", { level: 3, name: /found$/ })).toBeVisible();
  await expect(state(page)).toHaveText(new RegExp(`^Looked again: .+ at ${bin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is now the environment in use\\.$`));
  await expect(table(page).getByRole("row", { name: /^pdfLaTeX / }).locator(".st")).toHaveText("Found");
  await expect(table(page).getByRole("row", { name: /^XeLaTeX / }).locator(".st")).toHaveText("Not found");
  // Looking again at the same computer says it is still the environment in use.
  await section(page).getByRole("button", { name: "Look again" }).click();
  await expect(state(page)).toHaveText(/ is still the environment in use\.$/);
});

test("the window getting the focus looks again while there is nothing to use", async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  await openPage(page, app, info.project.name);
  await expect(section(page).getByRole("heading", { level: 3, name: "No LaTeX environment found" })).toBeVisible();
  symlinkSync(onMachine("pdflatex") as string, join(binOf(app), "pdflatex"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(section(page).getByRole("heading", { level: 3, name: /found$/ })).toBeVisible();
});

test("the Build panel's Set up LaTeX link opens this page, and the page's Look again brings the Build button back", async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  await seedManuscriptParity(app);
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), info.project.name);
  await openApp(page, app, "#/files");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), info.project.name);
  await openManuscriptParity(page, "build");
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock.getByRole("alert").getByText("No LaTeX environment is set up")).toBeVisible();
  await expect(dock.getByRole("button", { name: "Build PDF" })).toHaveCount(0);
  await dock.getByRole("link", { name: "Set up LaTeX" }).click();
  await expect(page).toHaveURL(/#\/settings\/latex$/);
  await expect(page.getByRole("heading", { level: 3, name: "No LaTeX environment found" })).toBeVisible();

  // LaTeX is installed, the page looks again, and the Build panel is back with its button.
  symlinkSync(onMachine("pdflatex") as string, join(binOf(app), "pdflatex"));
  await page.getByRole("button", { name: "Look again" }).click();
  await expect(page.getByRole("heading", { level: 3, name: /found$/ })).toBeVisible();
  await page.goBack();
  await page.getByRole("complementary", { name: "Dock" }).getByRole("tab", { name: "Build" }).click();
  await expect(page.getByRole("complementary", { name: "Dock" }).getByRole("button", { name: "Build PDF" })).toBeVisible();
});

test("the side panel's Editor and LaTeX row is a link to this page, current while it is open", async ({ page, app }, info) => {
  await openPage(page, app, info.project.name);
  const row = page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Editor and LaTeX" });
  await expect(row).toHaveAttribute("aria-current", "page");
  await expect(row).not.toHaveAttribute("aria-disabled", "true");
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Appearance" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Appearance" })).toBeVisible();
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Editor and LaTeX" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Editor and LaTeX" })).toBeVisible();
});
