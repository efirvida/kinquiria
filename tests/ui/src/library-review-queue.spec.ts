import { expect, type Locator, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { seedInferredParity, seedProposalGroups, seedReviewQueueParity } from "./keyword-parity.ts";

const regions = (page: Page) => ({
  side: page.getByRole("complementary", { name: "Library side panel", exact: true }),
  main: page.getByRole("main", { name: "Review queue", exact: true }),
  dock: page.getByRole("complementary", { name: "Dock", exact: true }),
});
/** The articles of the pairs and the inferred keywords: the empty "No theme proposals" state of Proposed themes is an article too (keyword-review.html). */
const rows = (main: Locator) => main.getByRole("article").filter({ hasNotText: "No theme proposals" });
const article = (page: Page, text: string) => rows(regions(page).main).filter({ hasText: text });

test("Review queue shows the project's proposals in the mockup's regions, and only a person's buttons decide", async ({ page, app }) => {
  await seedReviewQueueParity(app);
  await openApp(page, app, "#/library/review-queue");
  const { side, main, dock } = regions(page);
  await expect(main.getByRole("tab", { name: /Review queue · All libraries in the path/ })).toHaveAttribute("aria-selected", "true");
  const link = side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Review queue/ });
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(link.locator(".chip")).toHaveText("10");

  const summary = main.getByRole("group", { name: "Queue summary", exact: true });
  await expect(summary).toContainText("10 pending");
  await expect(summary).toContainText("1 unstable");
  await expect(summary).toContainText("1 cannot tell");
  await expect(summary).toContainText("1 blocked by rule");
  await expect(summary).toContainText("Only a person accepts, rejects or splits.");

  const filters = main.getByRole("toolbar", { name: "Queue filters", exact: true });
  await expect(filters.getByRole("button")).toHaveText(["All 10", "Same concept 10", "Inferred keywords 0", "Vocabulary imports 0", "Proposed themes 0", "Unstable 1", "Cannot tell 1"]);
  for (const button of await filters.getByRole("button").all()) await expect(button).toBeEnabled();
  await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Same concept (pairs)", "Inferred keywords", "Vocabulary imports", "Proposed themes"]);

  // Seven pairs, then "Show 3 more".
  await expect(rows(main)).toHaveCount(7);
  await expect(main.getByText("Showing 7 of 10", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Show 3 more", exact: true }).click();
  await expect(rows(main)).toHaveCount(10);

  // The dock opens on the pair that most needs a person: the unstable one, with its probes.
  const unstable = article(page, "debonding");
  await expect(unstable).toHaveAttribute("aria-current", "true");
  await expect(unstable).toContainText("Unstable:");
  await expect(dock.getByRole("tab")).toHaveText(["Agent", "Proposal", "Review", "Claim"]);
  const probes = dock.getByRole("region", { name: /^Probes/ });
  await expect(probes.getByRole("row")).toHaveCount(3);
  await expect(probes).toContainText("2 orders · titles only");
  await expect(dock.getByRole("region", { name: /^Evidence/ })).toContainText("1 source uses both");
  await expect(dock.getByRole("region", { name: "Rules", exact: true })).toContainText("‘debonding’ is not bound to any concept.");
  await expect(dock.getByRole("region", { name: "Rules", exact: true })).toContainText("‘delamination’ is bound to delamination only; accepting binds ‘debonding’ to it as well.");
  await expect(dock.getByRole("button", { name: "Accept…", exact: true })).toBeEnabled();
  await expect(dock.getByRole("button", { name: /Ask the agent/ })).toBeEnabled();

  // A pair blocked by the one-concept rule cannot be accepted or split, but can be rejected.
  const blocked = article(page, "FEM");
  await expect(blocked).toContainText("Blocked by rule:");
  await expect(blocked.getByRole("link", { name: "finite element method" })).toBeVisible();
  await expect(blocked.getByRole("button", { name: "Accept" })).toBeDisabled();
  await expect(blocked.getByRole("button", { name: "Split" })).toBeDisabled();
  await expect(blocked.getByRole("button", { name: "Reject" })).toBeEnabled();

  // A deterministic pair names its origin and says no model was involved; the dock's probes are honest about it.
  const fibre = article(page, "glass fibre");
  await expect(fibre).toContainText("spelling variant");
  await expect(fibre).toContainText("no model involved");
  await fibre.getByRole("heading").click();
  await expect(fibre).toHaveAttribute("aria-current", "true");
  await expect(dock.getByRole("region", { name: /^Probes/ })).toContainText("Probes are recorded for decision-model proposals only");

  await filters.getByRole("button", { name: /^Unstable/ }).click();
  await expect(rows(main)).toHaveCount(1);
  await filters.getByRole("button", { name: /^Inferred keywords/ }).click();
  await expect(rows(main)).toHaveCount(0);
  await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Inferred keywords"]);
  await expect(main.getByText("No inferred keyword waits for a person.", { exact: true })).toBeVisible();

  // The agent has no task method yet: its composer is drawn, honestly unavailable.
  await dock.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(dock.getByRole("textbox", { name: "Message the agent" })).toBeDisabled();
  await expect(dock.getByRole("button", { name: "Send message" })).toBeDisabled();
});

test("The side panel, the queue summary and the status bar count the pairs, the inferred keywords and the theme proposals as one number", async ({ page, app }) => {
  await seedReviewQueueParity(app);
  await seedInferredParity(app);
  await openApp(page, app, "#/library/review-queue");
  const { side, main } = regions(page);
  await expect(side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Review queue/ }).locator(".chip")).toHaveText("14");
  await expect(main.getByRole("group", { name: "Queue summary", exact: true })).toContainText("14 pending");
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("14 pending");
});

