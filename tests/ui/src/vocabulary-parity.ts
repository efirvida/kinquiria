import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { importBibliography } from "./bibliography-seed.ts";
import {
  seedInferredParity,
  seedKeywordMapParity,
  seedKeywordParity,
  seedQueuePair,
  seedReviewQueueParity,
  seedTaxonomyParity,
  seedThemeProposalsParity,
} from "./keyword-parity.ts";
import type { LibraryApp } from "./library-app.ts";
import { seedLegacyVocabulary } from "./vocabulary-migration-seed.ts";

/**
 * The states of the vocabulary mockups (keywords.html, keyword-review.html, taxonomy.html, taxonomy-theme.html,
 * vocabulary-map.html and vocabulary-migration.html) that the application reaches, each driven as a person reaches it.
 * A state shares the allowances of its page, because it draws the same page behind it, and can have entries of its own.
 */
type Page_ = "keywords" | "keyword review" | "taxonomy" | "theme" | "vocabulary map" | "migration";
type State = {
  /** The mockup's hash. */
  readonly hash: string;
  /** The mockup of the state, when it is not the one of its page. */
  readonly mockup?: string;
  /** A project with nothing in its vocabulary. */
  readonly bare?: boolean;
  drive(page: Page, app: LibraryApp): Promise<void>;
};

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const pick = async (page: Page, menu: Locator, name: string | RegExp) => {
  await menu.click();
  await page.getByRole("menuitem", { name }).click();
};
const scope = async (page: Page, name: RegExp) => {
  await page.locator("#kt-scope-button").click();
  await page.getByRole("menuitemradio", { name }).click();
};
const toolbarMenu = (page: Page, menu: string, name: string | RegExp) =>
  pick(page, page.getByRole("toolbar").getByRole("button", { name: menu, exact: true }), name);
const dockMenu = (page: Page, name: string | RegExp) =>
  pick(page, dock(page).getByRole("button", { name: /^More about this/ }), name);
const dialog = (page: Page) => page.getByRole("dialog");
const toggle = async (page: Page, name: string) => {
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("menuitemcheckbox", { name }).click();
  await page.keyboard.press("Escape");
};
const openFilters = (page: Page) => page.getByRole("button", { name: /^Filters/ }).click();
const themeRow = (page: Page, name: string) =>
  page
    .getByRole("table", { name: "Themes and their references" })
    .getByRole("row", { name: new RegExp(name) });
const queueRow = (page: Page, name: string | RegExp) =>
  page.getByRole("article", { name }).click({ position: { x: 200, y: 12 } });
const nothing = async () => {};

