import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { keepTable } from "../../../packages/workbench-server/dist/kq-test-support.js";
import { button, choose } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { caret, dock, keepChartTable, keepSaidTables, source, typed, words } from "./manuscript-parity.ts";

/**
 * One value in the text (files-manuscript.html #insert-value-cell, #value-own, #value-newer; ADR-0084 decision 7): a number of a
 * table the person kept is chosen in the window of Insert, stays linked to it, and Details tells when the table was kept again
 * with another number.
 */
const FILE = "manuscript/main.tex";
const TITLE = "Scaling exponents of mammals and birds";
const disk = (app: LibraryApp) => readFileSync(join(app.fixture.projectDir, FILE), "utf8");
const harness = (app: LibraryApp) => ({ fixture: app.fixture }) as unknown as Parameters<typeof keepTable>[0];

async function open(page: Page, app: LibraryApp) {
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Fatigue life of bonded joints");
}
async function insertValue(page: Page, line: number) {
  await caret(page, line);
  await page.keyboard.press("Shift+F10");
  await choose(page, "Insert", "Value…");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("option").first().waitFor();
  return dialog;
}

test("a number of a kept table goes into the text, is printed, and Details tells when there is a newer one", async ({ page, app }) => {
  keepTable(harness(app), { id: "R-6a2fd1b8", file: "scaling.csv", title: TITLE, csv: "taxon,b,n\nMammalia,0.7094,48\nAves,0.685,12\n" });
  await open(page, app);
  const dialog = await insertValue(page, 3);
  const insert = dialog.getByRole("button", { name: "Insert", exact: true });
  await expect(insert).toBeDisabled();
  // By keyboard: Enter goes from the list to the numbers, and the arrows from one to the next.
  const search = dialog.getByRole("combobox").first();
  await search.fill("scaling");
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await dialog.getByRole("button", { name: "0.7094" }).waitFor();
  await search.press("Enter");
  await expect(dialog.getByRole("button", { name: "0.7094" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("button", { name: "0.685" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(dialog.getByText(`b · Mammalia, ${TITLE}`)).toBeVisible();
  await dialog.getByRole("combobox", { name: "Decimals" }).selectOption("3");
  await expect(dialog.locator(".fx-title")).toHaveText("0.709 (n = 48)");
  await insert.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => typed(page)).toMatch(/\\kqvalue\{V-[0-9a-f]{8}\/value.*\(\$n\$~=~/);
  await page.keyboard.press("Control+s");
  await expect.poll(() => disk(app)).toMatch(/\\kqvalue\{V-/);
  const name = /V-[0-9a-f]{8}/.exec(disk(app))?.[0] as string;

  // The definitions of the build have the number, as it was chosen.
  await expect
    .poll(() => {
      try {
        return readFileSync(join(app.fixture.projectDir, "manuscript/kq-generated/references.tex"), "utf8");
      } catch {
        return "";
      }
    }, { timeout: 20_000 })
    .toMatch(new RegExp(`${name}/value[^]*0\\.709`));

  await words(page, `${name}/value`).click();
  await expect(dock(page)).toContainText("b · Mammalia");
  await expect(dock(page)).toContainText(TITLE);
  await expect(dock(page)).not.toContainText("There is a newer one");

  // The notebook keeps the table again, with another number.
  keepTable(harness(app), { id: "R-7b30e2c9", file: "scaling-2.csv", title: TITLE, csv: "taxon,b,n\nMammalia,0.7219,50\nAves,0.685,12\n", createdAt: "2026-12-05T10:00:00.000Z" });
  await expect(dock(page)).toContainText("There is a newer one: 0.722. The text and the PDF keep 0.709 until you choose another.");
  await button(page, "Open the result").click();
  await expect(page.getByRole("tab", { name: /scaling\.csv/ })).toHaveAttribute("aria-selected", "true");
});

test("a number read from a figure goes in with how sure it is, and with the work it is from", async ({ page, app }) => {
  keepChartTable(harness(app));
  await open(page, app);
  const dialog = await insertValue(page, 3);
  await dialog.getByRole("option", { name: /Stress against cycles/ }).click();
  await dialog.getByRole("button", { name: "41.2" }).click();
  await expect(dialog.locator(".fx-title")).toHaveText("41.2 ± 0.3 MPa");
  await expect(dialog).toContainText("An estimate, read from a figure");
  await dialog.getByRole("button", { name: "Insert", exact: true }).click();
  await expect.poll(() => typed(page)).toMatch(/\\kqvalue\{(V-[0-9a-f]{8})\/value\}~\$\\pm\$~\\kqvalue\{\1\/uncertainty\}~MPa\s*\(read\s*from\s*Figure\s*5/);
  // The number is one row of the window from now on, with its uncertainty inside.
  const again = await insertValue(page, 3);
  await expect(again.getByRole("option", { name: /Stress \(MPa\) · 100000/ })).toHaveCount(1);
});

test("what the table says beside a number goes in with it, less what the person leaves out", async ({ page, app }) => {
  keepSaidTables(harness(app));
  await open(page, app);
  const dialog = await insertValue(page, 3);
  await dialog.getByRole("option", { name: /Strength by batch/ }).click();
  await dialog.getByRole("button", { name: "41.7" }).click();
  await expect(dialog.locator(".fx-title")).toHaveText("41.7 MPa (SE 0.8, n = 16)");
  await dialog.getByRole("textbox", { name: "Unit" }).fill("N/mm^2");
  await dialog.getByRole("checkbox", { name: "n = 16" }).uncheck();
  await expect(dialog.locator(".fx-title")).toHaveText("41.7 N/mm^2 (SE 0.8)");
  // Another number begins from what the table says of it.
  await dialog.getByRole("button", { name: "40.1" }).click();
  await expect(dialog.locator(".fx-title")).toHaveText("40.1 MPa (SE 0.9, n = 16)");
  await dialog.getByRole("button", { name: "Insert", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Control+s");
  // The numbers are shown over their names in the editor: the file is what counts.
  await expect.poll(() => disk(app)).toMatch(/\\kqvalue\{(V-[0-9a-f]{8})\/value\}~MPa\s*\(SE~\\kqvalue\{\1\/uncertainty\},\s*\$n\$~=~\\kqvalue\{\1\/n\}\)/);
});

test("another number chosen in the place of one takes what was written beside it, and Details is of the new one", async ({ page, app }) => {
  keepTable(harness(app), { id: "R-6a2fd1b8", file: "scaling.csv", title: TITLE, csv: "taxon,b,n\nMammalia,0.7094,48\nAves,0.685,12\n" });
  await open(page, app);
  let dialog = await insertValue(page, 3);
  await dialog.getByRole("combobox").first().fill("scaling");
  await dialog.getByRole("button", { name: "0.7094" }).click();
  await dialog.getByRole("button", { name: "Insert", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Control+s");
  await expect.poll(() => disk(app)).toMatch(/\\kqvalue\{V-/);
  const before = /V-[0-9a-f]{8}/.exec(disk(app))?.[0] as string;
  keepTable(harness(app), { id: "R-7b30e2c9", file: "scaling-2.csv", title: TITLE, csv: "taxon,b,n\nMammalia,0.7219,50\nAves,0.685,12\n", createdAt: "2026-12-05T10:00:00.000Z" });
  await words(page, `${before}/value`).click();
  await expect(dock(page)).toContainText("There is a newer one: 0.7219.");

  await words(page, `${before}/value`).click({ button: "right" });
  await choose(page, "Choose another value…");
  dialog = page.getByRole("dialog");
  await dialog.getByRole("option").last().click();
  await dialog.getByRole("button", { name: "0.7219" }).click();
  await expect(dialog.locator(".fx-title")).toHaveText("0.7219 (n = 50)");
  // The window says all that goes into the text, not the name alone.
  await expect(dialog.locator(".pick-out pre")).toContainText("/n}");
  await dialog.getByRole("button", { name: "Insert", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // The count of the table of before is not left beside the new number.
  await expect.poll(() => typed(page)).not.toContain(before);
  const after = /\\kqvalue\{(V-[0-9a-f]{8})\/value\}/.exec(await typed(page))?.[1] as string;
  expect(await typed(page)).toContain(`\\kqvalue{${after}/value}($n$~=~\\kqvalue{${after}/n})`);
  await expect(dock(page)).toContainText(`Value ${after}/value`);
  await expect(dock(page)).toContainText("0.7219 (n = 50)");
  await expect(dock(page)).not.toContainText("There is a newer one");
});
