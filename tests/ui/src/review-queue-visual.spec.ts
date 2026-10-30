import { expect } from "@playwright/test";
import { seedReviewQueueParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";
import { startServer } from "./server.ts";

test("Review queue app and canonical mockup capture the same seeded queue in both themes", async ({ page, app }, info) => {
  const server = await startServer();
  const mockup = await page.context().newPage();
  try {
    await seedReviewQueueParity(app);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockup.setViewportSize({ width: 1440, height: 900 });
    await mockup.goto(`${server.origin}/mockups/keyword-review.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    await openApp(page, app, "#/library/review-queue");
    await expect(page.getByRole("main", { name: "Review queue", exact: true }).getByRole("article")).toHaveCount(7);
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("review-queue-app.png"), fullPage: true });
    await mockup.screenshot({ path: info.outputPath("review-queue-mockup.png"), fullPage: true });

    // The mockup's agent tab, with its composer.
    await page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("tab", { name: "Agent", exact: true }).click();
    await mockup.getByRole("tab", { name: "Agent", exact: true }).click();
    await page.screenshot({ path: info.outputPath("review-queue-agent-app.png"), fullPage: true });
    await mockup.screenshot({ path: info.outputPath("review-queue-agent-mockup.png"), fullPage: true });
  } finally {
    await mockup.close();
    await server.close();
  }
});
