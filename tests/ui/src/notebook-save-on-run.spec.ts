import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, type LibraryApp, openApp, test } from "./library-app.ts";

/** ADR-0051: a run saves the notebook as shown, then runs what was saved; a save that fails runs nothing. */

const file = (app: LibraryApp) => join(app.fixture.projectDir, app.fixture.notebook);
const disk = (app: LibraryApp) =>
  JSON.parse(readFileSync(file(app), "utf8")) as { cells: Record<string, unknown>[] };
const sourceOf = (cell: Record<string, unknown> | undefined) => [cell?.source ?? ""].flat().join("");

const CELL = /^(Code|Markdown|Raw) cell/;
const cell = (page: Page, n: number) => page.getByRole("region", { name: CELL }).nth(n - 1);
const runButton = (page: Page, n: number) =>
  cell(page, n).getByRole("button", { name: "Run cell" }).first();
const outputOf = (page: Page, n: number) =>
  cell(page, n).getByRole("group", { name: `Output of cell ${n}` });

async function openNotebook(page: Page, app: LibraryApp) {
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("region", { name: CELL })).toHaveCount(3);
}

/** The fixture's third cell raises (it fits a line); a PLOT comment makes the fake kernel draw a figure instead. */
async function typePlot(page: Page, n: number) {
  const source = cell(page, n).getByRole("textbox", { name: `Python source of cell ${n}` });
  await source.click();
  await expect(source).toBeFocused();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n# PLOT");
}

test.describe("a run saves first", () => {
  test.use({ kernel: fakeKernel });

  test("the cell runs as edited and the file holds the edit before it runs", async ({
    page,
    app,
  }) => {
    await openNotebook(page, app);
    expect(sourceOf(disk(app).cells[2])).not.toContain("PLOT");

    await typePlot(page, 3);
    // Not saved yet: the file still holds the old source.
    expect(sourceOf(disk(app).cells[2])).not.toContain("PLOT");

    await runButton(page, 3).click();
    // The fake kernel drew the figure, so it ran the edited source, not the one on disk before the click.
    await expect(outputOf(page, 3).getByRole("img")).toBeVisible();
    await expect(outputOf(page, 3)).not.toContainText("ValueError");
    expect(sourceOf(disk(app).cells[2])).toContain("# PLOT");
    // The run ended: its output was saved too (ADR-0051, decision 4).
    await expect
      .poll(() => JSON.stringify(disk(app).cells[2]?.outputs ?? []))
      .toContain("image/png");
    await expect(page.getByRole("img", { name: "Unsaved changes" })).toHaveCount(0);
  });

  test("a notebook with nothing unsaved runs as it is, and only the outputs are written when it ends", async ({ page, app }) => {
    await openNotebook(page, app);
    const before = disk(app).cells.map(sourceOf);
    await runButton(page, 2).click();
    await expect(outputOf(page, 2)).toContainText("reading coupons");
    await expect.poll(() => JSON.stringify(disk(app).cells[1]?.outputs)).toContain("reading coupons");
    expect(disk(app).cells.map(sourceOf)).toEqual(before);
  });

  test("two runs that end together each leave their outputs in the file, with no conflict", async ({
    page,
    app,
  }) => {
    await openNotebook(page, app);
    await typePlot(page, 3);
    await runButton(page, 2).click();
    await runButton(page, 3).click();
    await expect(outputOf(page, 2)).toContainText("reading coupons");
    await expect(outputOf(page, 3).getByRole("img")).toBeVisible();
    await expect
      .poll(() => {
        const cells = disk(app).cells;
        return [JSON.stringify(cells[1]?.outputs), JSON.stringify(cells[2]?.outputs)].join("|");
      })
      .toMatch(/reading coupons.*image\/png/);
    await expect(page.getByRole("img", { name: "Unsaved changes" })).toHaveCount(0);
    await expect(
      page.getByRole("alert").filter({ hasText: "The file changed outside the app" }),
    ).toHaveCount(0);
  });

  test("a conflict when a run ends shows the card and keeps the output on screen", async ({
    page,
    app,
  }) => {
    await openNotebook(page, app);
    const source = cell(page, 3).getByRole("textbox", { name: "Python source of cell 3" });
    await source.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("\n# WAIT");
    await runButton(page, 3).click();
    await expect(outputOf(page, 3)).toContainText("waiting");

    const theirs = disk(app);
    (theirs.cells[0] as { source: unknown }).source = ["# changed by someone else\n"];
    writeFileSync(file(app), `${JSON.stringify(theirs, null, 1)}\n`);
    await cell(page, 3).getByRole("button", { name: "Cancel run" }).click();
    await expect(cell(page, 3).getByRole("status").filter({ hasText: "Cancelled" })).toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: "The file changed outside the app" }),
    ).toBeVisible();
    await expect(outputOf(page, 3)).toContainText("waiting");
    expect(JSON.stringify(disk(app).cells[2]?.outputs ?? [])).not.toContain("waiting");
  });

  test("a file that changed outside the app stops the run and shows the conflict card", async ({
    page,
    app,
  }) => {
    await openNotebook(page, app);
    await typePlot(page, 3);

    const theirs = disk(app);
    (theirs.cells[0] as { source: unknown }).source = ["# changed by someone else\n"];
    writeFileSync(file(app), `${JSON.stringify(theirs, null, 1)}\n`);
    const conflict = page
      .getByRole("alert")
      .filter({ hasText: "The file changed outside the app" });
    await expect(conflict).toBeVisible({ timeout: 10_000 });

    await runButton(page, 3).click();
    await expect(conflict).toBeVisible();
    await expect(outputOf(page, 3).getByRole("img")).toHaveCount(0);
    await expect(cell(page, 3).getByRole("status")).toHaveCount(0);
    expect(sourceOf(disk(app).cells[2]), "our edit was not written").not.toContain("PLOT");
  });
});
