import { layoutPath } from "@kinquiria/workbench-server";
import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { binOf } from "./manuscript-build-fake.ts";
import { buildState, openPaper, seedManuscript } from "./manuscript-parity.ts";

/**
 * Settings › Writing (settings-latex.html): the LaTeX this computer has, from the server's own report (`manuscript.toolchain`), and
 * the Tectonic the application can fetch. The server's PATH is one directory, `<temp>/bin`: this machine's real programs are linked
 * into it, or it is left empty. Nothing is fetched before the person says so.
 */

const TOOLS = ["latexmk", "pdflatex", "xelatex", "lualatex", "bibtex", "biber"] as const;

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
  await expect(page.getByRole("heading", { level: 1, name: "Writing" })).toBeVisible();
}
const latex = (page: Page) => page.getByRole("list", { name: "LaTeX", exact: true });
const row = (page: Page) => page.locator('[data-setup="tectonic"]');
const engineOf = (page: Page) => page.getByRole("combobox", { name: "Engine" });

test("with this machine's real LaTeX the page names it, where it is and what it provides", { tag: "@real" }, async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  const linked = linkReal(app);
  const year = /TeX Live (\d{4})/.exec(execFileSync(onMachine("pdflatex") as string, ["--version"], { encoding: "utf8" }))?.[1];
  await openPage(page, app, info.project.name);
  await expect(latex(page)).toContainText(year === undefined ? "LaTeX" : `LaTeX: TeX Live ${year}`);
  await expect(latex(page)).toContainText(`Your own copy, at ${binOf(app)}. The application never changes it.`);
  // The person can use Tectonic beside it, and chooses which one builds.
  await expect(row(page)).toHaveAttribute("data-state", "missing");
  const biber = latex(page).getByText("Biber is missing, so documents that use biblatex cannot be built.");
  await expect(biber).toHaveCount(linked.includes("biber") ? 0 : 1);
  for (const id of ["adv", "latex-tools"]) await page.locator(`details#${id} > summary`).click();
  const table = page.getByRole("table", { name: "What this LaTeX provides" });
  await expect(table.getByRole("row", { name: /^latexmk / }).locator(".st")).toHaveText(linked.includes("latexmk") ? "Found" : "Not found");
  await expect(table.getByRole("row", { name: /^BibTeX / }).locator(".st")).toHaveText(linked.includes("bibtex") ? "Found" : "Not found");
  await expect(table.getByRole("row", { name: /^pdfLaTeX/ }).locator(".st")).toHaveText("Found");
});

test("the engine for builds is saved in the project and the next build uses it", { tag: "@real" }, async ({ page, app }, info) => {
  test.skip(realTools !== undefined || onMachine("xelatex") === undefined, "pdflatex and xelatex are not both installed on this machine");
  test.setTimeout(120_000);
  const linked = linkReal(app, ["pdflatex", "xelatex"]);
  expect(linked).toEqual(["pdflatex", "xelatex"]);
  await openPage(page, app, info.project.name);

  const engine = engineOf(page);
  await expect(engine).toHaveValue("pdflatex");
  // An engine that is not installed cannot be chosen.
  await expect(engine.locator("option", { hasText: "LuaLaTeX" })).toBeDisabled();
  await engine.selectOption("xelatex");
  const settings = layoutPath(app.fixture.projectDir, "settings");
  await expect.poll(() => (JSON.parse(readFileSync(settings, "utf8")) as { values: Record<string, string> }).values["manuscript.engine"]).toBe("xelatex");
  await page.reload();
  await expect(engine).toHaveValue("xelatex");
  await expect(page.getByText("Changed for this project", { exact: true })).toBeVisible();

  // `manuscript.build` with no engine in the request and none in the manuscript's first lines takes the stored one.
  writeFileSync(join(app.fixture.projectDir, "manuscript", "main.tex"), "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n");
  const built = (await app.call("manuscript.build", { path: "manuscript/main.tex" })) as { status: string; tool?: string };
  expect(built).toMatchObject({ status: "built", tool: "xelatex" });
});

