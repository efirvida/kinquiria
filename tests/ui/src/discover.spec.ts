import { AxeBuilder } from "@axe-core/playwright";
import { expect } from "@playwright/test";
import { dock, found, options, optionsButton, search, sent, startFrom } from "./discover-app.ts";
import { openApp, openSavedSearches, seedDiscover, startLibraryApp, test, watch } from "./library-app.ts";

const question = "Your question";

/** An agent with a model, which has nothing to say: what asks it is drawn (ADR-0075, amendment of 2026-12-24). */
test.use({ agent: { version: 1, steps: [] } });

test.describe("with no model", () => {
  test.use({ agent: undefined });
  test("with no model set up, the question says what it needs and the ways by hand stay in front", async ({ page, app }) => {
    await openApp(page, app, "#/discover");
    await expect(page.getByRole("group", { name: "Start from" }).getByRole("button")).toHaveText(["A question", "Works I have", "Build a search"]);
    const needs = page.getByRole("status").filter({ hasText: "The agent needs a model." });
    await expect(needs).toContainText("You can begin from works you have, or build a search yourself.");
    await expect(needs.getByRole("link", { name: "Set up a model" })).toHaveAttribute("href", "#/settings/models");
    await expect(page.getByRole("textbox", { name: question })).toHaveCount(0);
    await expect(search(page)).toHaveCount(0);
    await startFrom(page, "Works I have").click();
    await expect(needs).toHaveCount(0);
    await expect(search(page)).toBeVisible();
  });
});

