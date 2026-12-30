import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { recordRetractionCheck } from "../../../packages/library/dist/index.js";
import { fixturePdf } from "../../../packages/workbench-server/dist/fixture.js";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { type EndnoteItem, makeEndnote } from "../../../packages/workbench-server/dist/endnote-fixture.js";
import { type LibraryApp, startLibraryApp } from "./library-app.ts";
import { answerWith } from "./answer.ts";

/**
 * The states of the Library mockups (library.html, library-manager.html, folder-import.html, imports-inbox.html and
 * library-bibliometrics.html) that the application reaches, each driven as a person reaches it. A state shares the
 * allowances of its page, because it draws the same page behind it, and can have entries of its own.
 */
/** The sources know every DOI, know none, or do not answer. */
type Sources = "answer" | "nothing" | "down";
type Page_ = "library" | "library manager" | "folder import" | "imports inbox" | "bibliometrics";
interface State {
  /** The mockup's hash. */
  readonly hash: string;
  /** What a stand-in for the sources does, when it is not the usual one of its page. */
  readonly sources?: Sources;
  drive(page: Page, app: LibraryApp): Promise<void>;
}

const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const row = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name });
/** Three references of the library that can be written, which can be copied to another one. */
async function selectThree(page: Page, app: LibraryApp): Promise<void> {
  const other = (await app.call("library.create", { name: "Bonded joints" })) as { root: string };
  await app.call("library.register", { root: other.root });
  const mine = grid(page).locator('tr[data-ref^="thesis:"]');
  await mine.nth(0).click();
  for (const at of [1, 2]) await mine.nth(at).click({ modifiers: ["ControlOrMeta"] });
  await expect(dock(page).getByRole("heading", { name: "3 references selected" })).toBeVisible();
  await expect(dock(page).getByRole("button", { name: "Copy to another library" })).toBeVisible();
}
/** The reference's own "…". */
async function more(page: Page): Promise<void> {
  await dock(page).getByRole("button", { name: "More for this reference" }).click();
}
async function act(page: Page, name: string | RegExp): Promise<void> {
  await more(page);
  await row(page, name).click();
}
async function pageMenu(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole("toolbar").getByRole("button", { name: "More", exact: true }).click();
  await row(page, name).click();
}
/** The "+" of the side panel. */
async function addMenu(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Add to the library", exact: true }).click();
  await row(page, name).click();
}
/** Opens a Zotero with two references, one of them in a collection. */
export function zoteroOf(app: LibraryApp): void {
  Object.assign(app.zotero, {
    open: true,
    items: [
      { key: "AAAA1111", version: 1, csl: { type: "article-journal", title: "Creep of bonded joints", author: [{ family: "Nkeng", given: "E." }], issued: { "date-parts": [[2018]] }, DOI: "10.5555/zotero.creep" }, tags: ["creep"], collections: ["COLL0001"] },
      { key: "BBBB2222", version: 1, csl: { type: "book", title: "Handbook of adhesion", issued: { "date-parts": [[2005]] } } },
    ],
    collections: [{ key: "COLL0001", name: "Thesis" }],
  } satisfies Partial<LibraryApp["zotero"]>);
}
/** A library of EndNote with two references with their PDFs. */
export const ENDNOTE: readonly EndnoteItem[] = [
  { pdf: { address: "internal-pdf://0123456789/creep.pdf", file: "%PDF-1.4\nnot a whole one\n%%EOF\n" }, fields: { author: "Nkeng, E.", title: "Creep of bonded joints", year: "2018", keywords: "creep", research_notes: "Ask Ana." } },
  { type: 1, pdf: { address: "internal-pdf://9876543210/adhesion.pdf", file: "%PDF-1.4\nnot a whole one\n%%EOF\n" }, fields: { title: "Handbook of adhesion", year: "2005", research_notes: "Chapter 4 is the one." } },
];
/** Opens the import of EndNote in the desktop application, whose dialog answers with this file, and chooses it. */
async function fromEndnote(page: Page, file: string | null): Promise<void> {
  await page.evaluate(() => Object.assign(window, { workbench: {} }));
  await answerWith(page, (method) => (method === "dialog.chooseEndnote" ? file : undefined));
  await addMenu(page, "Import from EndNote…");
  if (file !== null) await page.getByRole("dialog").getByRole("button", { name: "Choose file…" }).click();
}
export const fromZotero = (page: Page): Promise<void> => addMenu(page, "Import from Zotero…");
async function find(page: Page, text: string): Promise<void> {
  await addMenu(page, "Add a reference…");
  const dialog = page.getByRole("dialog", { name: "Add a reference" });
  await dialog.getByRole("textbox").fill(text);
  await dialog.getByRole("button", { name: "Find", exact: true }).click();
}

/** What Crossref finds by the words of a title, whatever it knows of a DOI. */
const TITLED: readonly (readonly [string, string, number, string, string])[] = [
  ["Digital image correlation of crack tip fields in single-lap joints", "Lindqvist", 2022, "Experimental Mechanics", "10.5555/em.2022.118"],
  ["Cohesive-zone calibration for mixed-mode fatigue delamination in bonded joints", "Whitfield", 2021, "Int. J. Fatigue", "10.5555/ijfatigue.2021.106123"],
  ["Cohesive-zone calibration for mixed-mode fatigue delamination in bonded composite joints", "Whitfield", 2020, "Conference proceedings", "10.5555/prostr.2020.11.044"],
  ["Bonded joint testing: a report", "Ferreira", 2009, "Laboratory report", "10.5555/rep.2009.041"],
];
export function byTitle(query: string) {
  const items = TITLED.filter(([title]) => query.startsWith(title.slice(0, 20))).map(([title, family, year, venue, DOI]) => ({
    title: [title], author: [{ family }, { family: "Other" }], issued: { "date-parts": [[year]] }, "container-title": [venue], DOI, type: "journal-article",
  }));
  return { status: 200, headers: {}, body: JSON.stringify({ message: { items } }) };
}
/** References of thesis with no DOI, which a title finds. */
export async function lacksDoi(app: LibraryApp): Promise<void> {
  await writeFile(join(app.fixture.projectDir, "nodoi.bib"), "@article{lindqvist, title={Digital image correlation of crack tip fields in single-lap joints}, author={Lindqvist, A. and Other, B.}, journal={Experimental Mechanics}, year={2022}}\n@article{ferreira, title={Bonded joint testing: a report}, author={Ferreira, L.}, year={2009}}");
  const { documentIds } = (await app.call("library.importFile", { path: "nodoi.bib", libraryId: "thesis" })) as { documentIds: string[] };
  for (const id of documentIds) await app.call("imports.promote", { id, libraryId: "thesis" });
}

