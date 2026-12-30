import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  DISCOVER_DIRECTORY,
  updateSavedSearch,
  judge,
  recordRun,
  saveTheme,
  writeSessionConstraints,
} from "../../../packages/harness/dist/index.js";
import { ingestProviderJson } from "../../../packages/library/dist/index.js";
import { importBibliography } from "./bibliography-seed.ts";
import { FIXTURE_THEMES, libraryDir } from "./keyword-parity.ts";
import { type LibraryApp, openSavedSearches, startLibraryApp } from "./library-app.ts";
import { openProblems, seedProblems, selectProblem } from "./problems-parity.ts";
import { normalizeKeyword } from "../../../packages/library/dist/index.js";

/**
 * The states of discover-search.html (ADR-0074), each reached as a person reaches it. The builder of the mockup and that
 * of the application answer to the same names, so what a person does in one is done in the other.
 */
interface State {
  readonly route: string;
  /** The mockup's hash. */
  readonly hash: string;
  /** What is done in the application only, to have what the mockup starts with. */
  readonly before?: (page: Page, app: LibraryApp) => Promise<void>;
  /** What is done in both. */
  readonly drive?: (page: Page) => Promise<void>;
}

const options = (page: Page) => page.locator("#opts-b").click();
const works = (page: Page) => page.getByRole("button", { name: "Works I have" }).click();
const type = async (page: Page, row: string, words: readonly string[]) => {
  const input = page.getByRole("textbox", { name: `Add a term to ${row}` });
  for (const word of words) {
    await input.fill(word);
    await input.press("Enter");
  }
};
/** The mockup's tree starts with this theme open too. */
const unfold = (page: Page) =>
  page.getByRole("button", { name: "Unfold Variable-amplitude loading", exact: true }).click();
/** The search the mockup's builder starts with. */
const written = async (page: Page) => {
  await type(page, "Concept 1", ["cohesive zone model", "s-n curve"]);
  await page.getByRole("button", { name: "Add a concept" }).click();
  await type(page, "Concept 2", ["Variable-amplitude loading", "block loading"]);
  await page.getByRole("button", { name: "Add a concept" }).click();
  await type(page, "Concept 3", ["adhesive joint"]);
  await page.getByRole("button", { name: "Leave out…" }).click();
  await type(page, "Leave out", ["bolted joint"]);
  await unfold(page);
  await page.locator("main h1").click();
  await expect(page.locator("#qb-say")).toContainText(/can run this search|Not asked/);
};
/** The project loses its access to the network; what the server answers then is tested there (citations.test.ts). */
const withNoNetwork = async (page: Page) => {
  await page.route("**/rpc", async (route) => {
    if ((route.request().postDataJSON() as { method: string }).method !== "discover.citations") return route.fallback();
    const response = await route.fetch();
    const said = (await response.json()) as { result: object };
    await route.fulfill({ response, json: { ...said, result: { ...said.result, blocked: "no-grant" } } });
  });
  await page.reload();
  await page.getByText("There is no network access here.").waitFor();
  await openSavedSearches(page);
};
const RESULTS = { route: "#/discover/results", hash: "" };
const START = { route: "#/discover", hash: "#start" };
const BUILD = { route: "#/discover/build", hash: "#build", before: written };

export const DISCOVER_STATES: Readonly<Record<string, State>> = {
  discover: RESULTS,
  "discover coverage": { ...RESULTS, drive: (page) => page.locator("#cov").click() },
  "discover coverage untried": { ...RESULTS, hash: "#cov-untried", before: (page) => page.locator("#cov").click() },
  "discover new": { route: "#/discover/results/saved/S-0003", hash: "#new" },
  "discover save": { ...RESULTS, drive: (page) => page.locator("#save").click() },
  "discover more": { ...RESULTS, drive: (page) => page.locator("#more").click() },
  "discover start": START,
  "discover start options": { ...START, drive: options },
  "discover works": { ...START, drive: works },
  "discover works no network": { route: "#/discover/works", hash: "#works-no-network", before: withNoNetwork },
  "discover works problem": {
    route: "#/discover/works",
    hash: "#works-problem",
    async before(page, app) {
      await seedProblems(app);
      await page.evaluate(() => { window.location.hash = "#/ledger"; });
      await openProblems(page);
      await selectProblem(page, "P-002");
      await page.getByRole("button", { name: "Look for more" }).click();
      await page.getByRole("menuitem", { name: "Works that cite it…" }).click();
      await openSavedSearches(page);
    },
  },
  "discover works options": {
    ...START,
    async drive(page) {
      await works(page);
      await options(page);
    },
  },
  "discover build": BUILD,
  "discover build text": {
    ...BUILD,
    drive: (page) => page.locator("summary", { hasText: "Write it as text" }).click(),
  },
  "discover build words": {
    ...BUILD,
    drive: (page) => page.getByRole("button", { name: /^cohesive zone model/ }).click(),
  },
  "discover build term": {
    ...BUILD,
    drive: (page) => page.getByRole("button", { name: /^adhesive joint/ }).click(),
  },
  "discover build suggestions": {
    ...BUILD,
    drive: (page) => page.getByRole("textbox", { name: "Add a term to Concept 3" }).pressSequentially("cohesive"),
  },
  "discover build ticked": {
    ...BUILD,
    async drive(page) {
      await page.getByRole("checkbox", { name: "Loading and spectra" }).check();
      await page.getByRole("checkbox", { name: "thermal cycling" }).check();
    },
  },
  "discover build theme": {
    route: "#/discover/build",
    hash: "#build=Variable-amplitude%20loading",
    async before(page) {
      await type(page, "Concept 1", ["Variable-amplitude loading"]);
      await unfold(page);
      await page.locator("main h1").click();
    },
  },
};

