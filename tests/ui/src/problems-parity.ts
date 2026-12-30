import { proposeProblemInLibrary, proposeSameProblemInLibrary } from "../../../packages/harness/dist/index.js";
import { expect, type Page } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { keepView } from "./ledger-parity.ts";
import type { LibraryApp } from "./library-app.ts";
import type { PlaceScreen } from "./place-parity.ts";

/** What the fixture's PDFs say on their one page; two passages of the same work need different words. */
const WORDS = (n: number, long = false) => `Fixture full text number ${n} about wave propagation${long ? " and solvers" : ""}`;
type Relation = "poses" | "resolves" | "disputes" | "addresses" | "reaffirms";
type Says = readonly [relation: Relation, work: number, long?: boolean];

interface Seeded { readonly text: string; readonly scope: string; readonly works: readonly Says[]; readonly later?: readonly Says[] }
/** problems.html: three problems a person kept, one of them with a work the agent proposes, and three proposed ones. */
const KEPT: readonly Seeded[] = [
  { text: "How the thickness of the bond line changes the life of a joint under variable loading", scope: "Single-lap joints, toughened epoxy, block spectra", works: [["poses", 1], ["resolves", 3], ["disputes", 2], ["reaffirms", 4]] },
  { text: "Whether parameters calibrated in mode I hold in mixed-mode fatigue", scope: "Cohesive-zone models of bonded laminates", works: [["poses", 1], ["poses", 2], ["addresses", 3]], later: [["addresses", 4]] },
  { text: "What the humidity of service does to the fatigue threshold", scope: "Toughened epoxy, 23 to 60 °C", works: [["poses", 3], ["poses", 4]] },
];
const PROPOSED: readonly Seeded[] = [
  { text: "Why scarf repairs fail earlier when the spectrum has few large cycles", scope: "Scarf repairs, block spectra", works: [["poses", 3]] },
  { text: "Which counting method suits joints whose stiffness falls during the test", scope: "Not stated in the source", works: [["poses", 2], ["addresses", 3]] },
  { text: "Whether machine-learned S–N curves hold outside the tests they were fitted to", scope: "Adhesive joints", works: [["poses", 4]] },
];

/** The works of the mockup, under the names it gives them: the fixture has four whose text can be read. */
const PEOPLE = {
  "Okonkwo et al.": ["Okonkwo, C.", "Selvaggi, M.", "Berg, T."],
  "Duarte et al.": ["Duarte, R.", "Lind, P.", "Okafor, N."],
  "Wang and Li": ["Wang, H.", "Li, J."],
  "Nakamura et al.": ["Nakamura, S.", "Ito, K.", "Mori, A."],
  "Moreau et al.": ["Moreau, L.", "Petit, G.", "Roche, D."],
  "Haverkamp et al.": ["Haverkamp, J.", "Vos, E.", "Smit, W."],
} as const;
type Who = keyof typeof PEOPLE;
const AT_REST: readonly Who[] = ["Okonkwo et al.", "Wang and Li", "Duarte et al.", "Nakamura et al."];
async function nameWorks(app: LibraryApp, works: readonly Who[]): Promise<void> {
  for (const [index, who] of works.entries())
    await app.call("library.source.edit", { qualifiedRef: `thesis:S-000${index + 1}`, fields: { authors: [...PEOPLE[who]] } });
}

/** The agent's own tool: everything here was proposed, and what is kept was kept by the person. */
const propose = (app: LibraryApp, works: readonly Says[], about: { text: string; scope: string } | { problem: string }) =>
  proposeProblemInLibrary(
    {
      workspace: app.fixture.projectDir,
      libraryRoot: app.fixture.thesisRoot,
      ...about,
      works: works.map(([relation, work, long]) => ({ relation, sourceId: `S-000${work}`, page: 1, quote: WORDS(work, long) })),
    },
    {
      model: "test",
      // The second reader of what is said to solve or to dispute: the mockup has one answer of each kind.
      reader: {
        model: "test",
        complete: async (_rules, asked) =>
          asked.includes("falls short")
            ? '{"answer":"no","reason":"The page speaks of static strength, not of fatigue life."}'
            : '{"answer":"yes","reason":"The page claims it."}',
      },
    },
  );
