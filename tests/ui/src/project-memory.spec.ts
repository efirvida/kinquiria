import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { seedFilesProject, treeRow } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

// What the application remembers of a project from one time to the next: its tabs, and what was read last (ADR-0109).
const tabs = (page: Page) => page.getByRole("main").getByRole("tab");
const box = (page: Page) => page.getByRole("dialog", { name: "Search and commands" });
const reference = async (app: LibraryApp) => ((await app.call("library.sources", { limit: 1 })) as { rows: { qualifiedRef: string }[] }).rows[0]?.qualifiedRef ?? "";

test("the tabs of Files are there the next time, without the file that is gone, and the one on screen is the same", async ({ page, app }) => {
  for (const name of ["one.md", "two.md", "three.md"]) await writeFile(join(app.fixture.projectDir, name), `# ${name}\n`);
  await openApp(page, app, "#/files");
  for (const name of ["one.md", "two.md", "three.md"]) await treeRow(page, name).click();
  await expect(tabs(page)).toHaveCount(3);
  await tabs(page).filter({ hasText: "two.md" }).click();
  await rm(join(app.fixture.projectDir, "one.md"));
  await page.reload();
  await expect(tabs(page)).toHaveCount(2);
  await expect(tabs(page).filter({ hasText: "two.md" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("main")).toContainText("two.md");

  // Closed is closed, also the next time.
  await page.keyboard.press("Escape");
  await tabs(page).filter({ hasText: "three.md" }).click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(1);
  await page.reload();
  await expect(tabs(page)).toHaveCount(1);
});

test("the search box offers what was read last before anything is typed, and each one opens in its place", async ({ page, app }) => {
  await seedFilesProject(app);
  await writeFile(join(app.fixture.projectDir, "one.md"), "# One\n");
  await writeFile(join(app.fixture.projectDir, "two.md"), "# Two\n");
  await openApp(page, app, "#/files");
  await treeRow(page, "one.md").click();
  await treeRow(page, "two.md").click();
  const ref = await reference(app);
  await page.evaluate((hash) => { window.location.hash = hash; }, `#/reader?ref=${encodeURIComponent(ref)}`);
  await expect(page.getByRole("main")).toBeVisible();
  await page.evaluate(() => { window.location.hash = "#/files"; });
  await expect(tabs(page)).toHaveCount(2);

  await page.keyboard.press("Control+k");
  const recent = box(page).getByRole("group", { name: "Recent" }).getByRole("option");
  // The file on screen is not one to go back to.
  await expect(recent.first()).toContainText("Reference");
  await expect(recent.nth(1)).toHaveText(/one\.md\s*File/);
  await expect(recent.filter({ hasText: "two.md" })).toHaveCount(0);
  await recent.nth(1).click();
  await expect(tabs(page).filter({ hasText: "one.md" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+k");
  await recent.filter({ hasText: "Reference" }).click();
  await expect(page).toHaveURL(/#\/reader\?ref=/);
});
