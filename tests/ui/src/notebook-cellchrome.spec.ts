import { expect, type Page } from "@playwright/test";
import { fakeKernel, openApp, test, watch } from "./library-app.ts";
import { seedNotebookParity } from "./notebook-parity.ts";

/**
 * The chrome of each Notebook cell (slice A2), as docs/design/mockups/notebook.html draws it: the regions
 * `Code cell, run N` and `Markdown cell`, the run badge, the environment chip, the usage, the files touched,
 * the tools of the selected cell, the actions under a table or a figure, the kept row, the captured outputs,
 * the failed cell's `Go to line` and the cell the agent wrote. What the server does not record is drawn,
 * said so in words (ADR-0043); the controls that have no method are `aria-disabled` with their reason.
 * Both themes run (the projects `light` and `dark`).
 */
const CELL = /^(Code|Markdown|Raw) cell/;
const cells = (page: Page) => page.getByRole("region", { name: CELL });
const REASON = /^Not yet available: .+/;

async function open(page: Page, app: Parameters<typeof openApp>[1], theme: string) {
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await watch(page, app.origin);
  await openApp(page, app, "#/notebook");
  await page.getByRole("tree", { name: "Notebooks", exact: true }).getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
  await expect(cells(page)).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
}

async function unavailable(control: ReturnType<Page["locator"]>) {
  await expect(control).toHaveAttribute("aria-disabled", "true");
  await expect(control).toHaveAttribute("title", REASON);
}