export async function seedProblems(app: LibraryApp): Promise<void> {
  for (const [label, works] of [["Fatigue of bonded joints", [1, 4]], ["Scarf repair", [3]]] as const) {
    const { themeId } = (await app.call("taxonomy.theme.save", { theme: { label, definition: label } })) as { themeId: string };
    for (const work of works) await app.call("taxonomy.assign.add", { ref: `thesis:S-000${work}`, themeId });
  }
  for (const { text, scope, works, later } of KEPT) {
    const { id } = await propose(app, works, { text, scope });
    await app.call("problems.keep", { id });
    if (later !== undefined) await propose(app, later, { problem: id });
  }
  for (const { text, scope, works } of PROPOSED) await propose(app, works, { text, scope });
}

export async function openProblems(page: Page, part: "All problems" | "Proposed by the agent" = "All problems"): Promise<void> {
  await page.getByRole("tree", { name: "Open problems to show" }).getByRole("treeitem", { name: new RegExp(`^${part}`) }).click();
}
export async function selectProblem(page: Page, id: string): Promise<void> {
  await page.getByRole("table", { name: "Open problems" }).getByRole("row").filter({ has: page.locator(".mono", { hasText: id }) }).click();
  await expect(page.getByRole("complementary", { name: "Dock" }).getByRole("region", { name: "Statement" })).toContainText(id);
}
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

interface State {
  readonly part?: "Proposed by the agent";
  /** The problem the mockup shows; P-01 when it is not said, `null` when there is none. */
  readonly problem?: string | null;
  readonly empty?: boolean;
  /** Who wrote the four works, when the problem shown has others than the first one. */
  readonly works?: readonly Who[];
  drive?(page: Page): Promise<void>;
  mock?(mockup: Page): Promise<void>;
  /** What is said of the problems once they are there. */
  say?(app: LibraryApp): Promise<unknown>;
}
/** The agent says that two of them are one, with the words of the mockup. */
export const proposeSame = (app: LibraryApp, problem: string, other: string) =>
  proposeSameProblemInLibrary(
    { workspace: app.fixture.projectDir, libraryRoot: app.fixture.thesisRoot, problem, other, why: "Both ask what sets the life of a joint near its threshold, and a model that answers one answers the other." },
    { model: "test" },
  );
const pressed = (drive: (page: Page) => Promise<void>): State => ({ drive, mock: drive });
const STATES: Record<string, State> = {
  "": {},
  "P-02": { problem: "P-002", works: ["Moreau et al.", "Haverkamp et al.", "Okonkwo et al.", "Wang and Li"] },
  "none-selected": { problem: null },
  proposed: { part: "Proposed by the agent", problem: "P-004" },
  new: { drive: (page) => press(page, "New open problem") },
  edit: {
    async drive(page) {
      await press(page, "Problem options");
      await page.getByRole("menuitem", { name: "Edit…" }).click();
    },
  },
  merge: {
    async drive(page) {
      await press(page, "Problem options");
      await page.getByRole("menuitem", { name: "Same problem as…" }).click();
    },
  },
  merged: { say: (app) => app.call("problems.merge", { id: "P-001", other: "P-003" }) },
  same: { say: (app) => proposeSame(app, "P-003", "P-001") },
  look: { drive: (page) => press(page, "Look in my library…") },
  empty: { empty: true, problem: null },
  "menu-options": pressed((page) => press(page, "Problem options")),
  "menu-more": pressed((page) => press(page, "Look for more")),
  agent: pressed((page) => page.getByRole("complementary", { name: "Dock" }).getByRole("tab", { name: "Agent" }).click()),
};

export const PROBLEM_SCREENS: readonly PlaceScreen[] = Object.entries(STATES).map(([name, state]) => ({
  screen: name === "" ? "problems" : `problems ${name}`,
  page: "problems",
  mockup: "problems.html",
  mockupHash: state.mock !== undefined || name === "" ? "" : `#${name}`,
  route: "#/ledger",
  async seed(app) {
    await nameWorks(app, state.works ?? AT_REST);
    if (state.empty !== true) await seedProblems(app);
    await state.say?.(app);
    await seedLedger(app.fixture.thesisRoot, new Date());
  },
  async open(page) {
    await keepView(page);
    await openProblems(page, state.part);
    if (state.problem !== null) await selectProblem(page, state.problem ?? "P-001");
    await state.drive?.(page);
  },
  ...(state.mock === undefined ? {} : { mock: state.mock }),
}));
