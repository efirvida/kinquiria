import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { writeSessionConstraints } from "../../../packages/harness/dist/index.js";
import { openApp, startLibraryApp, test, openSavedSearches } from "./library-app.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

/**
 * T14: what discover.html draws for a search in progress (#progress, #progress-saved, #progress-expand, #cancelled,
 * #cancelled-expand, #busy), the session criteria (#criteria) and the per-provider table in Details (#details).
 * The server is the real one; only the providers' HTTP is replaced, by a stand-in the test can hold and release.
 */
const SHOTS = process.env.T14_SHOTS;
const work = (id: number) => ({
  id: `https://openalex.org/W${id}`,
  doi: `https://doi.org/10.5555/progress.${id}`,
  title: `Progress paper ${id}`,
  publication_year: 2024,
  authorships: [],
  referenced_works: [] as string[],
});
const json = (body: object) => ({ status: 200, headers: {}, body: JSON.stringify(body) });

/** Providers answer at once, except OpenAlex and every other host except Crossref, which wait for `release`. */
function providers(options: { holdAll?: boolean } = {}) {
  let open = false;
  const waiting = new Set<() => void>();
  const release = () => {
    open = true;
    for (const resume of waiting) resume();
    waiting.clear();
  };
  const hold = (signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (open) return resolve();
      waiting.add(resolve);
      signal?.addEventListener(
        "abort",
        () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
        { once: true },
      );
    });
  return {
    release,
    http: {
      async get(url: string, init?: { signal?: AbortSignal }) {
        const { hostname, searchParams } = new URL(url);
        if (hostname === "doi.org") return json({ responseCode: 1 });
        if (hostname.includes("crossref") && !options.holdAll)
          return json({ status: "ok", message: { "total-results": 912, items: [] } });
        await hold(init?.signal);
        const filter = searchParams.get("filter") ?? "";
        const rows = filter.startsWith("doi:") || filter.startsWith("openalex:") ? [] : [1, 2, 3].map(work);
        return json({ meta: { count: 1284 }, results: rows });
      },
    },
  };
}
async function shot(page: Page, name: string, theme: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(SHOTS, `t14-${name}-app-${theme}.png`) });
}
async function term(page: Page, text: string) {
  const input = page.getByRole("combobox", { name: "Add a term" });
  await input.fill(text);
  await input.press("Enter");
}
const strip = (page: Page) => page.locator("#prog");
const runs = async (app: { call(m: string, p: object): Promise<unknown> }) =>
  ((await app.call("discover.runs", {})) as { runs: unknown[] }).runs.length;

test("a search shows a row per provider while it runs, Cancel stops it and nothing is recorded", async ({ page }, info) => {
  const stand = providers();
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "bonded joint");
    await page.getByRole("button", { name: "Run search" }).click();

    await expect(strip(page)).toBeVisible();
    await expect(strip(page)).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("heading", { level: 2, name: /^Searching \d+ providers?$/ })).toBeVisible();
    await expect(page.locator("#prog-sub")).toContainText("Up to 100 works from each provider");
    const list = page.getByRole("list", { name: "Providers", exact: true }).filter({ has: page.locator(".srun-name") });
    // Crossref answered (and states its total); OpenAlex is still asking.
    const crossref = list.getByRole("listitem").filter({ hasText: "Crossref" });
    await expect(crossref).toContainText("Done");
    await expect(crossref).toContainText("of 912");
    await expect(list.getByRole("listitem").filter({ hasText: "OpenAlex" })).toContainText("Asking");
    const bar = list.getByRole("progressbar", { name: "OpenAlex" });
    await expect(bar).toHaveAttribute("aria-valuemax", "100");
    await expect(bar).toHaveAttribute("aria-valuetext", /of 100 asked for$/);
    // The search records nothing until it ends, and the results line no longer says "Searching…".
    await expect(page.getByRole("button", { name: "Run search" })).toHaveAttribute("aria-busy", "true");
    await shot(page, "progress", info.project.name);

    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("#prog-cancelled")).toBeVisible();
    await expect(page.locator("#prog-cancelled")).toContainText("Cancelled — nothing was recorded.");
    await expect(page.getByRole("heading", { level: 2, name: "Search cancelled" })).toBeVisible();
    await expect(strip(page)).toHaveClass(/is-over/);
    await expect(strip(page)).toHaveAttribute("aria-busy", "false");
    await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeHidden();
    await expect(list.getByRole("listitem").filter({ hasText: "OpenAlex" })).toContainText("Cancelled");
    await expect(list.getByRole("listitem").filter({ hasText: "Crossref" })).toContainText("Done");
    await expect(page.getByRole("button", { name: "Run search" })).toHaveAttribute("aria-busy", "false");
    expect(await runs(app)).toBe(0);
    await shot(page, "cancelled", info.project.name);

    // Searching again starts clean, and a search that ends leaves no strip.
    stand.release();
    await page.getByRole("button", { name: "Run search" }).click();
    await expect(strip(page)).toBeHidden();
    await expect(page.locator("#prog-cancelled")).toBeHidden();
    await expect(page.getByRole("table", { name: "Search results", exact: true }).getByRole("row")).toHaveCount(4);
    expect(await runs(app)).toBe(1);
  } finally {
    stand.release();
    await app.close();
  }
});

