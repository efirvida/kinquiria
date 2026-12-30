import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { addDialog, answer, dock, found, KEY, more, options, search, sent, withKey, work } from "./discover-app.ts";
import { type LibraryApp, openApp, seedDiscover, startLibraryApp, test, watch } from "./library-app.ts";
import { openProblems, seedProblems, selectProblem } from "./problems-parity.ts";

/** "Works I have" (ADR-0074): who cites the works of a library, what they cite, or both. A stand-in OpenAlex answers. */
const WORKS = "#/discover/works";
interface Fake { requests: string[]; failing: boolean }
/** The library's DOIs, and for each of its works the ones that cite it: work 1 cites all of them, 2 only the first, 3 only the second. */
function fakeOpenAlex(fake: Fake) {
  return {
    async get(url: string) {
      fake.requests.push(url);
      const filter = new URL(url).searchParams.get("filter") ?? "";
      if (filter.startsWith("doi:")) return answer(filter.slice(4).split("|").map((doi) => ({ id: `https://openalex.org/W${doi.replace(/\D/g, "")}`, doi: `https://doi.org/${doi}` })));
      if (fake.failing) return { status: 429, headers: {}, body: "{}" };
      const seed = Number(filter.slice(-1));
      const ids = seed === 1 ? [1, 2] : seed === 2 ? [1, 3] : [1];
      return answer(ids.map((n) => ({
        id: `https://openalex.org/W9${n}`, doi: `https://doi.org/10.5555/citing.${n}`, title: `Citing work ${n}`, publication_year: 2020 + n, cited_by_count: 40 - n,
        authorships: ["Ana Brandt", "Lee Okafor", "Mia Ito"].map((name) => ({ author: { display_name: name } })),
        primary_location: { source: { display_name: "Int. J. Fatigue" } },
      })));
    },
  };
}
async function withApp(run: (app: LibraryApp, fake: Fake) => Promise<void>, settings: { key?: boolean; grant?: boolean } = {}) {
  const fake: Fake = { requests: [], failing: false };
  const app = await startLibraryApp(settings.grant === false ? {} : { discoverHttp: fakeOpenAlex(fake) });
  try {
    if (settings.key !== false) await withKey(app);
    await run(app, fake);
  } finally {
    await app.close();
  }
}
const direction = (page: Page, name: string) => page.getByRole("group", { name: "Direction" }).getByRole("button", { name, exact: true });

test("Works I have: without network Search says why, and without a key the free answers are asked for", async ({ page }) => {
  await withApp(async (app) => {
    await openApp(page, app, WORKS);
    await expect(search(page)).toBeDisabled();
    await expect(search(page)).toHaveAccessibleDescription("There is no network access here.");
  }, { grant: false });
  await withApp(async (app, fake) => {
    await openApp(page, app, WORKS);
    await search(page).click();
    await expect(found(page)).toHaveCount(3, { timeout: 20_000 });
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.requests.filter((url) => String(url).includes("api_key"))).toEqual([]);
  }, { key: false });
});

