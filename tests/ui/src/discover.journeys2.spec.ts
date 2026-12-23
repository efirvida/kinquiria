import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { openApp, seedDiscover, startLibraryApp, test, token, watch, openSavedSearches } from "./library-app.ts";

const mode = (page: Page, name: string) => page.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: new RegExp(`^${name}`) });
const rows = (page: Page, sources = false) => page.getByRole("table", { name: sources ? "Expansion candidates" : "Search results", exact: true }).getByRole("row");
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
async function term(page: Page, text: string) {
  const input = page.getByRole("combobox", { name: "Add a term" });
  await input.fill(text);
  await input.press("Enter");
}
async function tabTo(page: Page, target: Locator) {
  for (let n = 0; n < 100; n++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}
const work = (id: number, refs: number[] = []) => ({
  id: `https://openalex.org/W${id}`, doi: `https://doi.org/10.5555/journey.${id}`,
  title: `Journey paper ${id}`, publication_year: 2024, authorships: [],
  referenced_works: refs.map((ref) => `https://openalex.org/W${ref}`),
});
const answer = (results: object[]) => ({ status: 200, headers: {}, body: JSON.stringify({ results }) });

// The sole desktop affordance is a file-dialog stand-in. All other requests and events use
// the real HTTP server; neither import reports nor Discover outcomes are mocked in the page.
async function chooseProjectBib(page: Page) {
  await page.addInitScript((token) => {
    let id = 0;
    const listeners = new Set<(event: never) => void>();
    let events: EventSource | undefined;
    Object.assign(window, { workbench: {
      async request(method: string, params: object) {
        if (method === "dialog.chooseFile") return "refs.bib";
        const response = await fetch("/rpc", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ id: `dialog-${++id}`, method, params }) });
        const message = await response.json();
        // The code travels with the refusal: the shell reads unknown_method on project.session as "a fixed workspace".
        if (!message.ok) throw Object.assign(new Error(`${message.error.code}: ${message.error.message}`), { code: message.error.code });
        return message.result;
      },
      subscribe(listener: (event: never) => void) {
        listeners.add(listener);
        if (!events) {
          events = new EventSource(`/events?token=${token}`);
          events.onmessage = (message) => { for (const each of listeners) each(JSON.parse(message.data) as never); };
        }
        return () => { listeners.delete(listener); if (!listeners.size) { events?.close(); events = undefined; } };
      },
    } });
  }, token);
}

test("J2 Judging: skip, revise beside the proposal, and reload without losing judgments or counts", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  const row = rows(page).nth(1);
  const summary = page.locator(".res-bar").first();
  const status = page.getByRole("button", { name: /^Relevance:/ });
  await expect(summary).toContainText("9 found · 4 relevant · 2 not relevant");
  await expect(status).toContainText("Relevance: 1 by you · 3 agent");
  await row.click();
  await row.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(rows(page)).toHaveCount(10);
  await expect(row.getByText("Skipped", { exact: true })).toBeVisible();
  await expect(summary).toContainText("9 found · 3 relevant · 3 not relevant");
  await expect(status).toContainText("Relevance: 1 by you · 2 agent");
  await expect(dock(page).locator(".rel-block.is-you")).toContainText("Not relevant");
  await expect(dock(page).locator(".rel-block:not(.is-you)")).toContainText("Relevant");
  await dock(page).getByRole("button", { name: "Unclear", exact: true }).click();
  await expect(row).toContainText("Unclearyou");
  await expect(summary).toContainText("3 relevant · 2 not relevant (skipped on import, listed) · 3 unclear · 1 not assessed");
  await expect(status).toContainText("Relevance: 1 by you · 2 agent");
  await rows(page).nth(2).getByRole("button", { name: "Skip", exact: true }).click();
  await expect(rows(page).nth(2).getByText("Skipped", { exact: true })).toBeVisible();
  await page.reload();
  await expect(rows(page)).toHaveCount(10, { timeout: 20_000 });
  await expect(rows(page).nth(2).getByText("Skipped", { exact: true })).toBeVisible();
  await row.click();
  await expect(row).toContainText("Unclearyou");
  await expect(dock(page).locator(".rel-block.is-you")).toContainText("Unclear");
  await expect(dock(page).locator(".rel-block:not(.is-you)")).toContainText("Fixture proposal");
  await expect(summary).toContainText("2 relevant · 3 not relevant (skipped on import, listed) · 3 unclear · 1 not assessed");
  await expect(status).toContainText("Relevance: 1 by you · 1 agent");
});

