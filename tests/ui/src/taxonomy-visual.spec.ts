import { expect } from "@playwright/test";
import { seedTaxonomyParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";
import { startServer } from "./server.ts";

test("Taxonomy app and canonical mockup capture the same seeded taxonomy in both themes", async ({ page, app }, info) => {
  const server = await startServer();
  const mockup = await page.context().newPage();
  try {
    await seedTaxonomyParity(app);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockup.setViewportSize({ width: 1440, height: 900 });
    await mockup.goto(`${server.origin}/mockups/taxonomy.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    await openApp(page, app, "#/library/taxonomy");
    await expect(page.getByRole("table", { name: "Sources by theme in v3", exact: true })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Reassessment", exact: true })).toBeVisible();
    await page.getByRole("tree", { name: "Themes of v3" }).getByRole("treeitem", { name: /^Variable-amplitude loading/ }).click();
    await expect(page.getByRole("list", { name: "Sources in this theme" }).getByRole("listitem")).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("taxonomy-app.png"), fullPage: true });
    await mockup.screenshot({ path: info.outputPath("taxonomy-mockup.png"), fullPage: true });

    // The editor, opened by Edit in both; and the Override picker of the first source.
    await page.getByRole("button", { name: /^Edit \(creates v4\)/ }).click();
    await mockup.getByRole("button", { name: /^Edit \(creates v4\)/ }).click();
    await expect(page.getByLabel("Theme name")).toBeVisible();
    await page.screenshot({ path: info.outputPath("taxonomy-editor-app.png"), fullPage: true });
    await mockup.screenshot({ path: info.outputPath("taxonomy-editor-mockup.png"), fullPage: true });
    await page.getByRole("button", { name: "Cancel" }).click();
    await mockup.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Override" }).first().click();
    await mockup.getByRole("button", { name: "Override" }).first().click();
    await page.screenshot({ path: info.outputPath("taxonomy-override-app.png"), fullPage: true });
    await mockup.screenshot({ path: info.outputPath("taxonomy-override-mockup.png"), fullPage: true });
  } finally {
    await mockup.close();
    await server.close();
  }
});