/** What waits for the person is told in a message that goes by itself in a moment, so it may be gone, or never come on its own page. */
export async function dismissToast(page: Page): Promise<void> {
  const dismiss = page.getByRole("button", { name: "Dismiss toast" });
  await dismiss.first().waitFor({ timeout: 4000 }).catch(() => undefined);
  while ((await dismiss.count()) > 0) await dismiss.first().click({ timeout: 2000 }).catch(() => undefined);
}

/** What Crossref would say of a retracted work, invented: it reports it and OpenAlex does not. */
const recordReport = (app: LibraryApp, sourceId: string) =>
  recordRetractionCheck(app.fixture.thesisRoot, {
    answers: [
      { sourceId, provider: "crossref", reported: true, on: "2026-12-12", notice: "10.5555/notice.1" },
      { sourceId, provider: "openalex", reported: false },
    ],
    actor: { id: "app:test" },
    ts: "2026-12-20T09:00:00.000Z",
  });
export async function reportRetraction(app: LibraryApp, sourceId = "S-0003"): Promise<void> {
  await seedLedger(app.fixture.thesisRoot, new Date());
  await recordReport(app, sourceId);
}
/** The person marked a work as retracted, after a source reported it. */
export async function acceptRetraction(app: LibraryApp, sourceId: string): Promise<void> {
  await recordReport(app, sourceId);
  await app.call("library.retractions.decide", { qualifiedRef: `thesis:${sourceId}`, decision: "accepted" });
}
async function reviewRetraction(page: Page, app: LibraryApp): Promise<void> {
  await reportRetraction(app);
  // An edit makes the page read the library again.
  await noteOn(app, "thesis:S-0003", "Overload cases only");
  await app.call("library.source.edit", { qualifiedRef: "thesis:S-0003", fields: { container: "Int. J. Fatigue" } });
  const reported = grid(page).getByRole("row", { name: /Retraction reported/ });
  await reported.click();
  await dock(page).getByRole("button", { name: "See what rests on it" }).click();
  await expect(dock(page).getByRole("article", { name: "Retraction suggestion" }).getByRole("listitem").first()).toBeVisible();
  await dismissToast(page);
}

/** A reference is in its library a second time, as an earlier conference paper a claim rests on. */
export async function secondRecord(app: LibraryApp, start = "Reduced order models"): Promise<{ qualifiedRef: string; otherRef: string }> {
  type Rows = { rows: { qualifiedRef: string; libraryId: string; title: string }[] };
  const { rows } = (await app.call("library.sources", {})) as Rows;
  const mine = rows.find(({ title }) => title.startsWith(start));
  if (mine === undefined) throw new Error("the fixture has no reference");
  const { metadata } = (await app.call("library.source", { qualifiedRef: mine.qualifiedRef })) as { metadata: { authors: string[]; venue?: string } };
  await writeFile(join(app.fixture.projectDir, "second.bib"), `@inproceedings{second, title={${mine.title.replace(" for ", " of ")}}, author={${metadata.authors.join(" and ")}}, booktitle={${metadata.venue}}, year={2018}}`);
  const { documentIds } = (await app.call("library.importFile", { path: "second.bib", libraryId: mine.libraryId })) as { documentIds: string[] };
  const { sourceId } = (await app.call("imports.promote", { id: documentIds[0], libraryId: mine.libraryId })) as { sourceId: string };
  await seedLedger(app.fixture.thesisRoot, new Date(), [
    { id: "C-0011", text: "The reduced model keeps the flow", scope: "Flows", revisions: 1, links: ["supports"], from: [sourceId as never], checks: [] },
  ]);
  return { qualifiedRef: mine.qualifiedRef, otherRef: `${mine.libraryId}:${sourceId}` };
}

export const SEEDED = "10.5555/okonkwo.2019";
/** The works that cite the reference of library.html, invented: 40 of 68 have a sentence. */
const CITING: readonly (readonly [string, number, readonly string[], readonly string[]])[] = [
  ["Residual stiffness of thick bond lines under blade spectra", 2024, ["result", "methodology"], ["Our residual stiffness is 5 % above the one reported in [14] at half of the life.", "The damage variable follows the block formulation of [14]."]],
  ["Life prediction of scarf joints with variable-amplitude loading", 2023, ["result"], ["Compared with Okonkwo et al., the scatter of the predicted lives falls from 2.1 to 1.7."]],
  ["A block-wise damage law for bonded steel joints", 2022, ["methodology"], ["We fit the compliance to the load blocks as proposed in [9]."]],
  ["Spectrum shapes for coupon tests of adhesives", 2024, ["methodology"], ["The three spectrum shapes are those of [22]."]],
  ["Fatigue of structural adhesives in wind energy: a review", 2023, ["background"], ["Stiffness-based models avoid counting cycles [31, 32]."]],
];
const citation = (title: string, year: number, intents: readonly string[], contexts: readonly string[], i: number) => ({ contexts, intents, citingPaper: { title, year, externalIds: { DOI: `10.5555/citing.${i + 1}` } } });
/** What Semantic Scholar says of the citations of a DOI. The DOI itself chooses the answer: `10.5555/busy.1` is always busy. */
export function citationsOf(url: string) {
  const answer = (data: readonly unknown[], more: object = {}) => ({ status: 200, headers: {}, body: JSON.stringify({ data, ...more }) });
  const silent = (count: number) => Array.from({ length: count }, (_, i) => citation(`Silent ${i}`, 2025, [], [], 100 + i));
  const kind = /DOI:10\.5555%2F([a-z]+)/.exec(url)?.[1];
  if (kind === "busy") return { status: 429, headers: {}, body: "" };
  if (kind === "broken") return { status: 500, headers: {}, body: "" };
  if (kind === "unknown") return { status: 404, headers: {}, body: "" };
  if (kind === "none") return answer(silent(12));
  if (kind === "nobody") return answer([]);
  const more = Array.from({ length: 35 }, (_, i) => citation(`Bonded joints, part ${i + 1}`, 2021, i < 14 ? ["background"] : [], ["As discussed in [7]."], 5 + i));
  const whole = [...CITING.map((work, i) => citation(...work, i)), ...more, ...silent(28)];
  return answer(whole, kind === "cut" ? { next: Number(new URL(url).searchParams.get("offset")) + 1000 } : {});
}
/** Opens "How it is cited" of the reference that is open, which has this DOI. */
async function openCiting(page: Page, app?: LibraryApp, doi?: string): Promise<void> {
  if (app !== undefined && doi !== undefined) {
    const { rows } = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; title: string }[] };
    const qualifiedRef = rows.find(({ title }) => title.startsWith("Reduced order models"))?.qualifiedRef;
    await app.call("library.source.edit", { qualifiedRef, fields: { doi } });
    // What a closed section holds is not drawn: it is opened to see that the DOI is there, and closed as the mockup has it.
    const details = dock(page).locator("#ref-details");
    await details.locator("> summary").click();
    await expect(details).toContainText(doi);
    await details.locator("> summary").click();
  }
  await dock(page).getByText("How it is cited", { exact: true }).click();
}
const askCiting = (page: Page) => dock(page).getByRole("button", { name: "Read how it is cited" }).click();
/** A citing state that a DOI brings: asked for, and waited for until it is said. */
const citing = (hash: string, doi: string, said: RegExp): State => ({
  hash,
  async drive(page, app) {
    await openCiting(page, app, doi);
    await askCiting(page);
    // A busy source is asked again for some seconds before it is given up.
    await expect(dock(page).getByText(said).first()).toBeVisible({ timeout: 30_000 });
  },
});
/** The server has no network: what it says of the citations carries that reason. */
async function withoutNetwork(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "library.source.citing") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, result: { ...body.result, blocked: "no-grant" } } });
  });
  // Another reference and back: the citations are asked for again.
  await grid(page).getByRole("row", { name: /^Immersed boundary methods/ }).click();
  await expect(dock(page).getByRole("heading", { name: /^Immersed boundary methods/ })).toBeVisible();
  await grid(page).getByRole("row", { name: /^Reduced order models/ }).click();
  await expect(dock(page).getByRole("link", { name: "Open PDF" })).toBeVisible();
}