test("Discover starts with one question and the three ways to start in their order", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/discover");
  await expect(page.getByRole("heading", { level: 1, name: "What do you want to find?" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Start from" }).getByRole("button")).toHaveText(["A question", "Works I have", "Build a search"]);
  await expect(startFrom(page, "A question")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("textbox", { name: question }).fill("Which fatigue models?");
  await expect(search(page)).toBeEnabled();
  // The options are one line until they are asked for.
  await expect(optionsButton(page)).toContainText(/2015–\d{4} · 5 sources/);
  await expect(options(page)).toHaveCount(0);
  await optionsButton(page).click();
  await expect(options(page)).toBeVisible();
  await expect(optionsButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(options(page).getByRole("link", { name: "Add a key" })).toHaveAttribute("href", "#/settings/sources");
  await optionsButton(page).click();
  await expect(options(page)).toHaveCount(0);
  expect(seen.forbidden).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("Discover keeps the question and what was built when the way to start changes, with the keyboard", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  await page.getByRole("textbox", { name: question }).fill("Which models?");
  await startFrom(page, "Works I have").focus();
  await page.keyboard.press("Enter");
  await expect(startFrom(page, "Works I have")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/#\/discover\/works$/);
  await expect(startFrom(page, "Works I have")).toBeFocused();
  await startFrom(page, "Build a search").click();
  await expect(page.getByRole("complementary", { name: "Your vocabulary" })).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole("textbox", { name: question })).toHaveValue("Which models?");
  // Only what was built has a dock beside it.
  await expect(page.getByRole("complementary", { name: "Your vocabulary" })).toHaveCount(0);
});

test("the page scrolls at its edge, not in a box in its middle", async ({ page, app }) => {
  await page.setViewportSize({ width: 1440, height: 420 });
  await openApp(page, app, "#/discover/build");
  const main = page.getByRole("region", { name: "New search" });
  const { overflow, right, dockLeft } = await main.evaluate((el) => ({
    overflow: el.scrollHeight > el.clientHeight,
    right: Math.round(el.getBoundingClientRect().right),
    dockLeft: Math.round(document.querySelector("#vdock")?.getBoundingClientRect().left ?? 0),
  }));
  expect(overflow).toBe(true);
  expect(Math.abs(right - dockLeft)).toBeLessThanOrEqual(8);
  // Nothing inside the page scrolls by itself.
  expect(await main.evaluate((el) => [...el.querySelectorAll("*")].filter((node) => /auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 1 && node.tagName !== "TEXTAREA").length)).toBe(0);
});

test.describe("with an agent", () => {
  test.use({ agent: { version: 1, steps: [] } });
  test("a question is sent with its options, and its searches are one result that grows", async ({ page, app }) => {
    const calls = sent(page);
    await openApp(page, app, "#/discover/options");
    await expect(options(page)).toBeVisible();
    await expect(search(page)).toBeDisabled();
    await page.getByRole("textbox", { name: question }).fill("Which models?");
    await options(page).getByRole("combobox", { name: "From year" }).selectOption("2020");
    await expect(options(page).getByRole("checkbox", { name: /needs a key/ })).toHaveCount(3);
    for (const input of await options(page).getByRole("checkbox", { name: /needs a key/ }).all()) {
      await expect(input).toBeDisabled();
      await expect(input).not.toBeChecked();
    }
    await options(page).getByRole("checkbox", { name: "arXiv" }).uncheck();
    await options(page).getByRole("spinbutton", { name: "From each source" }).fill("60");
    await options(page).getByRole("spinbutton", { name: "The agent reads" }).fill("75");
    await expect(options(page).getByRole("textbox", { name: "Relevant if", exact: true })).toHaveAttribute("maxlength", "1000");
    await options(page).getByRole("textbox", { name: "Relevant if", exact: true }).fill("  Studies of bonded joints under spectrum loading.  ");
    await search(page).click();
    await expect.poll(() => calls.filter(({ method }) => method === "discover.ask").length).toBe(1);
    const asked = calls.find(({ method }) => method === "discover.ask")?.params;
    expect(asked).toMatchObject({ include: "Studies of bonded joints under spectrum loading.", question: "Which models?", yearFrom: 2020, screenLimit: 75, limit: 60, concepts: true, providers: ["openalex", "crossref", "semanticscholar", "pubmed"] });
    // What is empty is not sent.
    expect(asked).not.toHaveProperty("exclude");
    await expect(page).toHaveURL(/#\/discover\/results\/session\//);
    await expect(page.getByText("The agent is writing the searches. The works appear here as they come.").or(page.getByText("The agent ended without a search. Its conversation says why."))).toBeVisible();
    await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
  });

  test("the agent reads every work when its limit is 0", async ({ page, app }) => {
    const calls = sent(page);
    await openApp(page, app, "#/discover/options");
    await page.getByRole("textbox", { name: question }).fill("Which models?");
    await options(page).getByRole("spinbutton", { name: "The agent reads" }).fill("0");
    await search(page).click();
    await expect.poll(() => calls.find(({ method }) => method === "discover.ask")).toBeTruthy();
    expect(calls.find(({ method }) => method === "discover.ask")?.params).not.toHaveProperty("screenLimit");
  });
});

test("the last searches are listed newest first, open their results, and the last question can be gone on from", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  await expect(page.getByRole("textbox", { name: question })).toHaveValue(/^Which fatigue models are validated/);
  const last = page.locator("#lit-recent li");
  await expect(last).toHaveCount(2);
  const run = last.filter({ hasText: "Which fatigue models are validated" });
  await expect(run).toContainText("today · 9 found");
  await expect(run).toContainText("1 to decide");
  await expect(last.filter({ hasText: "Works that cite" })).toHaveCount(1);
  await run.getByRole("button").click();
  await expect(page).toHaveURL(/#\/discover\/results\/run\//);
  await expect(found(page)).toHaveCount(9);
  // Leaving and coming back keeps the results; the address is theirs.
  await page.reload();
  await expect(found(page)).toHaveCount(9);
  await page.getByRole("button", { name: "New search" }).click();
  await expect(page.getByRole("heading", { name: "What do you want to find?" })).toBeVisible();
});

test("a project without searches says where they will be", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  await expect(page.getByText("Every search is kept here with its results and what you decide.")).toBeVisible();
  await page.goto(`${app.origin}/index.html#/discover/results`);
  await expect(page.getByText("There is no search here yet.")).toBeVisible();
});

test("Discover keeps the side panel of the Library, and no strip of views", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  await expect(side.getByRole("button", { name: "Add to the library", exact: true })).toHaveAttribute("aria-haspopup", "menu");
  await side.locator("summary", { hasText: "Vocabulary" }).click();
  for (const [name, href] of [["Keywords", "#/library/keywords"], ["Taxonomy", "#/library/taxonomy"]])
    await expect(side.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("href", href!);
  await expect(page.getByRole("tablist", { name: "Library views" })).toHaveCount(0);
  await side.getByRole("treeitem").first().click();
  await expect(page.getByRole("main", { name: "Library", exact: true })).toBeVisible();
});

test("a saved search opens its kept results; one that never ran is run", async ({ page }) => {
  const app = await startLibraryApp({ discoverOnline: true });
  try {
    await app.call("discover.saved.save", { name: "Saved mesh", query: '"mesh"', providers: ["openalex"] });
    await openApp(page, app, "#/discover");
    await openSavedSearches(page);
    const calls = sent(page);
    const saved = page.getByRole("list", { name: "Saved searches", exact: true }).getByRole("button", { name: /^Saved mesh/ });
    await saved.click();
    await expect(found(page)).toHaveCount(1);
    await expect(found(page)).toContainText("Online fixture paper");
    expect(calls.filter(({ method }) => method === "discover.saved.run")).toHaveLength(1);
    await page.getByRole("button", { name: "New search" }).click();
    await saved.click();
    await expect(page.getByRole("heading", { level: 1, name: "Saved mesh" })).toBeVisible();
    await expect(found(page)).toHaveCount(1);
    // It was read, not asked again.
    expect(calls.filter(({ method }) => method === "discover.saved.run")).toHaveLength(1);
  } finally {
    await app.close();
  }
});

test("Discover holds its accessible snapshots and axe for the ways to start and the results", async ({ page, app }) => {
  seedDiscover(app);
  for (const [name, route] of [["question", "options"], ["works", "works"], ["build", "build"], ["results", "results"]]) {
    await openApp(page, app, `#/discover/${route}`);
    await expect(name === "results" ? found(page).first() : page.locator("#lit-recent")).toBeVisible();
    await expect(page.getByRole("main", { name: "Discover", exact: true })).toMatchAriaSnapshot({ name: `discover-${name}.aria.yml` });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);
  }
});
