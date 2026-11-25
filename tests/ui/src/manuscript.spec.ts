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
import { root } from "./fixtures.ts";
import { APP_ROUTE, type LibraryApp, openApp, test, type Watch, watch } from "./library-app.ts";

const FILE = "manuscript/main.tex";

const source = (page: Page) => page.getByRole("textbox", { name: "main.tex source" });
const outline = (page: Page) => page.getByRole("list", { name: "Outline of main.tex" });
const review = (page: Page) => page.getByRole("complementary", { name: "Dock" });
/** The dot that says a file has unsaved changes: on the tab, in the source pane's head, and in the tree. */
const unsaved = (page: Page) => page.getByRole("img", { name: "Unsaved changes" });
const disk = (app: LibraryApp) => readFileSync(join(app.fixture.projectDir, FILE), "utf8");
const writeDisk = (app: LibraryApp, text: string) =>
  writeFileSync(join(app.fixture.projectDir, FILE), text);
/** The editor's text, line by line as CodeMirror holds it (it draws leading and trailing spaces as no-break spaces). */
const lines = async (page: Page) =>
  (await page.locator(".cm-content .cm-line").allTextContents()).map((line) =>
    line.replace(/\u00a0/g, " "),
  );

async function openManuscript(page: Page, app: LibraryApp) {
  await openApp(page, app, "#/manuscript");
  await expect(source(page)).toBeVisible();
  await expect(source(page)).toContainText("Fatigue life of bonded joints");
}

/** Click into the editor, go to the end of the text, and type. */
async function typeAtEnd(page: Page, text: string) {
  await source(page).click();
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
  await expect(review(page).getByRole("article", { name: "Agent proposal" })).toHaveCount(2);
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
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Reload theirs" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Keep mine (overwrite)" })).toBeVisible();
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
  let built = "";
  for (const href of hrefs) {
    const css = await (await page.context().request.get(href)).text();
    expect(checkCss(css, defined), `built ${href}`).toEqual([]);
    built += css;
  }
  expect(built, "the Manuscript rules are part of the built CSS").toContain(".conflict-title");
  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
  for (const file of sources) {
    expect(checkCss(await readFile(file, "utf8"), defined), file).toEqual([]);
  }
  // The editor's own theme is built from CSS variables, never from literal colours.
  const theme = readFileSync(
    `${root}packages/workbench-app/src/renderer/views/manuscript/latex.ts`,
    "utf8",
  );
  expect(theme).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
  expect(theme).toContain("var(--syn-cmd)");
});

