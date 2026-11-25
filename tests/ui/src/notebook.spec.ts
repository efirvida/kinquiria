import { readFileSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { checkCss } from "./checks.ts";
import { root } from "./fixtures.ts";
import {
  APP_ROUTE,
  fakeKernel,
  type LibraryApp,
  openApp,
  TINY_PNG,
  test,
  type Watch,
  watch,
} from "./library-app.ts";

const NO_KERNEL = "No kernel: no managed environment or Jupyter server in this build";

interface DiskNotebook {
  cells: Record<string, unknown>[];
  metadata: Record<string, unknown>;
  [extra: string]: unknown;
}

const file = (app: LibraryApp) => join(app.fixture.projectDir, app.fixture.notebook);
const raw = (app: LibraryApp) => readFileSync(file(app), "utf8");
const disk = (app: LibraryApp) => JSON.parse(raw(app)) as DiskNotebook;
const writeDisk = (app: LibraryApp, notebook: object) =>
  writeFileSync(file(app), `${JSON.stringify(notebook, null, 1)}\n`);
const cellOf = (notebook: DiskNotebook, id: string) =>
  notebook.cells.find((candidate) => candidate.id === id) as Record<string, unknown>;
const sourceOf = (cell: Record<string, unknown>) =>
  [cell.source ?? ""].flat().join("");

/** Keys no part of the app knows, at the top level, in the metadata, on a cell and on an output: the file outlives the app. */
function withUnknownKeys(app: LibraryApp) {
  const notebook = disk(app);
  notebook["x-app"] = { theme: "keep", n: [1, 2] };
  notebook.metadata["x-meta"] = "keep";
  const load = cellOf(notebook, "load");
  load["x-tag"] = ["a", { b: 1 }];
  const [firstOutput] = load.outputs as Record<string, unknown>[];
  if (firstOutput) firstOutput["x-out"] = 3;
  writeDisk(app, notebook);
  return notebook;
}

const codeCell = (id: string, source: string, outputs: object[] = []) => ({
  cell_type: "code",
  execution_count: null,
  id,
  metadata: {},
  outputs,
  source: source.split("\n").map((line, i, all) => (i < all.length - 1 ? `${line}\n` : line)),
});

function addCells(app: LibraryApp, ...cells: object[]) {
  const notebook = disk(app);
  notebook.cells.push(...(cells as Record<string, unknown>[]));
  writeDisk(app, notebook);
}

/** The mockup names a cell by its run, not its place: the nth region of the notebook. */
const CELL = /^(Code|Markdown|Raw) cell/;
const cell = (page: Page, n: number, _kind: "Code" | "Markdown" = "Code"): Locator =>
  page.getByRole("region", { name: CELL }).nth(n - 1);
/** A cell's source, read or being edited. */
const python = (page: Page, n: number) => cell(page, n).locator("pre.src, .ed-monaco.is-cell .view-lines");
const editor = (page: Page, n: number) =>
  cell(page, n).getByRole("textbox", { name: "Python source" });
/** The gutter's button: a selected cell has a second Run in its tools. */
const runButton = (page: Page, n: number) => cell(page, n).getByRole("button", { name: "Run cell" }).first();
/** The mockup has no Save button: a person saves with Ctrl+S (⌘S on a Mac). */
const saveWithKeys = (page: Page) => page.keyboard.press("ControlOrMeta+s");
/** A cell takes the focus, and Enter edits its source (the command mode of a notebook). */
async function edit(page: Page, n: number) {
  await cell(page, n).focus();
  await page.keyboard.press("Enter");
}
const unsaved = (page: Page) => page.getByRole("img", { name: "Unsaved changes" });
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Notebook actions" });
const conflictCard = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "The file changed outside the app" });

async function openNotebook(page: Page, app: LibraryApp, cells = 3) {
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("region", { name: CELL })).toHaveCount(cells);
}

async function typeAtEnd(page: Page, n: number, text: string) {
  await edit(page, n);
  await expect(editor(page, n)).toBeFocused();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
}

/** The checks every Notebook screen must pass, in both themes. */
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

