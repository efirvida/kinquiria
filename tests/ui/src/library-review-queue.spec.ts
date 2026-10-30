import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { seedProposalGroups, seedReviewQueueParity } from "./keyword-parity.ts";

const regions = (page: Page) => ({
  side: page.getByRole("complementary", { name: "Library side panel", exact: true }),
  main: page.getByRole("main", { name: "Review queue", exact: true }),
  dock: page.getByRole("complementary", { name: "Dock", exact: true }),
});
const article = (page: Page, text: string) => regions(page).main.getByRole("article").filter({ hasText: text });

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
  await expect(filters.getByRole("button")).toHaveText(["All 10", "Same concept 10", "Inferred keywords 0", "Vocabulary imports 0", "Unstable 1", "Cannot tell 1"]);
  for (const button of await filters.getByRole("button").all()) await expect(button).toBeEnabled();
  await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Same concept (pairs)", "Inferred keywords", "Vocabulary imports"]);

  // Seven pairs, then "Show 3 more".
  await expect(main.getByRole("article")).toHaveCount(7);
  await expect(main.getByText("Showing 7 of 10", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Show 3 more", exact: true }).click();
  await expect(main.getByRole("article")).toHaveCount(10);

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
  await expect(dock.getByRole("button", { name: "Accept", exact: true })).toBeEnabled();
  await expect(dock.getByRole("button", { name: /Ask the agent/ })).toBeDisabled();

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
  await expect(main.getByRole("article")).toHaveCount(1);
  await filters.getByRole("button", { name: /^Inferred keywords/ }).click();
  await expect(main.getByRole("article")).toHaveCount(0);
  await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Inferred keywords"]);
  await expect(main.getByText("No procedure or agent task proposes keywords for a source yet", { exact: false })).toBeVisible();

  // The agent has no task method yet: its composer is drawn, honestly unavailable.
  await dock.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(dock.getByRole("textbox", { name: "Message the agent" })).toBeDisabled();
  await expect(dock.getByRole("button", { name: "Send message" })).toBeDisabled();
});

test("Review queue finds proposals on opening, a person accepts one and rejects another, and the decisions survive a reload", async ({ page, app }) => {
  await seedProposalGroups(app);
  const seen: string[] = [];
  app.server.subscribe((event) => seen.push(event.event));
  await openApp(page, app, "#/library/review-queue");
  const { side, main, dock } = regions(page);
  const status = page.getByRole("contentinfo", { name: "Status bar" });

  // Nothing was asked for: the view generated the proposals from the keyword groups.
  await expect(main.getByRole("article")).toHaveCount(2);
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
  expect(await app.call("vocabulary.concepts.list", {})).toEqual({ concepts: [] });

  // Accept FEM: the concept exists, the queue shrinks.
  await fem.getByRole("button", { name: "Accept" }).click();
  await expect(main.getByRole("article")).toHaveCount(1);
  await expect(chip).toHaveText("1");
  await expect(status).toContainText("1 pending");
  await expect(status).toContainText("1 concepts");
  const { concepts } = await app.call("vocabulary.concepts.list", {}) as { concepts: { preferredLabel: string; forms: string[]; createdBy: string }[] };
  expect(concepts).toHaveLength(1);
  expect(concepts[0]?.forms).toEqual(["fem", "finite element method"]);
  expect(concepts[0]?.createdBy).toMatch(/^human:/);

  // Reject the spelling pair with the dock's button.
  await expect(dock.getByRole("region", { name: "Same concept?" })).toContainText("glass fibre");
  await dock.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(main.getByRole("article")).toHaveCount(0);
  await expect(main.getByText("No pair waits for a person.", { exact: true })).toBeVisible();
  await expect(chip).toHaveText("0");
  await expect(dock.getByRole("button", { name: "Accept", exact: true })).toBeDisabled();

  // Keywords shows the accepted binding.
  // The file watcher reports the decisions' own writes a moment later; the page drops its cache then.
  // A view opened inside that moment would read a half-cleared cache, so let it pass first.
  await expect.poll(() => seen.filter((name) => name === "files.changed").length).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Keywords/ }).click();
  const table = page.getByRole("table", { name: "Keyword groups in All libraries in the path", exact: true });
  const row = table.locator("tbody tr").filter({ has: page.locator("td.nf", { hasText: /^fem$/ }) });
  await expect(row.locator(".st")).toHaveText("Bound");
  await row.click();
  await expect(dock.getByRole("region", { name: "Bound concept", exact: true })).toContainText("finite element method");

  // Reload: the decisions are in the project, and the rejected pair is not proposed again.
  await page.reload();
  await page.getByRole("status").filter({ hasText: /^Connected/ }).waitFor();
  await page.goto(page.url().replace(/#.*$/, "#/library/review-queue"));
  await expect(regions(page).main.getByText("No pair waits for a person.", { exact: true })).toBeVisible();
  await expect(regions(page).main.getByRole("article")).toHaveCount(0);
  const all = await app.call("vocabulary.proposals.list", {}) as { proposals: { state: string; origin: string; decidedBy?: string }[] };
  expect(all.proposals.map((p) => p.state).sort()).toEqual(["accepted", "rejected"]);
  expect(all.proposals.every((p) => p.decidedBy?.startsWith("human:"))).toBe(true);
});

test("Review queue splits a pair: it leaves the queue, binds nothing and stays in history", async ({ page, app }) => {
  await seedProposalGroups(app);
  await openApp(page, app, "#/library/review-queue");
  const { main } = regions(page);
  const glass = article(page, "glass fib");
  await glass.getByRole("button", { name: "Split" }).click();
  await expect(main.getByRole("article")).toHaveCount(1);
  expect(await app.call("vocabulary.concepts.list", {})).toEqual({ concepts: [] });
  const all = await app.call("vocabulary.proposals.list", { state: "split" }) as { proposals: unknown[] };
  expect(all.proposals).toHaveLength(1);
});
