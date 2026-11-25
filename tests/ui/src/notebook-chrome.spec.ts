import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { fakeKernel, openApp, test, watch } from "./library-app.ts";
import { seedNotebookParity } from "./notebook-parity.ts";
import { compare, inventory, type HonestUnavailable } from "./parity-lib.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

/**
 * The Notebook screen's page chrome (slice A1): side panel, kernel and jobs cards, toolbar, status bar and
 * dock rail, compared with docs/design/mockups/notebook.html. The open-notebooks tablist and each cell's
 * own chrome are other slices, so the lists below are cut to the page chrome. With NB_OUT set, the lists
 * and the side-by-side screenshots are written there.
 */
/** Not this slice: the open-notebooks tablist and every cell's own chrome. */
const OTHER_SLICES = [/ tablist "Open notebooks"/, /^tablist /, /^tab "/, /region "(Markdown|Code) cell/, /^(heading|table|columnheader|paragraph|code|textbox)\b/];
const out = process.env.NB_OUT;
const inChrome = (item: string) => !OTHER_SLICES.some((pattern) => pattern.test(item));

async function open(page: Page, app: Parameters<typeof openApp>[1]) {
  await openApp(page, app, "#/notebook");
  const notebooks = page.getByRole("tree", { name: "Notebooks", exact: true });
  await notebooks.getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
  await expect(page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(1)).toBeVisible();
  await page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(2).getByRole("button", { name: "Run cell" }).focus();
  await page.evaluate(() => document.fonts.ready);
}

