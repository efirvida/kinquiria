import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { createFixtureProject } from "@kinquiria/workbench-server";
import {
  _electron as electron,
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { checkCss } from "./checks.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { root } from "./fixtures.ts";
import { APP_ROUTE, type LibraryApp, openApp, test, type Watch, watch } from "./library-app.ts";
import { opened } from "./startup-electron.ts";

const FILE = "manuscript/main.tex";

/** The editor's textbox (Monaco's input); its text is read from the lines it draws, see `shown`. */
const source = (page: Page) => page.getByRole("textbox", { name: "main.tex source" });
/** What the editor draws: its lines (Monaco only draws the lines in view, and the fixture files are short). */
const shown = (page: Page) => page.locator(".monaco-editor .view-lines");
const outline = (page: Page) => page.getByRole("list", { name: "Outline" });
const review = (page: Page) => page.getByRole("complementary", { name: "Dock" });
/** The dot that says a file has unsaved changes: the mockup draws it on the tab only (files-text.html), not in the pane's head or the tree. */
const unsaved = (page: Page) => page.getByRole("tablist", { name: "Open files" }).locator(".mod-dot");
const disk = (app: LibraryApp) => readFileSync(join(app.fixture.projectDir, FILE), "utf8");
const writeDisk = (app: LibraryApp, text: string) =>
  writeFileSync(join(app.fixture.projectDir, FILE), text);
/** The editor's text, line by line as Monaco draws it (it draws spaces as no-break spaces, and positions each line by its top). */
const lines = async (page: Page) =>
  (
    await page.locator(".monaco-editor .view-lines .view-line").evaluateAll((nodes) =>
      nodes
        .map((node) => ({ top: Number.parseFloat((node as HTMLElement).style.top), text: node.textContent ?? "" }))
        .sort((a, b) => a.top - b.top)
        .map((line) => line.text),
    )
  ).map((line) => line.replace(/\u00a0/g, " "));

/** `#/manuscript` hands the main manuscript to Files, which opens it in the manuscript viewer. */
async function openManuscript(page: Page, app: LibraryApp, latex = true) {
  // With no LaTeX on the server's PATH the Build panel, the PDF pane and the status bar say so (files-manuscript-build.html #unavailable):
  // every screen but that one is drawn with a LaTeX tool at hand, a stand-in latexmk.
  if (latex) await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(shown(page)).toContainText("Fatigue life of bonded joints");
}

/** Focus the editor, go to the end of the text, and type. */
async function typeAtEnd(page: Page, text: string) {
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
}

/** The checks every Manuscript screen must pass, in both themes. */
async function checkScreen(page: Page, seen: Watch, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await test.step(`${name}: committed accessible tree`, async () => {
    await expect.soft(page.locator("body")).toMatchAriaSnapshot({ name: `${name}.aria.yml` });
  });
  await test.step(`${name}: zero serious or critical axe violations`, async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const significant = violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
    await info.attach(`axe-${name}`, {
      body: JSON.stringify(significant, null, 2),
      contentType: "application/json",
    });
    expect
      .soft(
        significant.map((v) => ({
          rule: v.id,
          impact: v.impact,
          elements: v.nodes.map((n) => n.target),
        })),
      )
      .toEqual([]);
  });
  await test.step(`${name}: every local link and asset resolves`, async () => {
    const refs = await page.evaluate(() => {
      const urls = [
        ...document.querySelectorAll<HTMLAnchorElement>("a[href]"),
        ...document.querySelectorAll<HTMLLinkElement>("link[href]"),
      ].map((e) => e.getAttribute("href") ?? "");
      const sources = [...document.querySelectorAll<HTMLElement>("script[src], img[src]")]
        .map((e) => e.getAttribute("src") ?? "")
        .filter((src) => !src.startsWith("data:"));
      return [...urls, ...sources];
    });
    expect.soft(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      if (ref.startsWith("#")) {
        expect.soft(ref, "a hash link goes to a known route").toMatch(APP_ROUTE);
        continue;
      }
      const response = await page.context().request.get(new URL(ref, page.url()).href);
      expect.soft(response.status(), ref).toBe(200);
    }
  });
  await test.step(`${name}: no visible text names the working title or an internal agent`, async () => {
    const text = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
    expect.soft(text).not.toMatch(/gentle|\bpi\b|subagent|posture/i);
  });
  expect.soft(seen.forbidden, "requests outside the static server").toEqual([]);
  expect.soft(seen.failed, "failed requests").toEqual([]);
  expect.soft(seen.errors, "console and uncaught errors").toEqual([]);
}

