import { writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { importBibliography } from "./bibliography-seed.ts";
import { checkCss, volatileText } from "./checks.ts";
import { root } from "./fixtures.ts";
import { APP_ROUTE, openApp, rendererDir, test, type Watch, watch } from "./library-app.ts";
import { startWithSources } from "./library-parity.ts";

const KNOWN_ROUTE = new RegExp(`${APP_ROUTE.source}|^#/reader\\?ref=[^&#]+$`);

/** The checks every Library screen must pass, in both themes. */
async function checkScreen(page: Page, seen: Watch, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await test.step(`${name}: committed accessible tree`, async () => {
    // The tree is compared with machine-specific text (temp directory, port) replaced by placeholders.
    await page.evaluate((masks) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        for (const [source, placeholder] of masks)
          node.nodeValue = (node.nodeValue ?? "").replace(new RegExp(source, "g"), placeholder);
    }, volatileText.map(([pattern, placeholder]) => [pattern.source, placeholder] as const));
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
      const sources = [...document.querySelectorAll<HTMLElement>("script[src], img[src]")].map(
        (e) => e.getAttribute("src") ?? "",
      );
      return [...urls, ...sources];
    });
    expect.soft(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      if (ref.startsWith("#")) {
        // The reader is a route too (Open PDF, library.html -> reader.html), and carries the reference in its query.
        expect.soft(ref, "a hash link goes to a known route").toMatch(KNOWN_ROUTE);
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

/** The custom properties the renderer's code sets with `style.setProperty("--x", …)`. */
async function propertiesSetByCode(): Promise<Set<string>> {
  const dir = `${root}packages/workbench-app/src/renderer`;
  const found = new Set<string>();
  for (const file of await readdir(dir, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = await readFile(`${dir}/${file}`, "utf8");
    for (const match of text.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)) found.add(match[1] as string);
  }
  return found;
}

const rows = (page: Page) => page.getByRole("grid", { name: /^References in/ }).getByRole("row");

test("the table with a reference open passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app);
  await expect(rows(page)).toHaveCount(19); // header + 12 in thesis + 6 in lab-shared
  await rows(page).nth(1).click();
  // library.html draws the whole reference in the dock, with no landmark of its own.
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(dock.getByRole("button", { name: "More for this reference", exact: true })).toBeVisible();
  await checkScreen(page, seen, info, "library-table");
});

test("the manager passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/manage");
  await page.getByRole("listbox", { name: "Libraries, in order" }).getByRole("option").first().click();
  await expect(page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("heading", { level: 2 })).toHaveText("Thesis");
  await checkScreen(page, seen, info, "library-manager");
});

test("the result of an import passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/import");
  await page.getByRole("textbox", { name: "Folder", exact: true }).fill("papers");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByRole("grid", { name: "One row per file" })).toBeVisible({ timeout: 60_000 });
  await checkScreen(page, seen, info, "library-import-review");
});

test("the renderer CSS holds the static colours and tokens rules", async ({ page, app }) => {
  await openApp(page, app);
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string));
  // The build splits the styles by chunk (a lazy view's CSS is its own sheet), and the page loads them all into one
  // document: a `var(--x)` is defined when some loaded sheet defines `--x`. Nothing is exempt: a token no sheet
  // defines still fails.
  const sheets = new Map<string, string>();
  for (const href of hrefs) sheets.set(href, await (await page.context().request.get(href)).text());
  const loadedTokens = new Set(
    [...sheets.values()].flatMap((css) => [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string)),
  );
  let tokenSheets = 0;
  for (const [href, css] of sheets) {
    if (css.includes("--paper")) tokenSheets += 1;
    expect(checkCss(css, loadedTokens), `built ${href}`).toEqual([]);
  }
  expect(tokenSheets, "a built stylesheet defines the tokens").toBeGreaterThan(0);
  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
  expect(sources.length).toBeGreaterThan(0);
  // A property the code itself sets on an element (pdf.js's `--total-scale-factor`) is defined at run time.
  const setByCode = await propertiesSetByCode();
  for (const file of sources) {
    expect(checkCss(await readFile(file, "utf8"), new Set([...defined, ...setByCode])), file).toEqual([]);
  }
  expect(rendererDir).toContain("dist/renderer");
});

