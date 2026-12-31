import { attachRun, decide, recordRun, setCell } from "../../../packages/harness/dist/index.js";
import { hashText } from "../../../packages/library/dist/index.js";
import { expect, type Page } from "@playwright/test";
import { installWord } from "./manuscript-parity.ts";
import { seedInboxParity } from "./inbox-parity.ts";
import { seedPanelCounts } from "./keyword-parity.ts";
import type { LibraryApp } from "./library-app.ts";
import { acceptRetraction } from "./library-parity.ts";
import type { PlaceScreen } from "./place-parity.ts";

export const REVIEW_NAME = "Cohesive zones in fatigue of bonded joints";
const CRITERIA = [
  { id: "I1", kind: "include", text: "Studies fatigue of bonded joints" },
  { id: "I2", kind: "include", text: "Uses a cohesive-zone model" },
  { id: "E1", kind: "exclude", text: "Not about bonded joints" },
  { id: "E2", kind: "exclude", text: "No fatigue loading" },
  { id: "E3", kind: "exclude", text: "No cohesive-zone model" },
] as const;
const E4 = { id: "E4", kind: "exclude", text: "No test data to compare with" } as const;
/** The protocol of reviews.html, as its first version: the second adds E4. */
export const PROTOCOL = {
  question: "How well do cohesive-zone models predict fatigue life of bonded composite joints?",
  criteria: [...CRITERIA],
  fields: [
    { id: "F1", name: "Material", kind: "text", definition: "The adherends, not the adhesive" },
    { id: "F2", name: "Load ratio R", kind: "number", definition: "Lowest over highest load" },
    { id: "F3", name: "Specimens", kind: "number", definition: "Tested in fatigue" },
    { id: "F4", name: "Model", kind: "choice", choices: ["Cycle-wise", "block-wise", "rate-dependent", "other"] },
  ],
  readers: "agent",
  search: { query: "cohesive zone, fatigue, and bonded or adhesive", providers: ["openalex", "semanticscholar"], yearFrom: 2010 },
} as const;

