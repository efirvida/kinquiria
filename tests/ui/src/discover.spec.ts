import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { root } from "./fixtures.ts";
import { expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { openApp, seedDiscover, startLibraryApp, test, watch } from "./library-app.ts";
import { startServer } from "./server.ts";
import { guardNetwork } from "./network.ts";

const mode = (page: Page, name: string) => page.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: new RegExp(`^${name}`) });
async function freeTerm(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Add a term" }).fill(text);
  await page.getByRole("combobox", { name: "Add a term" }).press("Enter");
}

test("Discover ask form remains present without an agent, and options close on Escape and outside click", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/discover");
  await expect(page.getByRole("textbox", { name: "Your research question", exact: true })).toBeVisible();
  const search = page.getByRole("button", { name: "Search with the agent", exact: true });
  await expect(search).toHaveAttribute("aria-disabled", "true");
  await expect(search).toHaveAttribute("title", /Agent unavailable: No agent is connected/);
  const options = page.getByRole("button", { name: "Options", exact: true });
  await options.click();
  await expect(page.getByRole("group", { name: "Search options", exact: true })).toBeVisible();
  await expect(page.locator(".pop-budget")).toContainText("About 3 queries");
  await expect(page.locator(".pop-budget")).toContainText("4 providers");
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();
  await expect(options).toHaveAttribute("aria-expanded", "false");
  await options.click();
  await page.getByRole("textbox", { name: "Your research question", exact: true }).click();
  await expect(options).toHaveAttribute("aria-expanded", "false");
  expect(seen.forbidden).toEqual([]);
});

test("Discover mode keyboard navigation wraps left and right and preserves the question", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which models?");
  await mode(page, "Ask the agent").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(mode(page, "Citations")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(mode(page, "Ask the agent")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "Your research question", exact: true })).toHaveValue("Which models?");
  await page.keyboard.press("ArrowRight");
  await expect(mode(page, "From sources")).toHaveAttribute("aria-selected", "true");
});

