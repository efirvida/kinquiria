import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/* A reference copied to another library (library.html, the rows of "…"; ADR-0009): a new record there, never a link. */

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const more = (page: Page) => dock(page).getByRole("button", { name: "More for this reference" }).click();
const copyRow = (page: Page) => page.getByRole("menuitem", { name: "Copy to another library" });

test("a reference is copied to another library, and a second copy finds the first", async ({ page, app }) => {
  const other = (await app.call("library.create", { name: "Bonded joints" })) as { id: string; root: string };
  await app.call("library.register", { root: other.root });
  const count = async () => ((await app.call("library.sources", { libraryId: other.id })) as { total: number }).total;
  await openApp(page, app);
  await grid(page).locator('tr[data-ref^="thesis:"]').filter({ hasText: "Adaptive mesh refinement" }).click();
  for (const said of ["Copied to Bonded joints.", "Bonded joints already had this reference."]) {
    await more(page);
    await copyRow(page).press("ArrowRight");
    // Only the libraries that can be written, and never its own.
    const names = page.getByRole("menu").last().getByRole("menuitem");
    await expect(names).toHaveText(["Bonded joints"]);
    await names.press("Enter");
    await expect(dock(page)).toContainText(said);
    expect(await count()).toBe(1);
  }
});

test("a reference of a read-only library can be copied to one that is not", async ({ page, app }) => {
  await openApp(page, app);
  await grid(page).locator('tr[data-ref^="lab-shared:"]').first().click();
  await more(page);
  await copyRow(page).press("ArrowRight");
  await expect(page.getByRole("menu").last().getByRole("menuitem")).toHaveText(["Thesis"]);
});
