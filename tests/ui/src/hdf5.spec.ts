import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { button, choose, openFiles, strainField } from "./files-parity.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

/**
 * An HDF5 file in Files (ADR-0060, amendment of 2026-12-25; files-media.html#dataset and #dataset-axes): the tables of
 * the file, the chosen one a page at a time, what the file says of it, and why a table is not shown when it cannot be.
 */
test.use({ agent: { version: 1, steps: [] } });

async function seeded(app: LibraryApp): Promise<void> {
  const data = join(app.fixture.projectDir, "data");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "strain-field.h5"), await strainField("more"));
  writeFileSync(join(data, "export.h5"), "time,strain\n0,0.0012\n");
}

const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });
const tables = (page: Page) => viewer(page).locator(".data-tree");
const table = (page: Page, name: string) => tables(page).getByRole("button", { name, exact: true });
const stage = (page: Page) => viewer(page).locator(".stage-doc");
const head = (page: Page) => viewer(page).locator(".stage-foot").first();
const foot = (page: Page) => viewer(page).locator(".stage-foot").last();
const turn = (page: Page, name: string) => foot(page).getByRole("button", { name, exact: true });
const goToRow = (page: Page) => head(page).getByRole("spinbutton", { name: "Go to row" });
/** The first cells of the first row on screen: its number, then its values. */
const firstRow = (page: Page) => stage(page).locator("tbody tr").first().locator("td");
const lastRow = (page: Page) => stage(page).locator("tbody tr").last().locator("td");
const facts = (page: Page) => dock(page).locator(".fx-facts > div");
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });

