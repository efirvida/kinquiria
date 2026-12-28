import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { LEDGER_CLAIMS, seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { CHART_PATH, writeChart } from "./chart-fixture.ts";
import { LEAN, LEAN_PATH, writeLean } from "./lean-parity.ts";
import type { LibraryApp } from "./library-app.ts";
import { seedPlan } from "./study-plan-parity.ts";
import type { PlaceScreen } from "./place-parity.ts";

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
/** Selects a claim of the list by its number. */
export async function selectClaim(page: Page, id: string): Promise<void> {
  await page.getByRole("table", { name: "Claims", exact: true }).getByRole("row").filter({ hasText: id }).click();
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText(id);
}
/** Changes the statement of C-012 in its file, as somebody would with an editor. */
export function changeByHand(app: LibraryApp): void {
  const file = join(app.fixture.thesisRoot, "claims", "C-012.json");
  writeFileSync(file, readFileSync(file, "utf8").replace("no significant", "a small"));
}
/** The mockup keeps one view of the claims of the scarf repair: a person filters and saves it. */
async function keepView(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("combobox", { name: "Applies to" }).selectOption("Scarf repair");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Save this view…" }).click();
  await page.getByRole("dialog", { name: "Save this view" }).getByRole("textbox", { name: "Name" }).fill("Scarf repair");
  await page.getByRole("dialog", { name: "Save this view" }).getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.keyboard.press("Escape");
}
/** The mockup reads its address when it changes: a state over another claim is two addresses. */
async function at(mockup: Page, ...hashes: string[]): Promise<void> {
  for (const hash of hashes) await mockup.evaluate((to) => { location.hash = to; }, hash);
}
const menu = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

/** Two passages of a reference of the library, one of them with a note: what evidence is chosen from. */
export async function seedPassages(app: LibraryApp, quotes: readonly { quote: string; text?: string }[] = PASSAGES): Promise<void> {
  const { byteHash } = (await app.call("reader.open", { qualifiedRef: "thesis:S-0001" })) as { byteHash: string };
  for (const { quote, text } of quotes)
    await app.call("references.create", {
      from: "pdf",
      kind: text === undefined ? "highlight" : "note",
      qualifiedRef: "thesis:S-0001",
      ...(text === undefined ? {} : { text }),
      anchor: {
        asset: byteHash,
        page: 1,
        rects: [[72, 72, 200, 14]],
        selectors: [
          { type: "FragmentSelector", conformsTo: "http://tools.ietf.org/rfc/rfc3778", value: "page=1" },
          { type: "TextQuoteSelector", exact: quote },
        ],
      },
    });
}
const PASSAGES = [
  { quote: "Adaptive mesh refinement" },
  { quote: "Fixture full text number 1 about wave propagation", text: "Holds only for one frequency." },
];
/** Keeps the first output of the fixture's notebook, as a table that says `cycles`, and gives it a title. */
/** What is kept so far was made with data that somebody changed after that (ADR-0094). */
export function changeItsData(app: LibraryApp): void {
  const { projectDir } = app.fixture;
  mkdirSync(join(projectDir, "data"), { recursive: true });
  writeFileSync(join(projectDir, "data", "coupons.csv"), "id,cycles\nA,2\n");
  const records = layoutPath(projectDir, "keptOutputRecords");
  for (const name of readdirSync(records).filter((one) => one.endsWith(".artifact.json"))) {
    const record = JSON.parse(readFileSync(join(records, name), "utf8"));
    writeFileSync(join(records, name), JSON.stringify({ ...record, data: [{ path: "data/coupons.csv", hash: `sha256:${"0".repeat(64)}`, bytes: 1 }] }));
  }
}
export async function keepTable(app: LibraryApp, title: string, cycles: number): Promise<string> {
  const path = app.fixture.notebook;
  const file = join(app.fixture.projectDir, path);
  const notebook = JSON.parse(readFileSync(file, "utf8"));
  notebook.cells[1].outputs[0].data["text/html"] = `<table><tr><th>cycles</th></tr><tr><td>${cycles}</td></tr></table>`;
  writeFileSync(file, JSON.stringify(notebook));
  const place = { cellIndex: 1, output: 0 };
  const { artifact } = (await app.call("notebook.keepOutput", { path, ...place })) as { artifact: { name: string; file: string } };
  // The clock of the application stands still in a test: what is kept first is the oldest.
  const record = layoutPath(app.fixture.projectDir, "keptOutputRecords", `${artifact.file}.artifact.json`);
  writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, "utf8")), createdAt: `2026-01-0${cycles}T00:00:00.000Z` }));
  await app.call("references.create", { from: "notebook", title, text: "", tags: [], anchor: { notebook: path, ...place, artifact: artifact.name } });
  return idOf(app, title);
}
async function idOf(app: LibraryApp, title: string): Promise<string> {
  const { tables } = (await app.call("manuscript.references", { type: "table" })) as { tables: { id: string; title: string }[] };
  return tables.find((one) => one.title === title)?.id as string;
}
/** A table read from a figure of a paper, and one kept from a notebook: the two kinds of result of one's own. */
export async function seedResults(app: LibraryApp): Promise<string[]> {
  writeChart(app);
  const { reference } = (await app.call("charts.keep", { path: CHART_PATH, title: "Stress against cycles, reference joints" })) as { reference: string };
  return [reference, await keepTable(app, "Fatigue life of the coupons", 5)];
}
/** The window of a claim, with its picker of evidence. */
const choose = (kind: "passage" | "note" | "result" | "proof") => async (page: Page) => {
  await menu(page, "New claim");
  await page.getByRole("button", { name: `From a ${kind}…` }).click();
  await expect(page.getByRole("dialog", { name: `Add a ${kind}` })).toBeVisible();
};