test("Works I have: the library is chosen and the page says how many of its works cannot be asked about", async ({ page }) => {
  await withApp(async (app) => {
    await openApp(page, app, WORKS);
    await expect(page.getByText(/of the \d+ works have no DOI and cannot be asked about/)).toBeVisible();
    await page.getByRole("button", { name: /^Thesis · \d+ works/ }).click();
    await expect(page.getByRole("menuitemradio", { name: /^Thesis/ })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("menuitemradio", { name: /^Lab shared/ }).click();
    await expect(page.getByRole("button", { name: /^Lab shared · \d+ works/ })).toBeVisible();
    // A file or a folder brings the works first.
    await page.getByRole("button", { name: "Use a .bib or PDFs…" }).click();
    await expect(page.getByRole("menuitem", { name: "A file with references, or a PDF…" })).toBeVisible();
    await page.getByRole("menuitem", { name: "A folder of PDFs…" }).click();
    await expect(page).toHaveURL(/#\/(library\/)?import/);
  });
});

test("Works I have: who cites them comes ranked by how many it cites, is added, and is asked again on request", async ({ page }) => {
  await withApp(async (app, fake) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, WORKS);
    await search(page).click();
    await expect(found(page)).toHaveCount(3, { timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Works that cite Thesis" })).toBeVisible();
    for (const url of fake.requests) {
      expect(new URL(url).searchParams.get("api_key")).toBe(KEY);
      expect(new URL(url).searchParams.has("mailto")).toBe(false);
    }
    await expect(found(page).nth(0)).toContainText("Citing work 1");
    await expect(found(page).nth(0)).toContainText("Ana Brandt et al. · 2021 · Int. J. Fatigue · cites");
    await found(page).nth(0).click();
    await dock(page).locator("summary", { hasText: "Cites in your library" }).click();
    // The section draws its list when it opens.
    await expect.poll(() => dock(page).getByRole("list", { name: "Works of your library that it cites" }).getByRole("listitem").count()).toBeGreaterThan(1);
    // What was known and when is with what each source gave.
    await page.locator("#cov").click();
    await expect(page.locator("#cov-t")).toContainText("This is what was known on October 25, 2026.");
    await expect(page.locator("#cov-t")).toContainText("of your works have no DOI and were not asked about.");
    await dock(page).getByRole("button", { name: "Add to library…" }).click();
    await addDialog(page).getByRole("button", { name: "Add to library" }).click();
    await expect(found(page).nth(0)).toContainText("In your library", { timeout: 20_000 });
    const before = fake.requests.length;
    await more(page, "Run again");
    await expect.poll(() => fake.requests.length).toBeGreaterThan(before);
    await expect(found(page)).toHaveCount(3, { timeout: 20_000 });
    // It is one of the last searches.
    await page.getByRole("button", { name: "New search" }).click();
    await expect(page.locator("#lit-recent li")).toHaveCount(1);
    await expect(page.locator("#lit-recent li")).toContainText("Works that cite Thesis");
    expect(seen.forbidden).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
});

test("Works I have: a search of citations that fails keeps the earlier answer and says so", async ({ page }) => {
  await withApp(async (app, fake) => {
    await openApp(page, app, WORKS);
    await search(page).click();
    await expect(found(page)).toHaveCount(3, { timeout: 20_000 });
    fake.failing = true;
    await more(page, "Run again");
    await page.locator("#cov").click();
    await expect(page.locator("#cov-t")).toContainText("The last try failed, so this is the earlier answer", { timeout: 20_000 });
    await expect(found(page)).toHaveCount(3);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);
  });
});

test("an open problem: only the works that state it are asked who cites them, and the list says so", async ({ page }) => {
  await withApp(async (app, fake) => {
    await seedProblems(app);
    const id = "P-001";
    const calls = sent(page);
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/ledger");
    await openProblems(page);
    await selectProblem(page, id);
    await dock(page).getByRole("button", { name: "Look for more" }).click();
    await page.getByRole("menuitem", { name: "Works that cite it…" }).click();
    await expect(page.getByText(`Works that state ${id}`)).toBeVisible();
    await expect(page.getByText("How the thickness of the bond line changes the life of a joint under variable loading")).toBeVisible();
    await search(page).click();
    await expect(page.getByRole("heading", { name: `Works that cite those stating ${id}` })).toBeVisible({ timeout: 20_000 });
    await expect(found(page).first()).toBeVisible();
    expect(calls.find(({ method }) => method === "discover.expand")?.params).toMatchObject({ libraryId: "thesis", direction: "citations", depth: 1, problem: id });
    // One work states it, so one DOI is asked about.
    const filter = new URL(fake.requests.find((url) => url.includes("filter=doi"))!).searchParams.get("filter");
    expect(filter).not.toContain("|");
    // What was asked opens again as it was, and the person can go back to the whole library.
    await page.getByRole("button", { name: "See and edit the search" }).click();
    await page.getByRole("button", { name: "Use all my works" }).click();
    await expect(page.getByRole("button", { name: /^Thesis · \d+ works/ })).toBeVisible();
    await expect(page.getByText(`Works that state ${id}`)).toBeHidden();
    expect(seen).toEqual({ errors: [], forbidden: [], failed: [] });
  });
});

test("Works I have: direction, steps, years and requests are sent, and what was found is ranked, decided and added", async ({ page }) => {
  const filters: string[] = [];
  const app = await startLibraryApp({ discoverHttp: { async get(url) {
    const { hostname, searchParams } = new URL(url);
    if (hostname === "doi.org") return { status: 200, headers: {}, body: JSON.stringify({ responseCode: 1 }) };
    const filter = searchParams.get("filter") ?? "";
    filters.push(filter);
    return answer(filter.startsWith("doi:") ? [work(1, [10, 20]), work(2, [20])] : filter.startsWith("openalex:") ? [work(10), work(20, [1, 2])] : Array.from({ length: 50 }, () => work(20, [1, 2])));
  } } });
  try {
    await withKey(app);
    const calls = sent(page);
    await openApp(page, app, WORKS);
    await direction(page, "Both").click();
    await page.locator("#opts-b").click();
    await options(page).getByRole("combobox", { name: "From year" }).selectOption("2016");
    await options(page).getByRole("spinbutton", { name: "Requests" }).fill("3");
    await expect(options(page).getByRole("combobox", { name: "Steps" })).toHaveValue("1");
    await search(page).click();
    await expect(found(page)).toHaveCount(2, { timeout: 20_000 });
    // The page names the search (`searchId`) so its progress can be shown and it can be cancelled.
    expect(calls.find(({ method }) => method === "discover.expand")?.params).toEqual({ libraryId: "thesis", direction: "both", depth: 1, budget: 3, yearFrom: 2016, yearTo: new Date().getFullYear(), searchId: expect.any(String) });
    expect(filters.some((filter) => filter.startsWith("cites:"))).toBe(true);
    await expect(found(page).nth(0)).toContainText("Journey paper 20");
    await page.locator("#cov").click();
    await expect(page.locator("#cov-t")).toContainText("All were read, in 3 requests");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await dock(page).getByRole("button", { name: "Add to library…" }).click();
    await addDialog(page).getByRole("button", { name: "Add to library" }).click();
    await expect(found(page).nth(0)).toContainText("In your library", { timeout: 20_000 });
    await found(page).nth(1).focus();
    await page.keyboard.press("n");
    await expect(found(page).nth(1)).toContainText("Not relevant");
    // What was asked opens again in its form.
    await page.getByRole("button", { name: "See and edit the search" }).click();
    await expect(direction(page, "Both")).toHaveAttribute("aria-pressed", "true");
    await page.locator("#opts-b").click();
    await expect(options(page).getByRole("spinbutton", { name: "Requests" })).toHaveValue("3");
    await expect(options(page).getByRole("combobox", { name: "From year" })).toHaveValue("2016");
  } finally {
    await app.close();
  }
});

test("Works I have: with no model set up, nobody is offered to assess what was found", async ({ page, app }) => {
  seedDiscover(app);
  await openApp(page, app, "#/discover");
  await page.locator("#lit-recent li").filter({ hasText: "Works that cite" }).getByRole("button").click();
  await expect(found(page)).toHaveCount(9);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Ask the agent to assess them/ })).toHaveCount(0);
});

test.describe("with an agent", () => {
  test.use({ agent: { version: 1, steps: [{ action: "prompt", text: "*" }, { action: "event", event: { type: "text", text: "Assessed them." } }] } as never });
  test("Works I have: the agent is asked to assess what was found, and is followed in the dock", async ({ page, app }) => {
    seedDiscover(app);
    await openApp(page, app, "#/discover");
    await page.locator("#lit-recent li").filter({ hasText: "Works that cite" }).getByRole("button").click();
    await more(page, "Ask the agent to assess them…");
    await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
    await expect(dock(page).getByText("Assessed them.", { exact: true })).toBeVisible();
    await expect(dock(page)).toContainText("Screen the candidates of E-");
    await expect(dock(page)).not.toContainText("Use this absolute project directory");
  });
});
