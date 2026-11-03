import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { openApp, startLibraryApp, test, watch, type LibraryApp } from "./library-app.ts";

// Offline fixture: a fake OpenAlex answers the library's DOIs and, per library article, the works that cite it.
// Nothing leaves the machine; the page itself is guarded by `watch`.
const KEY = "oa-fixture-key-0123456789";
const mode = (page: Page) => page.getByRole("tablist", { name: "How to search" }).getByRole("tab", { name: /^Citations/ });
const section = (page: Page) => page.getByRole("region", { name: "Works that cite your library" });
const table = (page: Page) => page.getByRole("table", { name: "Citing works", exact: true });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });

interface Fake { requests: string[]; failing: boolean }
function fakeOpenAlex(fake: Fake) {
  return {
    async get(url: string) {
      fake.requests.push(url);
      const filter = new URL(url).searchParams.get("filter") ?? "";
      if (filter.startsWith("doi:"))
        return { status: 200, headers: {}, body: JSON.stringify({ results: filter.slice(4).split("|").map((doi) => ({ id: `https://openalex.org/W${doi.replace(/\D/g, "")}`, doi: `https://doi.org/${doi}` })) }) };
      if (fake.failing) return { status: 429, headers: {}, body: "{}" };
      const seed = Number(filter.slice(-1));
      // Work 1 cites every library article, work 2 only the first, work 3 only the second.
      const ids = seed === 1 ? [1, 2] : seed === 2 ? [1, 3] : [1];
      const results = ids.map((n) => ({
        id: `https://openalex.org/W9${n}`, doi: `https://doi.org/10.5555/citing.${n}`, title: `Citing work ${n}`,
        publication_year: 2020 + n, cited_by_count: 40 - n,
        authorships: ["Ana Brandt", "Lee Okafor", "Mia Ito"].map((name) => ({ author: { display_name: name } })),
        primary_location: { source: { display_name: "Int. J. Fatigue" } },
        ...(n === 1 ? { abstract_inverted_index: { Cohesive: [0], zone: [1], laws: [2], calibrated: [3] } } : {}),
      }));
      return { status: 200, headers: {}, body: JSON.stringify({ results, meta: { count: results.length } }) };
    },
  };
}

async function withApp(run: (app: LibraryApp, fake: Fake) => Promise<void>, options: { key?: boolean; grant?: boolean } = {}) {
  const fake: Fake = { requests: [], failing: false };
  const app = await startLibraryApp(options.grant === false ? {} : { discoverHttp: fakeOpenAlex(fake) });
  try {
    if (options.key !== false) await app.call("sources.credentials.set", { name: "OPENALEX_API_KEY", credential: { kind: "value", value: KEY } });
    await run(app, fake);
  } finally {
    await app.close();
  }
}

test("Citations: the mode is a tab, and without a network grant it says so and keeps Refresh honestly disabled", async ({ page }) => {
  await withApp(async (app) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/discover/citations");
    await expect(mode(page)).toHaveAttribute("aria-selected", "true");
    await expect(section(page).getByRole("status")).toContainText("articles with a DOI are cited by a work here");
    const refresh = section(page).getByRole("button", { name: "Refresh", exact: true });
    await expect(refresh).toBeDisabled();
    await expect(refresh).toHaveAttribute("aria-disabled", "true");
    await expect(refresh).toHaveAttribute("title", "Needs a network grant");
    await expect(section(page).locator("#cit-note")).toContainText("Needs a network grant. This build cannot ask the providers");
    await expect(section(page).locator("#cit-prov-sum")).toHaveText("Providers: none asked · no network grant");
    await expect(section(page)).toContainText("No snapshot yet");
    await expect(table(page).getByRole("row")).toHaveCount(1);
    expect(seen.forbidden).toEqual([]);
  }, { grant: false });
});

test("Citations: OpenAlex without a key is a refusal on screen, not an empty list", async ({ page }) => {
  await withApp(async (app, fake) => {
    await openApp(page, app, "#/discover/citations");
    await expect(section(page).locator("#cit-note")).toContainText("OpenAlex needs an API key and refuses keyless requests");
    await expect(section(page).getByRole("button", { name: "Refresh", exact: true })).toBeDisabled();
    expect(fake.requests).toEqual([]);
  }, { key: false });
});

