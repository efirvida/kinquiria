import { mkdirSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { openApp, seedDiscover, test } from "./library-app.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const SHOTS = "/tmp/claude-shots";

test.describe("T16 the dock of Discover: the footer of a candidate and the times of a conversation", () => {
  test.use({ agent: { version: 1, steps: [{ action: "prompt", text: "*" }, { action: "event", event: { type: "turn_start" } }, { action: "event", event: { type: "subagent_start", id: "w1" } }, { action: "event", event: { type: "handoff", id: "w1", target: "gentle-pi/scout" } }, { action: "event", event: { type: "subagent_end", id: "w1", isError: false } }, { action: "event", event: { type: "text", text: "Assessed again." } }, { action: "event", event: { type: "turn_end" } }] } as never });

  test("side by side with the mockup, both themes", async ({ page, app, browser }, info) => {
    mkdirSync(SHOTS, { recursive: true });
    const theme = info.project.name;
    seedDiscover(app);
    await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
    await openApp(page, app, "#/discover");
    await expect(page.locator("#rs-title")).toContainText("Cohesive-zone calibration");
    // Search results: the mockup draws "Re-assess with abstract" for a titles-only proposal.
    await expect(page.getByRole("button", { name: "Re-assess with abstract", exact: true })).toBeVisible();
    // Candidates of "From sources": Accept as seed and Skip only.
    await page.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: /^From sources/ }).click();
    await expect(page.getByRole("button", { name: "Accept as seed", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Re-assess with abstract", exact: true })).toHaveCount(0);
    const server = await startServer();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme === "dark" ? "dark" : "light", reducedMotion: "reduce" });
    try {
      const blocked: string[] = [];
      await guardNetwork(context, server.origin, blocked);
      const mockup = await context.newPage();
      const open = async (hash: string) => {
        await mockup.goto(`${server.origin}/mockups/discover.html?theme=${theme}${hash}`);
        await mockup.evaluate(() => document.fonts.ready);
      };
      await open("#sources");
      await mockup.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: /^From sources/ }).click();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${SHOTS}/t16-footer-app-${theme}.png` });
      await mockup.screenshot({ path: `${SHOTS}/t16-footer-mockup-${theme}.png` });
      // The conversation: the time beside "You" and "Agent".
      await page.getByRole("button", { name: "Ask the agent to screen", exact: true }).click();
      await expect(dock(page).getByText("Assessed again.", { exact: true })).toBeVisible();
      await expect(dock(page).locator(".msg-head .when")).toHaveCount(2);
      await expect(dock(page).locator(".msg-head .when")).toHaveText([/^\d{2}:\d{2}$/, /^\d{2}:\d{2}$/]);
      await expect(dock(page).locator("details.trace.is-subagent .end")).toHaveText(/^\d+:\d{2}$/);
      await open("#details");
      await mockup.reload();
      await mockup.getByRole("tab", { name: "Agent", exact: true }).click();
      await mockup.locator("#panel-agent .dock-scroll").evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await page.screenshot({ path: `${SHOTS}/t16-transcript-app-${theme}.png` });
      await mockup.screenshot({ path: `${SHOTS}/t16-transcript-mockup-${theme}.png` });
      expect(blocked).toEqual([]);
    } finally { await context.close(); await server.close(); }
  });
});
