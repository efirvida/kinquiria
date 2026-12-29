import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

test("double click on a reference: the reader when it has a PDF, the reference window when it has none", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  const { rows } = (await app.call("library.sources", { libraryId: "thesis", limit: 100 })) as { rows: { qualifiedRef: string; attachments: { kind: string }[] }[] };
  const rowOf = (pdf: boolean) => grid.locator(`tr[data-ref="${rows.find((row) => row.attachments.some(({ kind }) => kind === "pdf") === pdf)?.qualifiedRef}"]`);
  const withPdf = rowOf(true);
  const without = rowOf(false);

  // No PDF: a double click opens the reference in a window; its corner Close button dismisses it.
  await without.dblclick();
  const modal = page.locator(".ref-modal");
  await expect(modal).toBeVisible();
  await expect(page).not.toHaveURL(/#\/reader/);
  // It is wide enough to read in, and what a person opened it for is in view: the details are open and the abstract is whole.
  await expect.poll(async () => (await modal.boundingBox())?.width).toBeGreaterThanOrEqual(860);
  await expect(modal.locator("#ref-details")).toHaveAttribute("open", "");
  await expect(modal.locator(".is-clamped")).toHaveCount(0);
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await expect(modal).toBeHidden();

  // A PDF: the same gesture goes to the reader, on that reference.
  await withPdf.dblclick();
  await expect(page).toHaveURL(/#\/reader\?ref=/);
  await expect(page.locator(".ref-modal")).toHaveCount(0);
});