const json = (body: object) => ({ status: 200, headers: {}, body: JSON.stringify(body) });

/** A project whose sources answer (with nothing) and whose agent is connected: every way to start is open. */
export async function startDiscoverApp(): Promise<LibraryApp> {
  const app = await startLibraryApp({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "text", text: "I ran three searches." } },
        { action: "event", event: { type: "turn_end" } },
      ],
    } as never,
    discoverHttp: {
      async get(url: string) {
        const { hostname } = new URL(url);
        if (hostname === "doi.org") return json({ responseCode: 1 });
        if (hostname.includes("crossref"))
          return json({ status: "ok", message: { "total-results": 0, items: [] } });
        return json({ meta: { count: 0 }, results: [] });
      },
    },
  });
  await app.call("sources.credentials.set", {
    name: "OPENALEX_API_KEY",
    credential: { kind: "value", value: "parity-oa-key-0123456789" },
  });
  return app;
}

/** The nine works discover-search.html lists: title, authors, year, venue, verdict and who gave it. */
const WORKS = [
  ["Cohesive-zone calibration under spectrum loading in joints", ["A. Brandt", "L. Chen", "R. Haddad"], 2023, "Int. J. Fatigue", "relevant", "agent"],
  ["Nonlinear damage accumulation in adhesively bonded T-joints", ["S. Okafor", "N. Ito", "P. Lund"], 2023, "Eng. Struct.", "relevant", "agent"],
  ["Mode-mixity effects on fatigue delamination in bonded laminates", ["L. Petrov", "A. Haas"], 2022, "Compos. Part B", "relevant", "person"],
  ["Rainflow counting versus cycle-block approaches for variable-amplitude joint tests", ["S. Okonkwo", "T. Berg"], 2018, "Fatigue Fract. Eng. M.", "relevant", "agent"],
  ["Residual strength of bonded repairs after block loading", ["M. Varga", "L. Chen"], 2020, "Int. J. Adhes. Adhes.", "unclear", "agent"],
  ["Machine-learning surrogate for S–N curves of adhesive joints", ["R. Haddad", "E. Novak"], 2024, "Comput. Mater. Sci.", "unclear", "person"],
  ["Spectrum fatigue testing of single-lap joints: round-robin results", ["D. Ferreira", "N. Ito"], 2021, "Exp. Mech.", undefined, "none"],
  ["Fatigue of bolted composite joints under random loading", ["P. Lund", "A. Reyes"], 2021, "Compos. Struct.", "not_relevant", "person"],
  ["Thermal fatigue of solder joints in power electronics", ["K. Ibarra", "S. Lund"], 2022, "Microelectron. Reliab.", "not_relevant", "agent"],
] as const;
const ABSTRACT =
  "The calibration of cohesive-zone parameters for fatigue crack growth is usually done under constant-amplitude loading. We calibrate a bilinear traction–separation law on block-spectrum tests of 38 single-lap joints and compare the predicted crack growth with a Paris-type baseline.";
const REASON =
  "Calibrates a damage law on block-spectrum tests of 38 single-lap joints and compares it with a baseline.";
const QUESTION =
  "Which fatigue models are validated for bonded composite joints under variable-amplitude loading?";

