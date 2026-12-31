import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fileTab } from "./files-parity.ts";
import { root } from "./fixtures.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";

/**
 * SyncTeX (ADR-0013 decision 5): from a line of the text to its place in the PDF, and back. This computer's tests have no
 * LaTeX, so the project is given what a real build left: the sources, the PDF pdfTeX made of them and its `.synctex`
 * (the same files the server's own test reads).
 */
const MADE = join(root, "packages/workbench-server/src/fixtures/synctex");
const source = (page: Page) => page.getByRole("textbox", { name: /\.tex source$/ });
const marks = (page: Page, pageNumber: number) =>
  page.locator(`#pdf .ms-pdf:not(.is-next) .rd-slot[data-page="${pageNumber}"] .pdf-sync`);

function builtOnce(app: LibraryApp) {
  const dir = join(app.fixture.projectDir, "manuscript");
  for (const name of ["main.tex", "part.tex", "main.pdf"]) copyFileSync(join(MADE, name), join(dir, name));
  // The folder the builds keep their files in: the one this project already has.
  const kept = [".kinquiria", ".workbench"].find((name) => existsSync(join(app.fixture.projectDir, name))) ?? ".kinquiria";
  const out = join(app.fixture.projectDir, kept, "build/manuscript/main");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "main.synctex"), readFileSync(join(MADE, "main.synctex")));
}

async function toLine(page: Page, line: number) {
  // A long line of the source is drawn in several: the arrows would count those.
  await source(page).focus();
  await page.keyboard.press("Control+G");
  await page.keyboard.type(String(line));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: new RegExp(`^Ln ${line},`) })).toBeVisible();
}

test("a line of the manuscript is shown in the PDF, and a place of the PDF brings the text to its line", async ({ page, app }) => {
  builtOnce(app);
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator("#pdf .rd-slot[data-page='1'] canvas[data-drawn]")).toBeVisible();

  // Line 20 is on the second page: the key takes the PDF there and marks the line.
  await toLine(page, 20);
  await page.keyboard.press("Control+Alt+J");
  await expect(marks(page, 2)).toHaveCount(1);
  await expect(marks(page, 2)).toBeInViewport();
  const mark = await marks(page, 2).boundingBox();
  const slot = await page.locator("#pdf .ms-pdf:not(.is-next) .rd-slot[data-page='2'] canvas[data-drawn]").boundingBox();
  if (mark === null || slot === null) throw new Error("the mark is not drawn");
  // The place pdfTeX gave line 20: 134 points from the left and 150 from the top, of an A4 page, 595.276 points wide.
  const zoom = slot.width / 595.276;
  expect(Math.abs((mark.x - slot.x) / zoom - 134)).toBeLessThan(3);
  expect(Math.abs((mark.y - slot.y) / zoom - 150)).toBeLessThan(3);

  // The menu of the text has the same row.
  await toLine(page, 4);
  await page.locator(".monaco-editor .view-lines").click({ button: "right", position: { x: 80, y: 60 } });
  const row = page.getByRole("menuitem", { name: /^Show in the PDF/ });
  await expect(row).toContainText("Ctrl+Alt+J");
  await row.click();
  await expect(marks(page, 1)).not.toHaveCount(0);

  // Ctrl and a press on the PDF, on a word that a file read by the manuscript gave: that file opens at its line.
  const first = page.locator("#pdf .ms-pdf:not(.is-next) .rd-slot[data-page='1']");
  const box = await first.boundingBox();
  if (box === null) throw new Error("the first page is not drawn");
  const scale = box.width / 595.276;
  await first.click({ modifiers: ["Control"], position: { x: 150 * scale, y: 203 * scale } });
  await expect(fileTab(page, "part.tex").and(page.locator("[aria-selected=true]"))).toBeVisible();
  await expect(page.getByRole("button", { name: /^Ln 3,/ })).toBeVisible();

  // From that file the PDF of the manuscript that reads it is the one shown, at the place where it was left.
  await expect(page.locator("#pdf .rd-slot[data-page='1'] canvas[data-drawn]")).toBeVisible();
  await page.keyboard.press("Control+Alt+J");
  await expect(marks(page, 1)).not.toHaveCount(0);
});

test("the PDF stays where it was when another file of the manuscript is opened", async ({ page, app }) => {
  // Low enough for one page of the PDF to fill it.
  await page.setViewportSize({ width: 1440, height: 520 });
  builtOnce(app);
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator("#pdf .rd-slot[data-page='1'] canvas[data-drawn]")).toBeVisible();
  await toLine(page, 20);
  await page.keyboard.press("Control+Alt+J");
  const number = page.locator("#pdf .ms-page");
  await expect(number).toHaveText(/^2 of /);
  await page.keyboard.press("Control+P");
  await page.keyboard.type("part.tex");
  await page.getByRole("option", { name: /part\.tex/ }).first().click();
  await expect(fileTab(page, "part.tex").and(page.locator("[aria-selected=true]"))).toBeVisible();
  await expect(page.locator("#pdf .rd-slot[data-page='2'] canvas[data-drawn]")).toBeVisible();
  await expect(number).toHaveText(/^2 of /);
});

test("with no build yet, the key says what to do", async ({ page, app }) => {
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await source(page).focus();
  await page.keyboard.press("Control+Alt+J");
  await expect(page.getByText("Build the manuscript first: where each line is in the PDF is written then")).toBeVisible();
});