test("an HDF5 file opens from the tree with its tables, and the first of them is shown", async ({ page, app }) => {
  await seeded(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");

  await expect(tables(page)).toHaveAttribute("aria-label", "What is in the file");
  await expect(tables(page).getByRole("button")).toHaveText(["area", "coupons", "gauges", "later", "run/strain", "run/time", "run/images", "stack", "where"]);
  // The first table of the file is the one shown.
  await expect(table(page, "area")).toHaveAttribute("aria-pressed", "true");
  await expect(head(page)).toHaveText("area: one number.");
  await expect(stage(page).locator("tbody tr")).toHaveText(["13.5"]);
  await table(page, "gauges").click();
  await expect(head(page).locator(".meta").first()).toHaveText("gauges: 3 texts.");
  await expect(stage(page).locator("tbody tr")).toHaveText(["1root", "2mid-span", "3tip"]);

  await test.step("what the page says of the file", async () => {
    await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("HDF5");
    await dock(page).getByRole("tab", { name: "Details" }).click();
    await expect(dock(page)).toContainText(/9 tables, \d/);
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

test("what is written about a group and about the whole file is found beside its tables", async ({ page, app }) => {
  await seeded(app);
  writeFileSync(join(app.fixture.projectDir, "data", "strain-field.h5"), await strainField("group"));
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await dock(page).getByRole("tab", { name: "Details" }).click();
  await expect(tables(page).getByRole("button")).toHaveText(["The whole file", "run", "run/strain", "run/time"]);
  // The file opens with its first table all the same.
  await expect(table(page, "run/strain")).toHaveAttribute("aria-pressed", "true");
  await table(page, "run").click();
  await expect(stage(page)).toContainText("A group has no numbers of its own. What is written about it is in Details.");
  // From another tab, the way there is where it is said.
  await dock(page).getByRole("tab", { name: "Agent" }).click();
  await stage(page).getByRole("button", { name: "Show Details" }).click();
  await expect(facts(page).filter({ hasText: "specimen" })).toHaveText("specimenB2-07");
  await expect(facts(page).filter({ hasText: "units" })).toHaveCount(0);
  await table(page, "The whole file").click();
  await expect(stage(page)).toContainText("What is written about the whole file is in Details.");
  await expect(facts(page).filter({ hasText: "made by" })).toHaveText("made bycamera 2");
  await table(page, "run/time").click();
  await expect(stage(page).locator("tbody tr")).toHaveCount(100);
});

test("choosing another table changes what is shown: its shape, its first page and its facts", async ({ page, app }) => {
  await seeded(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await dock(page).getByRole("tab", { name: "Details" }).click();

  await table(page, "run/strain").click();
  await expect(table(page, "run/strain")).toHaveAttribute("aria-pressed", "true");
  await expect(table(page, "area")).toHaveAttribute("aria-pressed", "false");
  await expect(stage(page)).toHaveAttribute("aria-label", "run/strain");
  await expect(head(page).locator(".meta").first()).toHaveText("run/strain: 12,000 × 48 numbers.");
  await expect(stage(page).locator("thead th")).toHaveText(["Row", ...Array.from({ length: 12 }, (_, at) => String(at + 1))]);
  await expect(stage(page).locator("tbody tr")).toHaveCount(100);
  await expect(firstRow(page)).toHaveText(["1", "0.00120", "0.00127", "0.00134", "0.00141", "0.00148", "0.00155", "0.00162", "0.00169", "0.00176", "0.00183", "0.00190", "0.00197"]);
  await expect(foot(page)).toContainText("Rows 1 to 100 of 12,000");
  await expect(foot(page)).toContainText("Columns 1 to 12 of 48");
  // After the place, the size and the day, what the file says of the table.
  await expect(facts(page)).toHaveCount(7);
  await expect(facts(page).nth(3)).toHaveText("Tablerun/strain");
  await expect(facts(page).nth(4)).toHaveText("Numbersfloat64");
  await expect(dock(page).locator(".fx-facts")).toContainText("unitsmm/mm");
  await expect(dock(page).locator(".fx-facts")).toContainText("gauge length25");

  await table(page, "run/time").click();
  await expect(head(page).locator(".meta").first()).toHaveText("run/time: 12,000 numbers.");
  await expect(stage(page).locator("thead th")).toHaveText(["Row", "1"]);
  await expect(stage(page).locator("tbody tr").nth(1).locator("td")).toHaveText(["2", "0.01"]);
  await expect(foot(page)).toContainText("Columns 1 to 1 of 1");
  await expect(facts(page)).toHaveCount(5);

  await table(page, "coupons").click();
  await expect(head(page).locator(".meta").first()).toHaveText("coupons: 3 records.");
  await expect(stage(page).locator("thead th")).toHaveText(["Row", "id", "load"]);
  // Nothing in it: what it is, and no page to turn.
  await table(page, "later").click();
  await expect(head(page)).toHaveText("later: 0 × 3 numbers.");
  await expect(viewer(page).getByRole("spinbutton")).toHaveCount(0);
  await expect(stage(page).locator("table")).toHaveCount(0);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
});

test("the pages of a table are turned with the keyboard, and the focus stays on the button", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await table(page, "run/strain").click();
  await expect(foot(page)).toContainText("Rows 1 to 100 of 12,000");
  await expect(turn(page, "Earlier rows")).toBeDisabled();
  await expect(turn(page, "Earlier columns")).toBeDisabled();

  await test.step("rows: a new page is read from its top", async () => {
    await stage(page).evaluate((element) => { element.scrollTop = 900; });
    await turn(page, "More rows").focus();
    await page.keyboard.press("Enter");
    await expect(foot(page)).toContainText("Rows 101 to 200 of 12,000");
    await expect(firstRow(page).first()).toHaveText("101");
    await expect(firstRow(page).nth(1)).toHaveText("0.03220");
    await expect(goToRow(page)).toHaveValue("101");
    await expect(turn(page, "More rows")).toBeFocused();
    expect(await stage(page).evaluate((element) => element.scrollTop)).toBe(0);
    // Pressed again before the page is here, it goes on from the page that was asked.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(foot(page)).toContainText("Rows 301 to 400 of 12,000");
    await turn(page, "Earlier rows").press("Space");
    await expect(foot(page)).toContainText("Rows 201 to 300 of 12,000");
  });

  await test.step("columns: at the last page the button stays, says it is off, and keeps the focus", async () => {
    await turn(page, "More columns").focus();
    for (const now of ["13 to 24", "25 to 36", "37 to 48"]) {
      await page.keyboard.press("Enter");
      await expect(foot(page)).toContainText(`Columns ${now} of 48`);
    }
    await expect(stage(page).locator("thead th").last()).toHaveText("48");
    await expect(firstRow(page).first()).toHaveText("201");
    await expect(turn(page, "More columns")).toBeDisabled();
    await expect(turn(page, "More columns")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(foot(page)).toContainText("Columns 37 to 48 of 48");
  });

  await test.step("another table begins at its beginning", async () => {
    await table(page, "run/time").click();
    await expect(foot(page)).toContainText("Rows 1 to 100 of 12,000");
  });
});

test("Go to row begins the page at that row, and one past the end shows the last page", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await table(page, "run/strain").click();
  await goToRow(page).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("11951");
  // Nothing moves while it is typed.
  await expect(foot(page)).toContainText("Rows 1 to 100 of 12,000");
  await page.keyboard.press("Enter");
  await expect(foot(page)).toContainText("Rows 11,951 to 12,000 of 12,000");
  await expect(stage(page).locator("tbody tr")).toHaveCount(50);
  await expect(lastRow(page).nth(1)).toHaveText("3.72089");
  await expect(goToRow(page)).toBeFocused();
  await expect(turn(page, "More rows")).toBeDisabled();

  await page.keyboard.press("Control+a");
  await page.keyboard.type("99999");
  await page.keyboard.press("Enter");
  await expect(foot(page)).toContainText("Rows 11,901 to 12,000 of 12,000");
  await expect(goToRow(page)).toHaveValue("11901");

  // An arrow is a place of its own; leaving the field empty changes nothing.
  await page.keyboard.press("ArrowUp");
  await expect(foot(page)).toContainText("Rows 11,902 to 12,000 of 12,000");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Tab");
  await expect(goToRow(page)).toHaveValue("11902");
  await expect(foot(page)).toContainText("Rows 11,902 to 12,000 of 12,000");
});

test("a table of more axes is seen at one place of each of the others", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await table(page, "run/images").click();
  await expect(head(page).locator(".meta").first()).toHaveText("run/images: 40 × 256 × 256 numbers.");
  await expect(foot(page)).toContainText("Rows 1 to 100 of 256");
  await expect(firstRow(page).nth(1)).toHaveText("0.00120");
  const axis = head(page).getByRole("spinbutton", { name: "Axis 1, of 40" });
  await turn(page, "More rows").click();
  await expect(foot(page)).toContainText("Rows 101 to 200 of 256");
  await axis.fill("3");
  await axis.press("Enter");
  // The same rows of the third image.
  await expect(firstRow(page).nth(1)).toHaveText(/^2\.0322/);
  await expect(foot(page)).toContainText("Rows 101 to 200 of 256");
  await expect(axis).toBeFocused();
  await axis.fill("99");
  await axis.press("Enter");
  await expect(axis).toHaveValue("40");
  await expect(firstRow(page).nth(1)).toHaveText(/^39\.032/);

  await test.step("with four axes there are two places to choose", async () => {
    await table(page, "stack").click();
    await expect(head(page).getByRole("spinbutton")).toHaveCount(3);
    await head(page).getByRole("spinbutton", { name: "Axis 2, of 3" }).fill("3");
    await page.keyboard.press("Enter");
    await expect(firstRow(page)).toHaveText(["1", "40", "41", "42", "43", "44"]);
    await head(page).getByRole("spinbutton", { name: "Axis 1, of 2" }).fill("2");
    await page.keyboard.press("Enter");
    await expect(firstRow(page)).toHaveText(["1", "100", "101", "102", "103", "104"]);
  });
});

test("a page that arrives late does not take the place of a newer one", async ({ page, app }) => {
  await seeded(app);
  let held: (() => Promise<void>) | undefined;
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { method: string; params: { fromRow?: number } };
    if (body.method !== "hdf5.window" || body.params.fromRow !== 100) return route.fallback();
    held = () => route.fallback();
  });
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await table(page, "run/strain").click();
  await expect(foot(page)).toContainText("Rows 1 to 100 of 12,000");
  await turn(page, "More rows").click();
  await expect.poll(() => held !== undefined).toBe(true);
  // The page before stays until another is here.
  await expect(foot(page)).toContainText("Rows 1 to 100 of 12,000");
  await turn(page, "More rows").click();
  await expect(foot(page)).toContainText("Rows 201 to 300 of 12,000");
  const late = page.waitForResponse((response) => (response.request().postDataJSON() as { params?: { fromRow?: number } } | null)?.params?.fromRow === 100);
  await held?.();
  await (await late).finished();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(foot(page)).toContainText("Rows 201 to 300 of 12,000");
  await expect(firstRow(page).first()).toHaveText("201");
});

test("a page that cannot be read says why, and the way to the others stays", async ({ page, app }) => {
  await seeded(app);
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string; params: { fromRow?: number } };
    if (body.method !== "hdf5.window" || body.params.fromRow !== 100) return route.fallback();
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ id: body.id, ok: false, error: { code: "rejected", message: "This page could not be read." } }) });
  });
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await table(page, "run/strain").click();
  await turn(page, "More rows").click();
  await expect(stage(page).locator("p.meta")).toHaveText("This page could not be read.");
  await expect(stage(page).locator("table")).toHaveCount(0);
  await expect(turn(page, "More rows")).toBeFocused();
  await turn(page, "More rows").click();
  await expect(firstRow(page).first()).toHaveText("201");
});