/** The search the mockup shows, made by an agent's session, with two earlier ones. */
export async function seedDiscoverParity(app: LibraryApp, watched = false, untried = false): Promise<void> {
  const dir = app.fixture.projectDir;
  const { sessionId } = (await app.call("discover.ask", { question: QUESTION, concepts: false })) as { sessionId: string };
  writeSessionConstraints(dir, sessionId, {
    include: "Bonded composite joints under variable-amplitude loading.",
    screenLimit: 200,
    yearFrom: 2015,
    yearTo: 2026,
    providers: ["openalex", "crossref", "arxiv", "semanticscholar", "pubmed"],
  });
  const parsed = ingestProviderJson(
    JSON.stringify({
      results: WORKS.map(([title, authors, year, venue], i) => {
        const index: Record<string, number[]> = {};
        if (i === 0) for (const [at, word] of ABSTRACT.split(" ").entries()) (index[word] ??= []).push(at);
        return {
          id: `https://openalex.org/W${i + 1}`,
          doi: `https://doi.org/10.5555/parity.${i + 1}`,
          title,
          publication_year: year,
          authorships: authors.map((name) => ({ author: { display_name: name } })),
          primary_location: { source: { display_name: venue } },
          ...(i === 0 ? { abstract_inverted_index: index } : {}),
        };
      }),
    }),
    { provider: "openalex" },
  );
  const found = parsed.entries.map((entry, i) => ({
    ...(entry.fields.abstract ? { abstract: entry.fields.abstract } : {}),
    title: entry.fields.title as string,
    doi: entry.fields.doi as string,
    year: String(WORKS[i]![2]),
    venue: WORKS[i]![3],
    provider: "openalex",
    entry: i === 0 ? { ...entry, fields: { ...entry.fields, keywords: ["cohesive zone", "spectrum loading", "fatigue"] } } : entry,
    format: parsed.format,
    adapterVersion: parsed.adapterVersion,
    payloadHash: parsed.payloadHash,
  }));
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString();
  const years = { yearFrom: 2015, yearTo: 2026 };
  for (const [ago, question] of [[6, "Peel stresses in thick adhesive bond lines"], [1, "Humidity ageing of toughened epoxies"]] as const)
    recordRun(dir, {
      ts: day(ago),
      origin: "agent",
      question,
      model: "test-model",
      queries: [{ query: '"epoxy"', ...years, providers: ["openalex"], coverage: [{ provider: "openalex", status: "ok", returned: 0 }], works: [] }],
    } as never);
  const coverage = (returned: number) => [
    { provider: "openalex", status: "ok", returned, kept: 100, total: 1204 },
    { provider: "crossref", status: "ok", returned, kept: 100, total: 3910 },
    { provider: "arxiv", status: "ok", returned, kept: 6, total: 6 },
    { provider: "pubmed", status: "ok", returned, kept: 2, total: 2 },
    { provider: "semanticscholar", status: "rate_limited", returned: 0 },
    ...(untried ? [{ provider: "wos", status: "ok", returned: 0, kept: 0, total: 0, liveCheck: { status: "not_verified_live" } }] : []),
  ];
  // What OpenAlex said a week ago of two of them: the first was a preprint of the year before, and the fourth had another title.
  if (watched)
    recordRun(dir, {
      ts: day(7),
      origin: "person",
      queries: [{ query: '"fatigue model"', ...years, providers: ["openalex"], coverage: [{ provider: "openalex", status: "ok", returned: 2 }], works: [0, 3].map((i) => {
        const now = found[i]!;
        const before = i === 0 ? { year: "2022", container: "arXiv" } : { title: "Rainflow counting versus cycle-block approaches" };
        return { ...now, ...before, venue: i === 0 ? "arXiv" : now.venue, entry: { ...now.entry, fields: { ...now.entry.fields, ...before } } };
      }) }],
    } as never);
  const run = recordRun(dir, {
    ts: day(0),
    origin: "agent",
    question: QUESTION,
    model: "test-model",
    sessionId,
    rejected: ["a", "b"].map((n) => ({ title: `Unregistered work ${n}`, year: "2021", doi: `10.1000/${n}`, provider: "openalex", reason: "doi_not_found" as const })),
    queries: ['"fatigue model" AND "bonded joint"', '("cohesive zone model" OR CZM) AND "adhesive joint"', '"rainflow counting"'].map((query, i) => ({
      query,
      ...years,
      providers: ["openalex", "crossref", "arxiv", "semanticscholar", "pubmed"],
      coverage: coverage(i === 1 ? found.length : 0),
      works: i === 1 ? found : [],
    })),
  } as never);
  for (const [i, key] of run.keys.entries()) {
    const [, , , , verdict, by] = WORKS[i]!;
    if (verdict === undefined) continue;
    judge(dir, key, { by: "agent", verdict, reason: i === 0 ? REASON : "The abstract says so.", packet: "with_abstract", model: "test-model", ts: day(0) });
    if (by === "person") judge(dir, key, { by: "person", verdict, ts: day(0) });
  }
  // The mockup's fourth work is in the library already.
  await app.call("discover.import", { keys: [run.keys[3]!], libraryId: "thesis" });
  for (const name of ["bonded joints · fatigue", "epoxy ageing"])
    await app.call("discover.saved.save", { name, query: '"mesh"', providers: ["openalex"] });
  if (!watched) return;
  // `#new`: the same list, saved and watched, a week after it was first seen without three of its works.
  const { id } = (await app.call("discover.saved.save", { name: "fatigue models, variable amplitude", query: '"fatigue model"', providers: ["openalex"], runId: run.id, weekly: true })) as { id: string };
  const news = [1, 5, 6].map((i) => run.keys[i]!);
  const changed = [0, 3].map((i) => run.keys[i]!);
  mkdirSync(join(dir, DISCOVER_DIRECTORY, "saved-new"), { recursive: true });
  writeFileSync(join(dir, DISCOVER_DIRECTORY, "saved-new", `${id}.json`), JSON.stringify({ runId: run.id, keys: news, changed, since: day(7) }));
  updateSavedSearch(dir, id, { newCount: news.length, changedCount: changed.length });
}

