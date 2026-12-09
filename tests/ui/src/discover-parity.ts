import { expect, type Page } from "@playwright/test";
import { writeSessionConstraints } from "../../../packages/harness/dist/index.js";
import { type LibraryApp, seedDiscover, startLibraryApp } from "./library-app.ts";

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
  let open = false;
  const waiting = new Set<() => void>();
  const hold = (signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
    if (open) return resolve();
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
  // Web of Science takes a key: with one the app lists it among the five providers the mockup's strip names.
  await app.call("sources.credentials.set", { name: "WOS_API_KEY", credential: { kind: "value", value: "parity-wos-key-0123456789" } });
  await app.call("sources.credentials.set", { name: "OPENALEX_API_KEY", credential: { kind: "value", value: "parity-oa-key-0123456789" } });
  return Object.assign(app, { release: () => { open = true; for (const resume of waiting) resume(); waiting.clear(); } });
}

/** Opens the app's page and brings it to the state the mockup's hash shows. */
export async function driveDiscoverParity(page: Page, app: LibraryApp, state: DiscoverState): Promise<void> {
  const run = page.getByRole("button", { name: "Run search", exact: true });
  const term = async (text: string) => {
    const input = page.getByRole("combobox", { name: "Add a term" });
    await input.fill(text);
    await input.press("Enter");
  };
  if (state === "discover progress" || state === "discover cancelled" || state === "discover busy") {
    await term("cohesive zone model");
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
    await app.call("discover.saved.save", { name: "bonded joints · fatigue", query: '"mesh"', providers: ["openalex", "crossref", "semanticscholar"] });
    await page.reload();
    await page.getByRole("list", { name: "Saved searches", exact: true }).getByRole("button", { name: /^bonded joints/ }).click();
    await expect(page.locator("#prog")).toBeVisible();
  } else if (state === "discover progress expand" || state === "discover cancelled expand") {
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
    if (state === "discover criteria") return;
    // Asking opens the run's Details by itself; a person opens them otherwise.
    if (!(await page.locator("#run-details").evaluate((el) => (el as HTMLDetailsElement).open))) await page.locator("#run-details > summary").click();
    await page.locator("#run-details .rd-list > li").nth(1).locator("summary").click();
  }
}
export { seedDiscover };
