import { existsSync } from "node:fs";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";
import { seedLegacyVocabulary } from "./vocabulary-migration-seed.ts";

/** The plan's shape the spec reads; the server's own report is the expected value, never a copy in the test. */
interface Plan {
  libraries: { library: string; concepts: number; proposals: number; assertions: number; taxonomy: boolean }[];
  conflicts: unknown[];
  skipped: unknown[];
}

test("an old project moves its vocabulary into its libraries from Keywords, and puts the old files away", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await seedLegacyVocabulary(app);
  const plan = (await app.call("vocabulary.migration.plan", {})) as Plan;
  const thesis = plan.libraries.find((row) => row.library === "thesis");
  const stayed = plan.conflicts.length + plan.skipped.length;
  // The journey needs a real leftover, a real library to move into, and a read-only library in the path.
  expect(thesis?.concepts).toBe(1);
  expect(stayed).toBeGreaterThan(0);

  await openApp(page, app, "#/library/keywords");
  const banner = page.locator("#vm-banner");
  await expect(banner.getByRole("heading")).toHaveText("This project has a vocabulary of its own from an earlier version");
  await banner.getByRole("button", { name: "Review the move…" }).click();
  const dialog = page.getByRole("dialog", { name: "Move the vocabulary into its libraries" });
  const step = dialog.locator('li[aria-current="step"]');
  await expect(step).toContainText("Check the plan");
  const table = dialog.getByRole("table", { name: "What moves into each library" });
  const cells = table.getByRole("row").filter({ hasText: "thesis" }).getByRole("cell");
  await expect(cells.nth(1)).toHaveText(String(thesis?.concepts));
  await expect(cells.nth(2)).toHaveText(String(thesis?.proposals));
  await expect(cells.nth(3)).toHaveText(String(thesis?.assertions));
  await expect(cells.nth(4)).toHaveText(thesis?.taxonomy ? "All" : "None");
  const stays = dialog.locator("details").filter({ hasText: "Cannot move" });
  await expect(stays.getByRole("listitem")).toHaveCount(stayed);

  await dialog.getByRole("button", { name: "Move now", exact: true }).click();
  const moved = dialog.getByRole("list", { name: "What moved" });
  await expect(moved).toContainText("Thesis");
  await expect(moved).toContainText("Stayed in the project");
  await expect(banner.locator("h2")).toHaveText("Moved into 1 library");

  // The leftovers are not lost without a word: the person says they know first.
  await dialog.getByRole("button", { name: "Put the old files away…" }).click();
  const away = dialog.getByRole("button", { name: "Put away", exact: true });
  await expect(away).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await away.click();
  await expect(dialog).toBeHidden();
  await expect(banner.locator("h2")).toHaveText("Old files put away");
  await expect(banner).toContainText("vocabulary-migrated-");
  await expect(banner).toContainText("Nothing was deleted.");
  expect(existsSync(layoutPath(app.fixture.projectDir, "vocabulary", "concepts.jsonl"))).toBe(false);
  await expect(page.locator("#keyword-rows").getByText("Finite element method", { exact: true })).toBeVisible();
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});