/** The keywords, terms and themes of vocabulary-fixture.js, one reference for each keyword. */
export async function seedDiscoverVocabulary(app: LibraryApp): Promise<void> {
  const words = [
    "finite element method", "FEM", "método de elementos finitos", "cohesive zone model", "czm", "cohesive zone modelling", "s-n curve",
    "variable amplitude loading", "spectrum loading", "stiffness degradation", "bond line thickness", "wohler curve", "scarf repair",
    "damage accumulation", "rainflow counting", "rainflow cycle counting", "load sequence effects", "constant amplitude", "thermal cycling",
    "wind turbine", "iea 15mw wind turbine", "monopile foundation", "floating platform", "mooring line fatigue", "nrel phase vi",
  ];
  writeFileSync(
    join(app.fixture.projectDir, "discover-words.bib"),
    words.map((word, i) => `@article{dw-${i},\n  title={Vocabulary source ${i}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/dw.${i}},\n  keywords={${word}}\n}`).join("\n\n"),
  );
  await importBibliography(app, "discover-words.bib", "thesis");
  const bind = async (preferredLabel: string, forms: string[]) =>
    ((await app.call("vocabulary.concept.bind", { forms, preferredLabel })) as { conceptId: string }).conceptId;
  const terms = [
    await bind("FEM", ["finite element method", "fem", "método de elementos finitos"]),
    await bind("cohesive zone model", ["cohesive zone model", "czm", "cohesive zone modelling"]),
    await bind("rainflow counting", ["rainflow counting", "rainflow cycle counting"]),
  ];
  const id = (name: string) => normalizeKeyword(name).replaceAll(" ", "-");
  for (const [name, parent, includes] of FIXTURE_THEMES)
    await saveTheme(libraryDir(app), {
      theme: {
        id: id(name),
        label: name,
        definition: `${name}.`,
        ...(parent === null ? {} : { parentId: id(parent) }),
        includes: [...includes, ...(name === "Validation and test methods" ? ["scarf repair"] : [])].map(normalizeKeyword),
        excludes: [],
      },
      approvedBy: "human:E. Firvida",
      ts: "2026-10-30T09:00:00.000Z",
      note: "Created",
    });
  // The mockup's project holds all but what is about wind turbines.
  const wind = /wind|turbine|monopile|platform|mooring|nrel/i;
  await app.call("keywords.selection.add", {
    items: [
      ...terms.map((term) => ({ libraryId: "thesis", kind: "term", id: term })),
      ...words.filter((word) => !wind.test(word)).map((word) => ({ libraryId: "thesis", kind: "keyword", id: normalizeKeyword(word) })),
    ],
  });
}

export async function openDiscoverParity(page: Page, mockup: Page, state: State, app: LibraryApp): Promise<void> {
  page.setDefaultTimeout(15_000);
  await openSavedSearches(page);
  if (state.route.includes("results")) await expect(page.getByRole("row", { name: /^Cohesive-zone calibration/ })).toBeVisible();
  if (state.route.endsWith("build")) await expect(page.locator("#vd-list")).toContainText("Fatigue models");
  await state.before?.(page, app);
  for (const each of [page, mockup]) await state.drive?.(each);
}