interface Work { readonly t: string; readonly who: readonly string[]; readonly year: string; readonly venue: string; readonly a: string; readonly doi?: string }
const W = (t: string, who: string, year: string, venue: string, a: string, doi?: string): Work => ({ t, who: who.split(", "), year, venue, a, ...(doi === undefined ? {} : { doi }) });
/** What the fixture's PDFs say on their one page. */
const IN_TEXT = (n: number) => `Fixture full text number ${n} about wave propagation`;
/** The works of reviews.js, in its order. Four are in the library of the project with their text (the fixture has four PDFs); two more have a DOI and are in no library. */
export const WORKS = {
  adler: W("A cohesive zone model for fatigue crack growth in adhesive joints under spectrum loading", "Ines Adler, Tom Berg, Ana Cruz", "2023", "Int. J. Fatigue", "Bonded double-lap joints were loaded with a wind-turbine spectrum. A cohesive zone model with a damage law per cycle block predicts the crack length within 15 % of the tests. Load sequence matters more than the mean stress."),
  moreau: W("Static strength of thick adhesive bond lines in blade shells", "Luc Moreau, Ken Sato", "2021", "Compos. Struct.", "The static strength of bond lines from 3 to 12 mm was measured in four-point bending. Strength falls with thickness. Fatigue was not studied."),
  lindqvist: W("Fatigue delamination of bonded laminates with a rate-dependent interface", "Per Lindqvist, Eva Holm, Jan Ek", "2022", "Eng. Fract. Mech.", "Delamination under cyclic loading is modelled with an interface whose toughness depends on the opening rate. Predictions follow the measured growth in mode I and mixed mode."),
  duarte: W("Life prediction of scarf repairs from S–N curves", "Rui Duarte", "2020", "J. Adhes. Sci. Technol.", "S–N curves of repaired laminates are combined with a linear damage sum. The approach needs no crack model."),
  brandt: W("Interface damage in composite joints: progress report", "Uwe Brandt", "2019", "Conference paper", "Progress on a numerical method for joints is reported. Results will follow."),
  whitfield: W("Virtual crack closure and cohesive elements compared for bonded fatigue", "Amy Whitfield, Bo Chen, Raj Patel", "2021", "Finite Elem. Anal. Des.", "Two methods are compared on the same bonded fatigue tests. Cohesive elements need a finer mesh, and both reproduce the measured growth.", "10.5555/thesis.4"),
  nkeng: W("Fatigue of bolted composite joints in humid air", "Paul Nkeng", "2018", "Compos. Part B", "Bolted joints were cycled at 85 % humidity."),
  hassan: W("A damage model for paste adhesives under cyclic shear", "Omar Hassan, Lea Roy, Max Voss", "2022", "Int. J. Adhes. Adhes.", "A continuum damage model is fitted to cyclic shear tests of a paste adhesive. The bond line is reduced to an interface with a traction–separation law."),
  tanaka: W("Mixed-mode fatigue of joints with a toughened epoxy", "Yui Tanaka, Ren Ito, Mai Abe", "2017", "Polym. Test.", "Growth rates are measured for four mode ratios. A cohesive law is calibrated in an appendix."),
  ferreira: W("Fatigue design of adhesive joints: open questions", "Ana Ferreira", "2016", "Technical report", "Open questions in the design of joints are listed."),
  sato: W("Cycle jump strategies for cohesive fatigue models", "Ken Sato, Li Wei, Tom Hale", "2020", "Comput. Methods Appl. M.", "Four cycle jump strategies are compared for cohesive elements under fatigue loading.", "10.5555/thesis.1"),
  okonkwo: W("Stiffness loss of bonded joints under block loading", "Chidi Okonkwo, Mara Selvaggi, Tor Berg", "2019", "Compos. Struct.", "A model of stiffness loss is calibrated on 54 single-lap coupons.", "10.5555/thesis.2"),
  raman: W("An interface law for repeated impact on joints", "Dev Raman", "2017", "Compos. Part B", "An interface law is used for repeated impact.", "10.5555/thesis.3"),
  // Included by their title and abstract, and in no library: their text cannot be read.
  ito: W("Rate effects in cohesive fatigue of bonded joints", "Ren Ito, Mai Abe", "2021", "Eng. Fract. Mech.", "A rate-dependent cohesive law is compared with fatigue tests of bonded joints.", "10.5555/review.1"),
  hale: W("Cohesive fatigue laws for aluminium joints", "Tom Hale, Ida Lund", "2020", "Int. J. Fatigue", "A cohesive law is fitted to fatigue tests of aluminium joints.", "10.5555/review.2"),
} as const;
type Name = keyof typeof WORKS;

function found(work: Work, provider: string) {
  const fields = { title: work.t, abstract: work.a, authors: [...work.who], ...(work.doi === undefined ? {} : { doi: work.doi }) };
  const raw = JSON.stringify(fields);
  return { ...fields, year: work.year, venue: work.venue, provider, entry: { position: 0, raw, rawHash: hashText(raw), fields: { title: work.t }, problems: [] }, format: "provider-json", adapterVersion: "test", payloadHash: hashText(raw) };
}
const agent = { by: "agent", model: "claude-haiku-5-5", promptVersion: "test" } as const;
/** The clock of the test server stands still: the agent proposed before it, or read again after. */
const BEFORE = new Date("2020-01-01T10:00:00.000Z");
const AFTER = new Date("2099-01-01T10:00:00.000Z");

export interface Seeded { readonly id: string; readonly keys: Record<Name, string> }
/** A review with its works found and nothing decided: the search of a test has no network, so its run is recorded here. */
export async function seedReviewWorks(app: LibraryApp, protocol: typeof PROTOCOL = PROTOCOL): Promise<Seeded> {
  const { id } = (await app.call("systematic.create", { name: REVIEW_NAME, protocol })) as { id: string };
  return recordWorks(app, id, protocol.search);
}