test("a fifth operation is refused with the count, and nothing starts", async ({ page }, info) => {
  const stand = providers({ holdAll: true });
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "bonded joint");
    const taken = [1, 2, 3, 4].map((n) =>
      app.call("discover.search", { query: "mesh", providers: ["openalex"], searchId: `held-${n}` }).catch(() => undefined),
    );
    await expect.poll(async () => (await app.call("discover.cancel", { searchId: "nothing" }) as { cancelled: boolean }).cancelled).toBe(false);
    // The four are held by the stand-in; give the server a moment to take their slots.
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Run search" }).click();
    const busy = page.locator("#prog-busy");
    await expect(busy).toBeVisible();
    await expect(busy).toHaveAttribute("role", "alert");
    await expect(busy).toContainText("4 discovery operations are already running (at most 4 at once).");
    await expect(busy).toContainText("Nothing was started. Cancel one, or wait for one to finish, then try again.");
    await expect(strip(page)).toBeHidden();
    expect(await runs(app)).toBe(0);
    await shot(page, "busy", info.project.name);
    for (const n of [1, 2, 3, 4]) await app.call("discover.cancel", { searchId: `held-${n}` });
    await Promise.all(taken);
    // A slot is free again: the same search now starts, and the refusal goes.
    await page.getByRole("button", { name: "Run search" }).click();
    await expect(busy).toBeHidden();
    await expect(strip(page)).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("#prog-cancelled")).toBeVisible();
  } finally {
    stand.release();
    await app.close();
  }
});

test("a saved search re-run shows its own strip and can be cancelled", async ({ page }, info) => {
  const stand = providers({ holdAll: true });
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await app.call("discover.saved.save", { name: "bonded joints · fatigue", query: '"mesh"', providers: ["openalex", "crossref"] });
    await openApp(page, app, "#/discover");
    await openSavedSearches(page);
    await page.getByRole("list", { name: "Saved searches", exact: true }).getByRole("button", { name: /^bonded joints/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Re-running “bonded joints · fatigue”" })).toBeVisible();
    // The strip sits under the builder, which is shown while the saved search runs (discover.html #progress-saved).
    await expect(page.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: /^Build the query/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#prog-sub")).toContainText("Saved search · up to 100 per provider");
    await expect(page.getByRole("list", { name: "Providers", exact: true }).filter({ has: page.locator(".srun-name") }).getByRole("listitem")).toHaveCount(2);
    await shot(page, "progress-saved", info.project.name);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Saved search cancelled" })).toBeVisible();
    expect(await runs(app)).toBe(0);
  } finally {
    stand.release();
    await app.close();
  }
});

test("an expansion shows requests used and works fetched, and can be cancelled", async ({ page }, info) => {
  const stand = providers({ holdAll: true });
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await app.call("sources.credentials.set", { name: "OPENALEX_API_KEY", credential: { kind: "value", value: "oa-progress-key-0123456789" } });
    await openApp(page, app, "#/discover/sources");
    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Expanding from your seeds" })).toBeVisible();
    await expect(page.locator("#prog-sub")).toContainText("Both directions · depth 1");
    await expect(page.locator("#prog-sub")).toContainText("works fetched");
    const list = page.getByRole("list", { name: "Providers", exact: true }).filter({ has: page.locator(".srun-name") });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list.getByRole("progressbar", { name: "Requests used" })).toHaveAttribute("aria-valuemax", "500");
    await expect(list.getByRole("listitem").nth(1)).toContainText("Works fetched");
    await expect(page.getByRole("button", { name: "Expand", exact: true })).toHaveAttribute("aria-busy", "true");
    await shot(page, "progress-expand", info.project.name);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Expansion cancelled" })).toBeVisible();
    await expect(page.locator("#prog-cancelled")).toBeVisible();
    await shot(page, "cancelled-expand", info.project.name);
  } finally {
    stand.release();
    await app.close();
  }
});

