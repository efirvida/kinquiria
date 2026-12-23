import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, type LibraryApp, openApp, test } from "./library-app.ts";
import { closeMark } from "./notebook-cells.ts";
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

const CELL = /^(Code|Text|Plain text) cell/;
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
    await expect(cell(page, 2).locator(".count")).toHaveText("[7]");
    const time = cell(page, 2).getByRole("button", { name: "Finished in 1.5 s. Run details" });
    await expect(time).toHaveAttribute("aria-expanded", "false");
    await time.click();
    const details = cell(page, 2).getByRole("group", { name: "Run details of cell 2" });
    await expect(details).toContainText("1.5 s, 1.0 s of processor, 2 MB of memory");
    await expect(details).toContainText("by you");
    await time.click();
    await expect(details).toHaveCount(0);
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
    await time.click();
    await expect(details).toContainText("1.5 s, 1.0 s of processor, 2 MB of memory");
  });
});

const closeTab = async (page: Page, name: string) => {
  await page.getByRole("tab", { name: new RegExp(`^${name}`) }).hover();
  await closeMark(page, name).click();
};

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

  test("are listed in the details of the run, say what they cannot see, are saved with the file and come back after a reload", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/notebook");
    await cell(page, 2).getByRole("button", { name: "Run cell" }).first().click();
    const time = cell(page, 2).getByRole("button", { name: /Run details$/ });
    await time.click();
    const details = cell(page, 2).getByRole("group", { name: "Run details of cell 2" });
    const read = details.locator("dd").filter({ hasText: "coupons.csv" });
    await expect(read.locator(".files > span")).toHaveText(["data/coupons.csv", "data/missing.csv"]);
    await expect(read.getByTitle("The file was not there when the run ended")).toHaveText("data/missing.csv");
    await expect(details.locator("dd").filter({ hasText: "fit-params.json" })).toHaveText("fit-params.json");
    await expect(details).toContainText("4 more files are not listed. A file that another program opens is not seen here.");

    await expect
      .poll(() => disk(app).cells.find((c) => c.id === "load")?.metadata)
      .toMatchObject({ kinquiria: { run: { files: { via: "python-audit-hook", dropped: 4 } } } });

    await page.reload();
    await openApp(page, app, "#/notebook");
    await time.click();
    await expect(details.locator(".files > span")).toHaveCount(3);
  });
});

test("the open notebooks come back after a reload, the shown one still shown", async ({
  page,
  app,
}) => {
  await seedNotebookParity(app);
  await openApp(page, app, "#/notebook");
  const tree = page.getByRole("list", { name: "Notebooks", exact: true });
  await tree.getByRole("link", { name: /^coupon-cleaning/ }).click();
  await tree.getByRole("link", { name: /^fatigue-sn-fit/ }).click();
  await expect(page.getByRole("tab", { name: /^fatigue-sn-fit\.ipynb/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("tab", { name: /^coupon-cleaning\.ipynb/ }).click();
  await closeTab(page, "fatigue-sn-fit.ipynb");
  await tree.getByRole("link", { name: /^fatigue-sn-fit/ }).click();
  await page.getByRole("tab", { name: /^coupon-cleaning\.ipynb/ }).click();

  await page.reload();
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("tablist", { name: "Open files" }).getByRole("tab")).toHaveCount(2);
  await expect(page.getByRole("tab", { name: /^coupon-cleaning\.ipynb/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a notebook that is closed stays closed after a reload", async ({ page, app }) => {
  await seedNotebookParity(app);
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("tablist", { name: "Open files" }).getByRole("tab")).toHaveCount(1);
  const only = await page.getByRole("tablist", { name: "Open files" }).getByRole("tab").innerText();
  const name = only.trim().replace(/\s+/g, " ");
  await closeTab(page, name.split(" ")[0]!);
  await expect(page.getByRole("tablist", { name: "Open files" }).getByRole("tab")).toHaveCount(0);
  await page.reload();
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("tablist", { name: "Open files" }).getByRole("tab")).toHaveCount(0);
});
