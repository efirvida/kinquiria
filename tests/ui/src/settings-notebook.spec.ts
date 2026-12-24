import { layoutPath } from "@kinquiria/workbench-server";
import { AxeBuilder } from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

/**
 * What Settings has for the notebook (ADR-0052, ADR-0053): "Time limits" in Notebooks and environments (refused outside their
 * range, never clamped), and "Answers you asked to remember" in Permissions (each with its way back).
 */
const open = async (page: Page, app: LibraryApp) => {
  await openApp(page, app, "#/settings/notebooks");
  await expect(page.getByRole("heading", { level: 1, name: "Notebooks and environments" })).toBeVisible({ timeout: 5000 });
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

const stored = async (app: LibraryApp) =>
  ((await app.call("settings.get", { scope: "project" })) as { values: Record<string, { value: number; overridden: boolean }> }).values["notebook.idleSeconds"];
const changed = (page: Page) => page.getByText("Changed for this project", { exact: true });

test("Time limits: a value stays after a reload, is marked, and goes back to the one of all projects", async ({ page, app }) => {
  await open(page, app);
  await expect(idle(page)).toHaveValue("30");
  await expect(page.getByRole("textbox", { name: "Stop a cell after", exact: true })).toHaveValue("10");
  await expect(changed(page)).toHaveCount(0);
  await idle(page).fill("45");
  await idle(page).press("Enter");
  await expect(changed(page)).toHaveCount(1);
  expect((await stored(app))?.value).toBe(2700);
  await page.reload();
  await expect(idle(page)).toHaveValue("45");
  // The value of all projects is untouched.
  await page.getByRole("button", { name: "All projects", exact: true }).click();
  await expect(idle(page)).toHaveValue("30");
  await expect(changed(page)).toHaveCount(0);
  await page.getByRole("button", { name: "This project", exact: true }).click();
  await page.getByRole("button", { name: "Go back to 30 min: Stop an idle kernel after" }).click();
  await expect(idle(page)).toHaveValue("30");
  await expect(changed(page)).toHaveCount(0);
});

test("Time limits: a value in another unit is read as typed", async ({ page, app }) => {
  await open(page, app);
  const cell = page.getByRole("textbox", { name: "Stop a cell after", exact: true });
  await cell.fill("90 s");
  await cell.press("Enter");
  // 90 s is not whole minutes: the field shows seconds, so what is shown is what is stored.
  await expect(cell).toHaveValue("90");
  await expect(cell.locator("xpath=following-sibling::span")).toHaveText("s");
  await page.reload();
  await expect(cell).toHaveValue("90");
});

test("Time limits: a value outside its range is refused with the range and not saved", async ({ page, app }) => {
  await open(page, app);
  await idle(page).fill("7 h");
  await idle(page).press("Tab");
  const reason = page.getByRole("alert").filter({ hasText: "An idle kernel can wait from 1 to 360 min. The value was not saved." });
  await expect(reason).toBeVisible();
  await expect(idle(page)).toHaveAttribute("aria-invalid", "true");
  // The text stays as typed (nothing is clamped) and the reason is tied to the control.
  await expect(idle(page)).toHaveValue("7 h");
  await expect(idle(page)).toHaveAccessibleDescription(/from 1 to 360 min/);
  expect(await stored(app)).toEqual({ value: 1800, overridden: false });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  // The highest value is accepted; the row is in minutes.
  await idle(page).fill("6 h");
  await idle(page).press("Enter");
  await expect(reason).toHaveCount(0);
  await expect(idle(page)).toHaveValue("360");
  // Text that is not a time is told so too.
  await idle(page).fill("soon");
  await idle(page).press("Tab");
  await expect(reason).toBeVisible();
});

test("Remembered answers: each says what it allows, Forget works by keyboard, and it survives a reload", async ({ page, app }) => {
  seedGrants(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/settings/permissions");
  const list = page.getByRole("list", { name: "Answers you asked to remember", exact: true });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").nth(0)).toContainText("Run cells in fatigue-sn-fit.ipynb");
  await expect(list.getByRole("listitem").nth(1)).toContainText("Edit cells in this project");
  await expect(list.getByRole("listitem").nth(1)).toContainText("Allowed without asking");
  await page.getByRole("button", { name: "Forget: run cells in fatigue-sn-fit.ipynb", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(((await app.call("notebook.permissions.list", {})) as { permissions: unknown[] }).permissions).toEqual([
    expect.objectContaining({ kind: "edit", scope: "project" }),
  ]);
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Forget all", exact: true }).click();
  const none = page.getByText("Nothing is remembered. The application asks each time.");
  await expect(none).toBeVisible();
  await expect(list).toHaveCount(0);
  await page.reload();
  await expect(none).toBeVisible();
  expect(seen.errors).toEqual([]);
});