const KEYWORDS: Record<string, State> = {
  library: {
    hash: "#library",
    drive: (page) => scope(page, /^thesis/i),
  },
  filters: { hash: "#filters", drive: openFilters },
  several: {
    hash: "#several",
    async drive(page, app) {
      await KEYWORDS.library?.drive(page, app);
      const rows = page.getByRole("table", { name: "Keywords" }).locator("tbody tr");
      await rows.filter({ hasText: "meshes" }).click();
      await rows.filter({ hasText: "solvers" }).click({ modifiers: ["ControlOrMeta"] });
    },
  },
  "new term": {
    hash: "#new-term",
    async drive(page) {
      await toolbarMenu(page, "New", "New preferred term…");
    },
  },
  "edit term": {
    hash: "#edit-term",
    async drive(page) {
      await dock(page).locator("#edit-term").click();
    },
  },
  "new keyword": {
    hash: "#new-keyword",
    drive: (page) => toolbarMenu(page, "New", "New keyword…"),
  },
  suggest: {
    hash: "#suggest",
    drive: (page) => toolbarMenu(page, "More", "Suggest missing keywords…"),
  },
  import: { hash: "#import", drive: (page) => toolbarMenu(page, "New", "Import a vocabulary…") },
  empty: {
    hash: "#empty",
    bare: true,
    async drive(page, app) {
      // A library with one reference and no keyword: the project's own libraries hold some.
      const { id, root } = (await app.call("library.create", { name: "New work" })) as {
        id: string;
        root: string;
      };
      await app.call("library.register", { root });
      await app.call("library.path.save", { resolution: ["thesis", "lab-shared", id] });
      writeFileSync(
        join(app.fixture.projectDir, "bare.bib"),
        "@article{bare, title={Bonded joints in service}, doi={10.5555/bare}, author={Haverkamp, Ida}, year={2018}}",
      );
      await importBibliography(app, "bare.bib", id);
      await scope(page, /^New work/);
    },
  },
};
const REVIEW: Record<string, State> = {
  unsure: { hash: "#unsure", drive: (page) => queueRow(page, "debonding and delamination") },
  "cannot tell": {
    hash: "#cannot-tell",
    drive: (page) => queueRow(page, "bond line and adhesive layer"),
  },
  blocked: { hash: "#blocked", drive: (page) => queueRow(page, "FEM and finite elements") },
  keyword: { hash: "#keyword", drive: (page) => queueRow(page, "load sequence effects") },
  "note tag": { hash: "#note-tag", drive: (page) => queueRow(page, "block-order") },
  theme: { hash: "#theme", drive: (page) => queueRow(page, "Finite element modelling") },
  import: { hash: "#import", drive: (page) => queueRow(page, "Anelastic fracture and damage") },
  person: { hash: "#person", drive: (page) => queueRow(page, "C. Okonkwo and Chidi Okonkwo") },
  several: {
    hash: "#several",
    async drive(page) {
      await queueRow(page, "debonding and delamination");
      for (const name of ["bond line and adhesive layer", "FEM and finite elements"])
        await page
          .getByRole("article", { name })
          .click({ modifiers: ["ControlOrMeta"], position: { x: 200, y: 12 } });
    },
  },
  filters: { hash: "#filters", drive: openFilters },
  edit: { hash: "#edit", drive: (page) => dockMenu(page, "Edit before accepting…") },
  empty: { hash: "#empty", bare: true, drive: nothing },
};
const TAXONOMY: Record<string, State> = {
  keywords: { hash: "#keywords", drive: (page) => toggle(page, "Show keywords") },
  keyword: {
    hash: "#keyword",
    async drive(page) {
      await toggle(page, "Show keywords");
      await dock(page).locator("summary", { hasText: "Keywords" }).click();
      await dock(page)
        .getByRole("button", { name: /^spectrum loading/ })
        .click();
    },
  },
  "to confirm": { hash: "#to-confirm", drive: (page) => toggle(page, "With references to confirm") },
  new: { hash: "#new", drive: (page) => page.locator("#th-new").click() },
  edit: { hash: "#edit", drive: (page) => dock(page).getByRole("button", { name: "Edit…" }).click() },
  add: { hash: "#add", drive: (page) => dockMenu(page, "Add references…") },
  move: {
    hash: "#move",
    async drive(page) {
      await dock(page).locator("summary", { hasText: "To confirm" }).click();
      await dock(page)
        .getByRole("button", { name: /^Move…/ })
        .first()
        .click();
    },
  },
  delete: { hash: "#delete", drive: (page) => dockMenu(page, "Delete theme…") },
  suggest: { hash: "#suggest", drive: (page) => toolbarMenu(page, "More", "Suggest themes…") },
  history: { hash: "#history", drive: (page) => toolbarMenu(page, "More", "History…") },
  help: { hash: "#help", drive: (page) => toolbarMenu(page, "More", "What is a theme?") },
  empty: { hash: "#empty", bare: true, drive: nothing },
};
const THEME: Record<string, State> = {
  coverage: {
    hash: "#coverage",
    drive: (page) => page.getByRole("tab", { name: "Coverage" }).click(),
  },
};
const MAP: Record<string, State> = {
  theme: {
    hash: "#theme",
    drive: async (page) => {
      await page.getByRole("button", { name: /^Theme: Variable-amplitude loading/ }).focus();
      await page.keyboard.press("Enter");
    },
  },
  connection: {
    hash: "#connection",
    drive: async (page) => {
      await page
        .getByRole("button", { name: /cohesive zone model and FEM|FEM and cohesive zone model/ })
        .first()
        .focus();
      await page.keyboard.press("Enter");
    },
  },
  filters: { hash: "#filters", drive: openFilters },
};
const MIGRATION: Record<string, State> = {
  plan: {
    hash: "#plan",
    mockup: "vocabulary-migration.html",
    async drive(page) {
      await page.getByRole("button", { name: "Review the move…" }).click();
      await expect(dialog(page).getByRole("table")).toBeVisible();
    },
  },
};

