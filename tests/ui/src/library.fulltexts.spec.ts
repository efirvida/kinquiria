import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/**
 * Get full texts and the reference's Full text block (docs/design/mockups/library.html,
 * #get-full-texts and the Full text section). The test server has no network grant, so a pass
 * fails and says why; Electron-only actions are drawn disabled with their reason.
 */
test("Get full texts counts what has no full text and, offline, says why nothing was looked up", async ({
  page,
  app,
}) => {
  await openApp(page, app);
  const opener = page.getByRole("button", { name: "Get full texts…" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: /^Get full texts for / });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("references have no full text");
  await expect(dialog).toContainText("can be looked up by DOI or arXiv id");
  await expect(dialog.getByRole("progressbar", { name: "Getting full texts" })).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("cannot reach the network");
  await expect(dialog.getByText("Failed", { exact: true }).first()).toBeVisible();
  // A finished pass has nothing to cancel; Close returns focus to the button that opened it.
  await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("a reference's Full text shows a chip per attached file and the mockup's actions", async ({
  page,
  app,
}) => {
  await openApp(page, app);
  await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
  const dock = page.getByRole("region", { name: "Selected reference" });
  const block = dock.getByRole("region", { name: "Full text" });
  await expect(block).toContainText("PDF attached");
  // Where the file came from is not shown in the block.
  await expect(block).not.toContainText("Imported from");
  await expect(block.getByRole("link", { name: "Open PDF" })).toHaveAttribute("aria-disabled", "true");
  await expect(block.getByRole("button", { name: "Open DOI in browser" })).toBeVisible();
  await expect(block.getByRole("button", { name: "Replace file…" })).toBeVisible();
});
