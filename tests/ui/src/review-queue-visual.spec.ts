import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import { seedReviewQueueParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

const output = join(root, ".playwright-mcp/impl/keyword-review");

test("Review queue app and canonical mockup capture the same seeded queue in both themes", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: info.project.name === "dark" ? "dark" : "light" });
  await guardNetwork(context, server.origin, []);
  const mockup = await context.newPage();
  try {
    await mkdir(output, { recursive: true });
    await seedReviewQueueParity(app);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockup.goto(`${server.origin}/mockups/keyword-review.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    await openApp(page, app, "#/library/review-queue");
    await expect(page.getByRole("main", { name: "Review queue", exact: true }).getByRole("article")).toHaveCount(8); // 7 queue rows + the "No theme proposals" note of the Proposed themes section
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    const shot = async (name: string) => {
      await page.screenshot({ path: join(output, `${name}-app-${info.project.name}.png`) });
      await mockup.screenshot({ path: join(output, `${name}-mockup-${info.project.name}.png`) });
    };
    await shot("queue");

    // Accept… opens the preferred term editor, prefilled; saving shows how the pair was accepted.
    for (const current of [page, mockup]) {
      await current.getByRole("main").getByRole("button", { name: "Accept…" }).first().click();
      await expect(current.getByRole("dialog", { name: "Accept as a preferred term" })).toBeVisible();
    }
    await shot("accept-dialog");
    for (const current of [page, mockup]) {
      await current.getByRole("dialog").getByRole("button", { name: "Accept", exact: true }).click();
      await expect(current.getByText(/Accepted as/).first()).toBeVisible();
    }
    await shot("accepted");

    // The mockup's agent tab, with its composer.
    await page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("tab", { name: "Agent", exact: true }).click();
    await mockup.getByRole("tab", { name: "Agent", exact: true }).click();
    await shot("agent");
  } finally {
    await context.close();
    await server.close();
  }
});