/** What a search of the review `id` would have found: a test has no network, so the run is recorded and given to the review. */
export function recordWorks(app: LibraryApp, id: string, search: { readonly query: string; readonly providers: readonly string[] } = PROTOCOL.search): Seeded {
  const protocol = { search };
  const names = Object.keys(WORKS) as Name[];
  const half = Math.ceil(names.length / 2);
  const stored = recordRun(app.fixture.projectDir, {
    ts: "2026-12-04T10:00:00.000Z",
    origin: "person",
    queries: [{
      query: protocol.search.query,
      providers: [...protocol.search.providers],
      coverage: [
        { provider: "openalex", status: "ok", returned: half, total: half, kept: half },
        { provider: "semanticscholar", status: "ok", returned: names.length - half, total: 1204, kept: names.length - half },
      ],
      // One database: the works of several are read in turns, and the order of the mockup is the one of its list.
      works: names.map((name) => found(WORKS[name], "openalex")),
    }],
  } as unknown as Parameters<typeof recordRun>[1]);
  attachRun(app.fixture.projectDir, id, stored.id);
  return { id, keys: Object.fromEntries(names.map((name, at) => [name, stored.keys[at]!])) as Record<Name, string> };
}

/** reviews.html: the second version of the protocol, and every work where the mockup's sample has it. */
export async function seedReview(app: LibraryApp): Promise<Seeded> {
  const seeded = await seedReviewWorks(app);
  const { id, keys } = seeded;
  const dir = app.fixture.projectDir;
  await app.call("systematic.protocol.save", { id, protocol: { ...PROTOCOL, criteria: [...CRITERIA, E4] } });
  const mine = (stage: "abstract" | "full", name: Name, outcome: string, more: object = {}) => app.call("systematic.decide", { id, stage, key: keys[name], outcome, ...more });
  const its = (stage: "abstract" | "full", name: Name, decision: Parameters<typeof decide>[4], when = BEFORE) => decide(dir, id, stage, keys[name], decision, agent, when);
  // To decide, with what the agent suggests.
  its("abstract", "adler", { outcome: "include", quote: "A cohesive zone model with a damage law per cycle block predicts the crack length within 15 % of the tests.", found: true });
  its("abstract", "moreau", { outcome: "exclude", criterion: "E2", quote: "Fatigue was not studied.", found: true });
  its("abstract", "lindqvist", { outcome: "include", quote: "Delamination under cyclic loading is modelled with an interface whose toughness depends on the opening rate.", found: true });
  its("abstract", "duarte", { outcome: "exclude", criterion: "E3", quote: "The approach needs no crack model.", found: true });
  its("abstract", "brandt", { outcome: "unclear" });
  // Decided by the person.
  for (const name of ["whitfield", "sato", "okonkwo", "raman", "ito", "hale"] as const) await mine("abstract", name, "include");
  await mine("abstract", "nkeng", "exclude", { criterion: "E1", quote: "Bolted joints were cycled at 85 % humidity." });
  await mine("abstract", "ferreira", "unclear");
  // Two disagreements: the agent read after the person, and said otherwise.
  await mine("abstract", "hassan", "include");
  its("abstract", "hassan", { outcome: "exclude", criterion: "E3", quote: "A continuum damage model is fitted to cyclic shear tests of a paste adhesive.", found: true }, AFTER);
  await mine("abstract", "tanaka", "exclude", { criterion: "E3", quote: "A cohesive law is calibrated in an appendix." });
  its("abstract", "tanaka", { outcome: "include", quote: "A cohesive law is calibrated in an appendix.", found: true }, AFTER);
  // The values the agent read, before the person included the works on their text.
  const cell = (name: Name, field: string, value: string, n: number, there = true) => setCell(dir, id, keys[name], field, { state: "proposed", value, quote: there ? IN_TEXT(n) : "fully reversed loading, R = −1", page: 1, found: there }, agent, BEFORE);
  cell("whitfield", "F1", "Glass/epoxy", 4); cell("whitfield", "F2", "0.1", 4); cell("whitfield", "F3", "18", 4); cell("whitfield", "F4", "Cycle-wise", 4);
  cell("okonkwo", "F1", "Glass/epoxy", 2); cell("okonkwo", "F2", "-1", 2, false); cell("okonkwo", "F3", "54", 2); cell("okonkwo", "F4", "block-wise", 2);
  // The second stage: one waits with a suggestion, two are included and one is excluded.
  its("full", "sato", { outcome: "exclude", criterion: "E4", quote: IN_TEXT(1), page: 1, found: true });
  await mine("full", "okonkwo", "include");
  await mine("full", "whitfield", "include");
  await mine("full", "raman", "exclude", { criterion: "E3", quote: IN_TEXT(3) });
  const value = (name: Name, field: string, act: string, more: object = {}) => app.call("systematic.value.set", { id, key: keys[name], field, act, ...more });
  await value("whitfield", "F1", "confirm"); await value("whitfield", "F3", "confirm");
  await value("whitfield", "F2", "change", { value: "0.1", quote: IN_TEXT(4) });
  await value("okonkwo", "F1", "confirm"); await value("okonkwo", "F4", "confirm");
  await value("okonkwo", "F3", "none");
  return seeded;
}

