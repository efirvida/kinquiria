import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { checkCss } from "./checks.ts";
import { root } from "./fixtures.ts";
import {
  APP_ROUTE,
  type LibraryApp,
  openApp,
  rendererDir,
  test,
  type Watch,
  watch,
} from "./library-app.ts";

// A 1 x 1 PNG, and a small SVG: both go through <img> only.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>\n`;
const CSV = [
  "sample,batch,stress_mpa,cycles",
  "S1,B1,60.0,4870",
  "S2,B1,56.0,9320",
  "S3,B2,,15610",
  "S4,B2,52.0,22940",
  "S5,B3,48.0,61250",
  "S6,B3,44.0,97800",
  "",
].join("\n");

/** Files of every kind and a nested dir, written into the fixture project. */
function writeProject(app: LibraryApp): string {
  const dir = app.fixture.projectDir;
  for (const sub of ["data/raw", "figures", "notes", "bin"])
    mkdirSync(join(dir, sub), { recursive: true });
  writeFileSync(join(dir, "data/coupons.csv"), CSV);
  writeFileSync(join(dir, "data/raw/run-1.txt"), "raw run one\n");
  writeFileSync(join(dir, "figures/setup.png"), PNG);
  writeFileSync(join(dir, "figures/curve.svg"), SVG);
  writeFileSync(join(dir, "notes/readme.md"), "# Notes\n\nFirst version.\n");
  writeFileSync(join(dir, "bin/blob.bin"), Buffer.from([0, 1, 2, 3, 0, 255, 254, 0]));
  return dir;
}

/** A git repository with one commit, then one modified and one new file. */
function commitThenChange(dir: string): void {
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.test",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: dir, stdio: "ignore", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } },
    );
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  appendFileSync(join(dir, "notes/readme.md"), "Second line.\n");
  writeFileSync(join(dir, "data/new-notes.txt"), "a new file\n");
}

async function seeded(app: LibraryApp, options: { git: boolean } = { git: true }): Promise<void> {
  const dir = writeProject(app);
  if (options.git) commitThenChange(dir);
}

const tree = (page: Page) => page.getByRole("tree", { name: "Project files" });
const item = (page: Page, name: string): Locator =>
  tree(page).getByRole("treeitem", { name: new RegExp(`^${name.replace(/[.]/g, "\\.")}`) });
/** A tree item's whole accessible name: its label, and the marker's name when it has one. */
const named = (label: string) => new RegExp(`^${label.replace(/[.]/g, "\\.")}( modified| new)?$`);
const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });

/** Expand a dir and open a file in it, by clicking. */
async function openFile(page: Page, dirs: string[], file: string): Promise<void> {
  for (const dir of dirs) {
    const row = item(page, dir);
    if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
  }
  await item(page, file).click();
  await expect(viewer(page).getByRole("tab", { name: file, selected: true })).toBeVisible();
}

/** The checks every Files screen must pass, in both themes. */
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
      // Data URLs are the file itself, not an asset to fetch.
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

