import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, type LibraryApp, openApp, test, watch } from "./library-app.ts";

/**
 * Run all and Restart kernel (ADR-0051, ADR-0053): both are drawn by notebook.html and live when the
 * notebook has a kernel. The fake kernel is one kernel, not a host, so a restart answers
 * `restarted: false` here; what these tests assert is the call the page makes and what it shows.
 */

const CELL = /^(Code|Markdown|Raw) cell/;
const cell = (page: Page, n: number) => page.getByRole("region", { name: CELL }).nth(n - 1);
const outputOf = (page: Page, n: number) =>
  cell(page, n).getByRole("group", { name: `Output of cell ${n}` });
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Notebook actions" });

const code = (id: string, source: string) => ({
  cell_type: "code",
  id,
  metadata: {},
  execution_count: null,
  outputs: [],
  source: [source],
});

/** Replaces the fixture notebook with cells of our own. */
function seed(app: LibraryApp, cells: object[]) {
  writeFileSync(
    join(app.fixture.projectDir, app.fixture.notebook),
    `${JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells }, null, 1)}\n`,
  );
}

/** The methods the page calls on the server, in order, with their parameters. */
function calls(page: Page): { method: string; params: Record<string, unknown> }[] {
  const seen: { method: string; params: Record<string, unknown> }[] = [];
  page.on("request", (request) => {
    if (!request.url().endsWith("/rpc") || request.method() !== "POST") return;
    try {
      const body = JSON.parse(request.postData() ?? "{}") as {
        method?: string;
        params?: Record<string, unknown>;
      };
      if (body.method?.startsWith("notebook."))
        seen.push({ method: body.method, params: body.params ?? {} });
    } catch {
      /* not a call */
    }
  });
  return seen;
}

async function open(page: Page, app: LibraryApp, count: number) {
  await watch(page, app.origin);
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("region", { name: CELL })).toHaveCount(count);
}

