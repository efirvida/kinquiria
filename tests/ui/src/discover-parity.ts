import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { judge, recordExpansion, recordRun, writeSessionConstraints } from "../../../packages/harness/dist/index.js";
import { ingestProviderJson } from "../../../packages/library/dist/index.js";
import { type LibraryApp, seedDiscover, startLibraryApp, openSavedSearches } from "./library-app.ts";

/**
 * The states discover.html draws for a search in progress, its session criteria and the run's Details (T13/T14), as the app reaches them.
 * The server is the real one; only the providers' HTTP is a stand-in the page can hold, which is what makes "in progress" last long enough to be compared.
 */
export const DISCOVER_STATES = {
  "discover progress": "#progress",
  "discover progress saved": "#progress-saved",
  "discover progress expand": "#progress-expand",
  "discover cancelled": "#cancelled",
  "discover cancelled expand": "#cancelled-expand",
  "discover busy": "#busy",
  "discover criteria": "#criteria",
  "discover details": "#details",
} as const;
export type DiscoverState = keyof typeof DISCOVER_STATES;
const json = (body: object) => ({ status: 200, headers: {}, body: JSON.stringify(body) });

export async function startDiscoverParityApp(): Promise<LibraryApp & { release(): void }> {
  const waiting = new Set<() => void>();
  const hold = (signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
    waiting.add(resolve);
    signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
  });
  const app = await startLibraryApp({
    // The dock's Agent tab is read with an agent connected, as discover.html draws it.
    agent: { version: 1, steps: [{ action: "prompt", text: "*" }, { action: "event", event: { type: "turn_start" } }, { action: "event", event: { type: "text", text: "Found results." } }, { action: "event", event: { type: "turn_end" } }, { action: "prompt", text: "Continue" }, { action: "event", event: { type: "turn_start" } }, { action: "event", event: { type: "turn_end" } }] } as never,
    discoverHttp: {
      async get(url: string, init?: { signal?: AbortSignal }) {
        const { hostname } = new URL(url);
        if (hostname === "doi.org") return json({ responseCode: 1 });
        if (hostname.includes("crossref")) return json({ status: "ok", message: { "total-results": 912, items: [] } });
        await hold(init?.signal);
        return json({ meta: { count: 1284 }, results: [] });
      },
    },
  });
  await app.call("sources.credentials.set", { name: "OPENALEX_API_KEY", credential: { kind: "value", value: "parity-oa-key-0123456789" } });
  return Object.assign(app, { release: () => { /* held requests end with the app: answering them now would report progress to a page that is already gone */ } });
}

/**
 * The first candidate discover.html's expansion lists: "A unified cohesive-zone framework…", a work with no DOI whose abstract the agent read.
 * It is the data of the mockup's sample, recorded as the server records any expansion; the dock then shows the same kind of reference (the seed's own works carry a DOI and a link).
 */
function seedMockupCandidate(app: LibraryApp): void {
  const words = "A single cohesive-zone law is formulated for static and fatigue debonding and validated on bonded double-cantilever specimens.".split(" ");
  const index: Record<string, number[]> = {};
  words.forEach((word, at) => { (index[word] ??= []).push(at); });
  const parsed = ingestProviderJson(JSON.stringify({ results: [{ id: "https://openalex.org/W9001", title: "A unified cohesive-zone framework for static and fatigue debonding", publication_year: 2021, authorships: [{ author: { display_name: "B. Nakamura" } }, { author: { display_name: "G. Silva" } }], primary_location: { source: { display_name: "J. Mech. Phys. Solids" } }, abstract_inverted_index: index }] }), { provider: "openalex" });
  const entry = parsed.entries[0]!;
  const run = recordRun(app.fixture.projectDir, { ts: new Date().toISOString(), origin: "agent", question: "Which fatigue models are validated for bonded composite joints under variable-amplitude loading?", model: "test-model", queries: [{ query: '"cohesive zone model"', yearFrom: 2015, yearTo: 2026, providers: ["openalex"], coverage: [{ provider: "openalex", status: "ok", returned: 1 }], works: [{ ...(entry.fields.abstract ? { abstract: entry.fields.abstract } : {}), title: entry.fields.title as string, year: "2021", venue: "J. Mech. Phys. Solids", provider: "openalex", entry, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash }] }] });
  for (const key of run.keys) judge(app.fixture.projectDir, key, { by: "agent", verdict: "relevant", reason: "Cohesive-zone fatigue model for debonding, validated on bonded specimens.", packet: "with_abstract", model: "test-model", ts: new Date().toISOString() });
  recordExpansion(app.fixture.projectDir, { ts: new Date().toISOString(), direction: "both", depth: 1, budget: 500, used: 420, seeds: 187, stoppedBy: "budget", candidates: run.keys.map((key) => ({ key, citedBy: 9, cites: 0, depth: 1 })) });
}