test("the tree with a CSV and its column summary passes every check", async ({
  page,
  app,
}, info) => {
  await seeded(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/files");
  await openFile(page, ["data/"], "coupons.csv");
  await expect(item(page, "new-notes.txt")).toBeVisible();
  await expect(page.getByRole("table", { name: "Column summary" })).toBeVisible();
  await checkScreen(page, seen, info, "files-csv");
});

test("an image tab passes every check", async ({ page, app }, info) => {
  await seeded(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/files");
  await openFile(page, ["figures/"], "setup.png");
  await expect(viewer(page).getByRole("img", { name: "setup.png", exact: true })).toBeVisible();
  await checkScreen(page, seen, info, "files-image");
});

test("the renderer CSS, with the Files styles, holds the static colours and tokens rules", async ({
  page,
  app,
}) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string));
  // A lazy view's CSS is its own sheet; the page loads every sheet into one document, so a `var(--x)` is defined when
  // some loaded sheet defines `--x`. A token no sheet defines still fails.
  const sheets = new Map<string, string>();
  for (const href of hrefs) sheets.set(href, await (await page.context().request.get(href)).text());
  const loadedTokens = new Set(
    [...sheets.values()].flatMap((css) => [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string)),
  );
  let builtSelectors = "";
  for (const [href, css] of sheets) {
    expect(checkCss(css, loadedTokens), `built ${href}`).toEqual([]);
    builtSelectors += css;
  }
  expect(loadedTokens.has("--paper"), "a built stylesheet defines the tokens").toBe(true);
  expect(builtSelectors, "the mockup's Files rules are part of the built CSS").toContain(
    ".grid-wrap",
  );
  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
  // A property the code itself sets on an element (pdf.js's `--total-scale-factor`) is defined at run time.
  const setByCode = new Set<string>();
  for (const file of await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = await readFile(`${root}packages/workbench-app/src/renderer/${file}`, "utf8");
    for (const match of text.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)) setByCode.add(match[1] as string);
  }
  for (const file of sources) {
    expect(checkCss(await readFile(file, "utf8"), new Set([...defined, ...setByCode])), file).toEqual([]);
  }
  expect(rendererDir).toContain("dist/renderer");
});