test("a table that cannot be shown says why, in the place of the table", async ({ page, app }) => {
  await seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/strain-field.h5");
  await table(page, "where").click();
  await expect(stage(page).locator("p.meta")).toHaveText("where holds values of a kind that cannot be shown as a table (reference).");
  await expect(stage(page).locator("table")).toHaveCount(0);
  await expect(viewer(page).locator(".stage-foot")).toHaveCount(0);
  await dock(page).getByRole("tab", { name: "Details" }).click();
  await expect(facts(page).last()).toHaveText("points toOf a kind that cannot be shown (reference)");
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
  await expect(main.locator(".stage-doc p.meta")).toHaveCount(0);
  await expect(main.locator(".stage-foot").first().locator(".meta").first()).toHaveText("run/strain: 12.000 × 48 números.");
  await expect(main.getByRole("spinbutton", { name: "Ir a la fila" })).toHaveValue("1");
  await main.getByRole("button", { name: "Más filas" }).click();
  await expect(main.locator(".stage-foot").last()).toContainText("Filas 101 a 200 de 12.000");
  await expect(main.locator(".stage-foot").last()).toContainText("Columnas 1 a 12 de 48");
  await main.locator(".data-tree").getByRole("button", { name: "where", exact: true }).click();
  await expect(main.locator(".stage-doc p.meta")).toHaveText("where tiene valores de un tipo que no se puede mostrar como tabla (reference).");
});
