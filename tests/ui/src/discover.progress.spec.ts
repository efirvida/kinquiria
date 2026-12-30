import { expect } from "@playwright/test";
import { writeSessionConstraints } from "../../../packages/harness/dist/index.js";
import { dock, found, options, progress as strip, search, startFrom, term, withKey } from "./discover-app.ts";
import { openApp, openSavedSearches, seedDiscover, startLibraryApp, test } from "./library-app.ts";

/**
 * A search while it runs, cancelled and refused, and what the agent was told to look for. The server is the real one;
 * only the HTTP of the sources is replaced, by a stand-in the test can hold and release.
 */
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
const runs = async (app: { call(m: string, p: object): Promise<unknown> }) =>
  ((await app.call("discover.runs", {})) as { runs: unknown[] }).runs.length;

const rowOf = (page: Parameters<typeof strip>[0], name: string) => strip(page).getByRole("listitem").filter({ hasText: name });
const cancel = (page: Parameters<typeof strip>[0]) => strip(page).getByRole("button", { name: "Cancel", exact: true });

test("a search shows a row for each source while it runs, Cancel stops it and nothing is kept", async ({ page }) => {
  const stand = providers();
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "bonded joint");
    await search(page).click();
    await expect(strip(page)).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("heading", { level: 2, name: "Searching 5 sources" })).toBeVisible();
    await expect(strip(page)).toContainText("Up to 100 works from each source");
    // Crossref answered (and says how many it has); OpenAlex is still asked.
    await expect(rowOf(page, "Crossref")).toContainText("Done");
    await expect(rowOf(page, "Crossref")).toContainText("of 912");
    await expect(rowOf(page, "OpenAlex")).toContainText("Asking");
    const bar = strip(page).getByRole("progressbar", { name: "OpenAlex" });
    await expect(bar).toHaveAttribute("aria-valuemax", "100");
    await expect(bar).toHaveAttribute("aria-valuetext", /of 100$/);
    // It can be left and found again while it runs, and a second one waits.
    await page.getByRole("button", { name: "New search" }).click();
    await expect(strip(page)).toBeVisible();
    await startFrom(page, "Works I have").click();
    await expect(search(page)).toBeDisabled();
    await cancel(page).click();
    await expect(page.locator("#prog-cancelled")).toContainText("Cancelled: nothing was kept.");
    await expect(page.getByRole("heading", { level: 2, name: "Search cancelled" })).toBeVisible();
    await expect(strip(page)).toHaveAttribute("aria-busy", "false");
    await expect(cancel(page)).toHaveCount(0);
    await expect(rowOf(page, "OpenAlex")).toContainText("Cancelled");
    await expect(rowOf(page, "Crossref")).toContainText("Done");
    expect(await runs(app)).toBe(0);
    // Searching again starts clean, and a search that ends leaves no strip.
    stand.release();
    await page.goto(`${app.origin}/index.html#/discover/build`);
    await search(page).click();
    await expect(found(page)).toHaveCount(3);
    await expect(strip(page)).toHaveCount(0);
    await expect(page.locator("#prog-cancelled")).toHaveCount(0);
    expect(await runs(app)).toBe(1);
  } finally {
    stand.release();
    await app.close();
  }
});

test("a fifth search at once is refused with the count, and nothing starts", async ({ page }) => {
  const stand = providers({ holdAll: true });
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "bonded joint");
    const taken = [1, 2, 3, 4].map((n) =>
      app.call("discover.search", { query: "mesh", providers: ["openalex"], searchId: `held-${n}` }).catch(() => undefined),
    );
    // The four are held by the stand-in; give the server a moment to take their slots.
    await page.waitForTimeout(300);
    await search(page).click();
    const busy = page.locator("#prog-busy");
    await expect(busy).toHaveAttribute("role", "alert");
    await expect(busy).toContainText("4 searches are already running (at most 4 at once).");
    await expect(busy).toContainText("Nothing was started. Cancel one, or wait for one to finish, then try again.");
    // What was asked is still there to ask again.
    await expect(page.locator("#qb")).toContainText("bonded joint");
    await expect(strip(page)).toHaveCount(0);
    expect(await runs(app)).toBe(0);
    for (const n of [1, 2, 3, 4]) await app.call("discover.cancel", { searchId: `held-${n}` });
    await Promise.all(taken);
    await search(page).click();
    await expect(strip(page)).toBeVisible();
    await expect(busy).toHaveCount(0);
    await cancel(page).click();
    await expect(page.locator("#prog-cancelled")).toBeVisible();
  } finally {
    stand.release();
    await app.close();
  }
});

test("a saved search that runs shows its progress and can be cancelled", async ({ page }) => {
  const stand = providers({ holdAll: true });
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await app.call("discover.saved.save", { name: "bonded joints · fatigue", query: '"mesh"', providers: ["openalex", "crossref"] });
    await openApp(page, app, "#/discover");
    await openSavedSearches(page);
    await page.getByRole("list", { name: "Saved searches", exact: true }).getByRole("button", { name: /^bonded joints/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "bonded joints · fatigue" })).toBeVisible();
    await expect(strip(page).getByRole("listitem")).toHaveCount(2);
    await cancel(page).click();
    await expect(page.getByRole("heading", { level: 2, name: "Search cancelled" })).toBeVisible();
    expect(await runs(app)).toBe(0);
  } finally {
    stand.release();
    await app.close();
  }
});

