import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

test("double click on a reference: the reader when it has a PDF, the metadata modal when it has none", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  const withPdf = grid.getByRole("row").filter({ has: page.locator(".att") }).first();
  const without = grid.getByRole("row").filter({ hasNot: page.locator(".att") }).filter({ has: page.locator("td.cell-title, td[data-work-kind]") }).first();

  // No PDF: a double click opens the metadata in a modal; its corner Close button dismisses it.
  await without.dblclick();
  const modal = page.locator(".ref-modal");
  await expect(modal).toBeVisible();
  await expect(page).not.toHaveURL(/#\/reader/);
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await expect(modal).toBeHidden();

  // A PDF: the same gesture goes to the reader, on that reference.
  await withPdf.dblclick();
  await expect(page).toHaveURL(/#\/reader\?ref=/);
  await expect(page.locator(".ref-modal")).toHaveCount(0);
});
