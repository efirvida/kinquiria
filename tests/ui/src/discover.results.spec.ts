import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { recordRun } from "../../../packages/harness/dist/index.js";
import { ingestBibtex } from "../../../packages/library/dist/index.js";
import { addDialog, answer, dock, found, more, only, search, sent, show, term, work } from "./discover-app.ts";
import { seedKeywordParity } from "./keyword-parity.ts";
import { openApp, openSavedSearches, seedDiscover, startLibraryApp, test, watch } from "./library-app.ts";

/** The page of one run: the fixture also has the works an expansion found, which is the newer search. */
const resultsOf = (run: { readonly id: string }) => `#/discover/results/run/${run.id}`;

test("Results: the state of each work, who gave it, and the list by state", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, resultsOf(run));
  await expect(page.locator(".lit-head")).toContainText("See and edit the 3 searches · 2015–2026 · 9 found · 1 source answered");
  await expect(found(page).nth(0)).toContainText("Relevant");
  await expect(found(page).nth(0).getByText("suggested by the agent")).toBeAttached();
  await expect(found(page).nth(2)).toContainText("you");
  await expect(found(page).nth(6)).toContainText("Not assessed");
  for (const [name, count] of [["All", 9], ["Relevant", 4], ["Unclear", 2], ["Not assessed", 1], ["Not relevant", 2]] as const) {
    await show(page, name).click();
    await expect(show(page, name)).toContainText(String(count));
    await expect(found(page)).toHaveCount(count);
  }
});

test("Results: R, U and N decide with the keyboard, beside what the agent suggested, and are kept", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, resultsOf(run));
  await found(page).nth(0).focus();
  await page.keyboard.press("n");
  await expect(found(page).nth(0)).toContainText("Not relevant");
  await expect(found(page).nth(0)).toContainText("you");
  await expect(found(page).nth(0)).toBeFocused();
  await expect(dock(page).getByRole("region", { name: "Relevance" })).toContainText("Not relevant decided by you");
  await expect(dock(page)).toContainText("The agent had suggested: Relevant. Fixture proposal");
  await page.keyboard.press("ArrowDown");
  await expect(found(page).nth(1)).toBeFocused();
  await expect(found(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(dock(page).getByRole("heading", { level: 2 })).toHaveText("Nonlinear damage accumulation in adhesively bonded T-joints");
  // The buttons of the Details decide too.
  await dock(page).getByRole("group", { name: "Your judgment" }).getByRole("button", { name: "Unclear" }).click();
  await expect(found(page).nth(1)).toContainText("Unclear");
  await expect(show(page, "Relevant")).toContainText("2");
  // What leaves the state that is shown leaves the list, and the next one is ready.
  await show(page, "Relevant").click();
  await found(page).nth(0).focus();
  await page.keyboard.press("u");
  await expect(found(page)).toHaveCount(1);
  await expect(found(page).nth(0)).toBeFocused();
  await page.reload();
  await expect(show(page, "Relevant")).toContainText("1");
  await expect(show(page, "Unclear")).toContainText("4");
  const stored = (await app.call("discover.run", { runId: run.id })) as { results: { relevance: object }[] };
  expect(stored.results[0]?.relevance).toMatchObject({ by: "person", verdict: "not_relevant", proposal: { verdict: "relevant" } });
});

test("Results: a decision that cannot be kept goes back and says why", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, resultsOf(run));
  await expect(found(page)).toHaveCount(9);
  await page.route("**/rpc", async (route) => {
    const { id, method } = route.request().postDataJSON();
    if (method === "discover.judge") await route.fulfill({ json: { id, ok: false, error: { code: "internal", message: "the disk is full" } } });
    else await route.continue();
  });
  await found(page).nth(0).focus();
  await page.keyboard.press("n");
  await expect(page.getByRole("main")).toContainText("the disk is full");
  await expect(found(page).nth(0)).toContainText("Relevant");
  await expect(found(page).nth(0)).not.toContainText("you");
});

test("Results: the relevant works that are not in a library are added together, after their list and the library are shown", async ({ page, app }) => {
  const run = seedDiscover(app);
  await app.call("library.path.save", { resolution: ["thesis", "lab-shared"], policies: { "lab-shared": { read_only: false } } });
  const calls = sent(page);
  await openApp(page, app, resultsOf(run));
  await page.getByRole("button", { name: "Add 4 relevant to library…" }).click();
  await expect(addDialog(page).getByRole("list", { name: "Works to add" }).getByRole("listitem")).toHaveCount(4);
  await addDialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(calls.filter(({ method }) => method === "discover.import")).toHaveLength(0);
  await page.getByRole("button", { name: "Add 4 relevant to library…" }).click();
  await addDialog(page).getByRole("radio", { name: /^Lab shared/ }).check();
  await addDialog(page).getByRole("button", { name: "Add to library" }).click();
  await expect(page.getByText("4 works added to Lab shared.")).toBeVisible({ timeout: 20_000 });
  await expect(found(page).filter({ hasText: "In your library" })).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Add 0 relevant to library…" })).toBeDisabled();
  expect(calls.filter(({ method }) => method === "discover.import")).toHaveLength(1);
  const stored = (await app.call("discover.run", { runId: run.id })) as { results: { library: object }[] };
  expect(stored.results[0]?.library).toMatchObject({ libraryId: "lab-shared" });
});

