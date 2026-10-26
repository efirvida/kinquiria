import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

const script = {
  version: 1,
  steps: [
    { action: "prompt", text: "*" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "text", text: "Found 64 unique results." } },
    { action: "event", event: { type: "turn_end" } },
  ],
} as never;

test.describe("literature searches in the Agent view", () => {
  test.use({ agent: script });

  test("a search started from Discover is listed apart from the person's own sessions", async ({ page, app }) => {
    // A research session of the person's own.
    await app.call("agent.session.create", { kind: "research" });

    // A search started from Discover.
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which fatigue models are validated?");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();

    await openApp(page, app, "#/agent");
    const literature = page.getByRole("list", { name: "Literature searches", exact: true });
    await expect(literature.getByRole("button")).toHaveCount(1);
    await expect(literature).toContainText("Which fatigue models are validated?");
    await expect(literature).not.toContainText("Research question:");
    // It is not among the research sessions, which keep only the person's own.
    const research = page.getByRole("list", { name: "Research sessions", exact: true });
    await expect(research.getByRole("button")).toHaveCount(1);
    await expect(research).not.toContainText("Which fatigue models");

    // Opening it shows its badge, where it came from and the way back to Discover.
    await literature.getByRole("button").click();
    const session = page.getByRole("region", { name: "Session", exact: true });
    await expect(session.locator(".kind-badge")).toHaveText("Literature search");
    await expect(session.getByRole("heading", { level: 1 })).toHaveText("Which fatigue models are validated?");
    await expect(session.locator(".convo")).not.toContainText("absolute project directory");
    await expect(session).toContainText("Started from Discover");
    await expect(session).toContainText("nothing is imported until you choose");
    await expect(session.getByText("Found 64 unique results.")).toBeVisible();
    await session.getByRole("button", { name: "Open in Discover" }).click();
    await expect(page).toHaveURL(/#\/discover/);
  });

  test("the New session menu offers research and code only", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "New session" }).first().click();
    const menu = page.getByRole("menu", { name: "Kind of session" });
    await expect(menu.getByRole("menuitem")).toHaveCount(2);
    await expect(menu).not.toContainText("Literature");
  });
});