test("Review queue finds proposals on opening, a person accepts one and rejects another, and the decisions survive a reload", async ({ page, app }) => {
  await seedProposalGroups(app);
  const seen: string[] = [];
  app.server.subscribe((event) => seen.push(event.event));
  await openApp(page, app, "#/library/review-queue");
  const { side, main, dock } = regions(page);
  const status = page.getByRole("contentinfo", { name: "Status bar" });

  // Nothing was asked for: the view generated the proposals from the keyword groups.
  await expect(rows(main)).toHaveCount(2);
  const fem = article(page, "FEM");
  const glass = article(page, "glass fib");
  await expect(fem).toContainText("finite element method");
  await expect(fem).toContainText("acronym");
  await expect(fem).toContainText("4 and 2 sources, 1 in both");
  await expect(glass).toContainText("spelling variant");
  const chip = side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Review queue/ }).locator(".chip");
  await expect(chip).toHaveText("2");
  await expect(status).toContainText("2 pending · 0 unstable · 0 cannot tell");
  await expect(status).toContainText(/\d+ groups · 0 concepts/);
  expect(await app.call("vocabulary.concepts.list", {})).toMatchObject({ concepts: [] });

  // Accept… is the same action as binding: it opens the preferred term editor, prefilled, and records nothing yet.
  await fem.getByRole("button", { name: "Accept…", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Accept as a preferred term", exact: true });
  await expect(editor.getByRole("textbox", { name: "Preferred term", exact: true })).toHaveValue("FEM");
  await expect(editor.getByRole("group", { name: /^Picked: Keywords in/ }).getByRole("button")).toHaveCount(2);
  expect(await app.call("vocabulary.concepts.list", {})).toMatchObject({ concepts: [] });
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await app.call("vocabulary.concepts.list", {})).toMatchObject({ concepts: [] });
  await expect(rows(main)).toHaveCount(2);

  // Accepting records the term; the row says how it was accepted and the queue shrinks.
  await fem.getByRole("button", { name: "Accept…", exact: true }).click();
  await editor.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(fem).toContainText("Accepted as FEM · 2 variants");
  await expect(fem).toHaveClass(/is-decided/);
  await expect(chip).toHaveText("1");
  await expect(status).toContainText("1 pending");
  await expect(status).toContainText("1 concepts");
  const { concepts } = await app.call("vocabulary.concepts.list", {}) as { concepts: { preferredLabel: string; forms: string[]; createdBy: string }[] };
  expect(concepts).toHaveLength(1);
  expect(concepts[0]?.preferredLabel).toBe("FEM");
  expect(concepts[0]?.forms).toEqual(["fem", "finite element method"]);
  expect(concepts[0]?.createdBy).toMatch(/^human:/);

  // Reject the spelling pair with the dock's button.
  await expect(dock.getByRole("region", { name: "Same concept?" })).toContainText("glass fibre");
  await dock.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(glass).toHaveCount(0);
  await expect(main.getByText("No pair waits for a person.", { exact: true })).toBeVisible();
  // identity.md, Side panel counts: a zero is shown as 0.
  await expect(chip).toHaveText("0");
  await expect(dock.getByRole("button", { name: "Accept…", exact: true })).toBeDisabled();

  // Keywords shows the accepted binding.
  // The file watcher reports the decisions' own writes a moment later; the page drops its cache then.
  // A view opened inside that moment would read a half-cleared cache, so let it pass first.
  await expect.poll(() => seen.filter((name) => name === "files.changed").length).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Keywords/ }).click();
  const table = page.getByRole("table", { name: "Keywords in All libraries in the path", exact: true });
  const row = table.locator("tbody tr").filter({ has: page.locator(".cell-title", { hasText: /^FEM$/ }) });
  await expect(row.locator(".cell-meta")).toHaveText("2 variants");
  await row.click();
  await expect(dock.getByRole("region", { name: /^Variants/ })).toContainText("finite element method");

  // Reload: the decisions are in the project, and the rejected pair is not proposed again.
  await page.reload();
  await page.getByRole("status").filter({ hasText: /^Connected/ }).waitFor();
  await page.goto(page.url().replace(/#.*$/, "#/library/review-queue"));
  await expect(regions(page).main.getByText("No pair waits for a person.", { exact: true })).toBeVisible();
  await expect(rows(regions(page).main)).toHaveCount(0);
  const all = await app.call("vocabulary.proposals.list", {}) as { proposals: { state: string; origin: string; decidedBy?: string }[] };
  expect(all.proposals.map((p) => p.state).sort()).toEqual(["accepted", "rejected"]);
  expect(all.proposals.every((p) => p.decidedBy?.startsWith("human:"))).toBe(true);
});

