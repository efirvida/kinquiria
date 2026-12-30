import { expect, type Page } from "@playwright/test";
import { seedSessions, sessionScripts } from "./agent-parity.ts";
import type { PlaceScreen } from "./place-parity.ts";
import { PANEL, panelModels, seedReview, seedReviewers } from "./review-parity.ts";

/** Who of the panel never ends reading. */
const SLOW = [PANEL[2][0], PANEL[3][0], PANEL[4][0]];
/** The review as it is while its calculation runs again. */
async function stillChecking(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    if ((route.request().postDataJSON() as { method: string }).method !== "reviews.get") return route.fallback();
    const response = await route.fetch();
    const said = await response.json() as { result: { rounds: { reports: object[] }[] } };
    const [round] = said.result.rounds;
    const reports = round?.reports.map((one) => ({ from: (one as { from: string }).from, state: "waiting" })) ?? [];
    await route.fulfill({ response, json: { ...said, result: { ...said.result, step: "evidence", rounds: [{ ...round, reports }] } } });
  });
}
const openReview = async (page: Page) => page.getByRole("listbox", { name: "Reviews", exact: true }).getByRole("option").first().click();
const STATES = {
  new: { step: undefined, async open(page: Page) {
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await page.getByRole("menuitem", { name: "Have something reviewed…" }).click();
    await expect(page.getByRole("list", { name: "Reviewers" }).getByRole("listitem")).toHaveCount(5);
    await expect(page.getByRole("button", { name: "Start the review" })).toBeEnabled();
  } },
  // The step ends at once where no Python runs: the page is told that it is still at it.
  checking: { step: "reports" as const, slow: SLOW, async open(page: Page) {
    await stillChecking(page);
    await openReview(page);
    await expect(page.getByText("The calculation is running again")).toBeVisible();
  } },
  running: { step: "reports" as const, slow: SLOW, open: openReview },
  answer: { step: "answers" as const, open: openReview },
  outcome: { step: "finished" as const, open: openReview },
};

/** reviewer-panel.html: the five moments of a review (ADR-0079). */
export const REVIEW_SCREENS: readonly PlaceScreen[] = Object.entries(STATES).map(([name, state]) => ({
  screen: `reviewer-panel ${name}`,
  page: "reviewer-panel",
  mockup: "reviewer-panel.html",
  mockupHash: `#${name}`,
  route: "#/agent",
  script: { ...sessionScripts(), openModels: panelModels("slow" in state ? state.slow : []) },
  async seed(app) {
    await seedReviewers(app);
    await seedSessions(app);
    if (!("slow" in state)) await seedReview(app, "finished", "C-011");
    if (state.step !== undefined) await seedReview(app, state.step);
  },
  open: state.open,
}));
