import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, type LibraryApp, openApp, test } from "./library-app.ts";
import { seedNotebookParity } from "./notebook-parity.ts";

/**
 * What a run leaves in its cell (ADR-0044 decision 5, ADR-0043): its count in the gutter, its measured use
 * under it, both saved with the file, so that a reload says the same. The kernel here reports a fixed
 * count and use, as the Python kernel does with what it measures.
 */
const reporting = {
  ...fakeKernel,
  lastRun: () => ({ executionCount: 7, wallSeconds: 1.5, cpuSeconds: 1, peakRssKb: 2048 }),
};

const CELL = /^(Code|Markdown|Raw) cell/;
const cell = (page: Page, n: number) => page.getByRole("region", { name: CELL }).nth(n - 1);
const disk = (app: LibraryApp) =>
  JSON.parse(readFileSync(join(app.fixture.projectDir, app.fixture.notebook), "utf8")) as {
    cells: { id?: string; execution_count?: number | null; metadata: Record<string, unknown> }[];
  };

test.describe("a run's count and use", () => {
  test.use({ kernel: reporting });

  test("show under the cell, are saved with the file and come back after a reload", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("region", { name: CELL })).toHaveCount(3);
    await cell(page, 2).getByRole("button", { name: "Run cell" }).first().click();
    await expect(cell(page, 2).getByRole("status").filter({ hasText: "Succeeded" })).toBeVisible();
    await expect(cell(page, 2).locator(".count")).toHaveText("[7]");
    await expect(cell(page, 2).locator(".cell-usage")).toHaveText("1.5 s · 1.0 s CPU · 2 MiB peak");
    await expect(cell(page, 2).locator(".cell-state")).toContainText("1.5 s");
    await expect(cell(page, 2)).toHaveAccessibleName(/run 7/);

    // The run saved itself (ADR-0051): the file holds the count and the use, and nothing else changed in the cell.
    await expect
      .poll(() => disk(app).cells.find((c) => c.id === "load")?.execution_count)
      .toBe(7);
    const stored = disk(app).cells.find((c) => c.id === "load");
    expect(stored?.metadata).toMatchObject({
      kinquiria: { run: { wallSeconds: 1.5, cpuSeconds: 1, peakRssKb: 2048 } },
    });

    await page.reload();
    await openApp(page, app, "#/notebook");
    await expect(cell(page, 2)).toHaveAccessibleName(/run 7/);
    await expect(cell(page, 2).locator(".cell-usage")).toHaveText("1.5 s · 1.0 s CPU · 2 MiB peak");
    await expect(page.getByRole("toolbar", { name: "Notebook actions" })).toContainText(
      "2 of 2 code cells run",
    );
  });
});

const touching = {
  ...fakeKernel,
  lastRun: () => ({
    executionCount: 3,
    wallSeconds: 0.2,
    cpuSeconds: 0.1,
    peakRssKb: 4096,
    files: {
      via: "python-audit-hook" as const,
      entries: [
        { path: "data/coupons.csv", role: "read" as const, bytes: 3174, mtime: "2026-12-18T09:14:02Z" },
        { path: "fit-params.json", role: "written" as const, bytes: 412, mtime: "2026-12-18T09:31:40Z" },
        { path: "data/missing.csv", role: "read" as const },
      ],
      dropped: 4,
    },
  }),
};

test.describe("the files a run read and wrote (ADR-0043)", () => {
  test.use({ kernel: touching });

  test("are listed under the cell with their role, say what they cannot see, are saved with the file and come back after a reload", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/notebook");
    await cell(page, 2).getByRole("button", { name: "Run cell" }).first().click();
    const files = cell(page, 2).getByRole("group", { name: "Files this run touched" });
    await expect(files.locator(".touch")).toHaveCount(4);
    await expect(files.locator(".touch").nth(0)).toHaveText("data/coupons.csvread");
    await expect(files.locator(".touch").nth(0)).toHaveAttribute("title", "3.1 KiB, modified 2026-12-18T09:14:02Z");
    await expect(files.locator(".touch").nth(1)).toHaveText("fit-params.jsonwritten");
    await expect(files.locator(".touch").nth(2)).toHaveAttribute("title", "The file was not there when the run ended");
    await expect(files.locator(".touch").nth(3)).toHaveText("and 4 more not listed");
    await expect(files).toHaveAttribute("title", /subprocess or native code/);

    await expect
      .poll(() => disk(app).cells.find((c) => c.id === "load")?.metadata)
      .toMatchObject({ kinquiria: { run: { files: { via: "python-audit-hook", dropped: 4 } } } });

    await page.reload();
    await openApp(page, app, "#/notebook");
    await expect(
      cell(page, 2).getByRole("group", { name: "Files this run touched" }).locator(".touch"),
    ).toHaveCount(4);
  });
});

test("the open notebooks come back after a reload, the shown one still shown", async ({
  page,
  app,
}) => {
  await seedNotebookParity(app);
  await openApp(page, app, "#/notebook");
  const tree = page.getByRole("tree", { name: "Notebooks", exact: true });
  await tree.getByRole("treeitem", { name: /^coupon-cleaning/ }).click();
  await tree.getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
  await expect(page.getByRole("tab", { name: /^fatigue-sn-fit\.ipynb/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("tab", { name: /^coupon-cleaning\.ipynb/ }).click();
  await page.getByRole("img", { name: "Close fatigue-sn-fit.ipynb" }).click();
  await tree.getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
  await page.getByRole("tab", { name: /^coupon-cleaning\.ipynb/ }).click();

  await page.reload();
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("tablist", { name: "Open notebooks" }).getByRole("tab")).toHaveCount(2);
  await expect(page.getByRole("tab", { name: /^coupon-cleaning\.ipynb/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a notebook that is closed stays closed after a reload", async ({ page, app }) => {
  await seedNotebookParity(app);
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("tablist", { name: "Open notebooks" }).getByRole("tab")).toHaveCount(1);
  const only = await page.getByRole("tablist", { name: "Open notebooks" }).getByRole("tab").innerText();
  const name = only.trim().replace(/\s+/g, " ");
  await page.getByRole("img", { name: `Close ${name.split(" ")[0]}` }).click();
  await expect(page.getByRole("tablist", { name: "Open notebooks" }).getByRole("tab")).toHaveCount(0);
  await page.reload();
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("tablist", { name: "Open notebooks" }).getByRole("tab")).toHaveCount(0);
});
