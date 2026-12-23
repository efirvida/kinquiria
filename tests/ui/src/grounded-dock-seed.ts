import { askInDock, cellsOf, dock, openFitAlone } from "./analysis-parity.ts";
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

/** With the notebook page open (#/notebook): open fatigue-sn-fit, its dock on Agent, and ask the grounded question. */
export async function askGroundedInTheDock(page: Page): Promise<void> {
  await openFitAlone(page);
  await cellsOf(page).nth(2).focus();
  await askInDock(page, GROUNDED_TITLE);
  await expect(dock(page).locator("a.cite-n")).toHaveCount(3);
}