test("the dock follows the selection; the arrows move it, and the menu has the reference's actions", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await grid.getByRole("row").nth(1).click();
  const heading = dock.getByRole("heading", { level: 2 });
  const first = (await heading.textContent()) ?? "";
  await page.keyboard.press("ArrowDown");
  await expect(heading).not.toHaveText(first);
  await expect(grid.getByRole("row", { selected: true })).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await expect(heading).toHaveText(first);
  await page.keyboard.press("End");
  await expect(grid.getByRole("row").last()).toHaveAttribute("aria-selected", "true");
  await grid.getByRole("row", { selected: true }).click({ button: "right" });
  for (const name of [/^Edit metadata…/, /^Copy citation/, /^Exclude from library/, /^Delete…/]) await expect(page.getByRole("menuitem", { name })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("the title is the widest column of the table", async ({ page, app }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, app);
  const widths = await page.getByRole("grid", { name: /^References in/ }).getByRole("columnheader").evaluateAll((cells) => cells.map((cell) => ({ name: cell.textContent, width: cell.getBoundingClientRect().width })));
  const title = widths.find(({ name }) => name === "Title")?.width ?? 0;
  expect(title).toBeGreaterThan(240);
  for (const { name, width } of widths) if (name !== "Title") expect(width, name ?? "").toBeLessThan(title);
});

test("the filters narrow the table together, are counted, and are cleared at once", async ({ page, app }) => {
  await openApp(page, app);
  const rows = page.getByRole("grid", { name: /^References in/ }).getByRole("row");
  await expect(rows).toHaveCount(19);
  await page.getByRole("button", { name: /^Filters/ }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await panel.getByRole("textbox", { name: "From year" }).fill("2020");
  await expect(rows).not.toHaveCount(19);
  await expect(rows).toHaveCount(1 + ((await app.call("library.sources", { yearFrom: 2020 })) as { total: number }).total);
  await panel.getByRole("combobox", { name: "Text" }).selectOption({ label: "Full text" });
  await expect(page.getByRole("button", { name: /^Filters · 2$/ })).toBeVisible();
  await panel.getByRole("textbox", { name: "From year" }).fill("2999");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.getByText("No reference matches your search and filters.")).toBeVisible();
  await page.getByRole("button", { name: "Clear them" }).click();
  await expect(rows).toHaveCount(19);
});

test("a preferred term filters the references by all its variants", async ({ page, app }) => {
  const entry = (n: number, words: string) => `@article{term-${n},\n  title={Term source ${n}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/term-filter.${n}},\n  keywords={${words}}\n}`;
  writeFileSync(join(app.fixture.projectDir, "terms.bib"), [entry(1, "FEM"), entry(2, "finite element method"), entry(3, "creep")].join("\n\n"));
  await importBibliography(app, "terms.bib", "thesis");
  await app.call("vocabulary.concept.bind", { forms: ["fem", "finite element method"], preferredLabel: "finite element method" });
  await openApp(page, app);
  await page.getByRole("button", { name: /^Filters/ }).click();
  const chosen = page.getByRole("dialog", { name: "Filters" }).getByRole("combobox", { name: "Keyword" });
  await chosen.selectOption({ label: "finite element method · Thesis" });
  const rows = page.getByRole("grid", { name: /^References in/ }).getByRole("row");
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: "Term source 1" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Term source 2" })).toHaveCount(1);
});

test("a heading orders the table, the menu chooses the columns, and they stay after a reload", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  const year = grid.getByRole("columnheader", { name: "Year" });
  await year.click();
  await expect(year).toHaveAttribute("aria-sort", /ending$/);
  const before = await year.getAttribute("aria-sort");
  await year.click();
  await expect(year).not.toHaveAttribute("aria-sort", before ?? "");
  const more = page.getByRole("toolbar", { name: "Library filters" }).getByRole("button", { name: "More", exact: true });
  await expect(grid.getByRole("columnheader", { name: "Library" })).toHaveCount(0);
  await more.click();
  await page.getByRole("menuitem", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Library" }).click();
  await expect(grid.getByRole("columnheader", { name: "Library" })).toBeVisible();
  await page.reload({ waitUntil: "load" });
  await expect(grid.getByRole("row")).toHaveCount(19);
  await expect(grid.getByRole("columnheader", { name: "Library" })).toBeVisible();
});

test("Add a reference: what a source finds goes into the chosen library, what a library has is not added again", async ({ page }) => {
  const app = await startWithSources("answer");
  try {
    await openApp(page, app);
    const add = async (what: string) => {
      await page.getByRole("button", { name: "Add to the library", exact: true }).click();
      await page.getByRole("menuitem", { name: "Add a reference…" }).click();
      await dialog.getByRole("textbox").fill(what);
      await dialog.getByRole("button", { name: "Find", exact: true }).click();
    };
    const dialog = page.getByRole("dialog", { name: "Add a reference" });
    await add("https://doi.org/10.5555/new.1");
    await expect(dialog.getByRole("status")).toContainText("Fatigue of bonded joints with voids");
    await dialog.getByRole("combobox", { name: "Add to" }).selectOption({ label: "Thesis" });
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("grid", { name: /^References in/ }).getByRole("row", { name: /Fatigue of bonded joints with voids/ })).toBeVisible();
    await add("10.5555/new.1");
    await expect(dialog.getByRole("status")).toContainText("It is already in Thesis. Nothing to add.");
    await expect(dialog.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("Add a reference: when no source knows it, or the network is off, it is typed", async ({ page, app }) => {
  await openApp(page, app);
  await page.getByRole("button", { name: "Add to the library", exact: true }).click();
  await page.getByRole("menuitem", { name: "Add a reference…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a reference" });
  await dialog.getByRole("textbox").fill("10.5555/offline.1");
  await dialog.getByRole("button", { name: "Find", exact: true }).click();
  await expect(dialog).toContainText(/network is off/i);
  await dialog.getByRole("button", { name: "Type it yourself…" }).click();
  await expect(dialog.getByLabel("Title", { exact: true })).toBeVisible();
  await dialog.getByLabel("Title", { exact: true }).fill("A reference typed by hand");
  await dialog.getByRole("button", { name: /^(Add|Save)/ }).last().click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("grid", { name: /^References in/ }).getByRole("row", { name: /A reference typed by hand/ })).toBeVisible();
});

test("choosing a library in the switcher filters the table", async ({ page, app }) => {
  await openApp(page, app);
  const switcher = page.getByRole("tree", { name: "Libraries" });
  const grid = page.getByRole("grid", { name: /^References in/ });
  const allLibraries = switcher.getByRole("treeitem", { name: /^All libraries/ });
  const labShared = switcher.getByRole("treeitem", { name: /Lab shared/ });
  await expect(switcher.getByRole("treeitem")).toHaveCount(3);
  await expect(allLibraries).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByRole("row")).toHaveCount(19); // header + 12 thesis + 6 lab-shared
  await expect(page.getByRole("searchbox", { name: "Search your references" })).toBeVisible();
  const all = await grid.getByRole("row").count();
  await labShared.click();
  await expect(labShared).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByRole("row")).toHaveCount(7); // header + 6
  await expect(grid.locator('tbody tr[data-ref^="lab-shared:"]')).toHaveCount(6);
  await page.getByRole("searchbox", { name: "Search this library" }).fill("mesh");
  await expect(grid.getByRole("row")).toHaveCount(3); // header + two titles with "mesh" in lab-shared
  await allLibraries.click();
  await page.getByRole("searchbox", { name: "Search your references" }).fill("");
  await expect(grid.getByRole("row")).toHaveCount(all);
});

test("library changes elsewhere refresh what is shown", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  // The head of the list is a row too, and is there before its works.
  await expect(grid.getByRole("row").nth(1)).toBeVisible();
  const before = await grid.getByRole("row").count();
  const started = (await app.call("import.folder.start", {
    folder: "papers",
    libraryId: "thesis",
    lookupOnline: false,
  })) as { taskId: string };
  expect(started.taskId).toMatch(/^T-/);
  // S14: a folder import only fills the documents to review; nothing enters a library until a person promotes it.
  await expect.poll(async () => ((await app.call("imports.list", {})) as { documents: unknown[] }).documents.length, {
    timeout: 60_000,
  }).toBeGreaterThan(0);
  await expect(grid.getByRole("row")).toHaveCount(before);
  const { documents } = (await app.call("imports.list", {})) as { documents: { id: string }[] };
  await app.call("imports.promote", { id: documents[0]!.id, libraryId: "thesis" });
  await expect(grid.getByRole("row")).not.toHaveCount(before, { timeout: 60_000 });
});