test("the editor shows the file exactly as it is on disk, highlighted with the syntax tokens", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  expect((await lines(page)).join("\n")).toBe(disk(app));
  const colour = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((element) => getComputedStyle(element).color);
  const token = (name: string) =>
    page.evaluate((property) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${property})`;
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    }, name);
  expect(await colour(".cm-tex-cmd")).toBe(await token("--syn-cmd"));
  expect(await colour(".cm-tex-brace")).toBe(await token("--syn-brace"));
  await expect(page.locator(".cm-lineNumbers")).toBeVisible();
  await expect(page.locator(".cm-content")).toHaveCSS("font-family", /Plex Mono|monospace/);
});

test("typing and saving writes the file with Ctrl+S, and the unsaved dot follows", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  const before = disk(app);
  await expect(unsaved(page)).toHaveCount(0);
  await typeAtEnd(page, "% one");
  // On the tab, in the head of the source pane and in the tree.
  await expect(unsaved(page)).toHaveCount(3);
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
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await expect(card).toBeVisible();
  expect(disk(app), "nothing is overwritten before the person chooses").toBe(theirs);

  await card.getByRole("button", { name: "Keep mine (overwrite)" }).click();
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
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await card.getByRole("button", { name: "Reload theirs" }).click();
  await expect(card).toHaveCount(0);
  await expect(source(page)).toContainText("% theirs");
  await expect(source(page)).not.toContainText("% mine");
  expect(disk(app)).toBe(theirs);
  await expect(unsaved(page)).toHaveCount(0);
});

test("an outside write while nothing is unsaved reloads the editor on its own", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  writeDisk(app, `${disk(app)}% from outside\n`);
  await expect(source(page)).toContainText("% from outside", { timeout: 10_000 });
  await expect(page.getByRole("alert").filter({ hasText: "changed outside" })).toHaveCount(0);
});

const freshCard = (page: Page): Locator =>
  review(page).getByRole("article", { name: "Agent proposal" }).filter({ hasText: "Bonded joints" });
const staleCard = (page: Page): Locator =>
  review(page).getByRole("article", { name: "Agent proposal" }).filter({ hasText: "Stale" });

test("accepting the fresh proposal goes through a confirmation and the editor shows the change", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  await expect(source(page)).not.toContainText("Bonded joints fail");
  await expect(freshCard(page).getByText("Agent proposes")).toBeVisible();
  expect(disk(app), "a proposal is not in the file until accepted").not.toContain("Bonded joints");

  await freshCard(page).getByRole("button", { name: "Accept" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Accept this change?" });
  await expect(dialog).toBeVisible();
  expect(disk(app), "nothing is applied before the confirmation").not.toContain("Bonded joints");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(disk(app)).not.toContain("Bonded joints");

  await freshCard(page).getByRole("button", { name: "Accept" }).click();
  await page
    .getByRole("alertdialog", { name: "Accept this change?" })
    .getByRole("button", { name: "Accept change" })
    .click();
  await expect(source(page)).toContainText("Bonded joints fail by cumulative damage");
  expect(disk(app)).toContain("Bonded joints fail by cumulative damage");
  await expect(freshCard(page)).toHaveCount(0);
});

test("a stale proposal says so and cannot be accepted, only rejected", async ({ page, app }) => {
  await openManuscript(page, app);
  const card = staleCard(page);
  await expect(card).toBeVisible();
  await expect(card.getByText("Stale: the file changed since it was proposed")).toBeVisible();
  await expect(card.getByRole("button", { name: "Accept" })).toBeDisabled();
  const before = disk(app);

  await card.getByRole("button", { name: "Reject" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Reject this proposal?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Reject proposal" }).click();
  await expect(card).toHaveCount(0);
  expect(disk(app), "rejecting changes no file").toBe(before);
});

test("Build says the TeX toolchain is not available, with the reason, in the PDF pane", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  const pane = page.getByRole("region", { name: "PDF preview" });
  await expect(pane).not.toBeEmpty();
  await page.getByRole("button", { name: "Build PDF", exact: true }).click();
  await expect(pane.getByText("TeX toolchain not available in this build")).toBeVisible();
  await expect(pane.getByText(/ships no TeX toolchain/)).toBeVisible();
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
  // The editor lives in a shadow root (its styles need one under the page's CSP).
  const line = await page.evaluate(() => {
    const root = document.querySelector(".editor-host")?.shadowRoot as
      | (ShadowRoot & { getSelection(): Selection | null })
      | null
      | undefined;
    return root?.getSelection()?.anchorNode?.parentElement?.closest(".cm-line")?.textContent;
  });
  expect(line).toBe("\\section{Methods}");
});

test("several files are open as tabs, each keeps its own text, and a bibliography is only read", async ({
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

  await tree.getByRole("treeitem", { name: "sections" }).click();
  await tree.getByRole("treeitem", { name: "results.tex" }).click();
  await expect(tabs.getByRole("tab")).toHaveText([/main\.tex/, /sections\/results\.tex/]);
  const results = page.getByRole("textbox", { name: "sections/results.tex source" });
  await expect(results).toContainText("\\section{Results}");
  await results.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% draft");
  await expect(tabs.getByRole("tab", { name: /results\.tex/ }).getByRole("img", { name: "Unsaved changes" })).toBeVisible();

  // The bibliography opens too, and only for reading.
  await tree.getByRole("treeitem", { name: "refs.bib" }).click();
  const bib = page.getByRole("textbox", { name: "refs.bib source" });
  await expect(bib).toContainText("@article{a");
  await expect(bib).toHaveAttribute("aria-readonly", "true");

  // Back to the first file and to the second: the unsaved text is still there, and nothing was written.
  await tabs.getByRole("tab", { name: /main\.tex/ }).click();
  await expect(source(page)).toContainText("Fatigue life of bonded joints");
  await tabs.getByRole("tab", { name: /results\.tex/ }).click();
  await expect(results).toContainText("% draft");
  expect(readFileSync(join(app.fixture.projectDir, "manuscript", "sections", "results.tex"), "utf8")).toBe("\\section{Results}\n");

  // Closing a file with unsaved text asks first; the close mark is on the tab being read.
  await tabs.getByRole("tab", { name: /results\.tex/ }).getByRole("img", { name: "Close sections/results.tex" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Leave without saving?" });
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(tabs.getByRole("tab")).toHaveCount(3);
  await tabs.getByRole("tab", { name: /results\.tex/ }).getByRole("img", { name: "Close sections/results.tex" }).click();
  await page.getByRole("alertdialog", { name: "Leave without saving?" }).getByRole("button", { name: "Discard changes" }).click();
  await expect(tabs.getByRole("tab")).toHaveCount(2);
});

test("the status bar follows the cursor and says what has no data behind it", async ({ page, app }) => {
  await openManuscript(page, app);
  const bar = page.getByRole("contentinfo", { name: "Status bar" });
  await expect(bar.getByRole("button", { name: "Ln 1, Col 1" })).toBeVisible();
  await source(page).click();
  await page.keyboard.press("Control+End");
  await expect(bar.getByRole("button", { name: /^Ln \d+, Col \d+$/ })).not.toHaveText("Ln 1, Col 1");
  await expect(bar.getByRole("button", { name: "LaTeX" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "grammar: not yet available" })).toHaveAttribute("aria-disabled", "true");
  await expect(bar.getByRole("button", { name: /agent proposals? pending/ })).toBeVisible();
});

test("the Manuscripts entry of the activity bar is the current page on #/manuscript", async ({
  page,
  app,
}) => {
  await openManuscript(page, app);
  await expect(page.getByRole("link", { name: "Manuscripts" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("link", { name: "Files" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("in the real app a conflict reaches the renderer with its code and revision, through the preload", async ({}, info) => {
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
    await page.evaluate(() => {
      location.hash = "#/manuscript";
    });
    await expect(source(page)).toContainText("Fatigue life of bonded joints", { timeout: 30_000 });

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
      await source(page).click();
      await page.keyboard.press("Control+End");
      await page.keyboard.type("% mine");
      writeFileSync(join(fixture.projectDir, FILE), `${readFileSync(join(fixture.projectDir, FILE), "utf8")}% theirs\n`);
      await page.keyboard.press("Control+s");
      const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
      await card.getByRole("button", { name: "Keep mine (overwrite)" }).click();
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
