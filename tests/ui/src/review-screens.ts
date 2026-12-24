import { expect, type Page } from "@playwright/test";
import { seedSessions, sessionScripts } from "./agent-parity.ts";
import type { PlaceScreen } from "./place-parity.ts";
import { PANEL, panelModels, seedReview, seedReviewers } from "./review-parity.ts";

const POLYMERS = PANEL[4][0];
const openReview = async (page: Page) => page.getByRole("listbox", { name: "Reviews", exact: true }).getByRole("option").first().click();
const STATES = {
  new: { step: undefined, async open(page: Page) {
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await page.getByRole("menuitem", { name: "Have something reviewed…" }).click();
    await expect(page.getByRole("list", { name: "Reviewers" }).getByRole("listitem")).toHaveCount(5);
    await expect(page.getByRole("button", { name: "Start the review" })).toBeEnabled();
  } },
  running: { step: "reports" as const, slow: [PANEL[2][0], PANEL[3][0], POLYMERS], open: openReview },
  answer: { step: "answers" as const, open: openReview },
  outcome: { step: "finished" as const, open: openReview },
};

/** reviewer-panel.html: the four moments of a review (ADR-0079). */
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
    if (name !== "running") await seedReview(app, "finished", "C-011");
    if (state.step !== undefined) await seedReview(app, state.step);
  },
  open: state.open,
}));