test("the notebook's page chrome matches notebook.html", async ({ page, app, browser }, info) => {
  await seedNotebookParity(app);
  const theme = info.project.name;
  const server = await startServer();
  const context = await browser.newContext({ colorScheme: theme === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  try {
    const blocked: string[] = [];
    await guardNetwork(context, server.origin, blocked);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/notebook.html?theme=${theme}`, { waitUntil: "networkidle" });
    await mockup.evaluate(() => document.fonts.ready);
    await watch(page, app.origin);
    await page.addInitScript((value) => { localStorage.setItem("gs-theme", value); }, theme);
    // The mockup draws the dock collapsed to its rail.
    await page.addInitScript(() => { localStorage.setItem("gs-panels", JSON.stringify({ dock: { hidden: true } })); });
    await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, app);
    await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
    const name = ((await app.call("app.info", {})) as { projectName: string }).projectName;
    const mock = await inventory(mockup, name);
    const actual = await inventory(page, name, mock.symbols);
    const honest: HonestUnavailable[] = [];
    const differences = compare(mock.items, actual.items, honest);
    const mine = differences.filter((d) => inChrome(d.item));
    if (out) {
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, `diff-${theme}.json`), JSON.stringify({ chrome: mine, all: differences, honest }, null, 2));
      await page.screenshot({ path: join(out, `app-${theme}.png`) });
      await mockup.screenshot({ path: join(out, `mockup-${theme}.png`) });
    }
    expect(blocked, "mockup remote requests").toEqual([]);
    // What remains is named: the job's "Open outputs" belongs to a job the server cannot report, the width
    // separator is the app shell's on every screen.
    const named = mine.map((d) => `${d.kind}: ${d.item}`).filter((text) => !text.includes("ordering in page"));
    const expected = [
      'missing: button "Open outputs"',
      'extra: separator "Side panel width',
      'extra: separator "Dock width',
      // The rail is the dock's tabs: the Variables and Agent panels exist, and the cells waiting are the Agent tab's count.
      'missing: button "Open the Agent panel, # cell waiting"',
      'extra: button "Open the Variables panel"',
      'extra: button "Open the Agent panel"',
      // The two restart entries of the toolbar are drawn by notebook-keys.html (ADR-0064), not by notebook.html.
      'extra: button "Restart and run all"',
      'extra: button "Restart and clear outputs"',
      // The Manuscripts entry of the rail is retired (owner S8): docs/decisions/0060-project-files-open-in-one-viewer-per-type-and-are-editable.md, "U2 and U8".
      'missing: link "Manuscripts"',
    ];
    for (const start of expected) expect(named.some((text) => text.startsWith(start)), start).toBe(true);
    expect(named, "page chrome differences").toHaveLength(expected.length);
  } finally {
    await context.close();
    await server.close();
  }
});

test.describe("with a kernel", () => {
  test.use({ kernel: fakeKernel });

  test("the status bar, the toolbar, the cards and the rail say what is true", async ({ page, app }) => {
    await seedNotebookParity(app);
    await watch(page, app.origin);
    await open(page, app);
    const bar = page.getByRole("contentinfo");
    await expect(bar.getByRole("button", { name: "kernel idle" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "1 agent cell not run" })).toBeVisible();
    await expect(bar.getByRole("button", { name: /^Cell 3 of 5$/ })).toHaveAttribute("aria-disabled", "true");
    const toolbar = page.getByRole("toolbar", { name: "Notebook actions" });
    await expect(toolbar.getByText("3 of 4 code cells run")).toBeVisible();
    // Run all and Restart are live with a kernel (notebook-restart-runall.spec.ts runs them).
    await expect(toolbar.getByRole("button", { name: "Run all", exact: true })).not.toHaveAttribute("aria-disabled", "true");
    await expect(toolbar.getByRole("button", { name: "Restart kernel" })).not.toHaveAttribute("aria-disabled", "true");
    await expect(toolbar.getByRole("button", { name: "Interrupt kernel" })).toBeDisabled();
    await expect(toolbar.getByRole("button", { name: "Interrupt kernel" })).toHaveAttribute("title", "Not available: no cell is running");
    const kernel = page.getByRole("region", { name: "Kernel" });
    await expect(kernel.getByText("Idle", { exact: true })).toBeVisible();
    await expect(kernel.getByRole("button", { name: "Interrupt" })).toBeDisabled();
    await expect(kernel.getByRole("button", { name: "Restart" })).not.toHaveAttribute("aria-disabled", "true");
    const jobs = page.getByRole("region", { name: "Jobs" });
    await expect(jobs).toContainText("not yet available");
    // The dock: Variables first, and the Agent tab counts the cell the agent wrote and nobody has run.
    const tabs = page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab");
    await expect(tabs).toHaveText(["Variables", "Agent1", "Review", "Claim"]);
    await expect(page.getByRole("tab", { name: "Variables" })).toHaveAttribute("aria-selected", "true");
  });

  test("Interrupt is enabled only while a cell runs, and cancels that run", async ({ page, app }) => {
    await seedNotebookParity(app);
    const file = join(app.fixture.projectDir, "analysis", "fatigue-sn-fit.ipynb");
    const notebook = JSON.parse(readFileSync(file, "utf8")) as { cells: object[] };
    notebook.cells.push({ cell_type: "code", id: "slow", metadata: {}, execution_count: null, source: ["WAIT"], outputs: [] });
    writeFileSync(file, `${JSON.stringify(notebook, null, 1)}\n`);
    await watch(page, app.origin);
    await open(page, app);
    const toolbar = page.getByRole("toolbar", { name: "Notebook actions" });
    const slow = page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ }).nth(5);
    const interrupt = toolbar.getByRole("button", { name: "Interrupt kernel" });
    await expect(interrupt).toBeDisabled();
    await slow.getByRole("button", { name: "Run cell" }).click();
    await expect(interrupt).toBeEnabled();
    await expect(page.getByRole("region", { name: "Kernel" }).getByRole("button", { name: "Interrupt" })).toBeEnabled();
    await expect(page.getByRole("contentinfo").getByRole("button", { name: "kernel running" })).toBeVisible();
    await interrupt.click();
    await expect(slow.getByRole("status").filter({ hasText: "Cancelled" })).toBeVisible();
    await expect(interrupt).toBeDisabled();
  });
});
