import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { menu } from "./analysis-parity.ts";
import { sourceOf } from "./notebook-cells.ts";

/**
 * The Notebooks "New notebook" in the menu of the side panel's + (ADR-0050): it makes `Untitled.ipynb` (then `Untitled-2.ipynb`...) in the folder new notebooks go in (`analysis/`, ADR-0067 d.5)
 * with one empty code cell, lists it and opens it in a tab. The mockup draws no name
 * dialog, so the person renames later (not built).
 */
const cells = (page: Page) => page.getByRole("region", { name: /^(Code|Text|Plain text) cell/ });
const tab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "Open files" }).getByRole("tab", { name: new RegExp(`^${name.replace(".", "\\.")}`) });
const tree = (page: Page) => page.getByRole("list", { name: "Notebooks", exact: true });
const disk = (app: LibraryApp, name: string) => join(app.fixture.projectDir, name);

test("New notebook makes an untitled notebook and opens it; again makes Untitled-2; both survive a reload", async ({ page, app }, info) => {
  await openApp(page, app, "#/notebook");
  const create = () => menu(page, "New", "New notebook");

  await create();
  await expect(tab(page, "Untitled.ipynb")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("main", { name: "Notebook Untitled" })).toBeVisible();
  await expect(cells(page)).toHaveCount(1);
  await expect(sourceOf(cells(page).first())).toBeVisible();
  if (process.env.NC_OUT) await page.screenshot({ path: join(process.env.NC_OUT, `${info.project.name}.png`) });
  const first = JSON.parse(readFileSync(disk(app, "analysis/Untitled.ipynb"), "utf8"));
  expect(first.cells).toHaveLength(1);
  expect(first.cells[0]).toMatchObject({ cell_type: "code", source: "", execution_count: null, outputs: [] });

  await create();
  await expect(tab(page, "Untitled-2.ipynb")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Untitled.ipynb")).toHaveAttribute("aria-selected", "false");
  expect(existsSync(disk(app, "analysis/Untitled-2.ipynb"))).toBe(true);

  // The person is writing in the new cell already.
  await expect(cells(page).first().getByRole("textbox", { name: "Python source" })).toBeFocused();
  await page.keyboard.type("answer = 42");
  await page.keyboard.press("Control+S");
  await expect(page.locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(disk(app, "analysis/Untitled-2.ipynb"), "utf8")).toContain("answer = 42");

  await page.reload();
  await expect(tree(page).getByRole("link", { name: /^Untitled/ })).toHaveCount(2);
  await expect(tree(page).getByRole("link", { name: /^Untitled-2/ })).toBeVisible();
});