test("each cell is named as the mockup names it, and says what is not recorded", async ({ page, app }, info) => {
  await seedNotebookParity(app);
  await open(page, app, info.project.name);
  const markdown = page.getByRole("region", { name: "Markdown cell" });
  await expect(markdown).toHaveCount(1);
  await expect(markdown.getByText("Markdown", { exact: true })).toBeVisible();
  await expect(markdown.getByRole("textbox", { name: "Markdown source" })).toBeVisible();
  // A Markdown cell has no run badge, usage or files.
  await expect(markdown.locator(".run-meta, .touched")).toHaveCount(0);

  const first = page.getByRole("region", { name: "Code cell, run 1" });
  await expect(first.getByRole("button", { name: "Run cell" })).toBeVisible();
  await expect(first.locator(".count")).toHaveText("[1]");
  await expect(first.getByRole("textbox", { name: "Python source" })).toBeVisible();
  const meta = first.locator(".run-meta");
  await expect(meta.locator(".run-badge")).toContainText("Run not recorded");
  await expect(meta.locator(".run-badge")).toHaveAttribute("title", REASON);
  await expect(meta.locator(".run-badge .state")).toContainText("ucceeded");
  await expect(meta.locator(".chip.env-chip")).toContainText("environment not recorded");
  await expect(meta.locator(".chip.env-chip")).toHaveAttribute("title", REASON);
  await expect(meta.locator(".cell-usage")).toContainText("not recorded");
  await expect(first.getByRole("group", { name: "Files this run touched" })).toContainText("not recorded");
  // The word keeps the mockup's lower case in what is drawn and its capital in what is read.
  await expect(meta.locator(".run-badge .state .words")).toHaveCSS("text-transform", "none");
  // Only the selected cell carries the tools.
  await expect(first.getByRole("toolbar", { name: "Cell actions" })).toHaveCount(0);
  // The table output: its actions are drawn, unavailable.
  const table = first.getByRole("group", { name: "Actions for this table output" });
  await unavailable(table.getByRole("button", { name: "Make a note from this table" }));
  await unavailable(table.getByRole("button", { name: "Make a reference from this table" }));
  await expect(table.getByRole("button", { name: "Make a note from this table" })).toHaveText("Make a note");
  await expect(table.getByRole("button", { name: "Make a reference from this table" })).toHaveText("Make a reference");

  const second = page.getByRole("region", { name: "Code cell, run 2" });
  await expect(second).toBeVisible();
  const figure = second.getByRole("group", { name: "Actions for this figure output" });
  await unavailable(figure.getByRole("button", { name: "Make a note from this figure" }));
  await unavailable(figure.getByRole("button", { name: "Make a reference from this figure" }));
  const kept = second.getByRole("group", { name: "Kept as artifact" });
  await expect(kept).toContainText("Kept as artifact");
  await expect(kept).toContainText("not recorded");
  await expect(kept.locator(".run-badge")).toBeVisible();
  const captured = second.getByRole("group", { name: "Outputs captured with this run" });
  await expect(captured).toContainText("Outputs are captured with the run. Nothing is in the ledger until you keep it.");
  await expect(captured).toContainText("not yet available");
  // An SVG output is never inlined: only the stored text alternative is shown.
  await expect(second.locator(".out .plot svg")).toHaveCount(0);
  await expect(second.getByRole("group", { name: "Output of cell 3" })).toContainText("S–N curve of 46 coupons");

  const agent = page.getByRole("region", { name: "Code cell written by the agent, not run" });
  await expect(agent).toHaveClass(/is-agent/);
  await expect(agent.locator(".count")).toHaveText("[ ]");
  await expect(agent.locator(".cell-state")).toContainText("not run");
  await expect(agent.locator(".chip-agent")).toHaveText("Written by the agent");
  await expect(agent.locator(".agent-note")).toContainText("Nothing is kept until you keep it.");
  await expect(agent.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  await expect(agent.getByRole("button", { name: "Edit", exact: true })).toBeEnabled();
  await expect(agent.getByRole("button", { name: "Discard", exact: true })).toBeEnabled();
  await expect(agent.getByRole("textbox", { name: "Python source, proposed by the agent" })).toBeVisible();
  // Not run: no run badge, usage or outputs.
  await expect(agent.locator(".run-meta, .touched, .out")).toHaveCount(0);
});

test("the selected cell is named so and carries the tools; the unavailable ones say why", async ({ page, app }, info) => {
  await seedNotebookParity(app);
  await open(page, app, info.project.name);
  const second = cells(page).nth(2);
  await second.getByRole("textbox", { name: "Python source" }).click();
  const selected = page.getByRole("region", { name: "Code cell, run 2, selected" });
  await expect(selected).toBeVisible();
  await expect(selected).toHaveClass(/is-selected/);
  const tools = selected.getByRole("toolbar", { name: "Cell actions" });
  await expect(tools.getByRole("button")).toHaveText(["", "", "", "", "Make a note", "", ""]);
  await expect(tools.getByRole("button")).toHaveCount(7);
  for (const name of ["Run cell", "Move cell up", "Move cell down", "Duplicate cell", "Delete cell"])
    await expect(tools.getByRole("button", { name })).toBeEnabled();
  await unavailable(tools.getByRole("button", { name: "Make a note from this cell" }));
  // Clicking an unavailable control does nothing.
  await tools.getByRole("button", { name: "Make a note from this cell" }).click({ force: true });
  await expect(cells(page)).toHaveCount(4);
});

test("Duplicate cell, Move, Clear output, Delete and the agent's Edit and Discard still act", async ({ page, app }, info) => {
  await seedNotebookParity(app);
  await open(page, app, info.project.name);
  const sourceOf = (n: number) => cells(page).nth(n).locator(".cm-content");
  await cells(page).nth(2).getByRole("textbox", { name: "Python source" }).click();
  await page.getByRole("toolbar", { name: "Cell actions" }).getByRole("button", { name: "Duplicate cell" }).click();
  await expect(cells(page)).toHaveCount(5);
  // The copy follows the cell, takes its source and has not run: no count, no outputs.
  const copy = page.getByRole("region", { name: "Code cell, not run, selected" });
  await expect(copy).toBeVisible();
  await expect(copy.locator(".out")).toHaveCount(0);
  await expect(sourceOf(3)).toContainText("valid = coupons");
  await expect(page.getByRole("region", { name: "Code cell, run 2" })).toHaveCount(1);
  await expect(page.getByRole("complementary", { name: "Dock, collapsed" }).getByRole("button", { name: /^Open the Agent panel, 1 cell waiting$/ })).toBeVisible();

  // Move down, then Clear output on the original, then Delete the copy.
  const tools = page.getByRole("toolbar", { name: "Cell actions" });
  await tools.getByRole("button", { name: "Move cell up" }).click();
  await expect(page.getByRole("region", { name: "Code cell, not run, selected" })).toBeVisible();
  await expect(cells(page).nth(2)).toHaveAccessibleName("Code cell, not run, selected");
  await tools.getByRole("button", { name: "Delete cell" }).click();
  await expect(cells(page)).toHaveCount(4);

  await cells(page).nth(2).getByRole("textbox", { name: "Python source" }).click();
  await page.getByRole("toolbar", { name: "Cell actions" }).getByRole("button", { name: "Clear output" }).click();
  await expect(cells(page).nth(2).locator(".out")).toHaveCount(0);

  // The agent's cell: Edit puts the cursor in it, Discard removes it.
  const agent = page.getByRole("region", { name: /^Code cell written by the agent, not run/ });
  await agent.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(agent.getByRole("textbox", { name: "Python source, proposed by the agent" })).toBeFocused();
  await agent.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(cells(page)).toHaveCount(3);
  await expect(page.getByRole("region", { name: /written by the agent/ })).toHaveCount(0);
});

test.describe("with a kernel", () => {
  test.use({ kernel: fakeKernel });

  test("running a cell names its state in the badge; the agent's Run runs it and drops the agent bar", async ({ page, app }, info) => {
    await seedNotebookParity(app);
    await open(page, app, info.project.name);
    const agent = page.getByRole("region", { name: /^Code cell written by the agent, not run/ });
    await agent.getByRole("button", { name: "Run", exact: true }).click();
    const ran = cells(page).nth(3);
    await expect(ran.getByRole("status")).toContainText("ailed");
    await expect(ran.locator(".chip-agent")).toHaveCount(0);
    await expect(ran.locator(".run-badge")).toContainText("Run not recorded");
    await expect(ran.locator(".cell-state")).toHaveAttribute("title", /^Failed; Not yet available: .+/);
    await expect(ran).not.toHaveClass(/is-agent/);
  });

  test("a failed cell says so in its name, its output names the error and Go to line says the error names no line", async ({ page, app }, info) => {
    await seedNotebookParity(app);
    await open(page, app, info.project.name);
    // The fake kernel raises ValueError for a source that holds `polyfit`: the fit cell (cell 3 of the file).
    const boom = cells(page).nth(2);
    await boom.getByRole("button", { name: "Run cell" }).first().click();
    await expect(boom.getByRole("status")).toContainText("ailed");
    await expect(boom).toHaveAccessibleName(/, failed/);
    await expect(boom.locator(".cell-state.is-fail")).toBeVisible();
    const output = boom.getByRole("group", { name: "Output of cell 3" });
    await expect(output.locator(".out-text.is-error")).toContainText("ValueError");
    // The fake kernel's traceback names no frame of the cell, so there is no line to go to.
    const go = output.getByRole("button", { name: /^Go to line/ });
    await expect(go).toHaveAttribute("aria-disabled", "true");
    await expect(go).toHaveAttribute("title", "Not available: the error does not name a line");
  });
});