test("with no LaTeX the page offers Tectonic and the ones the system installs, and opening it all fetches nothing", async ({ page, app }, info) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await openPage(page, app, info.project.name);
  await expect(latex(page).getByRole("listitem")).toHaveCount(2);
  await expect(engineOf(page)).toHaveCount(0);
  await latex(page).getByRole("button", { name: "Show how…" }).click();
  const steps = page.getByRole("dialog", { name: "Install a complete LaTeX" });
  // The command of this system, and only that one.
  await expect(steps.locator("code")).toHaveText(["sudo dnf install texlive-scheme-medium latexmk biber"]);
  await steps.getByRole("button", { name: "Done" }).click();
  await expect(latex(page).getByRole("button", { name: "Show how…" })).toBeFocused();
  // The release's own size, asked before anything is fetched.
  const release = ((await app.call("manuscript.toolchain", {})) as Report).managed.release;
  await row(page).getByRole("button", { name: /^Download/ }).click();
  await expect(page.getByRole("dialog", { name: "Download Tectonic?" })).toContainText(`about ${mb(release.bytes)}`);
  expect(requests.filter((url) => !url.startsWith(app.origin))).toEqual([]);
});

test("Look again finds what was installed since; so does coming back to the window", { tag: "@real" }, async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  await openPage(page, app, info.project.name);
  await expect(row(page)).toHaveAttribute("data-state", "missing");
  symlinkSync(onMachine("pdflatex") as string, join(binOf(app), "pdflatex"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(latex(page)).toContainText("Your own copy, at");
  await expect(row(page)).toHaveAttribute("data-state", "missing");
  await expect(engineOf(page).locator("option", { hasText: "XeLaTeX (not found)" })).toBeDisabled();
  await latex(page).getByRole("button", { name: "Look again" }).click();
  await expect(latex(page)).toContainText(/Looked now: .+ is the one in use\./);
});

test("Set up LaTeX in the header of a manuscript opens this page, and a LaTeX installed since brings Build now back", { tag: "@real" }, async ({ page, app }, info) => {
  test.skip(realTools !== undefined, realTools);
  await seedManuscript(app);
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), info.project.name);
  await openApp(page, app, "#/files");
  await openPaper(page, { built: false });
  await expect(buildState(page)).toHaveText("No LaTeX");
  await buildState(page).click();
  await expect(page.getByRole("menuitem", { name: "Build now" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Set up LaTeX…" }).click();
  await expect(page).toHaveURL(/#\/settings\/latex$/);
  await expect(row(page)).toHaveAttribute("data-state", "missing");

  // LaTeX is installed, the page looks when the window has the focus again, and the manuscript can be built.
  symlinkSync(onMachine("pdflatex") as string, join(binOf(app), "pdflatex"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(latex(page)).toContainText("Your own copy, at");
  await page.goBack();
  await expect(buildState(page)).toHaveText("Not built yet");
  await buildState(page).click();
  await expect(page.getByRole("menuitem", { name: "Build now" })).toBeVisible();
});

// ---- the Tectonic the application fetches (M0), against a stand-in release on 127.0.0.1 ----

type Report = { managed: { installed: boolean; inUse: boolean; keptIn: string; cacheDir: string; version?: string; release: { bytes: number; host: string } }; route?: { tool: string } };
const toolchain = async (app: LibraryApp) => (await app.call("manuscript.toolchain", { refresh: true })) as Report;
const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const kept = (report: Report) => (existsSync(report.managed.keptIn) ? readdirSync(report.managed.keptIn) : []);
/** Presses Download…, and says yes to the question. */
const download = async (page: Page) => {
  await row(page).getByRole("button", { name: /^Download/ }).click();
  await page.getByRole("dialog", { name: "Download Tectonic?" }).getByRole("button", { name: "Download", exact: true }).click();
};

test.describe("a release that works", () => {
  test.use({ tectonic: "good" });

  test("nothing is fetched before Download; then Tectonic is used for builds, its packages can be cleared, and Remove deletes it", async ({ page, app }, info) => {
    const before = await toolchain(app);
    expect(before.route).toBeUndefined();
    await openPage(page, app, info.project.name);
    await row(page).getByRole("button", { name: /^Download/ }).click();
    const question = page.getByRole("dialog", { name: "Download Tectonic?" });
    await expect(question).toContainText("127.0.0.1");
    await expect(question).toContainText("needs no administrator rights");
    await expect(question.getByRole("button", { name: "Download", exact: true })).toBeFocused();
    await question.getByRole("button", { name: "Not now" }).click();
    expect(app.tectonic?.served()).toBe(0);
    expect(kept(before)).toEqual([]);

    await download(page);
    await expect(row(page)).toHaveAttribute("data-state", "ready");
    expect(app.tectonic?.served()).toBe(1);
    const after = await toolchain(app);
    expect(after.managed).toMatchObject({ installed: true, inUse: true });
    expect(after.route?.tool).toBe("tectonic");
    await expect(row(page)).toContainText(`Tectonic ${after.managed.version} · in the application’s folder`);
    // Tectonic has one engine, so there is nothing to choose; and nothing else is offered now.
    await expect(engineOf(page)).toHaveCount(0);
    await expect(latex(page).getByRole("listitem")).toHaveCount(1);
    expect(kept(after)).toEqual(["bin"]);

    mkdirSync(after.managed.cacheDir, { recursive: true });
    writeFileSync(join(after.managed.cacheDir, "bundle"), Buffer.alloc(2_500_000));
    await page.reload();
    for (const id of ["adv", "tectonic-cache"]) await page.locator(`details#${id} > summary`).click();
    await page.getByRole("button", { name: "Clear 3 MB" }).click();
    await expect(page.locator("#tectonic-cache").getByRole("status")).toHaveText("Cleared.");
    expect(existsSync(after.managed.cacheDir)).toBe(false);
    expect(existsSync(join(after.managed.keptIn, "bin"))).toBe(true);

    await row(page).getByRole("button", { name: "Remove Tectonic" }).click();
    await expect(row(page)).toHaveAttribute("data-state", "missing");
    expect(existsSync(after.managed.keptIn)).toBe(false);
    expect((await toolchain(app)).managed.installed).toBe(false);
  });
});

test.describe("a release that is slow", () => {
  test.use({ tectonic: "slow" });

  test("the row shows how much came; Cancel stops it and leaves nothing", async ({ page, app }, info) => {
    const before = await toolchain(app);
    await openPage(page, app, info.project.name);
    await download(page);
    await expect(row(page).getByRole("progressbar", { name: "Download of Tectonic" })).toHaveAttribute("aria-valuenow", "38");
    expect((await toolchain(app)).route).toBeUndefined();
    await row(page).getByRole("button", { name: "Cancel the download of Tectonic" }).click();
    await expect(row(page)).toHaveAttribute("data-state", "missing");
    await expect.poll(() => kept(before)).toEqual([]);
    expect((await toolchain(app)).managed.installed).toBe(false);
  });
});

for (const [tectonic, what, state, title] of [
  ["wrong-hash", "whose file is not the expected one", "mismatch", "Not installed"],
  ["drop", "that drops the connection", "failed", "Not downloaded"],
  ["offline", "nobody answers for", "offline", "No network"],
] as const)
  test.describe(`a release ${what}`, () => {
    test.use({ tectonic });

    test("the row says so, nothing stays, and Try again asks again", async ({ page, app }, info) => {
      const before = await toolchain(app);
      await openPage(page, app, info.project.name);
      await download(page);
      await expect(row(page).getByRole("alert")).toHaveText(title);
      await expect(row(page)).toHaveAttribute("data-state", state);
      expect(kept(before)).toEqual([]);
      await row(page).getByRole("button", { name: "Try again" }).click();
      await expect(row(page).getByRole("alert")).toHaveText(title);
      if (tectonic !== "offline") await expect.poll(() => app.tectonic?.served()).toBe(2);
      expect((await toolchain(app)).managed.installed).toBe(false);
    });
  });

test.describe("the release cannot be named by a request", () => {
  test("download takes the person's consent and nothing else: a URL, a hash or a size in the request is refused", async ({ app }) => {
    for (const extra of [{ url: "http://example.com/x" }, { sha256: "0".repeat(64) }, { bytes: 3 }]) {
      const answer = await app.server.handle({ id: "x", method: "manuscript.tectonic.download", params: { consent: true, ...extra } });
      expect(answer.ok).toBe(false);
    }
    const answer = await app.server.handle({ id: "y", method: "manuscript.tectonic.download", params: {} });
    expect(answer.ok).toBe(false);
  });
});
