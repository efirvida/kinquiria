import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { caret, PAPER, saved, seedManuscript, source, statusBar, typed, words } from "./manuscript-parity.ts";

/**
 * A label takes another name in every file of the manuscript (files-manuscript.html #rename-label and #rename-label-refused):
 * F2 on the label or on a reference to it, or the row of their menu, opens the one field a name is typed in. The table of
 * sections/results.tex is referred to in main.tex.
 */
const LINE = 24;
const WITH_TABLE = (PAPER[LINE - 1] as string).replace("(Figure~\\ref{fig:life})", "(Figure~\\ref{fig:life}, Table~\\ref{tab:fit})");
const part = (app: LibraryApp) => readFileSync(join(app.fixture.projectDir, "sections", "results.tex"), "utf8");
const field = (page: Page, label: string) => page.getByRole("textbox", { name: `Rename ${label}`, exact: true });
const onLabel = (page: Page, label: string, line = WITH_TABLE) => caret(page, LINE, line.indexOf(label) + 2);

async function open(page: Page, app: LibraryApp) {
  await seedManuscript(app);
  writeFileSync(join(app.fixture.projectDir, "main.tex"), saved(app).replace(PAPER[LINE - 1] as string, WITH_TABLE));
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/files");
  await openFiles(page, "main.tex");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Fatigue life of bonded");
}

test("F2 on a reference gives the label another name in the part that defines it and in the text that refers to it", async ({ page, app }) => {
  await open(page, app);
  // What is typed and not saved is in the file before the server writes it.
  await caret(page, 18);
  await page.keyboard.type("% not saved yet");
  await onLabel(page, "tab:fit");
  await page.keyboard.press("F2");
  const name = field(page, "tab:fit");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("tab:fit");
  await expect(page.getByText("Enter to rename, Esc to cancel")).toBeVisible();
  await name.fill("tab:basquin");
  await page.keyboard.press("Enter");

  await expect(statusBar(page).getByText("tab:fit is now tab:basquin in 2 places")).toBeVisible();
  await expect(name).toBeHidden();
  expect(saved(app)).toContain("Table~\\ref{tab:basquin})");
  expect(saved(app)).toContain("% not saved yet");
  expect(saved(app)).not.toContain("tab:fit");
  expect(part(app)).toContain("\\caption{Fit}\\label{tab:basquin}");
  expect(part(app)).not.toContain("tab:fit");
  await expect(source(page)).toBeFocused();
  // The text on screen is the file's, and nothing asks which version to keep.
  await caret(page, LINE);
  await expect.poll(() => typed(page)).toContain("Table~\\ref{tab:basquin})");
  expect(await typed(page)).not.toContain("tab:fit");
  await expect(page.getByText(/changed outside/)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /main\.tex/ }).getByRole("img", { name: "Unsaved changes" })).toHaveCount(0);
});

test("a name that is already a label is refused in the field, and no file changes", async ({ page, app }) => {
  await open(page, app);
  const [main, results] = [saved(app), part(app)];
  await onLabel(page, "tab:fit");
  await page.keyboard.press("F2");
  const name = field(page, "tab:fit");
  await name.fill("sec:intro");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "sec:intro is already a label, in main.tex, line 19" })).toBeVisible();
  await expect(name).toBeVisible();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  expect(saved(app)).toBe(main);
  expect(part(app)).toBe(results);
  expect(await typed(page)).toContain("Table~\\ref{tab:fit})");
  // Esc leaves the name as it was, and the person is in the text again.
  await page.keyboard.press("Escape");
  await expect(name).toBeHidden();
  await expect(source(page)).toBeFocused();
  expect(saved(app)).toBe(main);
});

test("the row of the menu of a label opens the same field", async ({ page, app }) => {
  await open(page, app);
  await caret(page, LINE);
  await words(page, "tab:fit").click({ button: "right" });
  const row = page.getByRole("menu", { name: "tab:fit" }).getByRole("menuitem", { name: /^Rename the label…/ });
  await expect(row).toContainText("F2");
  await row.click();
  const name = field(page, "tab:fit");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("tab:fit");
  await expect(page.locator(".fx-name")).toHaveCount(1);
});