test("Discover builder adds and removes free terms, generates typed syntax and preserves scope options", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  await freeTerm(page, "mesh");
  await freeTerm(page, "wave propagation");
  const code = page.locator("#qcode");
  await expect(code).toContainText('mesh\nAND "wave propagation"');
  await expect(code).toContainText("in: title, abstract · years: 2015–");
  await expect(page.locator(".cc.is-free")).toHaveCount(2);
  await page.getByRole("group", { name: "Expansion", exact: true }).getByRole("button", { name: "none", exact: true }).click();
  await expect(page.getByRole("button", { name: "none", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Remove mesh from the query" }).click();
  await expect(code).not.toContainText("mesh");
  await expect(code).not.toContainText("AND");
  await expect(page.getByRole("textbox", { name: "Query", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy the typed query" })).toBeVisible();
});

test("Discover loads OR and NOT from a plan and discard restores the original builder", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover/build-2");
  await expect(page.locator(".loaded")).toContainText("query 2 of 3");
  await expect(page.locator("#qcode")).toContainText('NOT "bolted joint"');
  await expect(page.locator(".qb-row.is-not")).toContainText("bolted joint");
  await expect(page.locator(".qb-or")).toHaveCount(3);
  await page.getByRole("button", { name: "Remove bolted joint from the query" }).click();
  await expect(page.locator("#qcode")).not.toContainText("NOT");
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.locator(".loaded")).toHaveCount(0);
  await expect(page.locator(".cc")).toHaveCount(0);
});

test("Discover refuses negation inside OR without changing the builder", async ({ page, app }) => {
  seedDiscover(app, '"mesh" OR NOT "wave"');
  await openApp(page, app, "#/discover/build");
  await freeTerm(page, "keep me");
  const before = await page.locator("#qcode").textContent();
  const runs = await app.call("discover.runs", {});
  await page.evaluate(() => { location.hash = "#/discover/build-2"; });
  await expect(page.getByRole("alert")).toContainText("negation inside an OR group");
  await expect(page.locator("#qcode")).toHaveText(before!);
  await expect(page.locator(".loaded")).toHaveCount(0);
  expect(await app.call("discover.runs", {})).toEqual(runs);
});

test("Discover run search validates generated text and reports offline without sending anything", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const exchanges: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/rpc")) exchanges.push(request.postDataJSON().method); });
  await openApp(page, app, "#/discover/build");
  await freeTerm(page, "mesh");
  await page.getByRole("button", { name: "Run search", exact: true }).click();
  await expect(page.getByText("Offline: no network grant", { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Provider status" }).getByRole("listitem")).toHaveCount(5);
  expect(exchanges.indexOf("discover.parse")).toBeLessThan(exchanges.indexOf("discover.search"));
  expect(seen.forbidden).toEqual([]);
  expect(seen.errors).toEqual([]);
  const before = await app.call("discover.runs", {});
  expect(before).toMatchObject({ runs: [] });
});

test("Discover builder keyless providers stay unchecked and disabled, keyed choices can be left out", async ({ page, app }) => {
  await openApp(page, app, "#/discover/build");
  const providers = page.getByRole("group", { name: "Providers", exact: true });
  const inactive = providers.locator(".is-inactive input");
  await expect(inactive).toHaveCount(3);
  for (const input of await inactive.all()) { await expect(input).toBeDisabled(); await expect(input).not.toBeChecked(); }
  await providers.getByRole("checkbox", { name: "OpenAlex", exact: true }).uncheck();
  await freeTerm(page, "mesh");
  await page.getByRole("button", { name: "Run search", exact: true }).click();
  await expect(page.getByRole("list", { name: "Provider status" }).getByRole("listitem")).toHaveCount(4);
});

test("Discover expansion uses direction depth budget and reports offline in words", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const requests: object[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/rpc") && request.postDataJSON().method === "discover.expand") requests.push(request.postDataJSON().params); });
  await openApp(page, app, "#/discover/sources");
  await page.getByRole("group", { name: "Direction", exact: true }).getByRole("button", { name: "References", exact: true }).click();
  await page.getByRole("group", { name: "Depth", exact: true }).getByRole("button", { name: "2", exact: true }).click();
  await page.getByRole("textbox", { name: "Request budget" }).fill("7");
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await expect(page.locator(".frontier")).toContainText("stopped: offline — no network grant; nothing was sent.");
  // The page names the expansion (`searchId`) so its progress can be shown and it can be cancelled.
  expect(requests).toEqual([{ libraryId: "thesis", direction: "references", depth: 2, budget: 7, searchId: expect.any(String) }]);
  expect(seen.forbidden).toEqual([]);
});

test("Discover results select by click and Enter; skip keeps the person beside the agent proposal", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, "#/discover");
  const table = page.getByRole("table", { name: "Search results", exact: true });
  const row = table.getByRole("row").nth(1);
  await row.click();
  await expect(row).toHaveAttribute("aria-selected", "true");
  await table.getByRole("row").nth(2).focus();
  await page.keyboard.press("Enter");
  await expect(table.getByRole("row").nth(2)).toHaveAttribute("aria-selected", "true");
  await row.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(row).toContainText("Not relevantyou");
  await expect(row).toHaveClass("is-skipped");
  await expect(row.getByText("Skipped", { exact: true })).toBeVisible();
  const stored = await app.call("discover.run", { runId: run.id }) as { results: { relevance: object }[] };
  expect(stored.results[0]?.relevance).toMatchObject({ by: "person", verdict: "not_relevant", proposal: { verdict: "relevant" } });
});

test("Discover imports a search result into the writable destination and marks it In library", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, "#/discover");
  const row = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(1);
  await row.getByRole("button", { name: "Import", exact: true }).click();
  await expect(row.getByText("In library", { exact: true })).toBeVisible();
  const stored = await app.call("discover.run", { runId: run.id }) as { results: { library: object }[] };
  expect(stored.results[0]?.library).toMatchObject({ libraryId: "thesis" });
});

test("Discover sources keep the library choice, candidate accept and screening control that waits for an agent", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover/sources");
  await page.getByRole("button", { name: "change", exact: true }).click();
  await expect(page.getByRole("menuitemradio", { name: "Thesis", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitemradio")).toHaveCount(1);
  await page.keyboard.press("Escape");
  const screen = page.getByRole("button", { name: "Ask the agent to screen", exact: true });
  await expect(screen).toHaveAttribute("aria-disabled", "true");
  await expect(screen).toHaveAttribute("title", /Agent unavailable: No agent is connected/);
  const row = page.getByRole("table", { name: "Expansion candidates", exact: true }).getByRole("row").nth(1);
  await expect(row.locator(".seed")).toContainText("9 cite it");
  await row.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(row.getByText("Accepted", { exact: true })).toBeVisible();
});

test("Discover online search consumes canned provider data through the server", async ({ page }) => {
  const app = await startLibraryApp({ discoverOnline: true });
  try {
    await openApp(page, app, "#/discover/build");
    await freeTerm(page, "mesh");
    const providers = page.getByRole("group", { name: "Providers", exact: true });
    for (const input of await providers.getByRole("checkbox").all()) if (await input.isEnabled()) await input.uncheck();
    await providers.getByRole("checkbox", { name: "OpenAlex", exact: true }).check();
    await page.getByRole("button", { name: "Run search", exact: true }).click();
    await expect(page.getByRole("table", { name: "Search results", exact: true })).toContainText("Online fixture paper");
  } finally { await app.close(); }
});

test("Discover destination choice persists from seeds to search imports", async ({ page, app }) => {
  const run = seedDiscover(app);
  await app.call("library.path.save", { resolution: ["thesis", "lab-shared"], policies: { "lab-shared": { read_only: false } } });
  await openApp(page, app, "#/discover/sources");
  await page.getByRole("button", { name: "change", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Lab shared", exact: true }).click();
  await mode(page, "Ask the agent").click();
  const row = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(1);
  await row.getByRole("button", { name: "Import", exact: true }).click();
  await expect(row.getByText("In library", { exact: true })).toBeVisible();
  const stored = await app.call("discover.run", { runId: run.id }) as { results: { library: object }[] };
  expect(stored.results[0]?.library).toMatchObject({ libraryId: "lab-shared" });
});

// "Concept labels expand only in concepts mode" moved to discover.build.spec.ts, which reads a real vocabulary.

test.describe("Discover with a scripted agent", () => {
  test.use({ agent: { version: 1, steps: [] } });
  test("Discover ask sends the question and options and refreshes run history on agent state", async ({ page, app }) => {
    const asked: object[] = [];
    page.on("request", (request) => { if (request.url().endsWith("/rpc") && request.postDataJSON().method === "discover.ask") asked.push(request.postDataJSON().params); });
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which models?");
    await page.getByRole("button", { name: "Options", exact: true }).click();
    await page.getByRole("combobox", { name: "From", exact: true }).selectOption("2020");
    // Screening has no limit unless one is typed; the field takes digits only.
    const screen = page.getByRole("textbox", { name: "Screen up to", exact: true });
    await expect(screen).toHaveValue("");
    await expect(screen).toHaveAttribute("placeholder", "all");
    await screen.fill("7a5");
    await expect(screen).toHaveValue("75");
    // A provider without a key is not used by the agent's search, so Options does not list it.
    const offered = page.getByRole("group", { name: "Providers", exact: true });
    await expect(offered.getByRole("checkbox")).toHaveCount(5);
    await expect(offered).not.toContainText("no key");
    // The criteria of the session: two text areas of at most 1000 characters, sent as `include` and `exclude`; blank ones are not sent.
    const include = page.getByRole("textbox", { name: "Include", exact: true });
    const exclude = page.getByRole("textbox", { name: "Exclude", exact: true });
    await expect(include).toHaveAttribute("maxlength", "1000");
    await expect(exclude).toHaveAttribute("maxlength", "1000");
    await include.fill("  Studies of bonded joints under spectrum loading.  ");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatchObject({ include: "Studies of bonded joints under spectrum loading.", question: "Which models?", yearFrom: 2020, screenLimit: 75, concepts: true, providers: ["openalex", "crossref", "semanticscholar", "pubmed"] });
    expect(asked[0]).not.toHaveProperty("exclude");
    const sessions = await app.call("agent.sessions", {}) as { sessions: { id: string }[] };
    expect(sessions.sessions).toHaveLength(1);
    seedDiscover(app);
    await app.call("agent.prompt", { sessionId: sessions.sessions[0]!.id, text: "Finish" });
    await expect(page.locator(".lastrun")).toContainText("3 queries · 1 provider · 9 found · 8 screened");
    await expect(page.getByRole("table", { name: "Search results", exact: true }).getByRole("row")).toHaveCount(10);
  });
});

const manySteps = Array.from({ length: 40 }, (_, i) => [
  { action: "event", event: { type: "tool_start", id: `t${i}`, name: "discover_get", input: { n: i } } },
  { action: "event", event: { type: "tool_end", id: `t${i}`, name: "discover_get", result: { content: [{ type: "text", text: `page ${i}` }] }, isError: false } },
]).flat();
test.describe("Discover agent panel follows a long conversation", () => {
  test.use({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        ...manySteps,
        { action: "event", event: { type: "text", text: "Last line of the conversation." } },
        { action: "event", event: { type: "turn_end" } },
      ],
    } as never,
  });
  test("the dock keeps the end of a long conversation in view", async ({ page, app }) => {
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which models?");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    await dock.getByRole("tab", { name: "Agent", exact: true }).click();
    await expect(dock.getByText("Last line of the conversation.")).toBeVisible();
    const scroller = dock.locator(".dock-scroll").first();
    const atEnd = () => scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 8);
    expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    expect(await atEnd()).toBe(true);
  });
});

test.describe("results appear while the agent is still working", () => {
  const pause = { action: "dialog", request: { kind: "confirm", title: "Wait", message: "Hold" }, answer: true };
  test.use({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "tool_start", id: "run1", name: "discover_run", input: { question: "q" } } },
        pause,
        { action: "event", event: { type: "tool_end", id: "run1", name: "discover_run", result: { content: [{ type: "text", text: "{}" }] }, isError: false } },
        pause,
        { action: "event", event: { type: "text", text: "Done." } },
        { action: "event", event: { type: "turn_end" } },
      ],
    } as never,
  });
  test("the list and the counters are there while the agent is still working", async ({ page, app }) => {
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which models?");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();
    const rows = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row");
    await expect(rows).toHaveCount(1);
    const waiting = async () => {
      const sessions = (await app.call("agent.sessions", {})) as { sessions: { id: string }[] };
      const id = sessions.sessions[0]!.id;
      const transcript = (await app.call("agent.transcript", { sessionId: id })) as { dialogs: { dialogId: string }[] };
      return { id, dialog: transcript.dialogs[0]?.dialogId };
    };
    await expect.poll(async () => (await waiting()).dialog).toBeTruthy();
    // The agent wrote its run while it works; the first dialog holds it before the tool reports back.
    seedDiscover(app);
    const first = await waiting();
    await app.call("agent.dialog.answer", { sessionId: first.id, dialogId: first.dialog!, answer: true });
    // The tool finished and a second dialog keeps the agent working: the results are already there.
    await expect(rows).toHaveCount(10);
    await expect(page.locator(".res-bar").first()).toContainText("found");
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    await expect(dock.locator(".chip-agent")).toHaveText("Needs you");
    const second = await waiting();
    await app.call("agent.dialog.answer", { sessionId: second.id, dialogId: second.dialog!, answer: true });
  });
});