/** The page of a library with no reference in it; `waiting`: how many documents wait to be reviewed. */
async function emptyLibrary(page: Page, waiting: number): Promise<void> {
  const document = { state: "waiting", format: "bibtex", source: "a.bib", libraryId: "thesis", importedAt: "2026-12-01T00:00:00Z", outcome: "identified", fields: { title: "A title", authors: ["Doe, J."], year: "2020" }, typed: [], problems: [] };
  await answerWith(page, (method) =>
    method === "library.sources" ? { rows: [], total: 0 } : method === "imports.list" ? { documents: Array.from({ length: waiting }, (_, n) => ({ ...document, id: `D-${n}` })) } : undefined);
  await page.reload();
  await expect(page.getByRole("heading", { name: "This library is empty" })).toBeVisible();
}

const LIBRARY: Record<string, State> = {
  empty: { hash: "#empty", drive: (page) => emptyLibrary(page, 0) },
  "empty waiting": {
    hash: "#empty-waiting",
    async drive(page) {
      await emptyLibrary(page, 282);
      await expect(page.getByRole("link", { name: "Review documents" })).toBeVisible();
    },
  },
  citing: {
    hash: "#citing",
    async drive(page) {
      await openCiting(page);
      await expect(dock(page).getByRole("button", { name: "Read how it is cited" })).toBeVisible();
    },
  },
  "citing reading": {
    hash: "#citing-reading",
    async drive(page) {
      await page.route("**/rpc", (route) => (route.request().postDataJSON().method === "library.source.citing.read" ? undefined : route.fallback()));
      await openCiting(page);
      await askCiting(page);
      await expect(dock(page).getByRole("button", { name: "Reading…" })).toBeDisabled();
    },
  },
  "citing read": citing("#citing-read", SEEDED, /^40 of 68 citations have their sentence/),
  "citing cut": citing("#citing-cut", "10.5555/cut.1", /There are more: only the first/),
  "citing none": citing("#citing-none", "10.5555/none.1", /^None of its 12 citations/),
  "citing nobody": citing("#citing-nobody", "10.5555/nobody.1", /^No work that cites it/),
  "citing failed": citing("#citing-failed", "10.5555/busy.1", /too many requests/),
  "citing no answer": citing("#citing-no-answer", "10.5555/broken.1", /Try again later/),
  "citing unknown": citing("#citing-unknown", "10.5555/unknown.1", /does not know this DOI/),
  "citing stale": {
    hash: "#citing-stale",
    async drive(page, app) {
      await page.route("**/rpc", async (route) => {
        if (route.request().postDataJSON().method !== "library.source.citing.read") return route.fallback();
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({ response, json: { ...body, result: { ...body.result, failed: { at: "2026-12-26T10:00:00.000Z", reason: "busy" } } } });
      });
      await citing("", SEEDED, /could not be read again/).drive(page, app);
    },
  },
  "citing no doi": {
    hash: "#citing-no-doi",
    sources: "nothing",
    async drive(page, app) {
      await lacksDoi(app);
      await grid(page).getByRole("row", { name: /^Digital image/ }).click();
      await expect(dock(page).getByRole("heading", { name: /^Digital image/ })).toBeVisible();
      await openCiting(page);
      await expect(dock(page).getByText("This reference has no DOI.")).toBeVisible();
    },
  },
  "citing offline": {
    hash: "#citing-offline",
    async drive(page) {
      await withoutNetwork(page);
      await openCiting(page);
      await expect(dock(page).getByText("There is no network access here.")).toBeVisible();
    },
  },
  "citing offline read": {
    hash: "#citing-offline-read",
    async drive(page, app) {
      await citing("", SEEDED, /^40 of 68 citations have their sentence/).drive(page, app);
      await withoutNetwork(page);
      await openCiting(page);
      await expect(dock(page).getByRole("button", { name: "Read again" })).toBeDisabled();
    },
  },
  filters: {
    hash: "#filters",
    async drive(page) {
      await page.getByRole("button", { name: /^Filters/ }).click();
    },
  },
  "ref menu": { hash: "#ref-menu", drive: more },
  many: { hash: "#many", drive: selectThree },
  "many menu": {
    hash: "#many-menu",
    async drive(page, app) {
      await selectThree(page, app);
      await grid(page).locator('tr[data-ref^="thesis:"]').nth(1).click({ button: "right" });
    },
  },
  "many delete": {
    hash: "#many-delete",
    async drive(page, app) {
      await selectThree(page, app);
      await dock(page).getByRole("button", { name: "Delete…" }).click();
    },
  },
  menu: {
    hash: "#library-menu",
    drive: (page) => page.getByRole("tree", { name: "Libraries" }).getByRole("treeitem").nth(1).click({ button: "right" }),
  },
  export: { hash: "#export", drive: (page) => page.getByRole("toolbar").getByRole("button", { name: "More", exact: true }).click() },
  "reading list": {
    hash: "#reading-list",
    async drive(page, app) {
      const { rows } = (await app.call("library.sources", { libraryId: "thesis", limit: 3 })) as { rows: { qualifiedRef: string }[] };
      for (const { qualifiedRef } of rows) await app.call("reading.set", { qualifiedRef, state: "to_read" });
      await page.getByRole("link", { name: /^To read/ }).click();
    },
  },
  "to read": {
    hash: "#to-read",
    async drive(page) {
      await dock(page).getByRole("button", { name: "To read" }).click();
      await expect(dock(page).getByRole("button", { name: "To read" })).toHaveAttribute("aria-pressed", "true");
    },
  },
  read: {
    hash: "#read",
    async drive(page) {
      await dock(page).getByRole("group", { name: "Reading" }).getByRole("button", { name: "Read", exact: true }).click();
      await dock(page).getByLabel("What I take from it").fill("Residual stiffness is within 8 % only up to 70 % of the life: enough for our blades, not for the last inspections.");
    },
  },
  complete: {
    hash: "#complete",
    sources: "nothing",
    async drive(page, app) {
      const { rows } = (await app.call("library.sources", {})) as { rows: { libraryId: string; title: string }[] };
      await app.call("library.citationCounts.start", { libraryId: rows.find(({ title }) => title.startsWith("Reduced order models"))?.libraryId });
      await expect.poll(async () => JSON.stringify(await app.call("library.citationCounts.preview", {}))).toContain('"last"');
      await pageMenu(page, /^Complete your libraries…$/);
      await expect(page.getByRole("dialog").getByRole("checkbox", { name: /^Citation counts Read on/ })).toBeVisible();
    },
  },
  "complete done": {
    hash: "#complete-done",
    sources: "nothing",
    async drive(page, app) {
      await lacksDoi(app);
      await pageMenu(page, /^Complete your libraries…$/);
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Start" }).click();
      await expect(dialog.getByText("Finished.")).toBeVisible({ timeout: 60_000 });
    },
  },
  add: {
    hash: "#add-reference",
    async drive(page) {
      await addMenu(page, "Add a reference…");
      await page.getByRole("dialog").getByRole("textbox").fill("10.5555/found.1");
    },
  },
  "add found": {
    hash: "#add-found",
    async drive(page) {
      await find(page, "10.5555/found.1");
      await expect(page.getByRole("dialog").getByRole("combobox", { name: "Add to" })).toBeVisible();
    },
  },
  "add nothing": {
    hash: "#add-nothing",
    sources: "nothing",
    async drive(page) {
      await find(page, "10.5555/nothing.1");
      await expect(page.getByRole("dialog").getByRole("status")).toBeVisible();
    },
  },
  zotero: {
    hash: "#zotero",
    async drive(page, app) {
      zoteroOf(app);
      await fromZotero(page);
      await expect(page.getByRole("dialog").getByRole("combobox", { name: "What to read" })).toBeVisible();
    },
  },
  "zotero again": {
    hash: "#zotero-again",
    async drive(page, app) {
      zoteroOf(app);
      await app.call("library.zotero.read", { libraryId: "thesis", place: "users/0", what: "all", pdfs: false, notes: true, collections: true });
      app.zotero.items = app.zotero.items.map((item) => ({ ...item, version: 2 }));
      await fromZotero(page);
      await expect(page.getByRole("dialog").getByRole("radio", { name: /New or changed/ })).toBeVisible();
    },
  },
  "zotero reading": {
    hash: "#zotero-reading",
    async drive(page, app) {
      zoteroOf(app);
      await answerWith(page, (method) => (method === "library.zotero.read" ? new Promise(() => undefined) : undefined));
      await fromZotero(page);
      await page.getByRole("dialog").getByRole("button", { name: "Read 2 references" }).click();
      await expect(page.getByRole("dialog").getByRole("progressbar")).toBeVisible();
    },
  },
  "zotero closed": {
    hash: "#zotero-closed",
    async drive(page) {
      await fromZotero(page);
      await expect(page.getByRole("dialog").getByText("Zotero does not answer.")).toBeVisible();
    },
  },
  "zotero forbidden": {
    hash: "#zotero-forbidden",
    async drive(page, app) {
      zoteroOf(app);
      app.zotero.allowed = false;
      await fromZotero(page);
      await expect(page.getByRole("dialog").getByText("Zotero does not let other programs read it.")).toBeVisible();
    },
  },
  endnote: { hash: "#endnote", drive: (page) => fromEndnote(page, null) },
  "endnote ready": {
    hash: "#endnote-ready",
    async drive(page, app) {
      await fromEndnote(page, await makeEndnote(app.fixture.projectDir, "Thesis", ENDNOTE));
      await expect(page.getByRole("dialog").getByRole("button", { name: "Read 2 references" })).toBeVisible();
    },
  },
  "endnote away": {
    hash: "#endnote-away",
    async drive(page, app) {
      const library = await makeEndnote(app.fixture.projectDir, "Thesis", ENDNOTE);
      await rename(library.replace(".enl", ".Data/PDF"), library.replace(".enl", ".Data/moved"));
      await fromEndnote(page, library);
      await expect(page.getByRole("dialog").getByRole("checkbox", { name: /^Copy the PDFs/ })).toBeDisabled();
    },
  },
  "endnote old": {
    hash: "#endnote-old",
    async drive(page, app) {
      const old = join(app.fixture.projectDir, "Older.enl");
      await writeFile(old, "not a database of today");
      await fromEndnote(page, old);
      await expect(page.getByRole("dialog").getByRole("status")).toContainText("made by an older EndNote");
    },
  },
  retraction: { hash: "#retraction", drive: reviewRetraction },
  concern: {
    hash: "#concern",
    async drive(page, app) {
      await recordRetractionCheck(app.fixture.thesisRoot, {
        answers: [
          { sourceId: "S-0003", provider: "crossref", reported: false, notices: [{ kind: "correction", on: "2025-03-04", doi: "10.5555/notice.1" }, { kind: "concern", on: "2026-12-12", doi: "10.5555/notice.2" }] },
        ],
        actor: { id: "app:test" },
        ts: "2026-12-20T09:00:00.000Z",
      });
      await noteOn(app, "thesis:S-0003", "Overload cases only");
      await app.call("library.source.edit", { qualifiedRef: "thesis:S-0003", fields: { container: "Int. J. Fatigue" } });
      await grid(page).getByRole("row", { name: /Expression of concern/ }).click();
      await expect(dock(page).getByRole("link", { name: "Read the notice" })).toBeVisible();
    },
  },
  doi: {
    hash: "#doi",
    async drive(page, app) {
      await lacksDoi(app);
      await app.call("library.dois.start", { libraryId: "thesis" });
      await grid(page).getByRole("row", { name: /^Digital image/ }).click();
      await dock(page).getByRole("button", { name: "See if it is this work" }).click();
      await expect(dock(page).getByRole("article", { name: "Title match" })).toBeVisible();
    },
  },
  retracted: {
    hash: "#retracted",
    async drive(page, app) {
      await reviewRetraction(page, app);
      await dock(page).getByRole("button", { name: "Accept", exact: true }).click();
      await expect(dock(page).getByText(/Accepted by you on .* checks again/)).toBeVisible();
      await dismissToast(page);
    },
  },
  history: { hash: "#history", drive: (page) => act(page, "History…") },
  "two pdfs": {
    hash: "#two-pdfs",
    async drive(page, app) {
      // The mockup's reference has an OpenAlex id too.
      await page.route("**/rpc", async (route) => {
        if (!["project.prepare", "library.source"].includes(route.request().postDataJSON().method)) return route.fallback();
        const response = await route.fetch();
        const id = JSON.stringify({ scheme: "openalex", value: "W2951234567", origin: "openalex" });
        await route.fulfill({ response, body: (await response.text()).replaceAll('"identifiers":[{', `"identifiers":[${id},{`) });
      });
      const { rows } = (await app.call("library.sources", {})) as { rows: { libraryId: string; sourceId: string; title: string }[] };
      const mine = rows.find(({ title }) => title.startsWith("Reduced order models"));
      await writeFile(join(app.fixture.projectDir, "other.pdf"), fixturePdf("The joints were tested until they failed. ".repeat(4)));
      await app.call("library.attachFile", { libraryId: mine?.libraryId, sourceId: mine?.sourceId, path: join(app.fixture.projectDir, "other.pdf") });
      await dock(page).locator("#ref-details > summary").click();
      await expect(dock(page).getByRole("link", { name: "PDF 2" })).toBeVisible();
    },
  },
  merge: {
    hash: "#merge",
    async drive(page, app) {
      await secondRecord(app);
      await act(page, "Merge with another…");
      await expect(page.getByRole("dialog").getByText(/^They differ in/)).toBeVisible();
    },
  },
  split: {
    hash: "#split",
    async drive(page, app) {
      // One with no file and a short abstract, as the mockup's.
      const { qualifiedRef, otherRef } = await secondRecord(app, "Immersed boundary methods");
      await app.call("library.source.edit", { qualifiedRef, fields: { abstract: "Eleven boundary methods are compared by how they treat a moving wall.", doi: "10.5555/immersed.1", keywords: ["environmental ageing", "test standard"] } });
      const [libraryId, sourceId] = qualifiedRef.split(":");
      await app.call("library.enrich", { libraryId, sourceId });
      await app.call("library.merge", { qualifiedRef, otherRef, keep: [] });
      await grid(page).getByRole("row", { name: /^Immersed boundary methods/ }).click();
      await act(page, "Split into 2 records…");
      await expect(page.getByRole("dialog").getByRole("listitem")).toHaveCount(2);
    },
  },
  edit: { hash: "#edit", drive: (page) => act(page, "Edit metadata…") },
  excluded: { hash: "#excluded", drive: (page) => act(page, "Exclude from library") },
  delete: { hash: "#delete", drive: (page) => act(page, "Delete…") },
};
const libraryMenu = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "More for this library" }).click();
  await row(page, name).click();
};
const MANAGER: Record<string, State> = {
  add: {
    hash: "#add-folder",
    async drive(page, app) {
      await page.getByRole("button", { name: "Add library", exact: true }).click();
      await row(page, "Add an existing folder…").click();
      await page.getByRole("dialog").getByRole("textbox").fill(join(app.fixture.projectDir, "libs/thesis"));
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog").getByRole("status")).toBeVisible();
    },
  },
  new: {
    hash: "#new-library",
    async drive(page) {
      await page.getByRole("button", { name: "Add library", exact: true }).click();
      await row(page, "New library…").click();
      await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Review 2026");
    },
  },
  rename: { hash: "#rename", drive: (page) => libraryMenu(page, "Rename…") },
  sharing: { hash: "#sharing", drive: (page) => libraryMenu(page, "Share…") },
  export: {
    hash: "#export",
    async drive(page) {
      await page.route("**/rpc", async (route) => {
        if (route.request().postDataJSON().method !== "library.file.read") return route.fallback();
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({ response, json: { ...body, result: { ...body.result, deleted: 3, open: { count: 38, bytes: 41e6 }, all: { count: 112, bytes: 310e6 } } } });
      });
      await libraryMenu(page, "Export library…");
      await expect(page.getByRole("dialog").getByRole("radio")).toHaveCount(3);
    },
  },
  exported: {
    hash: "#exported",
    async drive(page, app) {
      await libraryMenu(page, "Export library…");
      await page.getByRole("dialog").getByRole("textbox", { name: "Folder" }).fill(app.fixture.projectDir);
      await page.getByRole("dialog").getByRole("button", { name: "Export" }).click();
      await expect(page.getByRole("button", { name: "Show in file manager" })).toBeVisible();
    },
  },
  "open file": {
    hash: "#open-file-again",
    async drive(page, app) {
      const { path } = (await app.call("library.file.make", { libraryId: "thesis", folder: app.fixture.projectDir, articles: "all" })) as { path: string };
      await openFile(page, path);
      await expect(page.getByRole("dialog").getByRole("status")).toBeVisible();
    },
  },
  "open bad file": {
    hash: "#open-file-bad",
    async drive(page, app) {
      const path = join(app.fixture.projectDir, "composites.kqlibrary");
      await writeFile(path, "not a library");
      await openFile(page, path);
      await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
    },
  },
};
async function openFile(page: Page, path: string): Promise<void> {
  await page.getByRole("button", { name: "Add library", exact: true }).click();
  await row(page, "Open an exported library…").click();
  await page.getByRole("dialog").getByRole("textbox", { name: "File" }).fill(path);
  await page.keyboard.press("Enter");
}
/** The sources have told the citation counts of two works and where their authors work, as the mockup draws them. */
async function countedAndPlaced(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    const { result } = body;
    const { works } = (await (await page.request.post(route.request().url(), {
      headers: route.request().headers(),
      data: { ...route.request().postDataJSON(), method: "project.bibliometrics.works", params: { offset: 0, limit: 2 } },
    })).json().then(({ result: list }) => ({ works: list.rows as { sourceId: string; qualifiedRef: string; title: string }[] })));
    const day = "2026-10-24T00:00:00.000Z";
    result.citations = {
      ...result.citations,
      provider: "openalex",
      counted: 2,
      missing: result.selectedWorks - 2,
      dateRange: { from: day, to: day },
      rows: works.map(({ sourceId, qualifiedRef, title }, i) => ({ sourceId, qualifiedRef, title, count: 40 - i * 10, asOf: day, descriptorId: "D-1" })),
    };
    result.byInstitution = { ...result.byInstitution, rows: [{ key: "TU Delft", count: 2 }], counted: 2, missing: result.authorships - 2 };
    result.byCountry = { ...result.byCountry, rows: [{ key: "NL", count: 2 }], counted: 2, missing: result.authorships - 2 };
    await route.fulfill({ response, json: body });
  });
}
/** The answers of a library whose works are only titles: nothing else is known of them, or only their kinds. */
export async function onlyTitles(page: Page, { kinds }: { kinds: boolean }): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const { method } = route.request().postDataJSON();
    if (method !== "project.bibliometrics" && method !== "project.network") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    const { result } = body;
    if (method === "project.network") {
      const { denominator } = result.network.coverage;
      result.network = { ...result.network, items: [], links: [], coverage: { ...result.network.coverage, counted: 0, missing: denominator } };
      result.visualization = { ...result.visualization, items: [], links: [] };
    } else {
      const works = result.selectedWorks;
      for (const key of ["byYear", ...(kinds ? [] : ["byKind"]), "byVenue", "byKeyword", "byAuthor", "byInstitution", "byCountry"]) result[key] = { ...result[key], rows: [], counted: 0, missing: works };
      result.citations = { ...result.citations, rows: [], counted: 0, missing: works, dateRange: null, distribution: result.citations.distribution.map((bin: object) => ({ ...bin, count: 0 })) };
      Object.assign(result, { period: null, authorships: 0, representedAuthors: 0, distinctVenues: 0 });
    }
    await route.fulfill({ response, json: body });
  });
}
/** From now on no work is counted, whatever is asked. */
async function noWorks(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    body.result.selectedWorks = 0;
    await route.fulfill({ response, json: body });
  });
}
const BIBLIOMETRICS: Record<string, State> = {
  nothing: {
    hash: "#nothing",
    async drive(page) {
      await noWorks(page);
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await page.getByRole("combobox", { name: "Kind", exact: true }).selectOption({ index: 1 });
      await expect(page.getByRole("heading", { name: "No work matches these filters" })).toBeVisible();
      await page.getByRole("button", { name: /^Filters/ }).click();
    },
  },
  empty: {
    hash: "#empty",
    async drive(page) {
      await noWorks(page);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Nothing to count yet" })).toBeVisible();
    },
  },
  unknown: {
    hash: "#unknown",
    async drive(page) {
      await onlyTitles(page, { kinds: true });
      // The counts already read are kept until something of the project changes: the page is read again.
      await page.reload();
      await expect(page.locator("#production-chart .dashboard-empty")).toBeVisible();
    },
  },
  network: {
    hash: "#network",
    async drive(page) {
      await page.getByRole("button", { name: "Networks", exact: true }).click();
      await expect(page.locator("#network-note")).toContainText("works;");
    },
  },
  "network options": {
    hash: "#net-options",
    async drive(page) {
      await BIBLIOMETRICS.network?.drive(page, undefined as never);
      await page.getByRole("button", { name: "Options", exact: true }).click();
    },
  },
  "network terms": {
    hash: "#terms",
    async drive(page, app) {
      // Words of several titles, so there is a network to draw.
      const words = ["Fatigue crack growth", "Bonded joint strength", "Fatigue life prediction", "Crack growth resistance"];
      const entries = words.flatMap((title, i) => [0, 1, 2].map((j) => `@article{t${i}${j}, title={${title} and ${words[(i + j + 1) % 4]}}, author={Writer, A${i}${j}}, year={${2015 + i + j}}, doi={10.5555/terms.${i}${j}}}`));
      await writeFile(join(app.fixture.projectDir, "terms.bib"), entries.join("\n"));
      const { documentIds } = (await app.call("library.importFile", { path: "terms.bib", libraryId: "thesis" })) as { documentIds: string[] };
      for (const id of documentIds) await app.call("imports.promote", { id, libraryId: "thesis" });
      await page.reload();
      await BIBLIOMETRICS["network options"]?.drive(page, app);
      await page.getByRole("combobox", { name: "Network", exact: true }).selectOption("term-cooccurrence");
      await expect(page.locator("#network-note")).toContainText("From 28 of 28 works");
    },
  },
  missing: {
    hash: "#missing",
    drive: (page) => page.getByRole("button", { name: "What is missing", exact: true }).click(),
  },
  filters: {
    hash: "#filters",
    drive: (page) => page.getByRole("button", { name: "Filters", exact: true }).click(),
  },
  author: {
    hash: "#author",
    async drive(page) {
      // The mockup's author has more works than the dock lists.
      await page.route("**/rpc", async (route) => {
        if (route.request().postDataJSON().method !== "project.bibliometrics.works") return route.fallback();
        const response = await route.fetch();
        const body = await response.json();
        body.result.total = 31;
        await route.fulfill({ response, json: body });
      });
      await page.getByRole("listbox", { name: "Authors" }).getByRole("option").first().click();
      await expect(dock(page).getByRole("region", { name: "Selection" })).toContainText("of this selection");
    },
  },
  expanded: {
    hash: "#expanded",
    async drive(page) {
      await page.getByRole("button", { name: "More for Publications per year" }).click();
      await row(page, "Expand").click();
    },
  },
};
/** A folder that takes a while to read; the page shows its first rows. */
async function readBigFolder(page: Page, app: LibraryApp): Promise<void> {
  await app.bigFolder("big", 900);
  await page.getByRole("textbox", { name: "Folder", exact: true }).fill("big");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Start import", exact: true }).click();
  await expect(page.getByRole("grid", { name: "One row per file" })).toBeVisible({ timeout: 60_000 });
}
const IMPORT: Record<string, State> = {
  running: { hash: "#running", drive: readBigFolder },
  stopped: {
    hash: "#cancelled",
    async drive(page, app) {
      await readBigFolder(page, app);
      await page.getByRole("button", { name: "Stop", exact: true }).click();
      await expect(page.getByRole("button", { name: "Go on", exact: true })).toBeVisible();
    },
  },
  result: {
    hash: "#review",
    sources: "nothing",
    async drive(page, app) {
      await writeFile(join(app.fixture.projectDir, "papers", "whitfield-cohesive.pdf"), fixturePdf("The joints were tested until they failed in fatigue. ".repeat(4), "Cohesive-zone calibration for mixed-mode fatigue delamination in bonded joints"));
      await runFolderImport(page);
      await page.getByRole("grid", { name: "One row per file" }).getByRole("row", { name: /To confirm/ }).first().click();
      await expect(dock(page).getByRole("list", { name: "Works that could be this file" })).toBeVisible();
    },
  },
};
/** Another library already has the work of hassan2023, as the mockup draws it; a library asked for it held it back. */
const held = (fields: string, takesPdf = false): State["drive"] => async (page, app) => {
  await writeFile(join(app.fixture.projectDir, "held.bib"), `@article{held, title={A review of cohesive-zone models for fatigue of bonded joints}, author={Hassan, R. and Lee, S.}, ${fields}}`);
  const { documentIds } = (await app.call("library.importFile", { path: "held.bib", libraryId: "thesis" })) as { documentIds: string[] };
  await app.call("imports.promote", { id: documentIds[0], libraryId: "thesis" });
  if (!fields.includes("doi")) {
    const { documents } = (await app.call("imports.list", {})) as { documents: { id: string; source: string }[] };
    const id = documents.find(({ source }) => source.includes("hassan2023"))?.id;
    await app.call("imports.update", { id, fields: { doi: "" } });
    await app.call("imports.promote", { id, libraryId: "thesis" }).catch(() => undefined);
  }
  if (!takesPdf) {
    // The library that has it is shared in the mockup, and cannot take the PDF: ours can, so the answer says that it does not.
    const { documents } = (await app.call("imports.list", {})) as { documents: { heldBy?: { lacksPdf?: true } }[] };
    for (const { heldBy } of documents) delete heldBy?.lacksPdf;
    await answerWith(page, (method) => (method === "imports.list" ? { documents } : undefined));
    await page.reload();
  }
  await page.getByRole("button", { name: /^To confirm/ }).click();
};
/** Three documents selected with Ctrl: two that can be added and one whose details are missing. */
const threeDocuments = (then?: (page: Page) => Promise<void>) => async (page: Page) => {
  const row = (title: string) => page.locator("#inbox-table tbody tr").filter({ hasText: title });
  await row("Cohesive-zone calibration under spectrum").click();
  await row("Bond-line thickness and static strength").click({ modifiers: ["Control"] });
  await row("Fatigue behaviour of adhesively bonded scarf repairs").click({ modifiers: ["Control"] });
  await then?.(page);
};
const INBOX: Record<string, State> = {
  many: { hash: "#many", drive: threeDocuments() },
  "many menu": { hash: "#many-menu", drive: threeDocuments((page) => page.locator("#inbox-table tr[aria-selected=true]").nth(1).click({ button: "right" })) },
  "many add": { hash: "#many-add", drive: threeDocuments((page) => page.getByRole("button", { name: "Add 3 to a library…" }).click()) },
  "many discard": { hash: "#many-discard", drive: threeDocuments((page) => page.getByRole("button", { name: "Discard 3…" }).click()) },
  match: {
    hash: "#match",
    sources: "nothing",
    async drive(page, app) {
      const { documents } = (await app.call("imports.list", {})) as { documents: { id: string; fields: { title?: string } }[] };
      const id = documents.find(({ fields }) => fields.title === "Report on bonded joint testing")?.id;
      await app.call("imports.findWorks", { id, title: "Bonded joint testing: a report" });
      await page.getByRole("button", { name: /^To confirm/ }).click();
      await expect(dock(page).getByRole("article", { name: "Title match" })).toBeVisible();
    },
  },
  conflict: { hash: "#conflict", drive: held("doi={10.5555/ijaa.2023.112}, year={2022}") },
  "conflict pdf": { hash: "#conflict-pdf", drive: held("doi={10.5555/ijaa.2023.112}, year={2022}", true) },
  "conflict notes": {
    hash: "#conflict-notes",
    // A document of Zotero with a note and marks, whose reference has its PDF already.
    async drive(page, app) {
      await held("doi={10.5555/ijaa.2023.112}, year={2022}", true)(page, app);
      const { documents } = (await app.call("imports.list", {})) as { documents: { heldBy?: { lacksPdf?: true; takesNotes?: true }; comesWith?: unknown }[] };
      for (const row of documents) {
        if (row.heldBy === undefined) continue;
        delete row.heldBy.lacksPdf;
        row.heldBy.takesNotes = true;
        row.comesWith = { notes: 1, marks: 2, collections: [["Thesis", "Creep"], ["Methods"]] };
      }
      await answerWith(page, (method) => (method === "imports.list" ? { documents } : undefined));
      await page.reload();
      await page.getByRole("button", { name: /^To confirm/ }).click();
      await expect(dock(page).getByRole("button", { name: "Add what it brings" })).toBeVisible();
    },
  },
  "conflict title": { hash: "#conflict-title", drive: held("year={2023}") },
  incomplete: {
    hash: "#incomplete",
    async drive(page) {
      await page.getByRole("button", { name: /^Incomplete/ }).click();
      await expect(page.locator("#inbox-add-incomplete")).toBeVisible();
    },
  },
  added: {
    hash: "#added",
    // The documents of this list were written by hand, and a library does not take them: the answer is stood in for.
    async drive(page, app) {
      await held("doi={10.5555/ijaa.2023.112}, year={2022}")(page, app);
      const { documents } = (await app.call("imports.list", {})) as { documents: { id: string; heldBy?: { lacksPdf?: true } }[] };
      for (const { heldBy } of documents) delete heldBy?.lacksPdf;
      let gone: readonly string[] = [];
      await answerWith(page, (method, params) => {
        if (method === "imports.list" && gone.length > 0) return { documents: documents.filter(({ id }) => !gone.includes(id)) };
        if (method !== "imports.promoteMany") return undefined;
        gone = (params as { ids: string[] }).ids;
        return { results: gone.map((id) => ({ id })) };
      });
      await page.getByRole("button", { name: /^All/ }).click();
      await page.getByRole("button", { name: /^Add the \d+ ready to a library…$/ }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("radio", { name: /^Thesis/ }).check();
      await dialog.getByRole("button", { name: "Add to library", exact: true }).click();
      await expect(page.locator("#add-result")).toContainText("added to Thesis.");
      await page.getByRole("button", { name: /^All/ }).click();
      await page.locator("#inbox-table tbody tr").filter({ hasText: "Already in a library?" }).click();
    },
  },
  "add ready": {
    hash: "#add-ready",
    async drive(page) {
      await page.getByRole("button", { name: /^Add the \d+ ready to a library…$/ }).click();
    },
  },
};

const PAGES: readonly (readonly [Page_, string, string, Record<string, State>])[] = [
  ["library", "library.html", "#/library", LIBRARY],
  ["library manager", "library-manager.html", "#/library/manage", MANAGER],
  ["folder import", "folder-import.html", "#/library/import", IMPORT],
  ["imports inbox", "imports-inbox.html", "#/library/imports", INBOX],
  ["bibliometrics", "library-bibliometrics.html", "#/library/bibliometrics", BIBLIOMETRICS],
];

/** One entry of the parity map for each page at rest, then one for each of its states. */
export const LIBRARY_SCREENS = PAGES.flatMap(([page, mockup, route, states]) => [
  { screen: page as string, mockup, route },
  ...Object.entries(states).map(([name, state]) => ({
    screen: `${page} ${name}`,
    mockup,
    route,
    mockupHash: state.hash,
  })),
]);

/** The page a screen of the map belongs to, and its state when it is not the page at rest. */
export function libraryState(
  screen: string,
): { page: Page_; state?: State; sources: Sources | undefined } | undefined {
  for (const [page, , , states] of PAGES) {
    // The reference library.html describes was completed by a source.
    const usual = page === "library" ? "answer" : undefined;
    if (screen === page) return { page, sources: usual };
    const state = screen.startsWith(`${page} `) ? states[screen.slice(page.length + 1)] : undefined;
    if (state !== undefined) return { page, state, sources: state.sources ?? usual };
  }
  return undefined;
}

/** What Crossref deposits for any DOI it is asked for. */
const RECORD = {
  title: ["Fatigue of bonded joints with voids"],
  author: [{ family: "Costa", given: "Ines" }, { family: "Ribeiro", given: "Joao" }],
  issued: { "date-parts": [[2024]] },
  "container-title": ["Composite Structures"],
  volume: "131",
  page: "105-119",
  type: "journal-article",
};

/** An application whose sources are a stand-in: they know every DOI, know none, or do not answer. */
export async function startWithSources(sources: Sources): Promise<LibraryApp> {
  return startLibraryApp({
    // The mockups of the Library draw what one asks the agent.
    agent: { version: 1, steps: [] },
    discoverHttp: {
      async get(url: string) {
        if (url.includes("api.semanticscholar.org")) return citationsOf(url);
        if (sources === "down") return { status: 503, headers: {}, body: "unavailable" };
        const query = new URL(url).searchParams.get("query.bibliographic");
        if (query !== null) return byTitle(query);
        if (url.includes("api.openalex.org") && url.includes("cited_by_count"))
          return { status: 200, headers: {}, body: JSON.stringify({ results: [{ id: "https://openalex.org/W2912345678", doi: `https://doi.org/${SEEDED}`, cited_by_count: 41 }] }) };
        const doi = /^https:\/\/api\.crossref\.org\/works\/([^?]+)/.exec(url)?.[1];
        // The reference that is open was completed before.
        const known = sources === "answer" || (doi !== undefined && decodeURIComponent(doi) === SEEDED);
        return known && doi !== undefined
          ? {
              status: 200,
              headers: {},
              body: JSON.stringify({ message: { ...RECORD, DOI: decodeURIComponent(doi) } }),
            }
          : { status: 404, headers: {}, body: "" };
      },
    },
  });
}

export const ABSTRACT =
  "Glass-fibre adhesive joints in wind-turbine blades see variable-amplitude loading that constant-amplitude S–N data do not capture. We propose a stiffness-degradation model in which the joint compliance grows with a damage variable driven by the load-block spectrum, and calibrate it on 54 double-lap joints. The model gives the life of joints under two spectra it was not calibrated on within a factor of two, and it says where the linear rule fails.";

/** The reference library.html describes has a file and a long abstract: one of the project's own references gets them. */
export async function seedReference(app: LibraryApp): Promise<void> {
  const { rows } = (await app.call("library.sources", {})) as {
    rows: { qualifiedRef: string; libraryId: string; sourceId: string; title: string }[];
  };
  const first = rows.find((entry) => entry.title.startsWith("Reduced order models"));
  if (first === undefined) throw new Error("the fixture has no reference");
  const file = join(app.fixture.projectDir, "papers", "okonkwo-2019.pdf");
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  copyFileSync(join(root, "tests/ui/fixtures/reader/okonkwo-2019.pdf"), file);
  const { libraryId, sourceId, qualifiedRef } = first;
  await app.call("library.attachFile", { libraryId, sourceId, path: file });
  await app.call("library.source.edit", {
    qualifiedRef,
    fields: {
      title: "Reduced order models for parametric flows",
      doi: SEEDED,
      abstract: ABSTRACT,
      keywords: ["fatigue", "adhesive joints", "stiffness degradation", "spectrum loading", "glass fibre"],
    },
  });
  await app.call("library.enrich", { libraryId, sourceId });
  await seedUses(app, qualifiedRef);
}
/** A note that a person wrote on the first page of its PDF. */
async function noteOn(app: LibraryApp, qualifiedRef: string, text: string): Promise<void> {
  const { byteHash } = (await app.call("reader.open", { qualifiedRef })) as { byteHash: string };
  const selectors = [
    { type: "FragmentSelector", conformsTo: "http://tools.ietf.org/rfc/rfc3778", value: "page=1" },
    { type: "TextQuoteSelector", exact: "stiffness", prefix: "", suffix: "" },
  ];
  await app.call("references.create", { from: "pdf", kind: "note", qualifiedRef, text, anchor: { asset: byteHash, page: 1, rects: [[60, 700, 120, 12]], selectors } });
}
/** What the folds of its Details have in the mockup: notes, a theme, a map and a manuscript. */
async function seedUses(app: LibraryApp, qualifiedRef: string): Promise<void> {
  await noteOn(app, qualifiedRef, "Stiffness loss is fitted per load block, not per cycle");
  const [libraryId] = qualifiedRef.split(":");
  const { themeId } = (await app.call("taxonomy.theme.save", {
    libraryId,
    theme: { label: "Bonded joints", definition: "Joints made with an adhesive." },
  })) as { themeId: string };
  await app.call("taxonomy.assign.add", { ref: qualifiedRef, themeId });
  const { key } = (await app.call("library.source.citation", { qualifiedRef })) as { key: string };
  const { projectDir } = app.fixture;
  writeFileSync(join(projectDir, "main.tex"), `\\documentclass{article}\\begin{document}See~\\cite{${key}}.\\end{document}\n`);
  mkdirSync(join(projectDir, "maps"), { recursive: true });
  writeFileSync(
    join(projectDir, "maps", "Fatigue models.canvas"),
    JSON.stringify({ nodes: [{ id: "n1", type: "text", text: `[[ref:${qualifiedRef}]]`, x: 0, y: 0, width: 220, height: 90 }], edges: [] }),
  );
}

/** The page as its mockup draws it at rest: something is selected, and its Details are open. */
export async function openLibraryPage(page: Page, name: Page_): Promise<void> {
  if (name === "library") {
    // library.html has one filter on.
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByRole("textbox", { name: "From year" }).fill("2000");
    await page.keyboard.press("Escape");
    await grid(page).getByRole("row", { name: /^Reduced order models/ }).click();
    await expect(dock(page).getByRole("link", { name: "Open PDF" })).toBeVisible();
  }
  else if (name === "library manager") {
    await page.getByRole("listbox", { name: "Libraries, in order" }).getByRole("option").first().click();
    await expect(dock(page).getByRole("heading", { level: 2 })).toBeVisible();
  } else if (name === "bibliometrics") {
    await countedAndPlaced(page);
    await page.reload();
    await expect(page.locator("#scope-note")).toContainText("works from");
  } else if (name === "folder import") {
    await page.getByRole("textbox", { name: "Folder", exact: true }).fill("papers");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Start import", exact: true })).toBeEnabled();
  } else {
    await expect(page.getByRole("grid", { name: "Documents waiting for a library" })).toBeVisible();
    await expect(dock(page).getByRole("heading", { level: 2 })).toBeVisible();
  }
}
/** The import read through to its result, where the mockup is at rest. */
export async function runFolderImport(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Start import", exact: true }).click();
  await expect(page.getByRole("grid", { name: "One row per file" })).toBeVisible({ timeout: 60_000 });
}