const main = (page: Page) => page.getByRole("main", { name: "Systematic review" });
export const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
export const worksTable = (page: Page) => main(page).getByRole("grid", { name: "Works to screen" });
export const workRow = (page: Page, title: string) => worksTable(page).getByRole("row").filter({ hasText: title });
export const valueCell = (page: Page, work: string, column: number) => main(page).getByRole("grid", { name: "Values of each included work" }).getByRole("row").filter({ hasText: work }).getByRole("gridcell").nth(column);
const exportMenu = (what: string) => async (page: Page) => {
  await page.getByRole("button", { name: "More for this review" }).click();
  await page.getByRole("menuitem", { name: what }).hover();
  await expect(page.getByRole("menuitem", { name: what === "Export the flow" ? "PNG" : "LaTeX" })).toBeVisible();
};
const moreMenu = (page: Page) => page.getByRole("button", { name: "More for this review" }).click();

interface State {
  /** The part of the address after the review. */
  readonly part?: string;
  readonly empty?: boolean;
  /** Okonkwo 2019, which the review includes, was retracted. */
  readonly retracted?: boolean;
  /** The library has works that no search of the review found. */
  readonly elsewhere?: boolean;
  drive?(page: Page): Promise<void>;
  mock?(mockup: Page): Promise<void>;
}
const STATES: Record<string, State> = {
  "": {},
  protocol: { part: "/protocol" },
  extraction: { part: "/extraction", drive: (page) => valueCell(page, "Whitfield 2021", 4).click() },
  flow: { part: "/flow" },
  new: { empty: true },
  "edit-protocol": { part: "/edit" },
  conflict: { drive: async (page) => { await page.locator("#rv-show").selectOption("conflict"); } },
  earlier: {
    async drive(page) {
      await page.locator("#rv-show").selectOption("earlier");
      await expect(worksTable(page).getByRole("row").nth(1)).toBeVisible();
    },
  },
  exclude: {
    async drive(page) {
      await workRow(page, WORKS.brandt.t).click();
      await page.keyboard.press("e");
      await expect(dock(page).getByLabel("Why is it excluded?")).toBeFocused();
    },
  },
  "full-text": { drive: async (page) => { await page.locator("#rv-stage").selectOption("full"); } },
  retracted: {
    retracted: true,
    async drive(page) {
      await page.locator("#rv-stage").selectOption("full");
      await page.locator("#rv-show").selectOption("include");
      await workRow(page, WORKS.okonkwo.t).click();
      await expect(dock(page).getByText("Retracted")).toBeVisible();
    },
  },
  "flow-retracted": {
    part: "/flow",
    retracted: true,
    async drive(page) {
      await page.getByRole("button", { name: "1 retracted, or reported as retracted" }).click();
      await expect(dock(page).getByRole("link", { name: WORKS.okonkwo.t })).toBeVisible();
    },
  },
  "flow-elsewhere": { part: "/flow", elsewhere: true },
  "add-works": {
    elsewhere: true,
    async drive(page) {
      await moreMenu(page);
      await page.getByRole("menuitem", { name: "Add works from your library…" }).click();
      const dialog = page.getByRole("dialog", { name: "Add works from your library" });
      for (const name of ["Haverkamp 2018", "Okafor 2020"]) await dialog.getByRole("checkbox", { name }).check();
      await expect(dialog.getByRole("button", { name: "Add 2" })).toBeEnabled();
    },
  },
  "cell-invalid": { part: "/extraction", drive: (page) => valueCell(page, "Okonkwo 2019", 2).click() },
  "menu-more": { drive: moreMenu, mock: moreMenu },
  "menu-report": { drive: exportMenu("Export the report"), mock: exportMenu("Export the report") },
  "menu-flow": { drive: exportMenu("Export the flow"), mock: exportMenu("Export the flow") },
  "add-to-manuscript": {
    async drive(page) {
      await exportMenu("Export the report")(page);
      await page.getByRole("menuitem", { name: "Add to a manuscript…" }).click();
      await expect(page.getByRole("dialog").getByRole("radio").first()).toBeChecked();
    },
  },
};

