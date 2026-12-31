import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { menu } from "./analysis-parity.ts";
import { sourceOf } from "./notebook-cells.ts";

/**
 * The Notebooks "New notebook" in the menu of the side panel's + (ADR-0050): it makes `Untitled.ipynb` (then `Untitled-2.ipynb`...) in the folder new notebooks go in (`analysis/`, ADR-0067 d.5)
 * with one empty code cell, lists it and opens it in a tab. It has no name
 * dialog: the person renames it in its row, as in Files.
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

test("a notebook is renamed in its row: its tab, what is not saved and its place in the list go on", async ({ page, app }) => {
  await openApp(page, app, "#/notebook");
  await menu(page, "New", "New notebook");
  const row = (name: string) => tree(page).getByRole("link", { name, exact: true });
  await expect(cells(page).first().getByRole("textbox", { name: "Python source" })).toBeFocused();
  await page.keyboard.type("answer = 42");
  await expect(page.locator(".mod-dot")).toHaveCount(1);

  // Esc leaves it as it was, and the keyboard on its row.
  await row("Untitled").focus();
  await page.keyboard.press("F2");
  const field = page.getByRole("textbox", { name: "Rename Untitled.ipynb" });
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row("Untitled")).toBeFocused();

  // The name without its extension is selected; one that is taken is refused there.
  const [taken] = await tree(page).getByRole("link").evaluateAll((all) => all.map((one) => one.getAttribute("data-path")).filter((path) => path?.startsWith("analysis/") && !path.includes("Untitled")));
  await row("Untitled").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Rename…/ }).click();
  if (taken) {
    await field.fill(taken.slice("analysis/".length));
    await page.keyboard.press("Enter");
    await expect(tree(page).getByRole("alert")).toContainText(taken.slice("analysis/".length));
  }
  await field.fill("scaling.ipynb");
  await page.keyboard.press("Enter");
  await expect(row("scaling")).toBeFocused();
  await expect(tab(page, "scaling.ipynb")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Untitled.ipynb")).toHaveCount(0);
  await expect(page.locator(".mod-dot")).toHaveCount(1);
  expect(existsSync(disk(app, "analysis/Untitled.ipynb"))).toBe(false);
  await sourceOf(cells(page).first()).click();
  await page.keyboard.press("Control+S");
  await expect(page.locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(disk(app, "analysis/scaling.ipynb"), "utf8")).toContain("answer = 42");

  // The row takes the person to the file, where the rest is.
  await row("scaling").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show in Files" }).click();
  await expect(page.getByRole("treeitem", { name: /scaling\.ipynb/ })).toBeVisible();
});

test("a new script whose editor comes late does not take the keyboard from a name that is being written", async ({
  page,
  app,
}) => {
  await openApp(page, app, "#/notebook");
  // The editor is a part of its own: it comes when its name is already being written.
  let come = () => {};
  const late = new Promise<void>((done) => {
    come = done;
  });
  await page.route(/monaco|[Ee]ditor.*\.js/, async (route) => {
    await late;
    await route.continue();
  });
  await menu(page, "New", "New script");
  const scripts = page.getByRole("list", { name: "Scripts", exact: true });
  await scripts.getByRole("link", { name: "Untitled.py" }).focus();
  await page.keyboard.press("F2");
  const field = page.getByRole("textbox", { name: "Rename Untitled.py" });
  await field.fill("fit.py");
  await expect(page.locator(".monaco-editor")).toHaveCount(0);
  come();
  await expect(page.locator(".monaco-editor").first()).toBeVisible();
  await page.waitForTimeout(200);
  await expect(field).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(scripts.getByRole("link", { name: "fit.py" })).toBeFocused();
});

test("a script is renamed in its row, and goes on in its tab", async ({ page, app }) => {
  await openApp(page, app, "#/notebook");
  await menu(page, "New", "New script");
  await expect(tab(page, "Untitled.py")).toHaveAttribute("aria-selected", "true");
  // The editor of a new script takes the keyboard when it comes.
  await expect(page.locator(".monaco-editor textarea, .monaco-editor .native-edit-context").first()).toBeFocused();
  const scripts = page.getByRole("list", { name: "Scripts", exact: true });
  await scripts.getByRole("link", { name: "Untitled.py" }).focus();
  await page.keyboard.press("F2");
  await page.getByRole("textbox", { name: "Rename Untitled.py" }).fill("fit.py");
  await page.keyboard.press("Enter");
  await expect(scripts.getByRole("link", { name: "fit.py" })).toBeFocused();
  await expect(tab(page, "fit.py")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Untitled.py")).toHaveCount(0);
});
