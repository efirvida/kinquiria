import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

test.describe("getting the open full text of a reference", () => {
  test("a reference with no PDF offers the lookup, and offline it says nothing was asked", async ({ page, app }) => {
    const all = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; libraryId: string; title: string; pdf: string }[] };
    const bare = all.rows.find((row) => row.pdf !== "attached" && row.libraryId === "thesis");
    expect(bare, "the fixture has a thesis reference without a PDF").toBeTruthy();
    await openApp(page, app);
    await page.getByRole("grid", { name: /^References in/ }).getByRole("row", { name: new RegExp(bare!.title.slice(0, 20)) }).first().click();
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    await expect(dock.getByText("No PDF attached")).toBeVisible();
    const get = dock.getByRole("button", { name: "Get open full text" });
    await expect(get).toHaveAttribute("title", /never goes around a paywall/);
    await get.click();
    await expect(dock.getByRole("status")).toContainText("Offline: no network grant. Nothing was asked.");
    // Nothing was attached by asking.
    await expect(dock.getByText("No PDF attached")).toBeVisible();
  });

  test("a reference that has its PDF does not offer it", async ({ page, app }) => {
    await openApp(page, app);
    await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    await expect(dock.getByText("PDF attached")).toBeVisible();
    await expect(dock.getByRole("button", { name: "Get open full text" })).toHaveCount(0);
  });
});