test("the run's Details list what each provider was asked, sent, kept and left out, and the DOI checks", async ({ page }, info) => {
  const stand = providers();
  stand.release();
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "bonded joint");
    await page.getByRole("button", { name: "Run search" }).click();
    await expect(page.getByRole("table", { name: "Search results", exact: true }).getByRole("row")).toHaveCount(4);
    await page.getByRole("tab", { name: "Agent", exact: true }).click();
    await page.locator("#run-details > summary").click();
    await page.locator("#run-details .rd-list > li").nth(1).locator("summary").click();
    const table = page.getByRole("table", { name: "Works per provider", exact: true });
    await expect(table.getByRole("columnheader")).toHaveText(["Provider", "Requested", "Returned", "Kept", "Omitted", "Total"]);
    const openalex = table.getByRole("row").filter({ hasText: "OpenAlex" });
    await expect(openalex.getByRole("cell")).toHaveText(["100", "3", "3", "0", "1,284"]);
    // Crossref states its total and sent nothing; a provider that states no total says so.
    await expect(table.getByRole("row").filter({ hasText: "Crossref" }).getByRole("cell").last()).toHaveText("912");
    await expect(page.locator(".rd-doi")).toContainText("DOI checks · 3 requested · 3 checked · 0 cached · 0 skipped · 0 unverified");
    await shot(page, "details", info.project.name);
  } finally {
    await app.close();
  }
});

test.describe("session criteria", () => {
  test.use({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "text", text: "Found results." } },
        { action: "event", event: { type: "turn_end" } },
        { action: "prompt", text: "Continue" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "turn_end" } },
      ],
    } as never,
  });

  test("an agent session shows what the person set, read-only, with the screen limit used", async ({ page, app }, info) => {
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which fatigue models are validated?");
    await page.getByRole("button", { name: "Options", exact: true }).click();
    await page.getByRole("textbox", { name: "Screen up to" }).fill("40");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();
    const { sessions } = (await app.call("agent.sessions", {})) as { sessions: { id: string }[] };
    const id = sessions[0]?.id as string;
    // The ask form has no field for the criteria: they are stored beside the session, as `discover.ask` stores them.
    const stored = (await app.call("discover.session", { sessionId: id })) as { screenLimit?: number };
    expect(stored.screenLimit).toBe(40);
    writeSessionConstraints(app.fixture.projectDir, id, {
      include: "Experimental or modelling studies of bonded composite joints under variable-amplitude or spectrum loading.",
      exclude: "Bolted or riveted joints. Reviews with no new data.",
      screenLimit: 40,
      providers: ["openalex", "crossref"],
      yearFrom: 2015,
      yearTo: 2026,
    });
    await app.call("agent.prompt", { sessionId: id, text: "Continue" });

    const panel = page.locator("details#run-criteria");
    await expect(panel).toBeVisible();
    await expect(panel).toHaveJSProperty("open", true);
    await expect(panel.locator("summary")).toContainText("This session's criteria");
    await expect(panel.locator("summary")).toContainText("0 of 40 screened");
    await expect(panel.getByRole("term")).toHaveText(["Include", "Exclude", "Screen limit", "Providers", "Years"]);
    await expect(panel).toContainText("Experimental or modelling studies of bonded composite joints");
    await expect(panel).toContainText("Bolted or riveted joints. Reviews with no new data.");
    await expect(panel.getByRole("progressbar", { name: "Screen limit used" })).toHaveAttribute("aria-valuetext", "0 of 40 works screened");
    await expect(panel).toContainText("OpenAlex, Crossref");
    await expect(panel).toContainText("2015 to 2026");
    await expect(panel).toContainText("Set when you asked the question. They apply to every run of this session and cannot be changed here.");
    // Read-only: nothing in it takes input.
    await expect(panel.locator("input, textarea, select, button")).toHaveCount(0);
    await shot(page, "criteria", info.project.name);
  });
});

test("the mockup states are reachable with the same names", async ({ browser }, info) => {
  test.skip(!SHOTS, "set T14_SHOTS to save the mockup's states beside the app's");
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: info.project.name === "dark" ? "dark" : "light", reducedMotion: "reduce" });
  try {
    const blocked: string[] = [];
    await guardNetwork(context, server.origin, blocked);
    const mockup = await context.newPage();
    for (const state of ["progress", "progress-saved", "progress-expand", "cancelled", "cancelled-expand", "busy", "criteria", "details"]) {
      await mockup.goto(`${server.origin}/mockups/discover.html?theme=${info.project.name}#${state}`);
      await mockup.reload();
      // The table is inside the stage that #details leaves closed: open it, as the app's shot has it open.
      if (state === "details") await mockup.locator("#run-details .rd-list > li").nth(1).locator("summary").click();
      await mockup.evaluate(() => document.fonts.ready);
      mkdirSync(SHOTS!, { recursive: true });
      await mockup.screenshot({ path: join(SHOTS!, `t14-${state}-mockup-${info.project.name}.png`) });
    }
    expect(blocked).toEqual([]);
  } finally {
    await context.close();
    await server.close();
  }
});