test("Accept… lets the person add a variant and name the term before anything is recorded", async ({ page, app }) => {
  await seedProposalGroups(app);
  await openApp(page, app, "#/library/review-queue");
  const { main, dock } = regions(page);
  await article(page, "FEM").getByRole("heading").click();
  // The dock's Accept… is the same action as the row's.
  await dock.getByRole("button", { name: "Accept…", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Accept as a preferred term", exact: true });
  await editor.getByRole("textbox", { name: "Preferred term", exact: true }).fill("Finite element analysis");
  await editor.getByRole("group", { name: /^Keywords in/ }).getByRole("checkbox", { name: /^rainflow counting\b/ }).check();
  await expect(editor.getByRole("group", { name: /^Picked: Keywords in/ }).getByRole("button")).toHaveCount(3);
  await editor.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(article(page, "FEM")).toContainText("Accepted as Finite element analysis · 3 variants");
  const { concepts } = await app.call("vocabulary.concepts.list", {}) as { concepts: { preferredLabel: string; forms: string[] }[] };
  expect(concepts).toHaveLength(1);
  expect(concepts[0]?.preferredLabel).toBe("Finite element analysis");
  expect(concepts[0]?.forms).toEqual(["fem", "finite element method", "rainflow counting"]);
  await expect(rows(main)).toHaveCount(2);
});

test("Review queue splits a pair: it leaves the queue, binds nothing and stays in history", async ({ page, app }) => {
  await seedProposalGroups(app);
  await openApp(page, app, "#/library/review-queue");
  const { main } = regions(page);
  const glass = article(page, "glass fib");
  await glass.getByRole("button", { name: "Split" }).click();
  await expect(rows(main)).toHaveCount(1);
  expect(await app.call("vocabulary.concepts.list", {})).toMatchObject({ concepts: [] });
  const all = await app.call("vocabulary.proposals.list", { state: "split" }) as { proposals: unknown[] };
  expect(all.proposals).toHaveLength(1);
});