test("the main tabs use a roving tabindex; arrows move focus, Enter follows the link", async ({ page, app }) => {
  await openApp(page, app);
  const tabs = page.getByRole("tablist", { name: "Library views" }).getByRole("tab");
  await expect(tabs).toHaveText(["References", "Bibliometrics"]);
  await expect(tabs.nth(0)).toHaveAttribute("tabindex", "0");
  await expect(tabs.nth(1)).toHaveAttribute("tabindex", "-1");
  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight"); // wraps around
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect.poll(() => new URL(page.url()).hash).toBe("#/library/bibliometrics");
  await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
});

test("keyboard focus shows a teal ring on every kind of control", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  const ring = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.color = "var(--primary)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  await page.getByRole("link", { name: "Library", exact: true }).focus();
  const seen = new Set<string>();
  for (let step = 0; step < 40; step++) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const style = getComputedStyle(el);
      return {
        kind: `${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[${el.getAttribute("role")}]` : ""}`,
        painted: `${style.boxShadow} ${style.outlineColor} ${style.outlineStyle} ${style.borderColor}`,
      };
    });
    if (state.kind === "body") break; // focus left the page
    expect(state.painted, `focus ring on ${state.kind}`).toContain(ring);
    seen.add(state.kind);
  }
  expect([...seen]).toEqual(expect.arrayContaining(["a", "button", "li[treeitem]", "li[option]", "button[tab]", "a[tab]", "summary", "div[tabpanel]"]));
});

test("every row of the references table, and every cell in it, shows the pointer: the row opens the reference", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  await expect(grid.getByRole("row")).not.toHaveCount(0);
  const cursors = await grid.evaluate((table) =>
    [...table.querySelectorAll("tbody tr")].flatMap((row) =>
      [row, ...row.children].map((el) => getComputedStyle(el).cursor),
    ),
  );
  expect(cursors.length).toBeGreaterThan(0);
  expect(new Set(cursors)).toEqual(new Set(["pointer"]));
});

test("a reference is marked to read, then read with what the person takes from it, and the filter finds it", async ({ page, app }) => {
  await openApp(page, app);
  const row = page.getByRole("row", { name: /Adaptive mesh refinement for wave/ }).first();
  await row.click();
  const dock = page.getByRole("complementary", { name: "Dock" });
  const marks = dock.getByRole("group", { name: "Reading" });
  await marks.getByRole("button", { name: "To read" }).click();
  await expect(marks.getByRole("button", { name: "To read" })).toHaveAttribute("aria-pressed", "true");
  await expect(dock.getByLabel("What I take from it")).toHaveCount(0);
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByLabel("Reading", { exact: true }).and(page.locator("select")).selectOption({ label: "To read" });
  await expect(page.getByRole("grid", { name: /^References in/ }).getByRole("row")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await marks.getByRole("button", { name: "Read", exact: true }).click();
  // It is not to read any more, so the table lets it go, and its details stay open.
  await expect(page.getByRole("grid", { name: /^References in/ }).getByRole("row", { name: /Adaptive mesh refinement for wave/ })).toHaveCount(0);
  await dock.getByLabel("What I take from it").fill("Good only on coarse grids");
  await dock.getByLabel("What I take from it").blur();
  await expect.poll(async () => JSON.stringify(await app.call("reading.list", {}))).toContain('"takeaway":"Good only on coarse grids"');
  // The button that is on takes the mark back; what was written stays.
  await marks.getByRole("button", { name: "Read", exact: true }).click();
  await expect(marks.getByRole("button", { name: "Read", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(dock.getByLabel("What I take from it")).toHaveValue("Good only on coarse grids");
});