/** Works that no search of the review finds: they are references of the library, as a person adds them. */
export const ELSEWHERE = [
  { title: "Block loading and the order of cycles in bonded joints", authors: ["Haverkamp, Nils"], year: "2018" },
  { title: "Traction–separation laws for paste adhesives under cyclic shear", authors: ["Okafor, Ada"], year: "2020" },
  { title: "Crack growth in thick bond lines of wind-turbine blades", authors: ["Marsh, Joan"], year: "2015" },
] as const;
export async function seedElsewhere(app: LibraryApp): Promise<readonly string[]> {
  const refs: string[] = [];
  for (const fields of ELSEWHERE)
    refs.push(((await app.call("library.reference.add", { libraryId: "thesis", fields })) as { qualifiedRef: string }).qualifiedRef);
  return refs;
}

/** reviews.html (ADR-0019): the four parts of a systematic review and the states a person reaches. */
export const SYSTEMATIC_SCREENS: readonly PlaceScreen[] = Object.entries(STATES).map(([name, state]) => ({
  screen: name === "" ? "reviews" : `reviews ${name}`,
  page: "reviews",
  mockup: "reviews.html",
  mockupHash: state.mock !== undefined || name === "" ? "" : `#${name}`,
  route: state.empty === true ? "#/library/systematic/new" : `#/library/systematic/V-0001${state.part ?? ""}`,
  async seed(app) {
    // Every Library mockup draws the same side panel, with its counts.
    await seedInboxParity(app);
    await seedPanelCounts(app);
    if (state.empty !== true) {
      const { id, keys } = await seedReview(app);
      // One of the works with no text is in the library already: the page draws both what is to be added and what has no text.
      if (name === "full-text" || name === "retracted") await app.call("discover.import", { keys: [keys.hale], libraryId: "thesis" });
      // One more version of the protocol: what was decided is of an earlier one.
      if (name === "earlier") await app.call("systematic.protocol.save", { id, protocol: { ...PROTOCOL, criteria: [...CRITERIA, E4], question: `${PROTOCOL.question} ` } });
      if (state.elsewhere === true) {
        const [one, two, told] = await seedElsewhere(app);
        if (name === "flow-elsewhere") {
          await app.call("systematic.add", { id, refs: [one, two], from: "references" });
          await app.call("systematic.add", { id, refs: [told], from: "person" });
        }
      }
      if (state.retracted === true) await acceptRetraction(app, "S-0002");
    }
    // The report as Word is offered where Pandoc is.
    await installWord(app);
  },
  async open(page) {
    // The side panel is drawn whole: the libraries are counted after the review is.
    await expect(page.getByRole("tree", { name: "Libraries" }).getByRole("treeitem")).toHaveCount(3);
    if (state.empty !== true) await expect(main(page).getByRole("heading", { name: REVIEW_NAME })).toBeVisible();
    await state.drive?.(page);
  },
  ...(state.mock === undefined ? {} : { mock: state.mock }),
}));
