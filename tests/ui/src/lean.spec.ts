import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openFiles } from "./files-parity.ts";
import { check, goalsOf, goToLine, LEAN, LEAN_PATH, writeLean } from "./lean-parity.ts";
import { openApp, test } from "./library-app.ts";

/** A Lean file (files-lean.html, ADR-0085) with a stand-in Lean; the real one is `lean-check-real.test.ts` of the server. */
test.skip(process.platform === "win32", "the stand-in Lean is a script");

const theorem = (page: Page, name: string) => goalsOf(page).getByRole("listitem").filter({ hasText: name });
const editor = (page: Page) => page.getByRole("textbox", { name: "fatigue.lean" });

test("a proof is written, checked from the file that was saved, and a change takes its mark away", async ({ page, app }) => {
  await writeLean(app, LEAN.open, { asks: true });
  await openApp(page, app, "#/files");
  await openFiles(page, LEAN_PATH);
  // Nothing runs until the person says yes.
  await goalsOf(page).getByRole("button", { name: "Read the files of this project" }).click();
  await expect(theorem(page, "damage_eqStress")).toContainText("Lean does not accept line 28.");
  await goToLine(page, 28);
  await expect(goalsOf(page).getByRole("region", { name: "What Lean says" })).toContainText("Unknown identifier");
  await expect(goalsOf(page).getByRole("group", { name: "Goal" })).toContainText("⊢ goal of damage_eqStress");
  // The name is mended; the check saves the file first.
  await page.keyboard.press("End");
  for (let n = 0; n < 4; n++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("0");
  await expect(theorem(page, "damage_eqStress")).toContainText("Not checked");
  await check(page);
  await expect(theorem(page, "damage_eqStress")).toContainText("Proved");
  await expect(goalsOf(page)).toContainText("It rests on nothing but the usual axioms of Lean.");
  expect(readFileSync(join(app.fixture.projectDir, LEAN_PATH), "utf8")).toContain("rw [pow_eqStress h0 hm]");
  // A change in the second leaves the first as it was.
  await goToLine(page, 28);
  await page.keyboard.press("End");
  await page.keyboard.type(" at *");
  await expect(theorem(page, "damage_eqStress")).toContainText("Changed since it was checked");
  await expect(theorem(page, "mean_nonneg")).toContainText("Proved");
});

test("symbols are written by their names, names are offered, and a name is followed to where it is defined", async ({ page, app }) => {
  await writeLean(app, LEAN.done);
  await openApp(page, app, "#/files");
  await openFiles(page, LEAN_PATH);
  await expect(theorem(page, "mean_nonneg")).toBeVisible();
  await goToLine(page, 31);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("-- \\R \\forall");
  await page.keyboard.press("Tab");
  await expect(page.locator(".view-line", { hasText: "-- ℝ ∀" })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("exact div_");
  await expect(page.locator(".suggest-widget .monaco-list-row")).toHaveText([/div_pos/, /div_nonneg/]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".view-line", { hasText: "exact div_pos" })).toBeVisible();
  await page.keyboard.press("F12");
  await expect(page.getByRole("button", { name: /^Ln 1, Col 9/ })).toBeVisible();
  await expect(editor(page)).toBeFocused();
});

test("a check is stopped, and Lean that ended is started again", async ({ page, app }) => {
  await writeLean(app, `${LEAN.done}-- slow\n`);
  await openApp(page, app, "#/files");
  await openFiles(page, LEAN_PATH);
  await goalsOf(page).getByRole("button", { name: "Check", exact: true }).click();
  await goalsOf(page).getByRole("button", { name: "Stop" }).click();
  await expect(goalsOf(page).getByRole("button", { name: "Check", exact: true })).toBeVisible();
  await expect(theorem(page, "mean_nonneg")).toContainText("Not checked");
  await goToLine(page, 32);
  await page.keyboard.press("End");
  await page.keyboard.type(" crash");
  await expect(goalsOf(page).getByRole("button", { name: "Try again" })).toBeVisible();
  for (let n = 0; n < 6; n++) await page.keyboard.press("Backspace");
  await expect(theorem(page, "mean_nonneg")).toBeVisible();
});