test("the editor with its outline and the proposals panel passes every check", async ({
  page,
  app,
}, info) => {
  const seen = await watch(page, app.origin);
  await openManuscript(page, app);
  await expect(outline(page).getByRole("button")).toHaveCount(3);
  await expect(review(page).getByRole("article")).toHaveCount(2);
  await checkScreen(page, seen, info, "manuscript-editor");
});

test("a conflict shows the warning card and keeps the person's text, and passes every check", async ({
  page,
  app,
}, info) => {
  const seen = await watch(page, app.origin);
  await openManuscript(page, app);
  await typeAtEnd(page, " mine");
  writeDisk(app, `${disk(app)}% theirs\n`);
  await page.keyboard.press("Control+s");
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Use the other version" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Keep mine" })).toBeVisible();
  expect((await lines(page)).join("\n")).toContain(" mine");
  await checkScreen(page, seen, info, "manuscript-conflict");
});

test("the renderer CSS, with the Manuscript styles, holds the static colours and tokens rules", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string));
  defined.add("--total-scale-factor"); // set by pdf.js on the page container at run time, read by the reader chrome
  // The built PDF is drawn by the Reader's components, so reader.css loads with the viewer; its colour swatches read these, which
  // the Reader's HighlightColours sets on each swatch at run time (the manuscript draws none).
  defined.add("--sw");
  defined.add("--sw-rule");
  let built = "";
  for (const href of hrefs) {
    const css = await (await page.context().request.get(href)).text();
    // Monaco's own stylesheet (a lazy chunk of the editor, loaded with the first text file) is the vendor's, with its own
    // colours; the editor is coloured from the design tokens by ui/TextEditor.tsx, which is checked below.
    if (!/\/monaco-[^/]*\.css$/.test(href)) expect(checkCss(css, defined), `built ${href}`).toEqual([]);
    built += css;
  }
  expect(built, "the Manuscript rules are part of the built CSS").toContain(".conflict-title");
  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
  for (const file of sources) {
    expect(checkCss(await readFile(file, "utf8"), defined), file).toEqual([]);
  }
  // The editor's own theme (Monaco's, in ui/TextEditor.tsx) is built from the chosen scheme (appearance/schemes.ts, ADR-0065), never from literal colours.
  const theme = readFileSync(
    `${root}packages/workbench-app/src/renderer/ui/TextEditor.tsx`,
    "utf8",
  );
  expect(theme).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
  expect(theme).toContain("monacoTheme(activeScheme())");
});