test("the notebook with no kernel passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openNotebook(page, app);
  await expect(toolbar(page).getByText(NO_KERNEL)).toBeVisible();
  await checkScreen(page, seen, info, "notebook-view");
});

test("our CSS holds the static colours and tokens rules and no <style> is injected", async ({
  page,
  app,
}) => {
  const seen = await watch(page, app.origin);
  await openNotebook(page, app);
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
  // `--total-scale-factor` is set by pdf.js at run time on the page it draws (the reader's text layer reads it).
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string).concat("--total-scale-factor"));
  // A lazily loaded chunk uses the tokens that tokens.css, in another chunk, defines.
  let built = "";
  for (const href of hrefs) {
    const css = await (await page.context().request.get(href)).text();
    expect(checkCss(css, defined), `built ${href}`).toEqual([]);
    built += css;
  }
  expect(built, "the Notebook rules are part of the built CSS").toContain(".nb-cell-status");
  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((name) => name.endsWith(".css"))
    .map((name) => `${root}packages/workbench-app/src/renderer/${name}`);
  for (const source of sources)
    expect(checkCss(await readFile(source, "utf8"), defined), source).toEqual([]);
  // The strict CSP (style-src 'self') refuses an injected <style>; the editor's own styles come from its stylesheet.
  expect(await page.locator("style").count(), "no <style> element on the page").toBe(0);
  expect(seen.errors, "console and uncaught errors (CSP violations are reported there)").toEqual(
    [],
  );
});

test("the cells read as the file says, with the stored outputs", async ({ page, app }) => {
  await openNotebook(page, app);
  await expect(cell(page, 1).getByRole("heading", { level: 1, name: "Coupon fatigue" })).toBeVisible();
  await expect(python(page, 2)).toContainText("import pandas as pd");
  await expect(cell(page, 2).getByRole("group", { name: "Output of cell 2" })).toContainText(
    "stress_max_mpa",
  );
  const failure = cell(page, 3).getByRole("group", { name: "Output of cell 3" });
  await expect(failure).toContainText("ValueError");
  await expect(failure).toContainText("cycles must be positive");
  await expect(failure).toContainText("Traceback (most recent call last):");
  // Neither the stored outputs nor opening the notebook change anything.
  await expect(unsaved(page)).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  await expect(page.getByRole("tree", { name: "Notebooks" }).getByRole("treeitem")).toHaveCount(1);
});

test("Run with no kernel says why at the cell and changes nothing else", async ({ page, app }) => {
  const before = raw(app);
  await openNotebook(page, app);
  await expect(page.getByRole("contentinfo").getByRole("button", { name: "no kernel" })).toHaveAttribute("title", NO_KERNEL);
  await expect(runButton(page, 2)).toBeVisible();
  await expect(runButton(page, 2)).toBeEnabled();
  await runButton(page, 2).click();
  const reason = cell(page, 2).getByRole("status").filter({ hasText: NO_KERNEL });
  await expect(reason).toBeVisible();
  await expect(reason.locator("svg.i")).toBeVisible();
  await expect(cell(page, 3).getByRole("status")).toHaveCount(0);
  // The stored output stays, nothing is unsaved, and the file is as it was.
  await expect(cell(page, 2).getByRole("group", { name: "Output of cell 2" })).toContainText(
    "stress_max_mpa",
  );
  await expect(unsaved(page)).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(raw(app)).toBe(before);
});

test("editing a code cell and saving writes the file and keeps every unknown key", async ({
  page,
  app,
}) => {
  const before = withUnknownKeys(app);
  await openNotebook(page, app);
  await typeAtEnd(page, 2, "\nprint(coupons.shape)");
  await expect(unsaved(page)).toBeVisible();
  await expect(unsaved(page)).toBeVisible();
  expect(disk(app), "nothing is written before Save").toEqual(before);

  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);

  const after = disk(app);
  expect(sourceOf(cellOf(after, "load"))).toBe(
    'import pandas as pd\ncoupons = pd.read_csv("../data/coupons.csv")\ncoupons\nprint(coupons.shape)',
  );
  expect(after["x-app"]).toEqual({ theme: "keep", n: [1, 2] });
  expect(after.metadata["x-meta"]).toBe("keep");
  expect(cellOf(after, "load")["x-tag"]).toEqual(["a", { b: 1 }]);
  expect((cellOf(after, "load").outputs as Record<string, unknown>[])[0]?.["x-out"]).toBe(3);
  // Stored outputs stay, and the cells nobody touched are byte for byte as they were.
  expect(cellOf(after, "load").outputs).toEqual(cellOf(before, "load").outputs);
  expect(cellOf(after, "intro")).toEqual(cellOf(before, "intro"));
  expect(cellOf(after, "fit")).toEqual(cellOf(before, "fit"));
  expect(raw(app).endsWith("}\n"), "Jupyter's layout: one-space indent and a final newline").toBe(true);
  expect(raw(app)).toMatch(/\n "cells": \[/);
});