test("J3 From sources: choose a project bib, read the report, expand both ways, accept and skip ranked candidates", async ({ page }) => {
  const filters: string[] = [];
  const keys: (string | null)[] = [];
  const app = await startLibraryApp({ discoverHttp: { async get(url) {
    const filter = new URL(url).searchParams.get("filter") ?? "";
    filters.push(filter);
    if (new URL(url).hostname === "api.openalex.org") keys.push(new URL(url).searchParams.get("api_key"));
    const results = filter.startsWith("doi:") ? [work(1, [10, 20]), work(2, [20])] : filter.startsWith("openalex:") ? [work(10), work(20, [1, 2])] : Array.from({ length: 50 }, () => work(20, [1, 2]));
    return answer(results);
  } } });
  try {
    copyFileSync(`${root}packages/workbench-server/src/fixtures/refs.bib`, join(app.fixture.projectDir, "refs.bib"));
    // OpenAlex refuses keyless requests: without a key the expansion asks nothing (as Citations does).
    await app.call("sources.credentials.set", { name: "OPENALEX_API_KEY", credential: { kind: "value", value: "oa-journey-key-0123456789" } });
    await chooseProjectBib(page);
    await openApp(page, app, "#/discover/sources");
    await page.getByRole("group", { name: "Add sources", exact: true }).getByText("Drop a .bib, RIS, CSL-JSON, PDFs or a folder", { exact: true }).click();
    await expect(page.locator(".report-head")).toContainText("refs.bib");
    await expect(page.locator(".report-head")).toContainText("Done");
    await expect(page.locator(".report-line")).toContainText("4 entries");
    await page.locator(".report-prov summary").click();
    await expect(page.locator(".report-prov")).toContainText("Provider coverage is not available from the file import method.");
    await page.getByRole("group", { name: "Direction", exact: true }).getByRole("button", { name: "Both", exact: true }).click();
    await page.getByRole("group", { name: "Depth", exact: true }).getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("textbox", { name: "Request budget" }).fill("3");
    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await expect(rows(page, true)).toHaveCount(3);
    await expect(rows(page, true).nth(1)).toContainText("Journey paper 20");
    await expect(rows(page, true).nth(1).locator(".seed")).toContainText("2 cite it");
    await expect(rows(page, true).nth(2)).toContainText("Journey paper 10");
    await expect(page.locator(".frontier")).toContainText("both directions · depth 1 · 3 of 3 requests · stopped: budget");
    await rows(page, true).nth(1).getByRole("button", { name: "Accept", exact: true }).click();
    await expect(rows(page, true).nth(1).getByText("Accepted", { exact: true })).toBeVisible({ timeout: 20_000 });
    await rows(page, true).nth(2).getByRole("button", { name: "Skip", exact: true }).click();
    await expect(rows(page, true).nth(2).getByText("Skipped", { exact: true })).toBeVisible();
    await expect(page.locator(".res-bar").first()).toContainText("1 accepted");
    await page.getByRole("tablist", { name: "Library views", exact: true }).getByRole("tab", { name: "References", exact: true }).click();
    await page.getByRole("tree", { name: "Libraries and collections" }).getByRole("treeitem", { name: /^Thesis/ }).click();
    await expect(page.getByRole("grid", { name: /^References in/ })).toContainText("Journey paper 20");
    expect(filters.some((filter) => filter.startsWith("cites:"))).toBe(true);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((key) => key === "oa-journey-key-0123456789")).toBe(true);
  } finally { await app.close(); }
});

test("J3 offline expansion keeps the frontier honest", async ({ page, app }) => {
  await openApp(page, app, "#/discover/sources");
  await page.getByRole("textbox", { name: "Request budget" }).fill("3");
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await expect(page.locator(".frontier")).toContainText("both directions · depth 1 · 1 of 3 requests · stopped: offline — no network grant; nothing was sent.");
  await expect(rows(page, true)).toHaveCount(1);
});

