import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { button, choose, openFiles, strainField } from "./files-parity.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

/**
 * An HDF5 file in Files (ADR-0060, amendment of 2026-12-25; files-media.html#dataset): the tables of the file, the
 * first rows and columns of the chosen one, and why a table is not shown when it cannot be.
 */
test.use({ agent: { version: 1, steps: [] } });

async function seeded(app: LibraryApp): Promise<void> {
  const data = join(app.fixture.projectDir, "data");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "strain-field.h5"), await strainField(true));
  writeFileSync(join(data, "export.h5"), "time,strain\n0,0.0012\n");
}

const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });
const tables = (page: Page) => viewer(page).locator(".data-tree");
const table = (page: Page, name: string) => tables(page).getByRole("button", { name, exact: true });
const stage = (page: Page) => viewer(page).locator(".stage-doc");
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });

test("an HDF5 file opens from the tree with its tables, and the first of them is shown", async ({ page, app }) => {
  await seeded(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");

  await expect(tables(page)).toHaveAttribute("aria-label", "What is in the file");
  await expect(tables(page).getByRole("button")).toHaveText(["gauges", "run/strain", "run/time", "where"]);
  // The first table of the file is the one shown.
  await expect(table(page, "gauges")).toHaveAttribute("aria-pressed", "true");
  await expect(stage(page)).toContainText("gauges: 3 texts. Rows 1 to 3 are shown.");
  await expect(stage(page).locator("tbody tr")).toHaveText(["1root", "2mid-span", "3tip"]);

  await test.step("what the page says of the file", async () => {
    await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("HDF5");
    await dock(page).getByRole("tab", { name: "Details" }).click();
    await expect(dock(page)).toContainText(/4 tables, \d/);
  });

  await test.step("zero serious or critical axe violations", async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations
        .filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))
        .map((violation) => ({ rule: violation.id, elements: violation.nodes.map((node) => node.target) })),
    ).toEqual([]);
  });
  expect(seen.forbidden, "requests outside the static server").toEqual([]);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
});

test("choosing another table changes what is shown: its shape, and its first rows and columns", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");

  await table(page, "run/strain").click();
  await expect(table(page, "run/strain")).toHaveAttribute("aria-pressed", "true");
  await expect(table(page, "gauges")).toHaveAttribute("aria-pressed", "false");
  await expect(stage(page)).toHaveAttribute("aria-label", "run/strain");
  await expect(stage(page).locator("p.meta")).toHaveText("run/strain: 12,000 × 48 numbers. Rows 1 to 8, columns 1 to 4 are shown.");
  await expect(stage(page).locator("thead th")).toHaveText(["Row", "1", "2", "3", "4"]);
  await expect(stage(page).locator("tbody tr")).toHaveCount(8);
  await expect(stage(page).locator("tbody tr").first().locator("td")).toHaveText(["1", "0.00120", "0.00127", "0.00134", "0.00141"]);
  await expect(stage(page).locator("tbody tr").last().locator("td")).toHaveText(["8", "0.00337", "0.00344", "0.00351", "0.00358"]);

  await table(page, "run/time").click();
  await expect(stage(page)).toHaveAttribute("aria-label", "run/time");
  await expect(stage(page).locator("p.meta")).toHaveText("run/time: 12,000 numbers. Rows 1 to 8 are shown.");
  await expect(stage(page).locator("thead th")).toHaveText(["Row", "1"]);
  await expect(stage(page).locator("tbody tr").nth(1).locator("td")).toHaveText(["2", "0.01"]);
});

test("a table that cannot be shown says why, in the place of the table", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await table(page, "where").click();
  await expect(stage(page).locator("p.meta")).toHaveText("where holds values of a kind that cannot be shown as a table (reference).");
  await expect(stage(page).locator("table")).toHaveCount(0);
  // The others are still there to choose.
  await table(page, "run/time").click();
  await expect(stage(page).locator("table")).toBeVisible();
});

test("the file opens as its facts too, and a file that only has the name of one has no viewer", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await button(page, "More for this file").click();
  await choose(page, "Open as", "Facts about the file");
  await expect(tables(page)).toHaveCount(0);

  await openFiles(page, "data/export.h5");
  await expect(viewer(page).getByRole("heading", { name: "This file has no viewer" })).toBeVisible();
});

test("in Spanish the tables are said in Spanish", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/settings/appearance");
  await page.getByRole("combobox", { name: "Language of the interface" }).selectOption("es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await page.getByRole("navigation", { name: "Actividades" }).getByRole("link", { name: "Archivos" }).click();
  await page.getByRole("treeitem", { name: /^data/ }).click();
  await page.getByRole("treeitem", { name: /^strain-field\.h5/ }).click();
  const main = page.locator("main");
  await expect(main.locator(".data-tree")).toHaveAttribute("aria-label", "Qué hay en el archivo");
  await main.locator(".data-tree").getByRole("button", { name: "run/strain", exact: true }).click();
  await expect(main.locator(".stage-doc p.meta")).toHaveText("run/strain: 12.000 × 48 números. Se muestran las filas 1 a 8 y las columnas 1 a 4.");
  await main.locator(".data-tree").getByRole("button", { name: "where", exact: true }).click();
  await expect(main.locator(".stage-doc p.meta")).toHaveText("where tiene valores de un tipo que no se puede mostrar como tabla (reference).");
});