test("Results: one work is added from its Details, and is then in the References", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, resultsOf(run));
  await found(page).nth(1).click();
  await dock(page).getByRole("button", { name: "Add to library…" }).click();
  await expect(addDialog(page).getByRole("radio", { name: /^Thesis/ })).toBeChecked();
  await expect(addDialog(page).getByRole("radio", { name: /^Lab shared/ })).toBeDisabled();
  await addDialog(page).getByRole("button", { name: "Add to library" }).click();
  await expect(found(page).nth(1)).toContainText("In your library", { timeout: 20_000 });
  await expect(dock(page).getByRole("button", { name: "Add to library…" })).toHaveCount(0);
  await page.getByRole("tree", { name: "Libraries" }).getByRole("treeitem", { name: /^Thesis/ }).click();
  await expect(page.getByRole("grid", { name: /^References in/ })).toContainText("Nonlinear damage accumulation in adhesively bonded T-joints");
});

test("Results: with no library that can be added to, the page says so and sends nothing", async ({ page, app }) => {
  const run = seedDiscover(app);
  await app.call("library.path.save", { resolution: ["lab-shared"], policies: { "lab-shared": { read_only: true, share: "never" } } });
  await openApp(page, app, resultsOf(run));
  for (const button of [page.getByRole("button", { name: "Add 4 relevant to library…" }), dock(page).getByRole("button", { name: "Add to library…" })]) {
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("title", /add or create one in Libraries/);
  }
});

test("Results: a library that goes while the work is added gives a readable reason and adds nothing", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, resultsOf(run));
  await dock(page).getByRole("button", { name: "Add to library…" }).click();
  await page.route("**/rpc", async (route) => {
    // It leaves the project and then the list of this computer: a library of the project alone is still found in its folder.
    if (route.request().postDataJSON().method === "discover.import") {
      await app.call("library.path.save", { resolution: ["lab-shared"], policies: {} });
      await app.call("library.unregister", { id: "thesis" });
    }
    await route.continue();
  });
  await addDialog(page).getByRole("button", { name: "Add to library" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/library|path|destination/i);
  await expect(found(page).filter({ hasText: "In your library" })).toHaveCount(0);
});

test("Results: what each source gave, and the works whose DOI does not exist, can be inspected and not added", async ({ page, app }) => {
  const run = seedDiscover(app, undefined, true);
  await openApp(page, app, resultsOf(run));
  const cover = page.locator("#cov");
  await expect(cover).toHaveAttribute("aria-expanded", "false");
  await cover.click();
  await expect(cover).toHaveAttribute("aria-expanded", "true");
  const area = page.locator("#cov-t");
  await expect(area.getByRole("table", { name: "What each source gave" })).toContainText("OpenAlex");
  await expect(area).toContainText("2 more are not listed: their DOI does not exist.");
  await area.locator("summary", { hasText: "Works that are not listed" }).click();
  await expect(area.getByRole("listitem")).toHaveCount(2);
  await expect(area.getByRole("listitem").first()).toContainText("Adaptive fatigue envelopes for bonded joints · 2021 · J. Adhes. Sci. Technol. · 10.1000/not-registered · OpenAlex");
  await expect(area.getByRole("button")).toHaveCount(0);
  // A DOI the registry did not answer about is said to be so.
  await found(page).nth(1).click();
  await dock(page).locator("summary", { hasText: "Details" }).click();
  await expect(dock(page)).toContainText("not checked with the registry");
});

test("Results: an answer that stopped short is told from one that failed, and from nothing found", async ({ page }) => {
  const app = await startLibraryApp({ discoverHttp: { async get(url) { return url.includes("crossref") ? { status: 200, headers: {}, body: JSON.stringify({ status: "ok", message: { "total-results": 0, items: [] } }) } : { status: 429, headers: { "retry-after": "0" }, body: "{}" }; } } });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "mesh");
    await only(page, "OpenAlex", "Crossref");
    await search(page).click();
    await expect(page.getByRole("button", { name: "OpenAlex did not" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("The sources that answered have nothing with this search.")).toBeVisible();
    await page.getByRole("button", { name: "OpenAlex did not" }).click();
    await expect(page.locator("#cov-t").getByRole("row", { name: /^OpenAlex/ })).toContainText("Did not answer: it limited the requests");
  } finally {
    await app.close();
  }
});

