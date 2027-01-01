import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { PANEL, PROPOSAL_MS, panelModels, seedReview, seedReviewers } from "./review-parity.ts";

const main = (page: Page) => page.getByRole("main", { name: "Reviewer panel" });
const people = (page: Page) => main(page).getByRole("list", { name: "Reviewers" }).getByRole("listitem");

test.describe("a claim is reviewed by a panel", () => {
  test.use({ agent: { each: [{ version: 1, steps: [] }], openModels: panelModels() } });

  test("from its menu, through the answers and the letter, to the checks of the claim", async ({ page, app }) => {
    await seedReviewers(app);
    await openApp(page, app, "#/ledger");
    await page.getByRole("table", { name: "Claims", exact: true }).getByRole("row").filter({ hasText: "C-004" }).click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await page.getByRole("menuitem", { name: "Have it reviewed…" }).click();

    // Nothing has started: the panel is a suggestion that a person changes, and the cost is said first.
    await expect(main(page).getByRole("heading", { level: 1, name: "Have it reviewed" })).toBeVisible();
    await expect(people(page)).toHaveCount(5);
    await expect(main(page).getByRole("radio", { name: /^Panel/ })).toBeChecked();
    await expect(main(page)).toContainText(/Calls to models: \d+ to \d+/);
    await main(page).getByRole("button", { name: `Remove ${PANEL[3][0]}` }).click();
    await expect(people(page)).toHaveCount(4);
    await main(page).getByRole("button", { name: "Add a speciality…" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a speciality" });
    await dialog.getByRole("textbox", { name: "Speciality" }).fill("Metrology");
    await dialog.getByRole("textbox", { name: "What it knows" }).fill("Uncertainty of measured lives");
    await dialog.getByRole("textbox", { name: /^What it always asks/ }).fill("How was it measured?");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(people(page).filter({ hasText: "Metrology" })).toHaveCount(1);
    await main(page).getByRole("button", { name: `Remove Metrology` }).click();
    await expect(people(page)).toHaveCount(4);
    await main(page).getByRole("button", { name: "Start the review" }).click();

    // The answers are the person's: a limitation, a draft, and one left without words.
    const concern = (title: string) => main(page).locator("details.rp-concern").filter({ hasText: title });
    await expect(main(page)).toContainText("4 of 4 without an answer.");
    await concern("Two load blocks were left out").getByRole("button", { name: "It is a limitation" }).click();
    await expect(concern("Two load blocks were left out").getByRole("textbox", { name: "Your answer" })).not.toHaveValue("");
    const lot = concern("Batch and resin lot change together");
    await lot.locator("summary").click();
    await lot.getByRole("button", { name: "Draft an answer" }).click();
    await expect(lot.getByRole("textbox", { name: "Your answer" })).toHaveValue(/one lot/);
    // Two reviewers say the same about the same words: one answer for both, or one for each.
    await expect(lot.getByRole("list", { name: "What each one says" }).getByRole("listitem")).toHaveCount(2);
    await lot.getByRole("button", { name: "Answer each one apart" }).click();
    const own = concern("The resin lot of a batch is not in the model");
    await own.locator("summary").click();
    await expect(own.getByRole("textbox", { name: "Your answer" })).toHaveValue(/one lot/);
    await own.getByRole("textbox", { name: "Your answer" }).fill("The lot is now a factor of the fit.");
    await expect(lot.getByRole("textbox", { name: "Your answer" })).toHaveValue(/one lot/);
    await expect(main(page)).toContainText("2 of 5 without an answer.");
    await expect.poll(async () => (await app.call("reviews.list", {}) as { reviews: { toAnswer?: number }[] }).reviews[0]?.toAnswer).toBe(2);
    // What was written survives leaving the page.
    await page.reload();
    await expect(main(page)).toContainText("2 of 5 without an answer.");
    await main(page).getByRole("button", { name: "Send the answers" }).click();

    // The letter: what is open stays open, said in words.
    await expect(main(page)).toContainText("One major concern is still open.");
    await expect(main(page)).toContainText("The specimens may have warmed up");
    await expect(main(page)).not.toContainText(/verified|score/i);
    await main(page).getByRole("button", { name: "Accept", exact: true }).click();
    await expect(main(page)).toContainText("Recorded on C-004, with 1 concern open");
    const claim = await app.call("ledger.claim", { id: "C-004" }) as { checks: readonly { id: string }[] };
    expect(claim.checks.filter(({ id }) => id.startsWith("R-0001")).length).toBeGreaterThan(4);
  });

  test("the author names a script that repeats a known case, and the draft says what runs first", async ({ page, app }) => {
    await seedReviewers(app);
    const { id } = await app.call("reviews.create", { subject: { kind: "calculation", id: "analysis/coupons.ipynb" }, level: "second_look" }) as { id: string };
    const { path } = await app.call("scripts.create", {}) as { path: string };
    await openApp(page, app, `#/agent/review/${id}`);
    await expect(main(page)).toContainText("this is run again in a copy of the project: analysis/coupons.ipynb.");
    await expect(main(page)).toContainText("Known case: none.");
    await main(page).getByRole("button", { name: "Choose…" }).click();
    await page.getByRole("menuitemradio", { name: path }).click();
    await expect(main(page)).toContainText(`Known case: ${path}.`);
    const kept = await app.call("reviews.get", { id }) as { knownCase?: string; before?: { runs?: string[] } };
    expect(kept.knownCase).toBe(path);
    expect(kept.before?.runs).toEqual(["analysis/coupons.ipynb", path]);
  });

  test("the checks made before anyone reads are said in the person's language", async ({ page, app }) => {
    await seedReviewers(app);
    await app.call("settings.set", { scope: "user", key: "appearance.language", value: "es" });
    const { id } = await app.call("reviews.create", { subject: { kind: "claim", id: "C-004" }, level: "second_look" }) as { id: string };
    await app.call("reviews.start", { id });
    await openApp(page, app, `#/agent/review/${id}`);
    await expect(page.getByText("Comprobado antes de que nadie opinara")).toBeVisible();
    const checks = page.getByRole("list", { name: "Comprobaciones" });
    await expect(checks).toContainText("No está en el texto que tiene la biblioteca.");
    await expect(checks).not.toContainText(/The (calculation|author|units|quotation)/);
  });

  test("a review that is cancelled before it starts leaves nothing", async ({ page, app }) => {
    await seedReviewers(app);
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await page.getByRole("menuitem", { name: "Have something reviewed…" }).click();
    await expect(people(page)).toHaveCount(5);
    await main(page).getByRole("link", { name: "Cancel" }).click();
    await expect(page.getByRole("main", { name: "Agent session" })).toBeVisible();
    await expect.poll(async () => (await app.call("reviews.list", {}) as { reviews: unknown[] }).reviews).toEqual([]);
  });

  test("For you says that a review waits, and opens it", async ({ page, app }) => {
    await seedReviewers(app);
    await seedReview(app, "answers");
    await openApp(page, app, "#/library");
    await page.getByRole("button", { name: /^For you/ }).click();
    await page.getByRole("link", { name: /The review of C-004 waits for your answers/ }).or(page.getByRole("button", { name: /The review of C-004 waits for your answers/ })).first().click();
    await expect(main(page)).toContainText("2 of 4 without an answer.");
  });
});

test.describe("while a panel is being suggested", () => {
  test.use({ agent: { each: [{ version: 1, steps: [] }], openModels: panelModels(["proposal"]) } });
  test("another level can be chosen, and it stays when the suggestion comes", async ({ page, app }) => {
    await seedReviewers(app);
    await openApp(page, app, "#/ledger");
    await page.getByRole("table", { name: "Claims", exact: true }).getByRole("row").filter({ hasText: "C-004" }).click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await page.getByRole("menuitem", { name: "Have it reviewed…" }).click();
    await expect(main(page).getByRole("status")).toHaveText("Choosing who reads it…");
    const second = main(page).getByRole("radio", { name: /^Second look/ });
    // At once: not when the suggestion has come.
    await expect(second).toBeEnabled({ timeout: PROPOSAL_MS / 4 });
    await second.click();
    await expect(second).toBeChecked();
    await expect(main(page).getByRole("radio", { name: /^Panel/ })).not.toBeChecked();
    // The suggestion comes later: it is not put in the place of what the person chose.
    await page.waitForTimeout(PROPOSAL_MS + 1500);
    await expect(second).toBeChecked();
    await expect(people(page)).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: "Start the review" })).toBeEnabled();
  });
});

test.describe("while a panel reads", () => {
  test.use({ agent: { each: [{ version: 1, steps: [] }], openModels: panelModels([PANEL[2][0]]) } });
  test("For you stops it, and its page says so", async ({ page, app }) => {
    await seedReviewers(app);
    const { id } = await app.call("reviews.create", { subject: { kind: "claim", id: "C-004" }, level: "panel" }) as { id: string };
    await app.call("reviews.propose", { id });
    await app.call("reviews.start", { id });
    await openApp(page, app, `#/agent/review/${id}`);
    await expect(main(page)).toContainText("4 of 5 reports ready");
    await page.getByRole("button", { name: /^For you/ }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Review of C-004" });
    await row.getByRole("button", { name: "Cancel" }).click();
    await expect(main(page)).toContainText("C-004 · Cancelled");
  });
});
