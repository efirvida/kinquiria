import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import type { LibraryApp } from "./library-app.ts";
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

interface State {
  /** The claim the mockup shows in this state; C-019 when it is not said, `null` when there is none. */
  readonly claim?: string | null;
  readonly empty?: boolean;
  seed?(app: LibraryApp): void;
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
  // The menus and the Agent tab have no address in the mockup: the same button is pressed in both.
  "menu-more": pressed((page) => menu(page, "More")),
  "menu-options": pressed((page) => menu(page, "Claim options")),
  "menu-check": { claim: "C-011", drive: (page) => menu(page, "Check"), mock: async (mockup) => { await at(mockup, "#C-011"); await menu(mockup, "Check"); } },
  "no-model": { claim: "C-004", drive: (page) => menu(page, "Check") },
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
  offline: name === "no-model",
  async seed(app) {
    if (state.empty !== true) await seedLedger(app.fixture.thesisRoot);
    state.seed?.(app);
  },
  async open(page) {
    if (state.empty === true) await expect(page.getByRole("heading", { name: "No claims yet" })).toBeVisible();
    else await keepView(page);
    if (state.claim !== null) await selectClaim(page, state.claim ?? "C-019");
    await state.drive?.(page);
  },
  ...(state.mock === undefined ? {} : { mock: state.mock }),
}));