test("Results: two sources with one work are one row, with all that both say", async ({ page, app }) => {
  const parsed = ingestBibtex("@article{merged, title={Combined provider discovery paper}, doi={10.5555/ui-merge}, keywords={cohesive calibration}}");
  const first = parsed.entries[0]!;
  const abstract = "The second provider supplies the complete abstract for this combined discovery paper.";
  const from = { format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash };
  recordRun(app.fixture.projectDir, {
    ts: new Date().toISOString(), origin: "agent", question: "Which papers?",
    queries: [{ query: "paper", providers: ["openalex", "crossref"], coverage: [], works: [
      { ...first.fields, provider: "openalex", entry: first, ...from },
      { title: first.fields.title!, provider: "crossref", entry: { ...first, fields: { title: first.fields.title!, abstract } }, ...from },
    ] }],
  } as never);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/discover/results");
  await expect(found(page)).toHaveCount(1);
  await expect(dock(page)).toContainText(abstract);
  await dock(page).locator("summary", { hasText: "Keywords" }).click();
  await expect(dock(page)).toContainText("cohesive calibration");
  await expect(dock(page).locator("summary", { hasText: "Found by" })).toContainText("OpenAlex, Crossref");
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
  expect(seen.failed).toEqual([]);
});

test("Results: the Details say which search found the work, its record, and whether an open copy is known", async ({ page, app }) => {
  const run = seedDiscover(app);
  await openApp(page, app, resultsOf(run));
  await dock(page).locator("summary", { hasText: "Found by" }).click();
  await expect(dock(page)).toContainText("Query 2 of 3. No open copy is known.");
  await dock(page).locator("summary", { hasText: "Details" }).click();
  await expect(dock(page).getByRole("link", { name: "Open DOI in browser" })).toHaveAttribute("href", /^https:\/\/doi\.org\/10\.5555\//);
  await expect(dock(page).getByRole("link", { name: "Open the page of the source" })).toHaveAttribute("target", "_blank");
  await expect(dock(page).getByText("Id in the source")).toBeVisible();
});

test("Results: a search is saved with a name, is in the side panel, and counts only what is new when it runs again", async ({ page }) => {
  let round = 0;
  const app = await startLibraryApp({ discoverHttp: { async get(url) { return url.includes("doi.org/") ? { status: 200, headers: {}, body: JSON.stringify({ responseCode: 1 }) } : answer((round++ === 0 ? [100, 101] : [101, 102, 102]).map((id) => work(id))); } } });
  try {
    const calls = sent(page);
    await openApp(page, app, "#/discover/build");
    await term(page, "mesh");
    await only(page, "OpenAlex");
    await search(page).click();
    await expect(found(page)).toHaveCount(2);
    await openSavedSearches(page);
    const save = page.getByRole("button", { name: "Save", exact: true });
    await save.click();
    const name = page.getByRole("menu", { name: "Save this search" }).getByRole("textbox", { name: "Name" });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("mesh");
    await page.keyboard.press("Escape");
    await expect(save).toBeFocused();
    await save.click();
    await name.fill("Journey saved");
    await name.press("Enter");
    await expect(page.getByText("Saved as Journey saved.")).toBeVisible();
    const saved = page.getByRole("list", { name: "Saved searches", exact: true }).getByRole("button", { name: /^Journey saved/ });
    await expect(saved).toBeVisible();
    await saved.click();
    await expect(page.getByRole("heading", { level: 1, name: "Journey saved" })).toBeVisible();
    await expect(found(page)).toHaveCount(2);
    await more(page, "Run again");
    await expect(page.getByRole("grid", { name: "Works found" })).toContainText("Journey paper 102");
    await expect(saved).toContainText("1 new");
    expect(calls.filter(({ method }) => method === "discover.saved.run")).toHaveLength(1);
  } finally {
    await app.close();
  }
});

test("Results: a search made with a term of the vocabulary, once saved, is a place where the project uses it", async ({ page }) => {
  const app = await startLibraryApp({ discoverHttp: { async get(url) { return url.includes("doi.org/") ? { status: 200, headers: {}, body: JSON.stringify({ responseCode: 1 }) } : answer([work(100)]); } } });
  try {
    await seedKeywordParity(app);
    await openApp(page, app, "#/library/keywords");
    await page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("heading", { name: "FEM", exact: true }).waitFor();
    await page.getByRole("button", { name: /^More (about|for) this/ }).click();
    await page.getByRole("menuitem", { name: "Search literature with it…" }).click();
    await only(page, "OpenAlex");
    await search(page).click();
    await expect(found(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const name = page.getByRole("menu", { name: "Save this search" }).getByRole("textbox", { name: "Name" });
    await name.fill("Elements watch");
    await name.press("Enter");
    await expect(page.getByText("Saved as Elements watch.")).toBeVisible();
    await page.evaluate(() => { window.location.hash = "#/library/keywords"; });
    const uses = page.getByRole("complementary", { name: "Dock", exact: true }).locator("#kd-project-cites");
    await page.getByRole("complementary", { name: "Dock", exact: true }).locator("summary", { hasText: "Used in" }).click();
    await expect(uses).toContainText("Elements watch");
    await expect(uses).toContainText("saved search");
  } finally {
    await app.close();
  }
});

test("Results: the searches of an agent are saved as one, and the list is exported whole", async ({ page, app }) => {
  const run = seedDiscover(app);
  const calls = sent(page);
  await openApp(page, app, resultsOf(run));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Save search" }).click();
  await expect.poll(() => calls.find(({ method }) => method === "discover.saved.save")?.params.query).toMatch(/^\("fatigue model"\) OR \(.*\) OR \("rainflow counting"\)$/);
  const [download] = await Promise.all([page.waitForEvent("download"), more(page, "Export the list…")]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const csv = readFileSync((await download.path())!, "utf8");
  expect(csv).toContain("Which fatigue models are validated");
  expect(csv).toContain("Thermal fatigue of solder joints in power electronics");
  expect(csv).toContain("10.5555/discover.1");
});

test.describe("with an agent that waits", () => {
  test.use({ agent: { version: 1, steps: [] } });
  test("Results: without an agent's session there is nothing the agent looked for", async ({ page, app }) => {
    const run = seedDiscover(app);
    await openApp(page, app, resultsOf(run));
    await page.getByRole("button", { name: "More", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: /What the agent looks for/ })).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "More", exact: true })).toBeFocused();
  });

  test("Results: the Agent tab says how the list was made, and names the model of the conversation", async ({ page, app }) => {
    const run = seedDiscover(app);
    await app.call("routing.set", { scope: "project", kind: "conversation", model: { provider: "fixture", id: "fixture-model-1", family: "fixture" } });
    await openApp(page, app, resultsOf(run));
    await dock(page).getByRole("tab", { name: "Details" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(dock(page).getByRole("tab", { name: "Agent" })).toBeFocused();
    await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
    await dock(page).locator("summary", { hasText: "How the list was made" }).click();
    await expect(dock(page)).toContainText("8 works: 8 from the title only, 0 with the abstract");
    await expect(dock(page)).toContainText("test-model");
    await expect(dock(page).getByRole("combobox", { name: "Model" })).toContainText("fixture-model-1");
  });
});

test.describe("with an agent", () => {
  test.use({ agent: { version: 1, steps: [{ action: "prompt", text: "*" }, { action: "event", event: { type: "turn_start" } }, { action: "event", event: { type: "text", text: "Assessed again." } }, { action: "event", event: { type: "turn_end" } }] } as never });
  test("Results: a work judged from its title is assessed again with its abstract, and the conversation is in the dock", async ({ page, app }) => {
    const run = seedDiscover(app);
    await openApp(page, app, resultsOf(run));
    await expect(dock(page)).toContainText("suggested by the agent, from the title only");
    const sessions = async () => ((await app.call("agent.sessions", {})) as { sessions: unknown[] }).sessions.length;
    const before = await sessions();
    await dock(page).getByRole("button", { name: "Assess again with the abstract" }).click();
    await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
    await expect(dock(page).getByText("Assessed again.", { exact: true })).toBeVisible();
    expect(await sessions()).toBe(before + 1);
    // The conversation shows what was asked, not the instructions.
    await expect(dock(page)).not.toContainText("Use this absolute project directory");
    await expect(dock(page).locator(".msg-head .when")).toHaveText([/^\d{2}:\d{2}$/, /^\d{2}:\d{2}$/]);
  });
});


test("Results: two sources that did not answer are both named where it says how many answered", async ({ page }) => {
  const app = await startLibraryApp({ discoverHttp: { async get(url) { return url.includes("crossref") ? { status: 200, headers: {}, body: JSON.stringify({ status: "ok", message: { "total-results": 0, items: [] } }) } : { status: 429, headers: { "retry-after": "0" }, body: "{}" }; } } });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "mesh");
    await only(page, "OpenAlex", "Crossref", "Semantic Scholar");
    await search(page).click();
    const silent = page.getByRole("button", { name: "OpenAlex and Semantic Scholar did not" });
    await expect(silent).toBeVisible({ timeout: 30_000 });
    await silent.click();
    await expect(page.locator("#cov-t").getByRole("row", { name: /^Semantic Scholar/ })).toContainText("Did not answer");
  } finally {
    await app.close();
  }
});