test("the editor shows the file exactly as it is on disk, highlighted with the syntax tokens", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  // The source wraps (files-manuscript.html): a long line is drawn as several rows, broken wherever Monaco chooses. Every line
  // of the file must be exactly the rows that make it up, in order, and no row may be left over: the text is the file's.
  const rows = await lines(page);
  const text = disk(app).split("\n");
  let at = 0;
  for (const [number, line] of text.entries()) {
    let joined = "";
    while (joined.length < line.length && at < rows.length) joined += rows[at++];
    expect(joined, `line ${number + 1} of the file`).toBe(line);
    // An empty line is one empty row (the last, after the final newline, may be drawn or not).
    if (line === "" && rows[at] === "") at++;
  }
  expect(at, "rows left over").toBe(rows.length);
  const colour = (text: RegExp) =>
    page
      .locator(".monaco-editor .view-line span span")
      .filter({ hasText: text })
      .first()
      .evaluate((element) => getComputedStyle(element).color);
  // A token is a `color-mix()` of other tokens: the page resolves it, and a pixel of it gives the rgb the editor draws.
  const token = (name: string) =>
    page.evaluate((property) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${property})`;
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("no canvas");
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    }, name);
  // The text is drawn before its tokens are.
  await expect.poll(() => colour(/^\\[a-zA-Z]+$/)).toBe(await token("--syn-cmd"));
  // A brace pair is drawn in the scheme's pair colours (ADR-0065 decision 4): the light scheme has one (the brace token), and
  // the dark theme's default, the pure black one, starts its six with gold (#ffd700).
  expect(await colour(/^[{}]$/)).toBe(test.info().project.name === "dark" ? "rgb(255, 215, 0)" : await token("--syn-brace"));
  await expect(page.locator(".monaco-editor .line-numbers").first()).toBeVisible();
  await expect(shown(page)).toHaveCSS("font-family", /Plex Mono|monospace/);
});

test("typing and saving writes the file with Ctrl+S, and the unsaved dot follows", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  const before = disk(app);
  await expect(unsaved(page)).toHaveCount(0);
  await typeAtEnd(page, "% one");
  // On the tab, where files-text.html draws it (the pane's head and the tree have none).
  await expect(unsaved(page)).toHaveCount(1);
  await page.keyboard.press("Control+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app)).toBe(`${before}% one`);

  await typeAtEnd(page, " two");
  await expect(unsaved(page).first()).toBeVisible();
  await page.keyboard.press("Control+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app)).toBe(`${before}% one two`);
});

test("a file with Windows line breaks goes back to disk with them", async ({ page, app }) => {
  const crlf = disk(app).replace(/\n/g, "\r\n");
  writeDisk(app, crlf);
  await openManuscript(page, app);
  await typeAtEnd(page, "\nNew line");
  await page.keyboard.press("Control+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app)).toBe(`${crlf}\r\nNew line`);
});

test("an outside write and then a save asks what to do; Keep mine overwrites", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  await typeAtEnd(page, "% mine");
  const theirs = `${disk(app)}% theirs\n`;
  writeDisk(app, theirs);
  await page.keyboard.press("Control+s");
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
  await expect(card).toBeVisible();
  expect(disk(app), "nothing is overwritten before the person chooses").toBe(theirs);

  await card.getByRole("button", { name: "Keep mine" }).click();
  await expect(card).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app)).toContain("% mine");
  expect(disk(app)).not.toContain("% theirs");
});

test("an outside write and then a save asks what to do; Reload theirs replaces the text", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  await typeAtEnd(page, "% mine");
  const theirs = `${disk(app)}% theirs\n`;
  writeDisk(app, theirs);
  await page.keyboard.press("Control+s");
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
  await card.getByRole("button", { name: "Use the other version" }).click();
  await expect(card).toHaveCount(0);
  await expect(shown(page)).toContainText("% theirs");
  await expect(shown(page)).not.toContainText("% mine");
  expect(disk(app)).toBe(theirs);
  await expect(unsaved(page)).toHaveCount(0);
});

test("an outside write while nothing is unsaved reloads the editor on its own", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  writeDisk(app, `${disk(app)}% from outside\n`);
  await expect(shown(page)).toContainText("% from outside", { timeout: 10_000 });
  await expect(page.getByRole("alert").filter({ hasText: "changed outside" })).toHaveCount(0);
});

const freshCard = (page: Page): Locator => review(page).getByRole("article").filter({ hasText: "Bonded joints" });
const staleCard = (page: Page): Locator => review(page).getByRole("article").filter({ hasText: "rose markedly" });
const FAILS = "Bonded joints fail by cumulative damage";

test("one press accepts a suggestion and the text has it; Undo takes it back, and it waits again", async ({ page, app }) => {
  await openManuscript(page, app);
  const before = disk(app);
  expect(before, "a suggestion is not in the file until it is accepted").not.toContain(FAILS);
  await freshCard(page).click();
  await freshCard(page).getByRole("button", { name: "Accept" }).click();
  const done = review(page).getByRole("status").filter({ hasText: "Accepted. It is in the text now." });
  await expect(done).toBeVisible();
  await expect(freshCard(page)).toHaveCount(0);
  await expect(shown(page)).toContainText(FAILS);
  expect(disk(app)).toContain(FAILS);

  await done.getByRole("button", { name: "Undo" }).click();
  await expect(done).toHaveCount(0);
  await expect(freshCard(page)).toBeVisible();
  await expect(shown(page)).not.toContainText(FAILS);
  expect(disk(app)).toBe(before);
});

test("what was typed and not saved is kept when a suggestion is decided", async ({ page, app }) => {
  await openManuscript(page, app);
  await typeAtEnd(page, "% mine");
  await staleCard(page).click();
  await staleCard(page).getByRole("button", { name: "Reject" }).click();
  await expect(review(page).getByText("Rejected. The text did not change.")).toBeVisible();
  await expect(shown(page)).toContainText("% mine");
  expect(disk(app)).toContain("% mine");
});

test("the keyboard moves along the suggestions, and the right-click menu of one goes to its place", async ({ page, app }) => {
  await openManuscript(page, app);
  const cards = review(page).getByRole("article");
  await cards.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cards.nth(1)).toHaveAttribute("aria-current", "true");
  await freshCard(page).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Review" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Accept", "Reject", "Go to its place", "Copy the text"]);
  await menu.getByRole("menuitem", { name: "Go to its place" }).click();
  await expect(source(page)).toBeFocused();
});

test("a suggestion for an older text says so and can only be rejected", async ({ page, app }) => {
  await openManuscript(page, app);
  const card = staleCard(page);
  await card.click();
  await expect(card.getByText("Out of date:")).toBeVisible();
  await expect(card.getByRole("button", { name: "Accept" })).toHaveCount(0);
  const before = disk(app);
  await card.getByRole("button", { name: "Reject" }).click();
  await expect(card).toHaveCount(0);
  await expect(review(page).getByText("Rejected. The text did not change.")).toBeVisible();
  expect(disk(app), "rejecting changes no file").toBe(before);
});

test("with no LaTeX the header and the pane say so, and Set up LaTeX opens the Settings page", async ({ page, app }) => {
  await openManuscript(page, app, false);
  const pane = page.getByRole("region", { name: "PDF preview" });
  await expect(page.locator(".fx-head .fx-state")).toHaveText("No LaTeX");
  await expect(pane.getByText("A PDF needs LaTeX, and none is set up on this computer.")).toBeVisible();
  await pane.getByRole("link", { name: "Set up LaTeX…" }).or(pane.getByRole("button", { name: "Set up LaTeX…" })).click();
  await expect(page.getByRole("heading", { level: 1, name: "Writing" })).toBeVisible();
});

test("an open manuscript rests: with suggestions and Details on screen nothing is drawn again and again", async ({ page, app }) => {
  await openManuscript(page, app);
  const client = await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  const busy = async () =>
    (await client.send("Performance.getMetrics")).metrics.find((metric) => metric.name === "ScriptDuration")?.value ?? 0;
  const inOneSecond = async () => {
    const before = await busy();
    await page.waitForTimeout(1000);
    return (await busy()) - before;
  };
  await expect.poll(inOneSecond, { timeout: 10_000 }).toBeLessThan(0.1);
  await page.locator(".ms-key").first().click();
  await expect(review(page).getByRole("button", { name: "Show in Library" })).toBeVisible();
  await expect.poll(inOneSecond, { timeout: 10_000 }).toBeLessThan(0.1);
});

test("the outline moves the editor by keyboard: arrows move along it, Enter goes to the section", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  const entries = outline(page).getByRole("button");
  await expect(entries).toHaveText([/Introduction/, /Methods/, /Results/]);
  await entries.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(entries.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(entries.nth(2)).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(source(page)).toBeFocused();
  // The caret is at the start of the line of `\section{Methods}`; the status bar says where it is.
  const row = disk(app).split("\n").indexOf("\\section{Methods}") + 1;
  expect(row).toBeGreaterThan(0);
  await expect(page.getByRole("contentinfo", { name: "Status bar" }).getByText(`Ln ${row}, Col 1 · LaTeX`, { exact: true })).toBeVisible();
});

test("several files are open as tabs, each keeps its own text, and a bibliography opens as text", async ({
  page,
  app,
}) => {
  mkdirSync(join(app.fixture.projectDir, "manuscript", "sections"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "manuscript", "sections", "results.tex"), "\\section{Results}\n");
  writeFileSync(join(app.fixture.projectDir, "manuscript", "refs.bib"), "@article{a, title={A}}\n");
  await openManuscript(page, app);
  const tabs = page.getByRole("tablist", { name: "Open files" });
  const tree = page.getByRole("tree", { name: "Project files" });
  await expect(tabs.getByRole("tab")).toHaveText([/main\.tex/]);

  // The tree is open where the manuscript is.
  await expect(tree.getByRole("treeitem", { name: "main.tex" })).toBeVisible();
  await tree.getByRole("treeitem", { name: /^sections( |$)/ }).click();
  await tree.getByRole("treeitem", { name: "results.tex" }).click();
  await expect(tabs.getByRole("tab")).toHaveText([/main\.tex/, /results\.tex/]);
  const results = page.getByRole("textbox", { name: "results.tex source" });
  await results.waitFor({ state: "attached" });
  await expect(shown(page)).toContainText("\\section{Results}");
  await results.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% draft");
  await expect(tabs.getByRole("tab", { name: /results\.tex/ }).locator(".mod-dot")).toBeVisible();

  // The bibliography opens too, as text.
  await tree.getByRole("treeitem", { name: "refs.bib" }).click();
  const bib = page.getByRole("textbox", { name: "refs.bib", exact: true });
  await bib.waitFor({ state: "attached" });
  await expect(shown(page)).toContainText("@article{a");

  // Back to the first file and to the second: the unsaved text is still there, and nothing was written.
  await tabs.getByRole("tab", { name: /main\.tex/ }).click();
  await expect(shown(page)).toContainText("Fatigue life of bonded joints");
  await tabs.getByRole("tab", { name: /results\.tex/ }).click();
  await expect(shown(page)).toContainText("% draft");
  expect(readFileSync(join(app.fixture.projectDir, "manuscript", "sections", "results.tex"), "utf8")).toBe("\\section{Results}\n");
});

test("the status bar follows the cursor and says what has no data behind it", async ({ page, app }) => {
  await openManuscript(page, app);
  const bar = page.getByRole("contentinfo", { name: "Status bar" });
  await expect(bar.getByText("Ln 1, Col 1 · LaTeX", { exact: true })).toBeVisible();
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await expect(bar.getByText(/^Ln \d+, Col \d+ · LaTeX$/)).not.toHaveText("Ln 1, Col 1 · LaTeX");
  // No LTeX+ is installed in this project's computer: the item says so and leads to where it is set up (the states with it: manuscript-grammar.spec.ts).
  await expect(bar.getByRole("link", { name: "No spelling check" })).toHaveAttribute("href", "#/settings/latex");
});

test("the activity bar has no Manuscripts entry, and #/manuscript opens the main manuscript in Files", async ({
  page,
  app,
}) => {
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page).toHaveURL(/#\/files$/);
  await expect(page.getByRole("link", { name: "Manuscripts" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Files" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("tablist", { name: "Open files" }).getByRole("tab")).toHaveText([/main\.tex/]);
});

test("in the real app a conflict reaches the renderer with its code and revision, through the preload", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough; the bridge is not theme-specific");
  const appDir = `${root}packages/workbench-app`;
  const executablePath: string = createRequire(`${appDir}/package.json`)("electron");
  const dir = await mkdtemp(join(tmpdir(), "wb-electron-manuscript-"));
  const fixture = await createFixtureProject(join(dir, "fixture"), {
    now: () => new Date("2026-10-25T10:00:00.000Z"),
  });
  const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/(API_KEY|_TOKEN|SECRET|^ANTHROPIC|^OPENAI|^GEMINI)/i.test(key),
    ),
  ) as Record<string, string>;
  const app = await electron.launch({
    executablePath,
    args: [appDir, "--project", fixture.projectDir, ...headless],
    env: {
      ...env,
      WORKBENCH_TEST: "1",
      WORKBENCH_REGISTRY: fixture.registry,
      XDG_CONFIG_HOME: join(dir, "config"),
      ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
    },
    timeout: 60_000,
  });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900),
    );
    await opened(page);
    await page.evaluate(() => {
      location.hash = "#/manuscript";
    });
    await source(page).waitFor({ state: "attached", timeout: 30_000 });
    await expect(shown(page)).toContainText("Fatigue life of bonded joints", { timeout: 30_000 });

    await test.step("the bridge still has exactly request and subscribe", async () => {
      const keys = await page.evaluate(() =>
        Object.keys((window as unknown as { workbench: object }).workbench),
      );
      expect(keys).toEqual(["request", "subscribe"]);
    });

    await test.step("a stale save is refused with code conflict and data.revision", async () => {
      const refusal = await page.evaluate(async () => {
        const bridge = (
          window as unknown as {
            workbench: { request(method: string, params: object): Promise<unknown> };
          }
        ).workbench;
        try {
          await bridge.request("manuscript.save", {
            path: "manuscript/main.tex",
            text: "x",
            baseRevision: "sha256:not-the-current-one",
          });
          return undefined;
        } catch (error) {
          const { code, data, message } = error as {
            code?: string;
            data?: { revision?: string };
            message: string;
          };
          return { code, data, message };
        }
      });
      expect(refusal?.code).toBe("conflict");
      expect(refusal?.data?.revision).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(refusal?.message, "the server's own text").toBe("the file changed since it was read");
    });

    await test.step("the view offers Keep mine and saves over the outside change", async () => {
      await source(page).focus();
      await page.keyboard.press("Control+End");
      await page.keyboard.type("% mine");
      writeFileSync(join(fixture.projectDir, FILE), `${readFileSync(join(fixture.projectDir, FILE), "utf8")}% theirs\n`);
      await page.keyboard.press("Control+s");
      const card = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
      await card.getByRole("button", { name: "Keep mine" }).click();
      await expect(card).toHaveCount(0);
      expect(readFileSync(join(fixture.projectDir, FILE), "utf8")).toContain("% mine");
      expect(readFileSync(join(fixture.projectDir, FILE), "utf8")).not.toContain("% theirs");
    });
    expect(errors, "console errors").toEqual([]);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
