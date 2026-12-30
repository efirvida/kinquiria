import { readFileSync, writeFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { keepView } from "./ledger-parity.ts";
import type { LibraryApp } from "./library-app.ts";
import type { PlaceScreen } from "./place-parity.ts";

/** The answers of study-plan.html. */
export const PLAN = {
  question: "Does a thicker bond line shorten the fatigue life of single-lap joints under a variable load?",
  expects: ["Fatigue life falls as the bond line gets thicker", "The order of the loads changes the life less than the thickness does"],
  measures: "Cycles to failure, in 24 joints: six for each of four thicknesses from 0.1 to 0.5 mm.",
  analysis: "A log-linear fit of life against stress for each thickness, and the slopes compared with 95 % intervals.",
  excludes: "Joints that break in the adherend and not in the adhesive.",
  wrong: "The intervals of the slopes at 0.1 and 0.5 mm overlap.",
};
const FIRST = "2026-11-03T10:00:00.000Z";
const SECOND = "2026-11-20T10:00:00.000Z";

/** The file of the plan as the application leaves it, with the days of the mockup: the clock of a test stands still. */
export async function seedPlan(app: LibraryApp, { versions = 1, late = 0, expects = PLAN.expects, marks = {} }: { versions?: 1 | 2; late?: number; expects?: readonly string[]; marks?: Readonly<Record<string, string>> } = {}): Promise<void> {
  const file = layoutPath(app.fixture.projectDir, "studyPlan");
  await app.call("plan.fix", { plan: { ...PLAN, expects } });
  const [plan] = (JSON.parse(readFileSync(file, "utf8")) as { versions: { by: string }[] }).versions;
  const by = plan?.by;
  writeFileSync(
    file,
    JSON.stringify({
      format: 1,
      versions: [{ ...plan, at: FIRST, results: late }, ...(versions === 2 ? [{ ...plan, at: SECOND, results: 5, reason: "Only 18 joints could be made." }] : [])],
      marks: Object.entries(marks).map(([claim, said]) => ({ claim, plan: said, at: FIRST, by })),
    }),
  );
}
/** One claim answers the first thing it expected, one was found on the way, and one says nothing. */
const MARKS = Object.fromEntries([["C-004", "E-1"], ["C-012", "found"]]);

export async function openPlan(page: Page): Promise<void> {
  await page.getByRole("treeitem", { name: /^Study plan/ }).click();
  await expect(page.getByRole("main", { name: "Study plan" })).toBeVisible();
}
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

interface State {
  seed(app: LibraryApp): Promise<unknown>;
  drive?(page: Page): Promise<void>;
  mock?(mockup: Page): Promise<void>;
}
const draft = (app: LibraryApp) => app.call("plan.save", { plan: PLAN });
const fixed = (more: Parameters<typeof seedPlan>[1] = {}) => (app: LibraryApp) => seedPlan(app, { marks: MARKS, ...more });
const STATES: Record<string, State> = {
  "": { seed: draft },
  empty: { seed: async () => {} },
  fixing: { seed: draft, drive: (page) => press(page, "Register the plan…") },
  fixed: { seed: fixed() },
  late: { seed: fixed({ late: 3 }) },
  changing: { seed: fixed(), drive: (page) => press(page, "Change the plan…") },
  "version-2": { seed: fixed({ versions: 2 }) },
  "version-1": { seed: fixed({ versions: 2 }), drive: (page) => press(page, "See version 1") },
  agent: {
    seed: draft,
    drive: (page) => page.getByRole("complementary", { name: "Dock" }).getByRole("tab", { name: "Agent" }).click(),
    mock: (page) => page.getByRole("complementary", { name: "Dock" }).getByRole("tab", { name: "Agent" }).click(),
  },
};

/** study-plan.html: the plan of the study in every state the application reaches. */
export const STUDY_PLAN_SCREENS: readonly PlaceScreen[] = Object.entries(STATES).map(([name, state]) => ({
  screen: name === "" ? "study-plan" : `study-plan ${name}`,
  page: "study-plan",
  mockup: "study-plan.html",
  mockupHash: name === "" || state.mock !== undefined ? "" : `#${name}`,
  route: "#/ledger",
  async seed(app) {
    await seedLedger(app.fixture.thesisRoot, new Date());
    await state.seed(app);
  },
  async open(page) {
    await keepView(page);
    await openPlan(page);
    await state.drive?.(page);
  },
  ...(state.mock === undefined ? {} : { mock: state.mock }),
}));