/** Opens the app's page and brings it to the state the mockup's hash shows. */
export async function driveDiscoverParity(page: Page, app: LibraryApp, state: DiscoverState): Promise<void> {
  const run = page.getByRole("button", { name: "Run search", exact: true });
  const term = async (text: string) => {
    const input = page.getByRole("combobox", { name: "Add a term" });
    await input.fill(text);
    await input.press("Enter");
  };
  // The query discover.html's builder shows: [cohesive zone model, S–N curve] AND [variable amplitude loading] AND [adhesive joint] NOT [bolted joint].
  const buildQuery = async () => {
    await term("cohesive zone model");
    await page.getByRole("button", { name: "Add term to this group: group 1" }).click();
    await term("S–N curve");
    for (const text of ["variable amplitude loading", "adhesive joint", "bolted joint"]) {
      await page.getByRole("button", { name: "Add group", exact: true }).click();
      await term(text);
    }
    await page.getByRole("button", { name: "Leave out works with bolted joint (NOT)" }).click();
  };
  if (state === "discover progress" || state === "discover cancelled" || state === "discover busy") {
    await buildQuery();
    if (state === "discover busy") {
      for (const n of [1, 2, 3, 4]) void app.call("discover.search", { query: "mesh", providers: ["openalex"], searchId: `held-${n}` }).catch(() => undefined);
      await page.waitForTimeout(400);
    }
    await run.click();
    if (state === "discover busy") await expect(page.locator("#prog-busy")).toBeVisible();
    else await expect(page.locator("#prog")).toBeVisible();
    if (state === "discover cancelled") {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.locator("#prog-cancelled")).toBeVisible();
    }
  } else if (state === "discover progress saved") {
    await page.getByRole("tab", { name: /Build the query/ }).click();
    await buildQuery();
    await app.call("discover.saved.save", { name: "bonded joints · fatigue", query: '"mesh"', providers: ["openalex", "crossref", "semanticscholar"] });
    await openSavedSearches(page);
    await page.getByRole("list", { name: "Saved searches", exact: true }).getByRole("button", { name: /^bonded joints/ }).click();
    await expect(page.locator("#prog")).toBeVisible();
  } else if (state === "discover progress expand" || state === "discover cancelled expand") {
    seedMockupCandidate(app);
    await page.reload();
    await page.getByRole("tab", { name: /From sources/ }).click();
    // The mockup shows the report of an import of referencias.bib: the person drops the file on the sources area (its counts, 212 entries in the mockup, are the file's own).
    const bib = join(app.fixture.projectDir, "referencias.bib");
    writeFileSync(bib, ["fatigue2020", "bonded2021", "czm2022"].map((key, i) => `@article{${key},\n  title = {Imported fixture work ${i + 1}},\n  author = {Doe, Jane},\n  year = {${2020 + i}},\n  journal = {Int. J. Fatigue}\n}\n`).join("\n"));
    await page.getByRole("group", { name: "Add sources", exact: true }).evaluate((area, path) => {
      const data = new DataTransfer();
      data.setData("text/plain", path);
      area.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    }, bib);
    await expect(page.getByLabel("Import report")).toContainText("entries");
    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await expect(page.locator("#prog")).toBeVisible();
    if (state === "discover cancelled expand") {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.locator("#prog-cancelled")).toBeVisible();
    }
  } else {
    // A session of the agent: asked from the form, with the criteria the person set (stored beside the session).
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which fatigue models are validated for bonded composite joints under variable-amplitude loading?");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();
    await expect.poll(async () => ((await app.call("agent.sessions", {})) as { sessions: unknown[] }).sessions.length).toBe(1);
    const { sessions } = (await app.call("agent.sessions", {})) as { sessions: { id: string }[] };
    const id = sessions[0]!.id;
    writeSessionConstraints(app.fixture.projectDir, id, {
      include: "Experimental or modelling studies of bonded composite joints under variable-amplitude or spectrum loading.",
      exclude: "Bolted or riveted joints. Reviews with no new data. Electronics and solder joints.",
      screenLimit: 40,
      providers: ["openalex", "crossref", "semanticscholar"],
      yearFrom: 2015,
      yearTo: 2026,
    });
    await app.call("agent.prompt", { sessionId: id, text: "Continue" });
    await page.getByRole("tab", { name: "Agent", exact: true }).click();
    await expect(page.locator("#run-criteria")).toBeVisible();
    // Asking opens the run's Details by itself; #criteria draws them closed, #details open.
    const details = page.locator("#run-details");
    const isOpen = () => details.evaluate((el) => (el as HTMLDetailsElement).open);
    if (state === "discover criteria") {
      if (await isOpen()) await page.locator("#run-details > summary").click();
      return;
    }
    if (!(await isOpen())) await page.locator("#run-details > summary").click();
    await page.locator("#run-details .rd-list > li").nth(1).locator("summary").click();
  }
}
export { seedDiscover };
