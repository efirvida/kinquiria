import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { seedKeywordParity } from "./keyword-parity.ts";
import { startServer } from "./server.ts";

test("Keywords app and canonical mockup capture the same deterministic group in both themes", async ({ page, app }, info) => {
  const server = await startServer();
  const mockup = await page.context().newPage();
  try {
    await seedKeywordParity(app);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockup.setViewportSize({ width: 1440, height: 900 });
    await mockup.goto(`${server.origin}/mockups/keywords.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    await openApp(page, app, "#/library/keywords");
    await expect(page.getByRole("heading", { level: 2, name: "cohesive zone model", exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: "Keyword groups in All libraries in the path", exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("keywords-app.png"), fullPage: true });
    await mockup.screenshot({ path: info.outputPath("keywords-mockup.png"), fullPage: true });

    // Multi-selection: the first group stays selected, Ctrl+click adds the second.
    await page.getByRole("table", { name: "Keyword groups in All libraries in the path", exact: true }).locator("tbody tr").nth(1).click({ modifiers: ["Control"] });
    await mockup.locator("table.kw tbody tr").nth(1).click({ modifiers: ["Control"] });
    await expect(page.getByRole("heading", { level: 2, name: "2 groups selected", exact: true })).toBeVisible();
    await expect(mockup.getByRole("heading", { level: 2, name: "2 groups selected", exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("keywords-multi-app.png"), fullPage: true });
    await mockup.screenshot({ path: info.outputPath("keywords-multi-mockup.png"), fullPage: true });
  } finally {
    await mockup.close();
    await server.close();
  }
});