test("the dock composer names the conversation model chosen in Settings", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await dock.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(dock.getByRole("combobox", { name: "Model" })).toContainText("No model chosen");
  await app.call("routing.set", { scope: "project", kind: "conversation", model: { provider: "fixture", id: "fixture-model-1", family: "fixture" } });
  await page.reload();
  await dock.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(dock.getByRole("combobox", { name: "Model" })).toContainText("fixture-model-1");
  await expect(dock.getByRole("combobox", { name: "Model" })).not.toContainText("unavailable");
});

test("with no writable library, Import says why in the table and the dock and sends nothing", async ({ page, app }) => {
  seedDiscover(app);
  await app.call("library.path.save", { resolution: ["lab-shared"], policies: { "lab-shared": { read_only: true, share: "never" } } });
  const imports: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/rpc") && request.postDataJSON().method === "discover.import") imports.push(request.postDataJSON().method); });
  await openApp(page, app, "#/discover");
  const rows = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row");
  const tableImport = rows.nth(1).getByRole("button", { name: "Import" });
  await expect(tableImport).toHaveAttribute("aria-disabled", "true");
  await expect(tableImport).toHaveAttribute("title", /No writable library in this project's path\. Add or create one in Libraries/);
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const dockImport = dock.getByRole("button", { name: "Import", exact: true });
  await expect(dockImport).toHaveAttribute("aria-disabled", "true");
  await expect(dockImport).toHaveAttribute("title", /No writable library/);
  await dockImport.click({ force: true });
  await tableImport.click({ force: true });
  await page.waitForTimeout(300);
  expect(imports).toEqual([]);
});

test("Discover dock judgments preserve proposals, import and skip, and show live status counts", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("tab", { name: "Result", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(dock.getByText("Proposed by the agent", { exact: true })).toBeVisible();
  await dock.getByRole("button", { name: "Unclear", exact: true }).click();
  await expect(dock.locator(".rel-block.is-you")).toContainText("Unclear");
  await expect(dock.getByText("Proposed by the agent", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Relevance:/ })).toContainText("by you");
  await dock.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dock.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
  await expect(dock.getByText("In library", { exact: true })).toBeVisible();
  await page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(2).click();
  await dock.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(dock.locator(".rel-block.is-you")).toContainText("Not relevant");
  await expect(page.getByRole("button", { name: /providers · .*need a key/ })).toBeVisible();
});

test("Discover Details, Edit in builder, Back to the plan, Discard and dock keyboard tabs", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.locator("#run-details")).toHaveAttribute("open", "");
  await expect(page.getByRole("tab", { name: "Agent", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Edit in builder", exact: true }).nth(1).click();
  await expect(page.locator(".loaded")).toContainText("query 2 of 3");
  await expect(mode(page, "Build the query")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Back to the plan", exact: true }).click();
  await expect(mode(page, "Ask the agent")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#run-details")).toHaveAttribute("open", "");
  await mode(page, "Build the query").click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.locator(".loaded")).toHaveCount(0);
  await page.getByRole("tab", { name: "Agent", exact: true }).focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Claim", exact: true })).toBeFocused();
  await expect(page.getByText("Claim: not yet available", { exact: true })).toBeVisible();
});

test("Discover library sections retain unavailable vocabulary and close returns to Library", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  await expect(side.getByRole("button", { name: "Add to the library", exact: true })).toHaveAttribute("aria-haspopup", "menu");
  // The vocabulary section lists Keywords, Review queue and Taxonomy; the keyword map is a tab of Keywords, not a row.
  for (const [name, href] of [["Keywords", "#/library/keywords"], ["Review queue", "#/library/review-queue"], ["Taxonomy", "#/library/taxonomy"]]) {
    await expect(side.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("href", href!);
    await expect(side.getByRole("link", { name: new RegExp(`^${name}`) })).not.toHaveAttribute("aria-disabled", "true");
  }
  await expect(side.getByRole("link", { name: "Keyword map", exact: true })).toHaveCount(0);
  await expect(side.getByRole("list", { name: "Saved searches", exact: true })).toBeAttached();
  // Discover is a Library screen: its functional views lead back (discover.html:196).
  await page.getByRole("tablist", { name: "Library views", exact: true }).getByRole("tab", { name: "References", exact: true }).click();
  await expect(page.getByRole("main", { name: "Library", exact: true })).toBeVisible();
});

test("Discover saved search row runs its stored query in Build mode", async ({ page }) => {
  const app = await startLibraryApp({ discoverOnline: true });
  try {
    await app.call("discover.saved.save", { name: "Saved mesh", query: '"mesh"', providers: ["openalex"] });
    await openApp(page, app, "#/discover");
    await page.getByRole("complementary", { name: "Library side panel", exact: true }).getByRole("button", { name: /^Saved mesh/ }).click();
    await expect(mode(page, "Build the query")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("table", { name: "Search results", exact: true })).toContainText("Online fixture paper");
  } finally { await app.close(); }
});

test("Discover accessible snapshots and axe hold for the Ask, Build and Sources modes", async ({ page, app }) => {
  await openApp(page, app, "#/discover");
  for (const [name, tab] of [["ask", "Ask the agent"], ["sources", "From sources"], ["build", "Build the query"]]) {
    await mode(page, tab!).click();
    await expect(page.getByRole("main", { name: "Discover", exact: true })).toMatchAriaSnapshot({ name: `discover-${name}.aria.yml` });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);
  }
});

test.describe("Discover screenshot fixture", () => {
  test.use({ agent: { version: 1, steps: [] } });
  test("Discover screenshots app and mockup in every requested state", async ({ page, app, browser }, info) => {
  const run = seedDiscover(app);
  copyFileSync(`${root}packages/workbench-server/src/fixtures/refs.bib`, join(app.fixture.projectDir, "refs.bib"));
  await app.call("discover.import", { keys: [run.keys[3]], libraryId: "thesis" });
  mkdirSync("/tmp/gs-discover2", { recursive: true });
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: info.project.name === "dark" ? "dark" : "light", reducedMotion: "reduce" });
  const blocked: string[] = [];
  await guardNetwork(context, server.origin, blocked);
  const mockup = await context.newPage();
  try {
    await page.addInitScript((theme) => localStorage.setItem("gs-theme", theme), info.project.name);
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which fatigue models are validated for bonded composite joints under variable-amplitude loading?");
    for (const [state, mockHash, appHash] of [["ask", "", ""], ["options", "#options", "/options"], ["sources", "#sources", "/sources"], ["build", "#build", "/build"], ["build-2", "#build-2", "/build-2"], ["selected", "", ""], ["details", "#details", "/ask"]]) {
      await mockup.goto(`${server.origin}/mockups/discover.html?theme=${info.project.name}&state=${state}${mockHash}`);
      await page.evaluate((hash) => { location.hash = `#/discover${hash}`; }, appHash);
      if (state === "ask" || state === "selected") await mode(page, "Ask the agent").click();
      if (state === "selected") await page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(1).click();
      if (state === "options") await expect(page.getByRole("group", { name: "Search options", exact: true })).toBeVisible();
      if (state === "sources") {
        await expect(page.getByRole("table", { name: "Expansion candidates", exact: true })).toBeVisible();
        await page.getByRole("group", { name: "Add sources", exact: true }).evaluate((element) => {
          const dataTransfer = new DataTransfer(); dataTransfer.setData("text/plain", "refs.bib");
          element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
        });
        await expect(page.locator(".report-head")).toContainText("refs.bib");
      }
      if (state === "details") {
        await page.getByRole("button", { name: "Details", exact: true }).click();
        await expect(page.locator("#run-details")).toHaveAttribute("open", "");
      }
      if (state === "build-2") await expect(page.locator(".loaded")).toBeVisible();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await mockup.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `/tmp/gs-discover2/${info.project.name}-${state}-app.png` });
      await mockup.screenshot({ path: `/tmp/gs-discover2/${info.project.name}-${state}-mockup.png` });
    }
    expect(blocked).toEqual([]);
  } finally { await context.close(); await server.close(); }
  });
});