const WORDS = {
  text: "With Miner’s rule and a Basquin line, a spectrum of loads does the same damage as all its cycles at the equivalent stress",
  scope: "Any spectrum with a Basquin exponent above zero",
};
/** Checks the file of the proofs with the stand-in Lean, and waits until it ends. */
async function checkProofs(app: LibraryApp, text: string): Promise<void> {
  await writeLean(app, text);
  await app.call("proofs.check", { path: LEAN_PATH });
  await expect
    .poll(async () => {
      const read = (await app.call("proofs.read", { path: LEAN_PATH, text })) as { check?: { current: string } };
      return read.check?.current;
    })
    .toBe("yes");
}
/** C-015 with a theorem under it, and what happened to both since. */
const proof = (since: (app: LibraryApp, compare: (answer: object) => Promise<unknown>) => unknown = () => undefined, drive?: State["drive"]): State => ({
  claim: "C-015",
  async seed(app) {
    await checkProofs(app, LEAN.done);
    await app.call("ledger.claim.save", { id: "C-015", ...WORDS, evidence: [{ proof: { path: LEAN_PATH, name: "damage_eqStress" }, relation: "supports" }] });
    const { evidence } = (await app.call("ledger.claim", { id: "C-015" })) as { evidence: { id: string }[] };
    await since(app, (answer) => app.call("ledger.claim.compare", { id: "C-015", evidence: evidence[0]?.id, ...answer }));
  },
  ...(drive === undefined ? {} : { drive }),
});

const AGEING = ["The slope does not change with ageing", "The order of the loads changes the life less than the thickness does"];

