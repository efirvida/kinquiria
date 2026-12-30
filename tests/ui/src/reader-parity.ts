import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { formatNote, type Reference } from "../../../packages/core/dist/reference.js";
import { publicNoteFile, publicNotesDir } from "../../../packages/harness/dist/index.js";
import { buildAnchor } from "../../../packages/library/dist/annotations.js";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { type LibraryApp, openApp } from "./library-app.ts";
import { ABSTRACT, acceptRetraction, SEEDED } from "./library-parity.ts";
import { dock, dockTab, more, notes, pageText, pdfOf, place, type Seed, seedMap, seedNote, select, tool } from "./reader-app.ts";

/**
 * The states of reader.html that the application reaches, each driven as a person reaches it: the notes on this source
 * are there, as in the mockup, and what a passage opens is opened by hand.
 */
const hashOf = (bytes: Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

const PAGES = [
  ["3. Fatigue tests", "Single-lap joints were bonded from glass-fibre epoxy adherends.", "All coupons were conditioned for 28 days before testing.", "Under spectrum B the mean life of adhesive T1 was 231400 cycles.", "The scatter of the baseline is larger than that of T1.", "Rainflow counting under-predicts the damage of every coupon."],
  ["3.2 Life under spectrum loading", "Life to failure was defined as a 20 percent loss of stiffness.", "Forty-eight coupons were tested with no run-outs."],
  ["3.3 Stiffness evolution", "The stiffness falls slowly until 70 percent of the life."],
];
/** The file that replaced it: a page before it, one passage twice, one gone. */
const REPLACED = [
  ["Corrected version", "The scatter of the baseline is larger than that of T1."],
  PAGES[0]!.filter((line) => !line.startsWith("Rainflow")),
  PAGES[1]!,
  PAGES[2]!,
];

const GAIN = { words: "Under spectrum B the mean life of adhesive T1 was 231400 cycles", text: "The 38 % gain holds only for spectrum B. Check it against C-004 before citing it.", color: "green", tags: ["fatigue", "block-order"] } satisfies Seed;
const NOTES: readonly Seed[] = [
  { text: "Best data set we have for bonded joints. Ask for the raw traces." },
  { words: "conditioned for 28 days", color: "yellow" },
  { words: "The scatter of the baseline is larger", text: "Same number of blocks as ours, different peak.", color: "blue", tags: ["spectrum loading"] },
  { words: "Rainflow counting under-predicts", text: "Rainflow under-predicts every coupon by a factor of 2.3.", color: "blue" },
  GAIN,
];

export interface ReaderState {
  /** The mockup's hash. */
  readonly hash: string;
  /** What is open: the PDF of a reference (the usual), a file of the project that is a scan or was replaced, or a document that waits. */
  readonly source?: "scan" | "replaced" | "waiting";
  drive?(page: Page, app: LibraryApp): Promise<void>;
}
const row = (page: Page, text: string) => notes(page).getByRole("listitem").filter({ hasText: text });
const openGain = async (page: Page) => {
  await row(page, "The 38 % gain").click();
  await expect(page.getByRole("dialog", { name: "Note", exact: true })).toBeVisible();
};
/** What the reader found on the page, and what it reads there. */
const PRINTED = {
  table: { box: { y: 330, width: 260, height: 90 }, name: "Table 2", caption: "Table 2. Cycles to failure under spectrum B" },
  formula: { box: { y: 200, width: 260, height: 40 }, name: "Equation 1", caption: "(1)" },
} as const;
const TEX = String.raw`\rho=\frac{N_{\mathrm{T}1}}{N_{0}}`;
const TABLE = {
  headRows: 1,
  rows: [
    ["Adhesive", "Mean life (cycles)", "Ratio"],
    ["Baseline", "167 700", "1.00"],
    ["Toughened T1", "231 400", "1.38"],
    ["Toughened T2", "198 900", "1.19"],
  ],
};
/** The same with a head over two columns, and what follows of it on the next page. */
const [, ...body] = TABLE.rows;
const LONG = { headRows: 2, rows: [["", "Life", ""], ["Adhesive", "Mean (cycles)", "Ratio"], ...body.slice(0, 2)], spans: [{ row: 0, column: 1, rows: 1, columns: 2 }] };
const REST = { headRows: 2, rows: [...LONG.rows.slice(0, 2), ...body.slice(2)], spans: LONG.spans };
const LONG_READ = { table: LONG };
/** The same, whose page ends saying that it goes on. */
const SAID_READ = { table: { ...LONG, rows: [...LONG.rows, ["Continued on next page", "", ""]] } };
const isLong = (read: object) => read === LONG_READ || read === SAID_READ;
/** The table or the equation of the mockup, which the small PDF does not have, chosen by a press beside its words. */
async function onPrinted(page: Page, kind: keyof typeof PRINTED = "table", read: object = { table: TABLE }): Promise<void> {
  const { box, name, caption } = PRINTED[kind];
  await page.route("**/rpc", async (route) => {
    const { id, method, params } = route.request().postDataJSON();
    const answers: Record<string, object> = {
      "reader.objects": { objects: [{ page: 1, kind, x: 120, ...box, caption }, ...(isLong(read) ? [{ page: 2, kind, x: 120, ...box }] : [])], headings: [], engine: "liteparse", degraded: [] },
      "reader.extract": isLong(read) && params?.page === 2 ? { table: REST } : read,
      "pictures.looker": { provider: "Anthropic", local: false },
      "reader.transcribe": { by: "Haiku", latex: TEX },
    };
    const result = answers[method as string];
    if (result === undefined) return route.fallback();
    await route.fulfill({ json: { id, ok: true, result } });
  });
  await page.reload();
  await page.locator(".rd-page > .rd-region").first().click({ force: true, position: { x: 3, y: 3 } });
  await expect(page.getByRole("toolbar", { name })).toBeVisible();
}
const onTable = (page: Page) => onPrinted(page);
/** The dialog that reads the table or the equation. */
async function extract(page: Page, kind: keyof typeof PRINTED, read: object): Promise<void> {
  await onPrinted(page, kind, read);
  await page.getByRole("toolbar").getByRole("button", { name: /^Extract/ }).click();
  await expect(page.getByRole("dialog", { name: PRINTED[kind].name }).locator(".rd-x-note").first()).toBeVisible();
}
const SEVERAL_LINES = { unread: "lines" };
const askToRead = (page: Page) => page.getByRole("button", { name: "Ask the agent to read it" }).click();
async function noteOnEquation(page: Page, read: object): Promise<void> {
  await onPrinted(page, "formula", read);
  await page.getByRole("toolbar", { name: "Equation 1" }).getByRole("button", { name: "Note", exact: true }).click();
  await expect(page.locator(".rd-pop").locator(".rd-math, .rd-x-note").first()).toBeVisible();
}
const details = (page: Page) => dockTab(page, "Details");
async function editInline(page: Page): Promise<void> {
  await details(page);
  const button = dock(page).locator("#ref-edit");
  if (!(await button.isVisible())) await dock(page).locator("#ref-details > summary").click();
  await button.click();
  await expect(dock(page).getByRole("region", { name: "Edit metadata" })).toBeVisible();
}

/** The table with a head over two columns, read with what follows of it. */
export async function longTable(page: Page, saying = false): Promise<void> {
  await extract(page, "table", saying ? SAID_READ : LONG_READ);
}

export const READER_STATES: Record<string, ReaderState> = {
  reader: { hash: "" },
  "reader note": { hash: "#note", drive: openGain },
  "reader retracted": {
    hash: "#retracted",
    async drive(page, app) {
      await acceptRetraction(app, "S-0001");
      await expect(page.getByText("You marked this work as retracted.")).toBeVisible();
    },
  },
  "reader edit note": {
    hash: "#edit-note",
    async drive(page) {
      await openGain(page);
      await page.getByRole("dialog", { name: "Note", exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
    },
  },
  "reader delete note": {
    hash: "#delete-note",
    async drive(page) {
      await row(page, "conditioned for 28 days").focus();
      await page.keyboard.press("Delete");
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  "reader note in use": {
    hash: "#note-in-use",
    async drive(page) {
      await row(page, "The 38 % gain").focus();
      await page.keyboard.press("Delete");
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  "reader selection": {
    hash: "#selection",
    async drive(page) {
      await tool(page, "Select").click();
      await select(page, "The scatter of the baseline is larger than that of T1");
    },
  },
  "reader evidence": {
    hash: "#evidence",
    async drive(page) {
      await openGain(page);
      await page.getByRole("dialog", { name: "Note", exact: true }).getByRole("button", { name: "Use as evidence…" }).click();
      await expect(page.getByRole("dialog", { name: "Use as evidence" })).toBeVisible();
    },
  },
  "reader find": {
    hash: "#find",
    async drive(page) {
      await page.keyboard.press("Control+f");
      await page.getByRole("searchbox", { name: "Find in this document" }).fill("coupon");
      await expect(page.locator("#find-count")).toContainText("1 of");
    },
  },
  "reader colour menu": {
    hash: "#colour-menu",
    async drive(page) {
      await tool(page, "Highlight").click();
      await page.getByRole("button", { name: /^Highlight colour/ }).click();
    },
  },
  "reader own colours": {
    hash: "#own-colours",
    async drive(page) {
      await more(page, "Show the document’s own colours");
      await page.keyboard.press("Escape");
    },
  },
  "reader figure": { hash: "#figure", drive: onTable },
  "reader figure menu": {
    hash: "#figure-menu",
    async drive(page) {
      await onTable(page);
      await page.getByRole("button", { name: "More for this figure" }).click();
    },
  },
  "reader figure note": {
    hash: "#figure-note",
    async drive(page) {
      await onTable(page);
      await page.getByRole("toolbar", { name: "Table 2" }).getByRole("button", { name: "Note", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Edit note" })).toBeVisible();
    },
  },
  "reader extract table": { hash: "#extract", drive: (page) => extract(page, "table", { table: TABLE }) },
  "reader extract long": { hash: "#extract-long", drive: (page) => extract(page, "table", LONG_READ) },
  "reader extract long added": {
    hash: "#extract-long-added",
    async drive(page) {
      await extract(page, "table", LONG_READ);
      await page.getByRole("button", { name: "Add the rows of page 2" }).click();
      await expect(page.getByRole("button", { name: "Add the rows of page 2" })).toHaveCount(0);
    },
  },
  "reader extract nothing": { hash: "#extract-empty", drive: (page) => extract(page, "table", { unread: "empty" }) },
  "reader extract equation": { hash: "#extract-equation", drive: (page) => extract(page, "formula", { latex: TEX, label: "(1)" }) },
  "reader extract unread": { hash: "#extract-unread", drive: (page) => extract(page, "formula", SEVERAL_LINES) },
  "reader extract permission": {
    hash: "#extract-permission",
    async drive(page) {
      await extract(page, "formula", SEVERAL_LINES);
      await askToRead(page);
      await expect(page.getByRole("dialog", { name: "Send this picture to Anthropic?" })).toBeVisible();
    },
  },
  "reader extract asked": {
    hash: "#extract-asked",
    async drive(page) {
      await extract(page, "formula", SEVERAL_LINES);
      await askToRead(page);
      await page.getByRole("button", { name: "Send the picture" }).click();
      await expect(page.getByText("Read by the agent. Compare each sign with the page.")).toBeVisible();
    },
  },
  "reader equation note": { hash: "#equation-note", drive: (page) => noteOnEquation(page, { latex: TEX, label: "(1)" }) },
  "reader equation note unread": { hash: "#equation-note-unread", drive: (page) => noteOnEquation(page, SEVERAL_LINES) },
  "reader figure tool": { hash: "#figure-tool", drive: (page) => more(page, "Mark an area") },
  "reader details": { hash: "#details", drive: details },
  "reader claim": {
    hash: "#claim",
    async drive(page) {
      await details(page);
      await dock(page).locator("summary").filter({ hasText: "Used in" }).click();
      await dock(page).getByRole("button", { name: /^Claim C-004/ }).click();
      await expect(dock(page).getByRole("region", { name: "Claim", exact: true })).toContainText("Evidence for");
    },
  },
  "reader agent": { hash: "#agent", drive: (page) => dockTab(page, "Agent") },
  "reader no text": { hash: "#no-text", source: "scan" },
  "reader scan ask": { hash: "#scan-ask", source: "scan", drive: askToReadScan },
  "reader scan reading": {
    hash: "#scan-reading",
    source: "scan",
    async drive(page, app) {
      app.scan.waits = new Promise(() => {});
      await readScan(page);
      await expect(page.locator(".rd-notice")).toContainText("Reading its text… 0 of 3 pages");
    },
  },
  "reader scan failed": {
    hash: "#scan-failed",
    source: "scan",
    async drive(page, app) {
      app.scan.fails = "The application cannot reach github.com.";
      await readScan(page);
      await expect(page.locator(".rd-notice")).toContainText("The text could not be read.");
    },
  },
  "reader scan read": {
    hash: "#scan-read",
    source: "scan",
    async drive(page) {
      await readScan(page);
      await expect(page.locator(".rd-notice")).toContainText("This text was read from the pictures of the pages.");
    },
  },
  "reader replaced": { hash: "#pdf-replaced", source: "replaced" },
  "reader edit": { hash: "#edit", drive: editInline },
  "reader waiting": { hash: "#inbox-document", source: "waiting", drive: details },
  "reader waiting edit": { hash: "#inbox-document-edit", source: "waiting", drive: editInline },
  "reader waiting added": {
    hash: "#inbox-document-added",
    source: "waiting",
    async drive(page) {
      await details(page);
      await dock(page).getByRole("button", { name: "Add to library…" }).click();
      const dialog = page.getByRole("dialog", { name: "Add to a library" });
      await dialog.getByRole("button", { name: "Add to library", exact: true }).click();
      await expect(dock(page).getByText(/^Added to/).first()).toBeVisible();
    },
  },
};

/** The notes other projects of the library shared on the source, as reader.html draws them. */
export function seedShared(app: LibraryApp, ref: string, asset: string): void {
  const shared = [
    { page: 3, body: "Compare this ratio with the ISO 9664 correction.", by: "Marta Selvaggi", project: "Rotor hub review" },
    { page: 9, body: "The discussion leaves humidity out.", by: "Jonas Reuter", project: "Coupon database" },
  ];
  mkdirSync(publicNotesDir(app.fixture.thesisRoot), { recursive: true });
  for (const [at, { page, body, by, project }] of shared.entries()) {
    const id = `R-5a4ed00${at}`;
    const anchor = buildAnchor({ asset, page, rects: [[72, 74, 100, 12]], quote: { pageText: body, start: 0, end: 12 } });
    const reference = {
      id, type: "source-passage", created: "2026-10-12T10:00:00.000Z",
      origin: { by: "person", actor: { id: `human:${by}` }, project, from: "reader" },
      anchor: { target: { source: ref }, locator: { assetId: anchor.asset, selectors: anchor.selectors }, rects: anchor.rects },
    } as unknown as Reference;
    writeFileSync(publicNoteFile(app.fixture.thesisRoot, id, `shared-${at}.md`), formatNote({ reference, body }));
  }
}

export const READER_SCREENS = Object.entries(READER_STATES).map(([screen, { hash }]) => ({
  screen,
  mockup: "reader.html",
  route: "#/reader",
  ...(hash === "" ? {} : { mockupHash: hash }),
}));

async function askToReadScan(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Read its text…" }).click();
  await expect(page.getByRole("dialog", { name: "Read the text of this scan" })).toBeVisible();
}
async function readScan(page: Page): Promise<void> {
  await askToReadScan(page);
  await page.getByRole("dialog").getByRole("button", { name: "Read", exact: true }).click();
}

/** Opens the PDF of the state in the application, with the mockup's notes on it, and brings it to the state. */
export async function openReaderState(page: Page, app: LibraryApp, state: ReaderState): Promise<void> {
  const bytes = pdfOf(PAGES);
  if (state.source === "scan") {
    await openApp(page, app, place(app, "papers/okonkwo-2019.pdf", pdfOf([[], [], []])));
    await expect(page.locator(".rd-notice")).toBeVisible();
    await state.drive?.(page, app);
    return;
  }
  if (state.source === "replaced") {
    const path = "papers/okonkwo-2019.pdf";
    await openApp(page, app, place(app, path, bytes));
    await expect(pageText(page, 1)).toContainText("Fatigue tests", { timeout: 20_000 });
    for (const note of NOTES) await seedNote(page, app, { path }, hashOf(bytes), note);
    place(app, path, pdfOf(REPLACED));
    await page.reload();
    await expect(page.locator(".rd-notice")).toContainText("was replaced", { timeout: 20_000 });
    return;
  }
  // The claims of the seeded ledger rest on the first reference; the one that waits had no file before.
  const { rows } = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; title: string }[] };
  const REF = state.source === "waiting" ? rows.find(({ title }) => title.startsWith("Reduced order models"))?.qualifiedRef ?? "" : "thesis:S-0001";
  const sourceId = REF.replace("thesis:", "");
  const file = join(app.fixture.projectDir, "papers/okonkwo-2019.pdf");
  place(app, "papers/okonkwo-2019.pdf", bytes);
  const attached = (await app.call("library.attachFile", { libraryId: "thesis", sourceId, path: file })) as { accepted: boolean };
  expect(attached.accepted).toBe(true);
  await app.call("library.source.edit", {
    qualifiedRef: REF,
    fields: { title: "A stiffness-degradation model for glass-fibre adhesive joints under spectrum loading", authors: ["Okonkwo, C.", "Selvaggi, M."], year: "2019", container: "Composite Structures", volume: "223", pages: "110–121", abstract: ABSTRACT, ...(state.source === "waiting" ? {} : { doi: SEEDED }) },
    ...(state.source === "waiting" ? { clear: ["doi"] } : {}),
  });
  await app.call("library.enrich", { libraryId: "thesis", sourceId });
  if (state.source === "waiting") {
    const { id } = (await app.call("library.source.exclude", { qualifiedRef: REF })) as { id: string };
    await openApp(page, app, `#/reader?path=${encodeURIComponent(`inbox:${id}`)}`);
  } else {
    if (state === READER_STATES["reader claim"] || state === READER_STATES["reader evidence"] || state === READER_STATES["reader details"]) await seedLedger(app.fixture.thesisRoot);
    seedShared(app, REF, hashOf(bytes));
    await openApp(page, app, `#/reader?ref=${encodeURIComponent(REF)}&file=${encodeURIComponent(hashOf(bytes))}`);
    await expect(pageText(page, 1)).toContainText("Fatigue tests", { timeout: 20_000 });
    for (const note of NOTES) {
      const path = await seedNote(page, app, { qualifiedRef: REF }, hashOf(bytes), note);
      if (note === GAIN) for (const map of ["Why bonded joints fail early", "Test programme B3"]) seedMap(app, map, path);
    }
    await seedNote(page, app, { qualifiedRef: REF }, hashOf(bytes), { words: GAIN.words, text: "The number is the ratio of two means of 16 coupons.", color: "blue", byAgent: true });
    await seedNote(page, app, { qualifiedRef: REF }, hashOf(bytes), { words: "Life to failure was defined", text: "The authors see faster stiffness loss when R changes from one block to the next.", color: "blue", tags: ["fatigue"], byAgent: true });
    await page.reload();
  }
  await expect(pageText(page, 1)).toContainText("Fatigue tests", { timeout: 20_000 });
  if (state.source === undefined) await expect(notes(page).getByRole("listitem")).toHaveCount(6, { timeout: 20_000 });
  await state.drive?.(page, app);
}
