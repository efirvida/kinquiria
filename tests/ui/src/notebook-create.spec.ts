import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { openEditor, sourceOf } from "./notebook-cells.ts";

/**
 * The Notebooks screen's "New notebook" button (ADR-0050): it makes `untitled.ipynb` (then `untitled-2.ipynb`...) in the folder new notebooks go in (`analysis/`, ADR-0067 d.5)
 * with one empty code cell, lists it and opens it in a tab. The mockup draws no name
 * dialog, so the person renames later (not built).
 */
const cells = (page: Page) => page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ });
const tab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "Open notebooks" }).getByRole("tab", { name: new RegExp(`^${name.replace(".", "\\.")}`) });
const tree = (page: Page) => page.getByRole("tree", { name: "Notebooks", exact: true });
const disk = (app: LibraryApp, name: string) => join(app.fixture.projectDir, name);

test("New notebook makes an untitled notebook and opens it; again makes untitled-2; both survive a reload", async ({ page, app }, info) => {
  await openApp(page, app, "#/notebook");
  const button = page.getByRole("complementary", { name: "Notebooks side panel" }).getByRole("button", { name: "New notebook" });
  await expect(button).toBeVisible();
  await expect(button).not.toHaveAttribute("aria-disabled", "true");

  await button.click();
  await expect(tab(page, "untitled.ipynb")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("main", { name: "Notebook untitled" })).toBeVisible();
  await expect(cells(page)).toHaveCount(1);
  await expect(sourceOf(cells(page).first())).toBeVisible();
  if (process.env.NC_OUT) await page.screenshot({ path: join(process.env.NC_OUT, `${info.project.name}.png`) });
  const first = JSON.parse(readFileSync(disk(app, "analysis/untitled.ipynb"), "utf8"));
  expect(first.cells).toHaveLength(1);
  expect(first.cells[0]).toMatchObject({ cell_type: "code", source: "", execution_count: null, outputs: [] });

  await button.click();
  await expect(tab(page, "untitled-2.ipynb")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "untitled.ipynb")).toHaveAttribute("aria-selected", "false");
  expect(existsSync(disk(app, "analysis/untitled-2.ipynb"))).toBe(true);

  await openEditor(cells(page).first());
  await page.keyboard.type("answer = 42");
  await page.keyboard.press("Control+S");
  await expect(page.getByRole("img", { name: "Unsaved changes" })).toHaveCount(0);
  expect(readFileSync(disk(app, "analysis/untitled-2.ipynb"), "utf8")).toContain("answer = 42");

  await page.reload();
  await expect(tree(page).getByRole("treeitem", { name: /^untitled\b/ })).toHaveCount(2);
  await expect(tree(page).getByRole("treeitem", { name: /^untitled-2/ })).toBeVisible();
});