test("a Markdown cell is read as Markdown, edited as text in the reading face, and saved", async ({
  page,
  app,
}) => {
  await openNotebook(page, app);
  await expect(cell(page, 1).getByRole("heading", { level: 1 })).toHaveCount(1);
  await edit(page, 1);
  const text = cell(page, 1).getByRole("textbox", { name: "Markdown source" });
  await expect(text).toBeFocused();
  expect(await text.evaluate((element) => getComputedStyle(element).fontFamily)).toMatch(/serif/i);
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\nA second paragraph.");
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  expect(sourceOf(cellOf(disk(app), "intro"))).toBe(
    "# Coupon fatigue\n\nLoad the eight coupons and fit the S-N line.\n\nA second paragraph.",
  );
  // Escape leaves the text and the cell is read again, as Markdown.
  await page.keyboard.press("Escape");
  await expect(cell(page, 1).getByRole("heading", { level: 1, name: "Coupon fatigue" })).toBeVisible();
  await expect(cell(page, 1).getByText("A second paragraph.")).toBeVisible();
});

test("cells are added, moved by keyboard, cleared and deleted; the file changes only at Save", async ({
  page,
  app,
}) => {
  const before = raw(app);
  await openNotebook(page, app);

  // Add a code cell and a Markdown cell; the new cell takes the focus.
  await toolbar(page).getByRole("button", { name: "Code", exact: true }).click();
  await expect(cell(page, 4)).toBeVisible();
  await expect(editor(page, 4)).toBeFocused();
  await page.keyboard.type("x = 1");
  await toolbar(page).getByRole("button", { name: "Markdown", exact: true }).click();
  const note = cell(page, 5, "Markdown").getByRole("textbox", { name: "Markdown source" });
  await expect(note).toBeFocused();
  await page.keyboard.type("Notes");

  // Move the first code cell down with the keyboard alone; the focus follows it.
  await cell(page, 2).focus();
  const down = cell(page, 2).getByRole("button", { name: "Move cell down" });
  await down.focus();
  await page.keyboard.press("Enter");
  await expect(python(page, 3)).toContainText("import pandas");
  await expect(python(page, 2)).toContainText("import numpy");
  await expect(cell(page, 3).getByRole("button", { name: "Move cell down" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(python(page, 4)).toContainText("import pandas");
  await expect(cell(page, 4).getByRole("button", { name: "Move cell up" })).toBeEnabled();
  await page.keyboard.press("Shift+Tab");
  await expect(cell(page, 4).getByRole("button", { name: "Move cell up" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(python(page, 3)).toContainText("import pandas");

  // Clear outputs, in the toolbar, empties every cell.
  await expect(cell(page, 3).getByRole("group", { name: "Output of cell 3" })).toContainText(
    "stress_max_mpa",
  );
  await toolbar(page).getByRole("button", { name: "Clear outputs", exact: true }).click();
  await expect(cell(page, 2).getByRole("group", { name: "Output of cell 2" })).toHaveCount(0);
  await expect(cell(page, 3).getByRole("group", { name: "Output of cell 3" })).toHaveCount(0);

  // Delete the new Markdown cell.
  await cell(page, 5, "Markdown").focus();
  await cell(page, 5, "Markdown").getByRole("button", { name: "Delete cell" }).click();
  await expect(cell(page, 5, "Markdown")).toHaveCount(0);
  expect(raw(app), "nothing is written before Save").toBe(before);

  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  const after = disk(app);
  const order = after.cells.map((c) => c.id);
  expect(after.cells).toHaveLength(4);
  expect(order.slice(0, 3)).toEqual(["intro", "fit", "load"]);
  expect(order[3]).toMatch(/^[0-9a-f]{8}$/);
  expect(sourceOf(after.cells[3] as Record<string, unknown>)).toBe("x = 1");
  expect(after.cells[3]?.cell_type).toBe("code");
  expect(after.cells[1]?.outputs, "a cleared cell").toEqual([]);
  expect(after.cells[2]?.outputs, "the other cell too").toEqual([]);
});

test("an outside write and then a save asks what to do; Keep mine overwrites", async ({
  page,
  app,
}) => {
  await openNotebook(page, app);
  await typeAtEnd(page, 2, "\n# mine");
  const theirs = disk(app);
  theirs["x-theirs"] = true;
  writeDisk(app, theirs);
  await saveWithKeys(page);
  await expect(conflictCard(page)).toBeVisible();
  expect(disk(app)["x-theirs"], "nothing is overwritten before the person chooses").toBe(true);
  await conflictCard(page).getByRole("button", { name: "Keep mine (overwrite)" }).click();
  await expect(conflictCard(page)).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(sourceOf(cellOf(disk(app), "load"))).toContain("# mine");
});

test("an outside write and then a save asks what to do; Reload theirs replaces the cells", async ({
  page,
  app,
}) => {
  await openNotebook(page, app);
  await typeAtEnd(page, 2, "\n# mine");
  const theirs = disk(app);
  (cellOf(theirs, "load").source as string[]).push("\n# theirs");
  writeDisk(app, theirs);
  await saveWithKeys(page);
  await conflictCard(page).getByRole("button", { name: "Reload theirs" }).click();
  await expect(conflictCard(page)).toHaveCount(0);
  await expect(python(page, 2)).toContainText("# theirs");
  await expect(python(page, 2)).not.toContainText("# mine");
  await expect(unsaved(page)).toHaveCount(0);
  expect(sourceOf(cellOf(disk(app), "load"))).toContain("# theirs");
});

test("an outside write while nothing is unsaved reloads the cells on its own", async ({
  page,
  app,
}) => {
  await openNotebook(page, app);
  const theirs = disk(app);
  (cellOf(theirs, "load").source as string[]).push("\n# from outside");
  writeDisk(app, theirs);
  await expect(python(page, 2)).toContainText("# from outside", { timeout: 10_000 });
  await expect(conflictCard(page)).toHaveCount(0);
});

test.describe("with a fake kernel", () => {
  test.use({ kernel: fakeKernel });

  test("a run streams its outputs into the cell and the file waits for Save", async ({
    page,
    app,
  }, info) => {
    const seen = await watch(page, app.origin);
    const before = raw(app);
    withUnknownKeys(app);
    await openNotebook(page, app);
    await expect(toolbar(page).getByText("Kernel: python · idle")).toBeVisible();
    await expect(page.getByRole("contentinfo").getByRole("button", { name: "kernel idle" })).toHaveAttribute("title", "Kernel: python · idle");

    await runButton(page, 2).click();
    const output = cell(page, 2).getByRole("group", { name: "Output of cell 2" });
    await expect(output).toContainText("reading coupons");
    await expect(output).toContainText("0     C01   12000");
    await expect(output).not.toContainText("stress_max_mpa");
    await expect(cell(page, 2).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(runButton(page, 2)).toBeVisible();
    // A run saves its outputs when it ends (ADR-0051): nothing is left unsaved and the file holds them.
    await expect(unsaved(page)).toHaveCount(0);
    await expect(cell(page, 2).getByText("Outputs are kept when you save")).toHaveCount(0);
    await expect.poll(() => raw(app)).not.toBe(before);

    await checkScreen(page, seen, info, "notebook-run");

    const stored = cellOf(disk(app), "load");
    expect(stored.outputs).toEqual([
      { output_type: "stream", name: "stdout", text: "reading coupons\n" },
      {
        output_type: "execute_result",
        execution_count: 1,
        metadata: {},
        data: { "text/plain": "   coupon  cycles\n0     C01   12000" },
      },
    ]);
    expect(stored["x-tag"], "unknown keys survive a run and a save").toEqual(["a", { b: 1 }]);
    expect(disk(app)["x-app"]).toEqual({ theme: "keep", n: [1, 2] });
  });

  test("an error output renders with its name, value and traceback, and the run reads Failed", async ({
    page,
    app,
  }) => {
    await openNotebook(page, app);
    await toolbar(page).getByRole("button", { name: "Clear outputs", exact: true }).click();
    await expect(cell(page, 3).getByRole("group", { name: "Output of cell 3" })).toHaveCount(0);
    await runButton(page, 3).click();
    const output = cell(page, 3).getByRole("group", { name: "Output of cell 3" });
    await expect(output).toContainText("fitting");
    await expect(output).toContainText("ValueError");
    await expect(output).toContainText("cycles must be positive");
    await expect(output).toContainText("Traceback (most recent call last):");
    await expect(cell(page, 3).getByRole("status").filter({ hasText: "Failed" })).toBeVisible();
    const colour = await output.locator(".nb-error").evaluate((e) => getComputedStyle(e).color);
    const refuted = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--refuted)";
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    expect(colour, "the error uses the error token").toBe(refuted);
  });

  test("Cancel stops a run, keeps what it printed, and the file holds those outputs (ADR-0051)", async ({
    page,
    app,
  }) => {
    addCells(app, codeCell("slow", "WAIT"));
    await openNotebook(page, app, 4);
    await runButton(page, 4).click();
    const running = cell(page, 4).getByRole("status").filter({ hasText: "Running" });
    await expect(running).toBeVisible();
    await expect(cell(page, 4).getByRole("group", { name: "Output of cell 4" })).toContainText(
      "waiting",
    );
    await expect(toolbar(page).getByText("Kernel: python · running")).toBeVisible();
    await cell(page, 4).getByRole("button", { name: "Cancel run" }).click();
    await expect(cell(page, 4).getByRole("status").filter({ hasText: "Cancelled" })).toBeVisible();
    await expect(runButton(page, 4)).toBeVisible();
    await expect(cell(page, 4).getByRole("button", { name: "Cancel run" })).toHaveCount(0);
    await expect(toolbar(page).getByText("Kernel: python · idle")).toBeVisible();
    await expect(cell(page, 4).getByRole("group", { name: "Output of cell 4" })).toContainText(
      "waiting",
    );
    // The run ended by cancel: its outputs were saved (ADR-0051, decision 4).
    await expect
      .poll(() => JSON.stringify(cellOf(disk(app), "slow").outputs ?? []))
      .toContain("waiting");
  });

  test("text/html is shown as source text with a note and never as HTML", async ({
    page,
    app,
  }) => {
    const stored = {
      output_type: "display_data",
      metadata: {},
      data: { "text/html": ['<i id="stored">stored</i>', '<img src="y" onerror="window.__ran = 2">'] },
    };
    addCells(app, codeCell("old", "1 + 1", [stored]), codeCell("live", "HTML"));
    await openNotebook(page, app, 5);

    const old = cell(page, 4).getByRole("group", { name: "Output of cell 4" });
    await expect(old).toContainText('<i id="stored">stored</i>');
    await expect(old.getByText("HTML output is shown as source text, not rendered")).toBeVisible();

    await runButton(page, 5).click();
    const live = cell(page, 5).getByRole("group", { name: "Output of cell 5" });
    await expect(live).toContainText('<b id="injected">bold</b>');
    await expect(live.getByText("HTML output is shown as source text, not rendered")).toBeVisible();

    // No element of the output exists, and no handler ran.
    await expect(page.locator("#injected, #stored, img[src='x'], img[src='y']")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
  });

  test("an image/png output is an image from its base64 and carries its text alternative", async ({
    page,
    app,
  }) => {
    addCells(app, codeCell("plot", "PLOT"));
    await openNotebook(page, app, 4);
    await runButton(page, 4).click();
    const image = cell(page, 4).getByRole("img", { name: "<Figure size 1x1>" });
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("src", `data:image/png;base64,${TINY_PNG}`);
    expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1);
  });
});