test("following references shows the requests used and the works read, and can be cancelled", async ({ page }) => {
  const stand = providers({ holdAll: true });
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await withKey(app);
    await openApp(page, app, "#/discover/works");
    await page.getByRole("button", { name: "Both", exact: true }).click();
    await search(page).click();
    await expect(page.getByRole("heading", { level: 2, name: "Following the references of your works" })).toBeVisible();
    await expect(strip(page)).toContainText("1 step");
    await expect(strip(page).getByRole("listitem")).toHaveCount(2);
    await expect(strip(page).getByRole("progressbar", { name: "Requests used" })).toHaveAttribute("aria-valuemax", "500");
    await expect(rowOf(page, "Works read")).toBeVisible();
    await cancel(page).click();
    await expect(page.locator("#prog-cancelled")).toBeVisible();
  } finally {
    stand.release();
    await app.close();
  }
});

test("after a search, what each source has, gave and was read of is there, and the checks of its DOIs", async ({ page }) => {
  const stand = providers();
  stand.release();
  const app = await startLibraryApp({ discoverHttp: stand.http });
  try {
    await openApp(page, app, "#/discover/build");
    await term(page, "bonded joint");
    await search(page).click();
    await expect(found(page)).toHaveCount(3);
    await page.locator("#cov").click();
    const table = page.getByRole("table", { name: "What each source gave" });
    await expect(table.getByRole("columnheader")).toHaveText(["Source", "Kept", "It says it has", "Read"]);
    await expect(table.getByRole("row", { name: /^OpenAlex/ }).getByRole("cell")).toHaveText(["3", "1,284", "The first 3 were read"]);
    await expect(table.getByRole("row", { name: /^Crossref/ }).getByRole("cell").nth(1)).toHaveText("912");
    await dock(page).getByRole("tab", { name: "Agent" }).click();
    await dock(page).locator("summary", { hasText: "How the list was made" }).click();
    await expect(dock(page)).toContainText("3 asked for: 3 checked, 0 known, 0 skipped, 0 without an answer");
  } finally {
    await app.close();
  }
});

const pause = { action: "dialog", request: { kind: "confirm", title: "Wait", message: "Hold" }, answer: true };
const manySteps = Array.from({ length: 40 }, (_, i) => [
  { action: "event", event: { type: "tool_start", id: `t${i}`, name: "discover_get", input: { n: i } } },
  { action: "event", event: { type: "tool_end", id: `t${i}`, name: "discover_get", result: { content: [{ type: "text", text: `page ${i}` }] }, isError: false } },
]).flat();

test.describe("a session of the agent", () => {
  test.use({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        ...manySteps,
        { action: "event", event: { type: "tool_start", id: "run1", name: "discover_run", input: { question: "q" } } },
        pause,
        { action: "event", event: { type: "tool_end", id: "run1", name: "discover_run", result: { content: [{ type: "text", text: "{}" }] }, isError: false } },
        pause,
        { action: "event", event: { type: "text", text: `${Array.from({ length: 40 }, (_, i) => `Work ${i + 1} was read.\n\n`).join("")}Last line of the conversation.` } },
        { action: "event", event: { type: "turn_end" } },
      ],
    } as never,
  });

  test("the works land in the list while the agent works, what it looks for is read-only, and the end of the conversation stays in view", async ({ page, app }) => {
    await openApp(page, app, "#/discover/options");
    await page.getByRole("textbox", { name: "Your question" }).fill("Which fatigue models are validated?");
    await options(page).getByRole("spinbutton", { name: "The agent reads" }).fill("40");
    // Enter searches, as in the box of a conversation.
    await page.getByRole("textbox", { name: "Your question" }).press("Enter");
    await expect(page.getByText("The agent is writing the searches. The works appear here as they come.")).toBeVisible();
    const waiting = async () => {
      const { sessions } = (await app.call("agent.sessions", {})) as { sessions: { id: string }[] };
      const id = sessions[0]!.id;
      const transcript = (await app.call("agent.transcript", { sessionId: id })) as { dialogs: { dialogId: string }[] };
      return { id, dialog: transcript.dialogs[0]?.dialogId };
    };
    await expect.poll(async () => (await waiting()).dialog).toBeTruthy();
    const first = await waiting();
    writeSessionConstraints(app.fixture.projectDir, first.id, { include: "Bonded composite joints.", exclude: "Bolted or riveted joints.", screenLimit: 40, providers: ["openalex", "crossref"], yearFrom: 2015, yearTo: 2026 });
    // The agent wrote its run while it works; the first dialog holds it before the tool reports back.
    seedDiscover(app, undefined, false, false, first.id);
    await app.call("agent.dialog.answer", { sessionId: first.id, dialogId: first.dialog!, answer: true });
    await expect(found(page)).toHaveCount(9);
    await expect.poll(async () => (await waiting()).dialog).not.toBe(first.dialog);
    const second = await waiting();
    await app.call("agent.dialog.answer", { sessionId: second.id, dialogId: second.dialog!, answer: true });
    await expect(dock(page).getByText("Last line of the conversation.")).toBeVisible();
    const scroller = dock(page).locator("#panel-agent .dock-scroll").first();
    await expect.poll(() => scroller.evaluate((el) => el.scrollHeight > el.clientHeight && el.scrollHeight - el.scrollTop - el.clientHeight < 8)).toBe(true);

    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "What the agent looks for…" }).click();
    const looks = page.locator("details#run-criteria");
    await expect(looks).toHaveJSProperty("open", true);
    await expect(looks.getByRole("term")).toHaveText(["Relevant if", "Not relevant if", "The agent reads", "Sources", "Years"]);
    for (const words of ["Bonded composite joints.", "Bolted or riveted joints.", "40 works at most, 0 until now", "OpenAlex, Crossref", "2015–2026", "It applies to every run of this search and cannot be changed here."]) await expect(looks).toContainText(words);
    await expect(looks.locator("input, textarea, select, button")).toHaveCount(0);
  });
});