interface State {
  /** The claim the mockup shows in this state; C-019 when it is not said, `null` when there is none. */
  readonly claim?: string | null;
  readonly empty?: boolean;
  seed?(app: LibraryApp): void | Promise<void>;
  /** The claims, when they are not those at rest. */
  readonly claims?: typeof LEDGER_CLAIMS;
  drive?(page: Page): Promise<void>;
  mock?(mockup: Page): Promise<void>;
}
const pressed = (drive: (page: Page) => Promise<void>): State => ({ drive, mock: drive });
const STATES: Record<string, State> = {
  "": {},
  "C-011": { claim: "C-011" },
  "none-selected": { claim: null },
  new: { drive: (page) => menu(page, "New claim") },
  // A check is recorded on an accepted claim: a draft is accepted first, so the dialog is reached from another claim.
  check: {
    claim: "C-011",
    async drive(page) {
      await menu(page, "Check");
      await page.getByRole("menuitem", { name: "Record what you checked…" }).click();
    },
    mock: (mockup) => at(mockup, "#C-011", "#check"),
  },
  // What would show that a claim is false, and where somebody looked for what is against it.
  against: {
    async seed(app) {
      const { text, scope } = (await app.call("ledger.claim", { id: "C-019" })) as { text: string; scope: string };
      await app.call("ledger.claim.save", { id: "C-019", text, scope, falseIf: "the slope changes by more than 10 % after 1000 h" });
      await app.call("ledger.claim.searched", { id: "C-019", where: "OpenAlex, 84 works on ageing of adhesives" });
    },
  },
  // What the plan of the study has to do with a claim (ADR-0092).
  planned: { seed: (app) => seedPlan(app, { expects: AGEING, marks: { "C-019": "E-1" } }) },
  found: { seed: (app) => seedPlan(app, { expects: AGEING, marks: { "C-019": "found" } }) },
  "edit-planned": {
    seed: (app) => seedPlan(app, { expects: AGEING, marks: { "C-019": "E-1" } }),
    async drive(page) {
      await menu(page, "Claim options");
      await page.getByRole("menuitem", { name: "Edit…" }).click();
      await expect(page.getByRole("combobox", { name: "Was it in the plan of the study?" })).toBeVisible();
    },
  },
  looked: {
    async drive(page) {
      await menu(page, "Check");
      await page.getByRole("menuitem", { name: "Record a search against it…" }).click();
    },
  },
  retract: {
    claim: "C-011",
    mock: (mockup) => at(mockup, "#C-011", "#retract"),
    async drive(page) {
      await menu(page, "Claim options");
      await page.getByRole("menuitem", { name: "A source was retracted…" }).click();
    },
  },
  sources: {
    async drive(page) {
      await page.locator("summary", { hasText: "What claims rest on" }).click();
      await page.getByRole("treeitem", { name: /^Sources/ }).click();
    },
  },
  damage: { seed: changeByHand },
  filters: { drive: (page) => menu(page, "Filters") },
  empty: { claim: null, empty: true },
  "pick-passage": { seed: seedPassages, async drive(page) { await choose("passage")(page); await expect(page.getByRole("radio")).toHaveCount(2); } },
  "pick-note": { seed: seedPassages, async drive(page) { await choose("note")(page); await expect(page.getByRole("radio")).toHaveCount(1); } },
  "no-passages": { drive: choose("passage") },
  "pick-result": { seed: async (app) => void (await seedResults(app)), async drive(page) { await choose("result")(page); await expect(page.getByRole("radio")).toHaveCount(2); } },
  "no-results": { drive: choose("result") },
  estimated: {
    claim: "C-015",
    async seed(app) {
      const results = await seedResults(app);
      for (const result of results) await app.call("ledger.claim.evidence", { id: "C-015", evidence: { result, relation: "supports" } });
      await keepTable(app, "Fatigue life, all the coupons", 7);
    },
  },
  "old-data": {
    claim: "C-015",
    async seed(app) {
      const result = await keepTable(app, "Fatigue life of the coupons", 5);
      changeItsData(app);
      await app.call("ledger.claim.evidence", { id: "C-015", evidence: { result, relation: "supports" } });
    },
  },
  "pick-proof": { seed: (app) => checkProofs(app, LEAN.done), async drive(page) { await choose("proof")(page); await expect(page.getByRole("radio")).toHaveCount(2); } },
  "no-proofs": { drive: choose("proof") },
  proof: proof(),
  "proof-read": proof((_, compare) => compare({ same: true })),
  "proof-differs": proof((_, compare) => compare({ same: false, different: "it leaves out that the exponent is the same for every load" })),
  "proof-changed": proof((app) => writeLean(app, LEAN.done.replace("unfold damage life", "unfold damage"))),
  "proof-gap": proof((app) => checkProofs(app, LEAN.rests)),
  "proof-other": proof((app) => checkProofs(app, LEAN.done.replace("C / σ ^ m", "C * σ ^ m"))),
  "proof-refused": proof((app) => checkProofs(app, LEAN.done.replace("unfold damage life", "unfold bad"))),
  "proof-lost": proof((app) => checkProofs(app, LEAN.done.replace("theorem damage_eqStress", "theorem same_damage"))),
  "read-proof": proof(undefined, (page) => menu(page, "Compare with the claim…")),
  "new-evidence": {
    seed: seedPassages,
    async drive(page) {
      await choose("passage")(page);
      await page.getByRole("dialog", { name: "Add a passage" }).getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByRole("combobox", { name: "How it bears on the claim" })).toBeVisible();
    },
  },
  "edit-evidence": {
    async drive(page) {
      await menu(page, "Claim options");
      await page.getByRole("menuitem", { name: "Add evidence…" }).click();
    },
  },
  "not-found": {
    claim: "C-015",
    claims: LEDGER_CLAIMS.map((claim) => (claim.id === "C-015" ? { ...claim, links: ["supports", "refutes"], from: ["S-0002", "S-0001"], draft: { locator: ["pass", "inconclusive"] } } : claim)),
  },
  comments: {
    claim: "C-011",
    async seed(app) {
      for (const text of ["Which joints are these?", "Say how many load levels it covers.", "Say which spectrum it is."]) await app.call("ledger.claim.comment", { id: "C-011", text });
      const { comments } = (await app.call("ledger.claim", { id: "C-011" })) as { comments: { id: string }[] };
      for (const [at, status] of [[1, "answered"], [2, "answered"], [2, "closed"]] as const) await app.call("ledger.claim.comment.mark", { id: "C-011", comment: comments[at]?.id, status });
    },
    drive: (page) => page.locator("summary", { hasText: "Comments" }).click(),
  },
  // The menus and the Agent tab have no address in the mockup: the same button is pressed in both.
  "menu-more": pressed((page) => menu(page, "More")),
  "menu-options": pressed((page) => menu(page, "Claim options")),
  "menu-check": { claim: "C-011", drive: (page) => menu(page, "Check"), mock: async (mockup) => { await at(mockup, "#C-011"); await menu(mockup, "Check"); } },
  agent: pressed((page) => dock(page).getByRole("tab", { name: "Agent" }).click()),
  save: pressed(async (page) => {
    await menu(page, "More");
    await page.getByRole("menuitem", { name: "Save this view…" }).click();
  }),
  runs: pressed(async (page) => {
    await page.locator("summary", { hasText: "What claims rest on" }).click();
    await page.getByRole("treeitem", { name: /^Runs/ }).click();
  }),
  checks: pressed((page) => page.locator("summary", { hasText: "All checks of this project" }).click()),
};

/** ledger.html: the claims at rest and in every state the application reaches. */
export const LEDGER_SCREENS: readonly PlaceScreen[] = Object.entries(STATES).map(([name, state]) => ({
  screen: name === "" ? "claims" : `claims ${name}`,
  page: "claims",
  mockup: "ledger.html",
  mockupHash: state.mock !== undefined || name === "" ? "" : `#${name}`,
  route: "#/ledger",
  async seed(app) {
    if (state.empty !== true) await seedLedger(app.fixture.thesisRoot, new Date(), state.claims);
    await state.seed?.(app);
  },
  async open(page) {
    if (state.empty === true) await expect(page.getByRole("heading", { name: "No claims yet" })).toBeVisible();
    else await keepView(page);
    if (state.claim !== null) await selectClaim(page, state.claim ?? "C-019");
    await state.drive?.(page);
  },
  ...(state.mock === undefined ? {} : { mock: state.mock }),
}));