test("the Files entry of the activity bar is the current page on #/files", async ({
  page,
  app,
}) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await expect(page.getByRole("link", { name: "Files" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Library" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("link", { name: "Library" }).click();
  await expect(page.getByRole("grid", { name: /^References in/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Library" })).toHaveAttribute("aria-current", "page");
});

test("the tree follows the WAI-ARIA keys: arrows, Home, End and Enter", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await expect(tree(page).getByRole("treeitem").first()).toBeVisible();
  const focused = page.locator(":focus");

  // Only dirs carry aria-expanded; files carry none.
  await expect(item(page, "data/")).toHaveAttribute("aria-expanded", "false");
  await item(page, "data/").click();
  await expect(item(page, "coupons.csv")).not.toHaveAttribute("aria-expanded", /.*/);
  await item(page, "data/").click(); // collapse again

  await item(page, "bin/").focus();
  await expect(focused).toHaveAccessibleName(named("bin/"));
  await page.keyboard.press("ArrowDown");
  await expect(focused).toHaveAccessibleName(named("data/"));
  await page.keyboard.press("ArrowRight"); // expands
  await expect(item(page, "data/")).toHaveAttribute("aria-expanded", "true");
  await expect(focused).toHaveAccessibleName(named("data/"));
  await page.keyboard.press("ArrowRight"); // enters
  await expect(focused).toHaveAccessibleName(named("raw/"));
  await page.keyboard.press("ArrowDown");
  await expect(focused).toHaveAccessibleName(named("coupons.csv"));
  await page.keyboard.press("ArrowLeft"); // from a file: to the parent
  await expect(focused).toHaveAccessibleName(named("data/"));
  await page.keyboard.press("ArrowLeft"); // collapses
  await expect(item(page, "data/")).toHaveAttribute("aria-expanded", "false");
  // The last entry is the last folder of the fixture: the descriptor is in the hidden folder, which the tree never lists.
  await page.keyboard.press("End");
  await expect(focused).toHaveAccessibleName(named("papers/"));
  await page.keyboard.press("Home");
  // Home lands on the first entry, whatever the fixture adds; then step to bin/.
  await expect(tree(page).getByRole("treeitem").first()).toBeFocused();
  await item(page, "bin/").focus();
  await page.keyboard.press("Enter"); // a dir: toggles
  await expect(item(page, "bin/")).toHaveAttribute("aria-expanded", "true");
  await expect(item(page, "blob.bin")).toBeVisible(); // the dir is read before its children show
  await page.keyboard.press("ArrowDown");
  await expect(focused).toHaveAccessibleName(named("blob.bin"));
  await page.keyboard.press("Enter"); // a file: opens
  await expect(viewer(page).getByRole("tab", { name: "blob.bin", selected: true })).toBeVisible();

  // One tab stop: a roving tabindex.
  await expect(tree(page).locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);
});

test("the application's folder, with the project's notes in it, is not in the Files tree", async ({ page, app }) => {
  await seeded(app);
  const dir = app.fixture.projectDir;
  expect(existsSync(layoutPath(dir, "notes", "reading-okonkwo.md")), "the fixture note is in the application's folder").toBe(true);
  await openApp(page, app, "#/files");
  await expect(item(page, "notes/")).toBeVisible(); // the person's own folder of that name is theirs
  await expect(item(page, ".kinquiria")).toHaveCount(0);
  await expect(item(page, "reading-okonkwo")).toHaveCount(0);
});

test("each kind of file opens in its own viewer", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");

  await openFile(page, ["notes/"], "readme.md");
  const panel = viewer(page).getByRole("tabpanel");
  await expect(panel).toContainText("First version.");
  await expect(panel).not.toContainText("This file is longer"); // not truncated

  await openFile(page, ["data/"], "coupons.csv");
  await expect(
    viewer(page).getByRole("group", { name: /^coupons\.csv, rows 1 to 6 of 6$/ }),
  ).toBeVisible();

  await openFile(page, ["figures/"], "setup.png");
  const png = viewer(page).getByRole("img", { name: "setup.png", exact: true });
  await expect(png).toHaveAttribute("src", /^data:image\/png;base64,/);
  await openFile(page, [], "curve.svg");
  await expect(viewer(page).getByRole("img", { name: "curve.svg", exact: true })).toHaveAttribute(
    "src",
    /^data:image\/svg\+xml/,
  );
  // SVG never goes inline: none of the file's own <svg> is in the page.
  await expect(viewer(page).locator('svg[viewBox="0 0 10 10"]')).toHaveCount(0);

  await openFile(page, ["papers/"], "new-a.pdf");
  await expect(panel).toContainText("PDF");
  await expect(panel).toContainText("Open in reader — not yet available");
  await expect(panel.getByRole("button", { name: /Open in reader/ })).toBeDisabled();

  await openFile(page, ["bin/"], "blob.bin");
  await expect(panel).toContainText("8 B");
  await expect(panel.getByRole("button", { name: /^(?!Copy path|Open in system application)/ })).toHaveCount(0);
  await expect(panel.getByRole("img")).toHaveCount(0);
});

test("a text up to the 2 MB edit limit opens editable; above it, read-only with the reason", async ({ page, app }) => {
  await seeded(app);
  writeFileSync(join(app.fixture.projectDir, "notes/long.txt"), `${"x".repeat(100)}\n`.repeat(6_000));
  writeFileSync(join(app.fixture.projectDir, "notes/huge.txt"), `${"y".repeat(100)}\n`.repeat(25_000));
  await openApp(page, app, "#/files");
  await item(page, "notes/").click();
  await item(page, "long.txt").click();
  await expect(viewer(page).getByRole("textbox", { name: "long.txt", exact: true })).toBeAttached();
  await expect(viewer(page).getByRole("status").filter({ hasText: "Read-only" })).toHaveCount(0);
  await item(page, "huge.txt").click();
  await expect(viewer(page).getByRole("textbox", { name: "huge.txt, read-only" })).toBeAttached();
  await expect(viewer(page).getByRole("status").filter({ hasText: "Read-only: too large to edit" })).toBeVisible();
});

test("the CSV summary reads its denominators", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFile(page, ["data/"], "coupons.csv");
  await expect(viewer(page)).toContainText("Rows 1–6 of 6");

  // One column each: sample, batch, stress_mpa, cycles. The summary shares them with the table below.
  const summary = viewer(page).getByRole("table", { name: "Column summary" });
  const row = (name: string) => summary.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
  await expect(row("type").getByRole("cell")).toHaveText(["text", "category", "float", "int"]);
  await expect(row("missing").getByRole("cell")).toHaveText(["0", "0", "1", "0"]);
  await expect(row("min").getByRole("cell")).toHaveText(["S1", "B1", "44.0", "4870"]);
  await expect(row("max").getByRole("cell")).toHaveText(["S6", "B3", "60.0", "97800"]);
  // The spread: "6 unique" for a column whose values all differ, bars for the rest, as many as the values or the bins.
  await expect(row("spread").getByRole("cell").first()).toHaveText("6 unique");
  await expect(row("spread").getByRole("img")).toHaveCount(3);
  await expect(row("spread").getByRole("img").first()).toHaveAccessibleName("Spread of batch: B1 2, B2 2, B3 2");

  // The missing cell is empty in the grid, and the heads are the file's.
  await expect(viewer(page).locator('.sheet-host tbody td[data-x="2"][data-y="2"]')).toHaveText("");
  await expect(viewer(page).locator(".sheet-host thead tr:first-child td[data-x]")).toHaveText(["sample", "batch", "stress_mpa", "cycles"]);

  // Other kinds do not pretend to have a summary.
  await openFile(page, ["notes/"], "readme.md");
  await expect(viewer(page).getByRole("table", { name: "Column summary" })).toHaveCount(0);
});

test("Find in table keeps the rows that match and counts them", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFile(page, ["data/"], "coupons.csv");
  const find = viewer(page).getByRole("searchbox", { name: "Find in table" });
  await find.fill("b2");
  await expect(viewer(page)).toContainText("2 of 6 rows match");
  await expect(viewer(page).locator(".sheet-host tbody tr:visible")).toHaveCount(2);
  await find.fill("");
  await expect(viewer(page).locator(".sheet-host tbody tr:visible")).toHaveCount(6);
});

test("the controls the mockup draws are there, and those without a method say so", async ({
  page,
  app,
}) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFile(page, ["data/"], "coupons.csv");
  const panel = page.getByRole("complementary", { name: "Files side panel" });
  // New file and New folder have their methods now (files-create.spec.ts).
  await expect(panel.getByRole("button", { name: "New file" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(panel.getByRole("button", { name: "New folder" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(panel.getByRole("button", { name: "Refresh" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(viewer(page).getByRole("button", { name: "Open in notebook" })).toHaveAttribute(
    "title",
    /not yet available/,
  );

  // Copy path copies the project path of the open file.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await viewer(page).getByRole("button", { name: "Copy path" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("data/coupons.csv");

  // The dock: Agent, Review and Claim; the agent has no proposal on a data file yet.
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock.getByRole("tab")).toHaveText(["Agent", "Review", "Claim"]);
  await expect(dock.getByRole("heading", { level: 2, name: "Check coupons.csv" })).toBeVisible();
  for (const name of ["Accept", "Reject", "Discuss", "Send message"])
    await expect(dock.getByRole("button", { name })).toHaveAttribute("title", /not yet available/);
  await dock.getByRole("tab", { name: "Review" }).click();
  await expect(dock).toContainText("Review: not yet available");

  // The status bar says what the open file is.
  const bar = page.getByRole("contentinfo", { name: "Status bar" });
  await expect(bar.getByRole("button", { name: "6 × 4" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "UTF-8" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "CSV" })).toBeVisible();
  await expect(bar.getByRole("button", { name: /^\d+ changed$/ })).toBeVisible();
});

test("modified and new files carry an icon and a name, not only colour", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await item(page, "notes/").click();
  await item(page, "data/").click();
  await expect(item(page, "readme.md").getByRole("img", { name: "modified" })).toBeVisible();
  await expect(item(page, "new-notes.txt").getByRole("img", { name: "new" })).toBeVisible();
  await expect(item(page, "coupons.csv").getByRole("img")).toHaveCount(0);
  // Shape tells them apart too: a filled dot and a ring.
  const shapes = await page.evaluate(() => ({
    mod: getComputedStyle(document.querySelector(".vc-mod") as Element).backgroundColor,
    new: getComputedStyle(document.querySelector(".vc-new") as Element).backgroundColor,
  }));
  expect(shapes.mod).not.toBe(shapes.new);
});

test("a project with no VCS shows no markers and no error", async ({ page, app }) => {
  await seeded(app, { git: false });
  await openApp(page, app, "#/files");
  await item(page, "notes/").click();
  await expect(item(page, "readme.md")).toBeVisible();
  await expect(tree(page).getByRole("img")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Modified", { exact: true })).toHaveCount(0);
});

test("tabs roll their tabindex, close with their mark, and close with Ctrl+W", async ({
  page,
  app,
}) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFile(page, ["notes/"], "readme.md");
  await openFile(page, ["data/"], "coupons.csv");
  await openFile(page, ["figures/"], "setup.png");

  const tabs = viewer(page).getByRole("tablist", { name: "Open files" });
  await expect(tabs.getByRole("tab")).toHaveCount(3);
  await expect(tabs.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await tabs.getByRole("tab", { name: "setup.png" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.getByRole("tab", { name: "coupons.csv", selected: true })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: "readme.md", selected: true })).toBeFocused();

  await page.keyboard.press("Control+w");
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  await expect(tabs.getByRole("tab", { name: "readme.md" })).toHaveCount(0);

  await tabs.getByRole("tab", { name: "setup.png" }).locator(".tab-close").click(); // the pointer mark
  await expect(tabs.getByRole("tab")).toHaveCount(1);
  await expect(tabs.getByRole("tab", { name: "coupons.csv", selected: true })).toBeVisible();

  await tabs.getByRole("tab", { name: "coupons.csv" }).getByRole("img", { name: "Close coupons.csv" }).click(); // the mark is named inside its tab
  await expect(tabs.getByRole("tab")).toHaveCount(0);
  await expect(viewer(page)).toContainText("Open a file from the tree");
});

test("a file written during the test appears through files.changed, and open tabs refresh", async ({
  page,
  app,
}) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFile(page, ["notes/"], "readme.md");
  await expect(viewer(page).getByRole("tabpanel")).toContainText("Second line.");

  writeFileSync(join(app.fixture.projectDir, "notes/added-later.md"), "added later\n");
  await expect(item(page, "added-later.md")).toBeVisible({ timeout: 10_000 });

  writeFileSync(
    join(app.fixture.projectDir, "notes/readme.md"),
    "# Notes\n\nRewritten while open.\n",
  );
  await expect(viewer(page).getByRole("tabpanel")).toContainText("Rewritten while open.", {
    timeout: 10_000,
  });
  expect(readdirSync(join(app.fixture.projectDir, "notes"))).toContain("added-later.md");
});

test("a folder opens its menu from Shift+F10, the Menu key and a right-click", async ({
  page,
  app,
}) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  const menu = page.getByRole("menu", { name: "File tree, folder" });

  await item(page, "data/").focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText([
    "OpenEnter",
    "Reveal in file manager",
    "Copy pathCtrl+Alt+C",
    "New file…",
    "New folder…",
    "Rename…F2",
    "Import PDFs into library…",
    "Delete…Del",
  ]);
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  // A row that is not built is still reached by the arrows, so that its reason can be read.
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Reveal in file manager" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Copy path" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(item(page, "data/")).toBeFocused();

  await page.keyboard.press("ContextMenu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");

  await item(page, "data/").click({ button: "right" });
  await expect(menu).toBeVisible();
  await page.mouse.click(700, 500); // outside
  await expect(menu).toBeHidden();

  // A file has its own menu, with no import.
  await item(page, "notes/").click();
  await item(page, "readme.md").focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menu", { name: "File tree, file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Import PDFs/ })).toHaveCount(0);
});

test("the folder menu copies the path", async ({ page, app }) => {
  await seeded(app);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page, app, "#/files");
  await item(page, "data/").click();
  await item(page, "raw/").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy path" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("data/raw");
});

test("Import PDFs into library… lands on the import screen with the folder filled in", async ({
  page,
  app,
}) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await item(page, "papers/").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Import PDFs into library…" }).click();
  await expect(page).toHaveURL(/#\/library\/import$/);
  await expect(page.getByRole("heading", { name: "Import a folder of PDFs" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Folder" })).toHaveValue("papers");
  await expect(page.getByTestId("precount")).toContainText("6");
});