test("Citations: opening refreshes a missing snapshot, ranks the citing works, imports one and refreshes on request", async ({ page }) => {
  await withApp(async (app, fake) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/discover");
    await mode(page).click();
    await expect(mode(page)).toHaveAttribute("aria-selected", "true");
    // No snapshot yet and a key: opening the mode refreshes it.
    const rows = table(page).getByRole("row");
    await expect(rows).toHaveCount(4, { timeout: 20_000 });
    await expect(section(page).locator("#cit-asof")).toContainText("As of 2026-10-25 10:00 · refreshed when opened if the snapshot is older than 24 hours");
    const asked = fake.requests.filter((url) => (new URL(url).searchParams.get("filter") ?? "").startsWith("cites:")).length;
    expect(asked).toBeGreaterThan(1);
    for (const url of fake.requests) {
      expect(new URL(url).searchParams.get("api_key")).toBe(KEY);
      expect(new URL(url).searchParams.has("mailto")).toBe(false);
    }
    // Ranked by how many library articles a work cites, most first, and the number is shown.
    await expect(rows.nth(1)).toContainText("Citing work 1");
    await expect(rows.nth(1)).toContainText("Ana Brandt et al. · 2021 · Int. J. Fatigue");
    await expect(rows.nth(1).locator(".seed-n")).toContainText("of your articles");
    await expect(rows.nth(1)).toContainText("OpenAlex");
    await expect(section(page).locator("#cit-counts")).toContainText("have none yet");
    await expect(section(page).locator("#cit-prov-sum")).toHaveText("Providers: 1 read · 0 failed");
    // Sort toggles.
    const head = section(page).getByRole("columnheader", { name: /Cites in library/ });
    await expect(head).toHaveAttribute("aria-sort", "descending");
    await section(page).getByRole("button", { name: /Cites in library/ }).click();
    await expect(head).toHaveAttribute("aria-sort", "ascending");
    await expect(rows.nth(3)).toContainText("Citing work 1");
    await section(page).getByRole("button", { name: /Cites in library/ }).click();
    await expect(rows.nth(1)).toContainText("Citing work 1");
    // The first row is selected and its detail is in the Result tab.
    await rows.nth(1).click();
    await expect(dock(page).getByRole("heading", { name: "Citing work 1" })).toBeVisible();
    await expect(dock(page).getByRole("heading", { name: /Cites in your library/ })).toBeVisible();
    await expect(dock(page).getByRole("list", { name: "Library articles this work cites" }).getByRole("listitem")).toHaveCount(await rows.nth(1).evaluate((tr) => Number(tr.getAttribute("data-cites"))));
    await expect(dock(page).locator("#rs-found")).toContainText("OpenAlex · from the DOIs of");
    await expect(dock(page).locator("#rs-foot-note")).toHaveText("Nothing is imported until you choose.");
    await expect(dock(page).locator("#rs-dl")).toContainText("Cited by39 · OpenAlex");
    // The Agent tab states the last refresh.
    await dock(page).getByRole("tab", { name: "Agent" }).click();
    await expect(dock(page)).toContainText("Last refresh: stages");
    await expect(dock(page)).toContainText("Crossref");
    await dock(page).getByRole("tab", { name: "Result" }).click();
    // Import through the row: only a click imports, and the row then says In library.
    await rows.nth(1).getByRole("button", { name: "Import", exact: true }).click();
    await expect(rows.nth(1).getByText("In library", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(dock(page).locator("#rs-lib")).toHaveText("In library");
    await expect(dock(page).locator("#rs-foot-note")).toHaveText("Already in the library.");
    await expect(dock(page).getByRole("button", { name: "Import", exact: true })).toBeDisabled();
    // Refresh on request reads the providers again.
    const before = fake.requests.length;
    await section(page).getByRole("button", { name: "Refresh", exact: true }).click();
    await expect.poll(() => fake.requests.length).toBeGreaterThan(before);
    await expect(section(page).getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
    expect(seen.forbidden).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
});

test("Citations: a failed refresh keeps the snapshot visible and marks it stale", async ({ page }) => {
  await withApp(async (app, fake) => {
    await openApp(page, app, "#/discover/citations");
    const rows = table(page).getByRole("row");
    await expect(rows).toHaveCount(4, { timeout: 20_000 });
    fake.failing = true;
    await section(page).getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(section(page).getByText("Stale", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(rows).toHaveCount(4);
    await expect(section(page).locator("#cit-asof")).toContainText("Snapshot read 2026-10-25 10:00 · last refresh failed");
    await expect(section(page).locator("#cit-note")).toContainText("The last refresh failed at 10:00");
    await expect(section(page).locator("#cit-note")).toContainText("stays visible and is marked stale");
    await expect(section(page).locator("#cit-prov-sum")).toHaveText("Providers: 0 read · 1 failed");
    fake.failing = false;
    await section(page).getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(section(page).getByText("Stale", { exact: true })).toHaveCount(0, { timeout: 20_000 });
  });
});

test("Citations passes axe with a snapshot", async ({ page }) => {
  await withApp(async (app) => {
    await openApp(page, app, "#/discover/citations");
    await expect(table(page).getByRole("row")).toHaveCount(4, { timeout: 20_000 });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);
  });
});
