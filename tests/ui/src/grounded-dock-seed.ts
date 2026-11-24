import { expect, type Page } from "@playwright/test";
import { GROUNDED_TITLE } from "./agent-grounded.ts";

/**
 * A grounded turn in the Agent tab of the notebook dock (docs/design/mockups/agent-dock-grounded.html, ADR-0029
 * amendment 13). No screen of the app starts a grounded session from a dock yet, so the notebook dock's first message
 * is made to start one: the page's own `agent.session.create` request is rewritten to ask for a grounded research
 * session, the way the Agent view asks for one. Everything after that is the app's own. Call before the page loads.
 */
export async function startGroundedFromTheDock(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const request = route.request();
    const body = JSON.parse(request.postData() ?? "{}") as { method?: string; params?: Record<string, unknown> };
    if (body.method !== "agent.session.create") return route.continue();
    await route.continue({
      postData: JSON.stringify({ ...body, params: { ...body.params, kind: "research", grounded: {} } }),
    });
  });
}

export const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });

/** With the notebook page open (#/notebook): open fatigue-sn-fit, its dock on Agent, and ask the grounded question. */
export async function askGroundedInTheDock(page: Page, options: { kernel?: boolean } = {}): Promise<void> {
  await page.getByRole("tree", { name: "Notebooks", exact: true }).getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
  await expect(page.getByRole("main", { name: "Notebook fatigue-sn-fit" })).toBeVisible();
  // With a kernel the dock opens on Variables, which is where the kernel starts: wait for it before leaving for the Agent tab.
  if (options.kernel) await expect(page.getByRole("table", { name: "Variables in the kernel" })).toBeVisible();
  await dock(page).getByRole("tab", { name: /^Agent/ }).click();
  const composer = dock(page).getByRole("textbox", { name: "Message the agent" });
  await composer.fill(GROUNDED_TITLE);
  await composer.press("Enter");
  await expect(dock(page).locator("a.cite-n")).toHaveCount(3);
}
