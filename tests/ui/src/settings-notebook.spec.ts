import { layoutPath } from "@kinquiria/workbench-server";
import { AxeBuilder } from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

/**
 * The two sections the approved settings-tools.html draws for the notebook (ADR-0052, ADR-0053):
 * "Notebook kernel" (four stored limits, refused outside their range, never clamped) and
 * "Remembered notebook permissions" (each row with a live Forget).
 */
const open = async (page: Page, app: LibraryApp) => {
  await openApp(page, app, "#/settings/tools");
  await expect(page.getByRole("heading", { name: "Tools and packages", exact: true })).toBeVisible({ timeout: 5000 });
};
const idle = (page: Page) => page.getByRole("textbox", { name: "Stop an idle kernel after", exact: true });
const seedGrants = (app: LibraryApp) => {
  mkdirSync(layoutPath(app.fixture.projectDir, "applicationFolder"), { recursive: true });
  const grantedAt = "2026-11-02T10:00:00.000Z";
  writeFileSync(
    layoutPath(app.fixture.projectDir, "notebookPermissions"),
    JSON.stringify({
      grants: [
        { kind: "run", scope: "notebook", notebook: "fatigue-sn-fit.ipynb", grantedAt },
        { kind: "edit", scope: "project", grantedAt },
      ],
    }),
  );
};

test("Notebook kernel: the section, its four rows and their accessible names", async ({ page, app }) => {
  await open(page, app);
  const section = page.getByRole("region", { name: "Notebook kernel", exact: true });
  await expect(section.getByRole("heading", { name: "Notebook kernel", exact: true })).toBeVisible();
  await expect(section.getByRole("list", { name: "Notebook kernel", exact: true })).toBeVisible();
  const expected: [string, string, string][] = [
    ["Stop an idle kernel after", "30", "min"],
    ["Time limit for a cell", "10", "min"],
    ["Default deadline for a job", "4", "h"],
    ["Grace before a job is stopped", "60", "s"],
  ];
  for (const [name, value, unit] of expected) {
    const input = section.getByRole("textbox", { name, exact: true });
    await expect(input).toHaveValue(value);
    await expect(input).toBeEnabled();
    await expect(input.locator("xpath=following-sibling::span")).toHaveText(unit);
  }
  await expect(section.getByText("overridden", { exact: true })).toHaveCount(0);
});

test("Notebook kernel: a value persists across a reload and is tagged overridden for this project", async ({ page, app }) => {
  await open(page, app);
  await idle(page).fill("45");
  await idle(page).press("Enter");
  await expect(idle(page)).toHaveValue("45");
  const kernel = page.getByRole("region", { name: "Notebook kernel", exact: true });
  await expect(kernel.getByText("overridden", { exact: true })).toHaveCount(1);
  expect(((await app.call("settings.get", { scope: "project" })) as { values: Record<string, { value: number }> }).values["notebook.idleSeconds"]?.value).toBe(2700);
  await page.reload();
  await expect(idle(page)).toHaveValue("45");
  // The defaults for all projects are untouched.
  await page.getByRole("button", { name: "Defaults for all projects", exact: true }).click();
  await expect(idle(page)).toHaveValue("30");
  await expect(page.getByRole("region", { name: "Notebook kernel", exact: true }).getByText("overridden", { exact: true })).toHaveCount(0);
});

test("Notebook kernel: a value in another unit is read as typed", async ({ page, app }) => {
  await open(page, app);
  const cell = page.getByRole("textbox", { name: "Time limit for a cell", exact: true });
  await cell.fill("90 s");
  await cell.press("Enter");
  // 90 s is not whole minutes: the field shows seconds so that what is shown parses back to what is stored.
  await expect(cell).toHaveValue("90");
  await expect(cell.locator("xpath=following-sibling::span")).toHaveText("s");
  await page.reload();
  await expect(cell).toHaveValue("90");
});

test("Notebook kernel: a value outside its range is refused with the range and not saved", async ({ page, app }) => {
  await open(page, app);
  await idle(page).fill("7 h");
  await idle(page).press("Tab");
  const reason = page.getByRole("alert").filter({ hasText: "between 1 min and 6 h" });
  await expect(reason).toBeVisible();
  await expect(idle(page)).toHaveAttribute("aria-invalid", "true");
  // The text stays as typed (nothing is clamped) and the reason is tied to the control.
  await expect(idle(page)).toHaveValue("7 h");
  await expect(idle(page)).toHaveAccessibleDescription(/between 1 min and 6 h/);
  expect(((await app.call("settings.get", { scope: "project" })) as { values: Record<string, { value: number; overridden: boolean }> }).values["notebook.idleSeconds"]).toEqual({ value: 1800, overridden: false });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  // Typing again clears the reason; a bound is accepted.
  await idle(page).fill("6 h");
  await idle(page).press("Enter");
  await expect(reason).toHaveCount(0);
  // 6 h is the upper bound; the row is in minutes.
  await expect(idle(page)).toHaveValue("360");
  await page.reload();
  await expect(idle(page)).toHaveValue("360");
  // Text that is not a duration is told so too.
  await idle(page).fill("soon");
  await idle(page).press("Tab");
  await expect(page.getByRole("alert").filter({ hasText: "Enter a number" })).toBeVisible();
});

test("Remembered notebook permissions: the section, its rows, Forget by keyboard, and it survives a reload", async ({ page, app }) => {
  seedGrants(app);
  const seen = await watch(page, app.origin);
  await open(page, app);
  const section = page.getByRole("region", { name: "Remembered notebook permissions", exact: true });
  await expect(section.getByRole("heading", { name: "Remembered notebook permissions", exact: true })).toBeVisible();
  const list = section.getByRole("list", { name: "Remembered notebook permissions", exact: true });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").nth(0)).toContainText("Run cells");
  await expect(list.getByRole("listitem").nth(0)).toContainText("fatigue-sn-fit.ipynb · Allowed without asking");
  await expect(list.getByRole("listitem").nth(1)).toContainText("Edit cells");
  await expect(list.getByRole("listitem").nth(1)).toContainText("This project · Allowed without asking");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);

  const forget = page.getByRole("button", { name: "Forget: run cells in fatigue-sn-fit.ipynb", exact: true });
  await forget.focus();
  await page.keyboard.press("Enter");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(forget).toHaveCount(0);
  expect(((await app.call("notebook.permissions.list", {})) as { permissions: unknown[] }).permissions).toEqual([
    expect.objectContaining({ kind: "edit", scope: "project" }),
  ]);
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(section.getByRole("button", { name: "Forget: edit cells in this project", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Forget: edit cells in this project", exact: true }).press("Space");
  // Nothing remembered: the house empty state of the Settings pages, not an empty list.
  await expect(section.getByText("Nothing remembered", { exact: true })).toBeVisible();
  await expect(list).toHaveCount(0);
  await page.reload();
  await expect(section.getByText("Nothing remembered", { exact: true })).toBeVisible();
  expect(seen.errors).toEqual([]);
});