test("J4 no agent: the question and unavailable search remain explained", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which fatigue models?");
  const search = page.getByRole("button", { name: "Search with the agent", exact: true });
  await expect(search).toBeVisible();
  await expect(search).toHaveAttribute("aria-disabled", "true");
  await expect(search).toHaveAttribute("title", /No agent is connected/);
});

test.describe("J4 scripted agent", () => {
  test.use({ agent: { version: 1, steps: [{ action: "prompt", text: "*" }, { action: "event", event: { type: "text", text: "Search session ready." } }] } as never });
  test("ask starts a followed session, results land live, edit query two, discard and return to the plan", async ({ page, app }) => {
    await openApp(page, app, "#/discover/build");
    await term(page, "my original query");
    const original = await page.locator("#qcode").textContent();
    await mode(page, "Ask the agent").click();
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which fatigue models?");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();
    await expect(dock(page).getByRole("tab", { name: "Agent", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(dock(page).getByText("Search session ready.", { exact: true })).toBeVisible();
    seedDiscover(app);
    // Send from the dock, not a protocol shortcut: the agent event refreshes the run without reload.
    await dock(page).getByRole("textbox", { name: "Message the agent", exact: true }).fill("Show the plan");
    await dock(page).getByRole("textbox", { name: "Message the agent", exact: true }).press("Enter");
    await expect(rows(page)).toHaveCount(10);
    // The initial /build hash is reapplied when the first agent run arrives.
    await mode(page, "Ask the agent").click();
    await page.getByRole("button", { name: "Details", exact: true }).click();
    await page.getByRole("button", { name: "Edit in builder", exact: true }).nth(1).click();
    await expect(page.locator(".loaded")).toContainText("query 2 of 3");
    await expect(page.locator("#qcode")).toContainText('("cohesive zone model" OR CZM OR "S–N curve")\nAND "variable amplitude loading"\nAND ("adhesive joint" OR "bonded joint")\nNOT "bolted joint"');
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(page.locator("#qcode")).toHaveText(original!);
    await expect(page.locator(".loaded")).toHaveCount(0);
    await mode(page, "Ask the agent").click();
    await page.getByRole("button", { name: "Details", exact: true }).click();
    await page.getByRole("button", { name: "Edit in builder", exact: true }).nth(1).click();
    await page.getByRole("button", { name: "Back to the plan", exact: true }).click();
    await expect(mode(page, "Ask the agent")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#run-details")).toHaveAttribute("open", "");
  });
});

test("J4 an unrepresentable query refuses without destroying the person's builder", async ({ page, app }) => {
  seedDiscover(app, '"mesh" OR NOT "wave"');
  await openApp(page, app, "#/discover/build");
  await term(page, "keep this");
  const before = await page.locator("#qcode").textContent();
  await mode(page, "Ask the agent").click();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page.getByRole("button", { name: "Edit in builder", exact: true }).nth(1).click();
  await expect(page.getByRole("alert")).toContainText("negation inside an OR group");
  await expect(page.locator("#qcode")).toHaveText(before!);
  await expect(page.locator(".loaded")).toHaveCount(0);
});

test("J5 Saved searches: activate, rerun changed canned results and see only distinct new works counted", async ({ page }) => {
  let round = 0;
  const app = await startLibraryApp({ discoverHttp: { async get() { return answer((round++ === 0 ? [100, 101] : [101, 102, 102]).map((id) => work(id))); } } });
  try {
    // Known owner question: the UI has no save affordance. Only creation uses the protocol.
    await app.call("discover.saved.save", { name: "Journey saved", query: '"mesh"', providers: ["openalex"] });
    await openApp(page, app, "#/discover");
    await openSavedSearches(page);
    const saved = page.getByRole("list", { name: "Saved searches", exact: true }).getByRole("button", { name: /^Journey saved/ });
    await saved.click();
    await expect(mode(page, "Build the query")).toHaveAttribute("aria-selected", "true");
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(1)).toContainText("Journey paper 100");
    await expect(saved).toContainText("2 new");
    await saved.click();
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByRole("table", { name: "Search results", exact: true })).toContainText("Journey paper 102");
    await expect(saved).toContainText("1 new");
    await page.reload();
    await openSavedSearches(page);
    await expect(saved).toContainText("1 new");
  } finally { await app.close(); }
});

test("J6 Keyboard only: wrap the modes, close Options with Escape and select a row with Tab and Enter", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  await tabTo(page, mode(page, "Ask the agent"));
  for (const name of ["From sources", "Build the query", "Citations", "Ask the agent"]) {
    await page.keyboard.press("ArrowRight");
    await expect(mode(page, name)).toBeFocused();
    await expect(mode(page, name)).toHaveAttribute("aria-selected", "true");
  }
  const options = page.getByRole("button", { name: "Options", exact: true });
  await tabTo(page, options);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Search options", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();
  await expect(options).toHaveAttribute("aria-expanded", "false");
  await tabTo(page, rows(page).nth(2));
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(dock(page).getByRole("heading", { name: "Nonlinear damage accumulation in adhesively bonded T-joints" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(rows(page).nth(2).getByRole("button", { name: "Import", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(2).getByText("In library", { exact: true })).toBeVisible({ timeout: 20_000 });
});

test("J6 focus stays on the row after keyboard import and skip", async ({ page, app }) => {
  test.fixme(true, "SearchResults replaces the focused action buttons with status spans, leaving focus on body; the mockup has no post-action focus policy.");
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  await tabTo(page, rows(page).nth(1).getByRole("button", { name: "Import", exact: true }));
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(1).getByText("In library", { exact: true })).toBeVisible();
  await expect(rows(page).nth(1)).toBeFocused();
  await tabTo(page, rows(page).nth(2).getByRole("button", { name: "Skip", exact: true }));
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(2).getByText("Skipped", { exact: true })).toBeVisible();
  await expect(rows(page).nth(2)).toBeFocused();
});

test("J7 invalid builder term gives a human message and sends no search", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const searches: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/rpc") && request.postDataJSON().method === "discover.search") searches.push(request.url()); });
  await openApp(page, app, "#/discover/build");
  await term(page, 'mesh "broken');
  await expect(page.getByRole("alert")).toHaveText("A query term cannot contain a double quote.");
  await expect(page.getByRole("button", { name: "Run search", exact: true })).toBeDisabled();
  expect(searches).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});

test("J7 rate limit and missing key appear in coverage instead of masquerading as results", async ({ page }) => {
  const app = await startLibraryApp({ discoverHttp: { async get() { return { status: 429, headers: { "retry-after": "0" }, body: "{}" }; } } });
  try {
    await app.call("discover.saved.save", { name: "Coverage journey", query: '"mesh"', providers: ["openalex", "scopus"] });
    await openApp(page, app, "#/discover");
    await openSavedSearches(page);
    await page.getByRole("button", { name: /^Coverage journey/ }).click();
    await expect(mode(page, "Build the query")).toHaveAttribute("aria-selected", "true", { timeout: 20_000 });
    const coverage = page.getByRole("list", { name: "Provider status", exact: true });
    // The builder is shown while the saved search runs (its progress strip is under it); the coverage appears when it ends.
    await expect(coverage).toContainText("Scopus", { timeout: 20_000 });
    await expect(coverage).toContainText("Inactive: no key");
    await expect(coverage).toContainText("OpenAlex");
    await expect(coverage).toContainText(/429|rate.limit/i);
    await expect(rows(page)).toHaveCount(1);
  } finally { await app.close(); }
});

test("J7 empty results explain that absence is not evidence of absence", async ({ page }) => {
  test.fixme(true, "The mockup and SearchResults have no empty-results explanatory state; owner mockup decision required.");
  const app = await startLibraryApp({ discoverHttp: { async get() { return answer([]); } } });
  try {
    await app.call("discover.saved.save", { name: "Empty journey", query: '"mesh"', providers: ["openalex"] });
    await openApp(page, app, "#/discover");
    await page.getByRole("button", { name: /^Empty journey/ }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByRole("main", { name: "Discover", exact: true })).toContainText(/not evidence of absence/i);
  } finally { await app.close(); }
});

test("J7 a destination removed since selection gives a readable error and does not mark imported", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  await expect(rows(page).nth(1).getByRole("button", { name: "Import", exact: true })).toBeEnabled();
  // Remove registration, not files, after the UI sends the import request.
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method === "discover.import") await app.call("library.unregister", { id: "thesis" });
    await route.continue();
  });
  await rows(page).nth(1).getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(/library|path|destination/i);
  await expect(rows(page).nth(1).getByText("In library", { exact: true })).toHaveCount(0);
});