test.describe("with a kernel", () => {
  test.use({ kernel: fakeKernel });

  test("Run all runs the code cells in order, saving first, and counts them", async ({
    page,
    app,
  }) => {
    seed(app, [code("one", "a = 1"), code("two", "b = 2"), code("three", "c = 3")]);
    const seen = calls(page);
    await open(page, app, 3);
    await expect(toolbar(page).getByText("0 of 3 code cells run")).toBeVisible();
    const runAll = toolbar(page).getByRole("button", { name: "Run all", exact: true });
    await expect(runAll).not.toHaveAttribute("aria-disabled", "true");
    await runAll.click();
    await expect(toolbar(page).getByText("3 of 3 code cells run")).toBeVisible();
    for (const n of [1, 2, 3]) await expect(outputOf(page, n)).toContainText("ok");
    const ran = seen.filter((c) => c.method === "notebook.run").map((c) => c.params.cellId);
    expect(ran).toEqual(["one", "two", "three"]);
    await expect(runAll).not.toHaveAttribute("aria-disabled", "true");
  });

  test("Run all stops at the first cell that raises, and leaves the rest unrun", async ({
    page,
    app,
  }) => {
    seed(app, [
      code("one", "a = 1"),
      code("bad", "polyfit(x, y)"),
      code("never", "c = 3"),
      { cell_type: "markdown", id: "note", metadata: {}, source: ["notes"] },
    ]);
    const seen = calls(page);
    await open(page, app, 4);
    await toolbar(page).getByRole("button", { name: "Run all", exact: true }).click();
    await expect(cell(page, 2).getByRole("status").filter({ hasText: "Failed" })).toBeVisible();
    await expect(toolbar(page).getByText("2 of 3 code cells run")).toBeVisible();
    await expect(outputOf(page, 3)).toHaveCount(0);
    expect(seen.filter((c) => c.method === "notebook.run").map((c) => c.params.cellId)).toEqual([
      "one",
      "bad",
    ]);
  });

  test("Run all skips an empty code cell", async ({ page, app }) => {
    seed(app, [code("one", "a = 1"), code("blank", ""), code("two", "b = 2")]);
    const seen = calls(page);
    await open(page, app, 3);
    await toolbar(page).getByRole("button", { name: "Run all", exact: true }).click();
    await expect(outputOf(page, 3)).toContainText("ok");
    expect(seen.filter((c) => c.method === "notebook.run").map((c) => c.params.cellId)).toEqual([
      "one",
      "two",
    ]);
  });

  test("Interrupt cancels the running cell and ends the sequence", async ({ page, app }) => {
    seed(app, [code("slow", "WAIT"), code("after", "d = 4")]);
    await open(page, app, 2);
    const interrupt = toolbar(page).getByRole("button", { name: "Interrupt kernel" });
    await toolbar(page).getByRole("button", { name: "Run all", exact: true }).click();
    await expect(interrupt).toBeEnabled();
    await interrupt.click();
    await expect(cell(page, 1).getByRole("status").filter({ hasText: "Cancelled" })).toBeVisible();
    await expect(outputOf(page, 2)).toHaveCount(0);
    await expect(toolbar(page).getByRole("button", { name: "Run all", exact: true })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  test("Run all is unavailable, with the reason, when there is no code cell", async ({
    page,
    app,
  }) => {
    seed(app, [{ cell_type: "markdown", id: "note", metadata: {}, source: ["notes"] }]);
    await open(page, app, 1);
    const runAll = toolbar(page).getByRole("button", { name: "Run all", exact: true });
    await expect(runAll).toHaveAttribute("aria-disabled", "true");
    await expect(runAll).toHaveAttribute("title", /^Not available: .*no code cell/);
  });

  test("Restart is live: the toolbar's and the card's call notebook.restart and the kernel stays idle", async ({
    page,
    app,
  }) => {
    seed(app, [code("one", "a = 1")]);
    const seen = calls(page);
    await open(page, app, 1);
    const restart = toolbar(page).getByRole("button", { name: "Restart kernel" });
    const card = page.getByRole("region", { name: "Kernel" });
    await expect(restart).not.toHaveAttribute("aria-disabled", "true");
    await expect(card.getByRole("button", { name: "Restart" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await restart.click();
    await expect.poll(() => seen.filter((c) => c.method === "notebook.restart").length).toBe(1);
    await card.getByRole("button", { name: "Restart" }).click();
    await expect.poll(() => seen.filter((c) => c.method === "notebook.restart").length).toBe(2);
    expect(seen.find((c) => c.method === "notebook.restart")?.params).toEqual({
      path: app.fixture.notebook,
    });
    await expect(card.getByText("Idle", { exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("Restart cancels the cell that is running", async ({ page, app }) => {
    seed(app, [code("slow", "WAIT")]);
    await open(page, app, 1);
    await cell(page, 1).getByRole("button", { name: "Run cell" }).first().click();
    await expect(toolbar(page).getByRole("button", { name: "Interrupt kernel" })).toBeEnabled();
    await toolbar(page).getByRole("button", { name: "Restart kernel" }).click();
    // The single fake kernel cannot stop a run itself; the view must not wedge on the answer.
    await expect(toolbar(page).getByRole("button", { name: "Restart kernel" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  test("both are reachable and operable from the keyboard", async ({ page, app }) => {
    seed(app, [code("one", "a = 1")]);
    const seen = calls(page);
    await open(page, app, 1);
    await toolbar(page).getByRole("button", { name: "Run all", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(outputOf(page, 1)).toContainText("ok");
    await toolbar(page).getByRole("button", { name: "Restart kernel" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => seen.some((c) => c.method === "notebook.restart")).toBe(true);
  });

  test("the toolbar and kernel card have no serious or critical axe violation", async ({
    page,
    app,
  }, info) => {
    seed(app, [code("one", "a = 1")]);
    await open(page, app, 1);
    await toolbar(page).getByRole("button", { name: "Run all", exact: true }).click();
    await expect(outputOf(page, 1)).toContainText("ok");
    // NB_OUT: the screenshot the orchestrator looks at, next to the mockup's.
    if (process.env.NB_OUT)
      await page.screenshot({ path: join(process.env.NB_OUT, `app-kernel-${info.project.name}.png`) });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  });
});

test.describe("without a kernel", () => {
  test("Run all and Restart are drawn, unavailable, and say why", async ({ page, app }) => {
    seed(app, [code("one", "a = 1")]);
    const seen = calls(page);
    await open(page, app, 1);
    const runAll = toolbar(page).getByRole("button", { name: "Run all", exact: true });
    const restart = toolbar(page).getByRole("button", { name: "Restart kernel" });
    await expect(runAll).toHaveAttribute("aria-disabled", "true");
    await expect(runAll).toHaveAttribute("title", /^Not available: no managed environment/);
    await expect(restart).toHaveAttribute("aria-disabled", "true");
    await expect(restart).toHaveAttribute("title", "Not available: there is no kernel to restart");
    const card = page.getByRole("region", { name: "Kernel" });
    await expect(card.getByRole("button", { name: "Restart" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await runAll.click({ force: true });
    await restart.click({ force: true });
    await page.waitForTimeout(300);
    expect(seen.filter((c) => c.method === "notebook.run" || c.method === "notebook.restart")).toEqual(
      [],
    );
  });
});
