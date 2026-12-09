import { mkdirSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { openApp, seedDiscover, test } from "./library-app.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const SHOTS = "/tmp/claude-shots";

test.describe("T7/T8 controls the mockup draws: re-assess, screen candidates, run details", () => {
  test.use({ agent: { version: 1, steps: [{ action: "prompt", text: "*" }, { action: "event", event: { type: "text", text: "Assessed again." } }] } as never });

  test("Re-assess with abstract starts one agent task for the selected work and follows it in the dock", async ({ page, app }) => {
    seedDiscover(app);
    await openApp(page, app, "#/discover");
    await expect(page.locator("#rs-title")).toContainText("Cohesive-zone calibration");
    const reassess = page.getByRole("button", { name: "Re-assess with abstract", exact: true });
    await expect(reassess).toBeVisible();
    await expect(reassess).not.toHaveAttribute("aria-disabled", "true");
    await expect(reassess).toBeEnabled();
    const before = (await app.call("agent.sessions", {}) as { sessions: unknown[] }).sessions.length;
    await reassess.click();
    await expect(dock(page).getByRole("tab", { name: "Agent", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(dock(page).getByText("Assessed again.", { exact: true })).toBeVisible();
    const sessions = (await app.call("agent.sessions", {}) as { sessions: { kind?: string }[] }).sessions;
    expect(sessions.length).toBe(before + 1);
    // The conversation shows what was asked, not the instructions.
    await expect(dock(page)).not.toContainText("Use this absolute project directory");
  });

  test("Ask the agent to screen starts one agent task for the expansion and follows it in the dock", async ({ page, app }) => {
    seedDiscover(app);
    await openApp(page, app, "#/discover/sources");
    const screen = page.getByRole("button", { name: "Ask the agent to screen", exact: true });
    await expect(screen).toBeVisible();
    await expect(screen).not.toHaveAttribute("aria-disabled", "true");
    const before = (await app.call("agent.sessions", {}) as { sessions: unknown[] }).sessions.length;
    await screen.click();
    await expect(dock(page).getByRole("tab", { name: "Agent", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(dock(page).getByText("Assessed again.", { exact: true })).toBeVisible();
    const sessions = (await app.call("agent.sessions", {}) as { sessions: unknown[] }).sessions;
    expect(sessions.length).toBe(before + 1);
    await expect(dock(page)).not.toContainText("Use this absolute project directory");
    await expect(dock(page)).toContainText("Screen the candidates of E-");
  });

  test("Details of the last run opens the stages in the dock", async ({ page, app }) => {
    seedDiscover(app);
    await openApp(page, app, "#/discover");
    const details = page.getByRole("button", { name: "Details", exact: true });
    await expect(details).not.toHaveAttribute("aria-disabled", "true");
    await details.click();
    await expect(dock(page).getByRole("tab", { name: "Agent", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#run-details")).toHaveAttribute("open", "");
    await expect(page.locator("#run-details")).toContainText("Plan queries");
  });

  test("side by side with the mockup, both themes", async ({ page, app, browser }, info) => {
    mkdirSync(SHOTS, { recursive: true });
    const theme = info.project.name;
    seedDiscover(app);
    await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
    await openApp(page, app, "#/discover");
    await expect(page.locator("#rs-title")).toContainText("Cohesive-zone calibration");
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
      const shoot = async (name: string, app: Page) => {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `${SHOTS}/t7-${name}-app-${theme}.png` });
        await mockup.screenshot({ path: `${SHOTS}/t7-${name}-mockup-${theme}.png` });
        void app;
      };
      // Re-assess: the result dock with its button.
      await open("");
      await shoot("reassess", page);
      // Screen: the expansion candidates and their bar.
      await page.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: /^From sources/ }).click();
      await open("#sources");
      await mockup.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: /^From sources/ }).click();
      await shoot("screen", page);
      await page.screenshot({ path: `${SHOTS}/t8-screen-app-${theme}.png` });
      await mockup.screenshot({ path: `${SHOTS}/t8-screen-mockup-${theme}.png` });
      // Details: the stages in the dock.
      await page.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: /^Ask the agent/ }).click();
      await page.getByRole("button", { name: "Details", exact: true }).click();
      await open("#details");
      await shoot("details", page);
      expect(blocked).toEqual([]);
    } finally { await context.close(); await server.close(); }
  });
});

test("Ask the agent to screen is unavailable with the agent's reason when no agent is connected", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover/sources");
  const screen = page.getByRole("button", { name: "Ask the agent to screen", exact: true });
  await expect(screen).toHaveAttribute("aria-disabled", "true");
  await expect(screen).toHaveAttribute("title", /Agent unavailable: No agent is connected/);
});