const PAGES: readonly (readonly [Page_, string, string, Record<string, State>, string?])[] = [
  ["keywords", "keywords.html", "#/library/keywords", KEYWORDS],
  ["migration", "keywords.html", "#/library/keywords", MIGRATION, "#old-project"],
  ["keyword review", "keyword-review.html", "#/library/review-queue", REVIEW],
  ["taxonomy", "taxonomy.html", "#/library/taxonomy", TAXONOMY],
  [
    "theme",
    "taxonomy-theme.html",
    "#/library/theme/thesis/loading.variable-amplitude",
    THEME,
    "#references",
  ],
  ["vocabulary map", "vocabulary-map.html", "#/library/vocabulary-map", MAP],
];

/** One entry of the parity map for each page at rest, then one for each of its states. */
export const VOCABULARY_SCREENS = PAGES.flatMap(([page, mockup, route, states, hash]) => [
  { screen: page as string, mockup, route, ...(hash === undefined ? {} : { mockupHash: hash }) },
  ...Object.entries(states).map(([name, state]) => ({
    screen: `${page} ${name}`,
    mockup: state.mockup ?? mockup,
    route,
    mockupHash: state.hash,
  })),
]);

/** The page a screen of the map belongs to, and its state when it is not the page at rest. */
export function vocabularyState(screen: string): { page: Page_; state?: State } | undefined {
  for (const [page, , , states] of PAGES) {
    if (screen === page) return { page };
    const state = screen.startsWith(`${page} `) ? states[screen.slice(page.length + 1)] : undefined;
    if (state !== undefined) return { page, state };
  }
  return undefined;
}

/** What the library holds before the page opens. */
export async function seedVocabulary(
  app: LibraryApp,
  { page, state }: { page: Page_; state?: State },
): Promise<void> {
  if (state?.bare === true) return;
  if (page === "keywords") await seedKeywordParity(app);
  if (page === "migration") {
    await seedLegacyVocabulary(app);
    await seedQueuePair(app);
  }
  if (page === "keyword review") {
    await seedReviewQueueParity(app);
    await seedInferredParity(app);
    await seedTaxonomyParity(app);
    for (const title of ["Spectrum loading", "Rainflow or blocks"])
      await app.call("notes.create", { title, tags: ["block-order"] });
    await app.call("notes.tags.offer", { label: "block-order" });
  }
  if (page === "taxonomy" || page === "theme") {
    await seedTaxonomyParity(app);
    await seedQueuePair(app);
    await seedThemeProposalsParity(app);
  }
  if (page === "vocabulary map") {
    await seedKeywordMapParity(app, { select: true, fixture: true });
    await seedReviewQueueParity(app);
  }
}

/** The page as its mockup draws it at rest. */
export async function openVocabularyPage(
  page: Page,
  app: LibraryApp,
  { page: name, state }: { page: Page_; state?: State },
): Promise<void> {
  // A control that is not there fails its own step, not the whole test after minutes.
  page.setDefaultTimeout(15_000);
  if (state?.bare !== true) {
    if (name === "keywords")
      await expect(dock(page).getByRole("heading", { level: 2, name: "FEM" })).toBeVisible();
    else if (name === "migration") {
      await expect(page.getByRole("button", { name: "Review the move…" })).toBeVisible();
      await scope(page, /^This project/);
    }
    else if (name === "keyword review") await expect(page.getByRole("article").first()).toBeVisible();
    else if (name === "taxonomy") {
      await themeRow(page, "Variable-amplitude loading").click();
      await expect(
        dock(page).getByRole("heading", { level: 2, name: "Variable-amplitude loading" }),
      ).toBeVisible();
    } else if (name === "theme")
      await expect(page.getByRole("button", { name: /^Confirm / }).first()).toBeVisible();
    else {
      const node = page.locator(".gc-node").filter({ hasText: "cohesive zone model" });
      await expect(node.first()).toBeVisible({ timeout: 30_000 });
      await node.first().locator("circle").click();
      await expect(
        dock(page).getByRole("heading", { level: 2, name: "cohesive zone model" }),
      ).toBeVisible();
    }
  }
  await state?.drive(page, app);
}
