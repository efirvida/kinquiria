import { appendFileSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { layoutPath, layoutRelative } from "@kinquiria/workbench-server";
import { formatNote, type Reference } from "../../../packages/core/dist/reference.js";
import { buildAnchor } from "../../../packages/library/dist/annotations.js";
import { NOTE_SUGGESTIONS_FILE, suggestNoteTags } from "../../../packages/harness/dist/index.js";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { type LibraryApp, openApp } from "./library-app.ts";
import { ABSTRACT, dismissToast, SEEDED } from "./library-parity.ts";
import { pdfOf, place } from "./reader-app.ts";
import { noteText, seedSuggestion } from "./suggestion-seed.ts";

/**
 * The project notes.html and map.html draw: its notes, its two maps and what they stand for. What the application has no
 * way to hold is left out: a note about a claim, a card the agent suggested, a "Question" card.
 */
const QUOTE = "Stiffness loss accelerated once the load ratio drifted between blocks.";
const BYTES = pdfOf([["Fatigue tests"], ["Stiffness"], ["3.3 Stiffness evolution", QUOTE]]);
const HASH = `sha256:${createHash("sha256").update(BYTES).digest("hex")}`;
const REF = "thesis:S-0001";
/** What the suggested card of the map is based on. */
const OTHER = "thesis:S-0002";
const { asset, selectors, rects } = buildAnchor({ asset: HASH, page: 3, rects: [[72, 74, 400, 16]], quote: { pageText: QUOTE, start: 0, end: QUOTE.length } });
const PASSAGE = { target: { source: REF }, locator: { assetId: asset, selectors }, rects };
export const MAP = "Why bonded joints fail early";

const origin = (by: "person" | "agent") => ({ by, actor: { id: by === "agent" ? "agent:harness" : "human:owner" }, project: "p-parity", from: "notes" });
interface NoteSeed { title: string; by?: "agent"; tags: string[]; body: string; anchored?: object }
const LOTS = "adhesive lots";
export const NOTES: readonly NoteSeed[] = [
  {
    title: "Spectrum loading hypotheses",
    tags: ["fatigue", "spectrum loading", "block-order"],
    body: `Okonkwo’s stiffness-degradation model fits constant-amplitude data well, but our joints fail earlier under block spectra than a linear damage sum predicts. Two explanations are worth testing before the next batch. The counting argument itself is in [[Rainflow counting or cycle blocks]].

## Working hypotheses

1. **Block order.** Low–high sequences degrade the interface faster than high–low ones.
2. **Non-conservative sums.** Miner’s rule underestimates damage once the load ratio drifts, as discussed in [[Test plan B3]].

The 48-coupon batch agrees with the first hypothesis ([[C-004]]). Its numbers have not been reproduced yet, so I treat it as a lead and not as a result.

## Open question

Is *R* constant across the whole spectrum? If not, the S–N curve at *R* = 0.1 is the wrong reference.`,
  },
  {
    title: "Rainflow counting or cycle blocks",
    tags: ["fatigue", "spectrum loading", "block-order"],
    body: "Rainflow counting keeps the ranges and loses their order. Cycle blocks keep the order and need the whole load history. For joints where the sequence matters, only the second can explain an early failure. See [[Spectrum loading hypotheses]].",
  },
  {
    title: "Interface failure modes",
    // The library no longer has the second one: the note keeps it as a plain tag.
    tags: ["interface failure", "[[kw:thesis/bond line damage|bond-line damage]]"],
    body: "Adhesive failure at the interface, cohesive failure inside the bond line, and mixed. Batch B2 is almost all interface.",
  },
  {
    title: "Load ratio drifts between blocks",
    by: "agent",
    tags: ["fatigue", "S–N curve", "check-later"],
    anchored: { type: "source-passage", anchor: PASSAGE },
    body: "The authors see faster stiffness loss when R changes from one block to the next. They do not say by how much.",
  },
  {
    title: "Residuals of batch B2",
    // The mockup has this tag on its note about a claim: so many notes carry it.
    tags: ["S–N curve", LOTS, "check-later"],
    anchored: { type: "cell", anchor: { notebook: "analysis/fatigue-sn-fit.ipynb", cell: "cell-2" } },
    body: "B2 sits below the fitted line at every level. Same machine, different adhesive lot. [[Load ratio drifts between blocks]]",
  },
];
const slug = (title: string) => title.toLowerCase().replaceAll(" ", "-");
export const notePath = (title: string): string => layoutRelative("notes", `${slug(title)}.md`);

interface Box { id: string; x: number; y: number; width: number; height: number }
const text = (box: Box, body: string) => ({ type: "text", text: body, ...box });
const FIGURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 176 84"><rect width="176" height="84" rx="4" fill="#eee"/><path d="M16 16 145 63" stroke="#222" stroke-width="1.5"/></svg>';
/** The canvas of map.html as a JSON Canvas file, with the sizes the mockup's cards have. */
const CANVAS = {
  nodes: [
    { id: "hyp", type: "group", label: "Hypotheses", x: 0, y: 40, width: 340, height: 216 },
    text({ id: "n-order", x: 16, y: 84, width: 150, height: 150 }, "# Block order matters\nLow–high sequences degrade interface stiffness faster than high–low."),
    { id: "n-miner", type: "file", file: notePath("Spectrum loading hypotheses"), x: 174, y: 84, width: 150, height: 150 },
    text({ id: "q", x: 270, y: 320, width: 256, height: 110 }, "# Why do bonded joints fail early under spectrum loading?"),
    { id: "n-early", type: "file", file: notePath("Rainflow counting or cycle blocks"), x: 0, y: 332, width: 180, height: 90 },
    text({ id: "ref", x: 588, y: 332, width: 216, height: 104 }, `[[ref:${REF}]]`),
    text({ id: "claim", x: 410, y: 512, width: 236, height: 124 }, "[[C-004]]"),
    { id: "fig", type: "file", file: layoutRelative("keptOutputs", "sn-curve.svg"), x: 410, y: 700, width: 190, height: 154 },
    { id: "anch", type: "file", file: notePath("Load ratio drifts between blocks"), x: 0, y: 700, width: 272, height: 150 },
    text({ id: "n-r", x: 16, y: 512, width: 196, height: 88 }, "Is R constant across the whole spectrum? Check the test log."),
  ],
  edges: [
    { id: "e-hyp", fromNode: "hyp", toNode: "q" },
    { id: "e-ref", fromNode: "ref", toNode: "q" },
    { id: "e-claim", fromNode: "claim", toNode: "q", label: "supports" },
    { id: "e-r", fromNode: "n-r", toNode: "q", label: "questions" },
    { id: "e-early", fromNode: "n-early", toNode: "q" },
    { id: "e-fig", fromNode: "fig", toNode: "claim", label: "evidence" },
    { id: "e-anch", fromNode: "anch", toNode: "n-r", label: "raises" },
  ],
};
const SECOND = { nodes: [text({ id: "b3", x: 0, y: 0, width: 240, height: 90 }, "# Test programme B3")], edges: [] };

/** Writes a file of the project, with its folder. */
function put(app: LibraryApp, path: string, content: string | Buffer): string {
  const file = join(app.fixture.projectDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

export async function seedNotes(app: LibraryApp, { empty = false } = {}): Promise<void> {
  const project = app.fixture.projectDir;
  // The folders stay: a folder that is removed and made again is not watched by a server that already runs.
  for (const folder of [join(project, "maps"), layoutPath(project, "notes")]) {
    mkdirSync(folder, { recursive: true });
    for (const name of readdirSync(folder)) rmSync(join(folder, name), { recursive: true });
  }
  // Emptied and not removed, for the same reason: the file is watched.
  put(app, NOTE_SUGGESTIONS_FILE, "");
  await seedLedger(app.fixture.thesisRoot);
  place(app, "papers/okonkwo-2019.pdf", BYTES);
  await app.call("library.attachFile", { libraryId: "thesis", sourceId: "S-0001", path: join(project, "papers/okonkwo-2019.pdf") });
  await app.call("library.source.edit", {
    qualifiedRef: REF,
    fields: { title: "A stiffness-degradation model for glass-fibre adhesive joints under spectrum loading", authors: ["Okonkwo, C.", "Selvaggi, M."], year: "2019", container: "Composite Structures", abstract: ABSTRACT, doi: SEEDED },
  });
  // The words of the project's vocabulary: the tags drawn with its mark.
  const items: { libraryId: string; kind: string; id: string }[] = [];
  for (const label of ["fatigue", "spectrum loading", "interface failure", "S–N curve"]) {
    const { keyword } = (await app.call("keywords.manual.create", { label, libraryId: "thesis" })) as { keyword: { normalForm: string } };
    items.push({ libraryId: "thesis", kind: "keyword", id: keyword.normalForm });
  }
  await app.call("keywords.selection.add", { items });
  // A word the vocabulary changed after a note was tagged with it: the note keeps its own.
  const theme = (label: string, id?: string) => app.call("taxonomy.theme.save", { libraryId: "thesis", theme: { ...(id === undefined ? {} : { id }), label, definition: "The batches of adhesive of the test programme." } }) as Promise<{ themeId: string }>;
  const { themeId } = await theme("adhesive lots");
  await theme("adhesive batches", themeId);
  if (!empty)
    NOTES.forEach(({ title, by, tags, body, anchored }, index) => {
      const reference = {
        type: "note",
        anchor: {},
        ...anchored,
        id: `R-0000000${index}`,
        created: "2026-10-12T10:00:00.000Z",
        origin: origin(by ?? "person"),
        title,
        tags: tags.map((tag) => (tag === LOTS ? `[[theme:thesis/${themeId}|${LOTS}]]` : tag)),
      } as unknown as Reference;
      const file = put(app, notePath(title), formatNote({ reference, body: `# ${title}\n\n${body}` }));
      const at = new Date(Date.now() - (index + 1) * 26 * 3_600_000);
      utimesSync(file, at, at);
    });
  if (!empty)
    suggestNoteTags(project, { note: slug("Spectrum loading hypotheses"), tags: [{ label: "interface failure" }], model: "claude-haiku-5-5", ts: "2026-10-13T10:00:00.000Z" });
  const canvas = (value: object) => `${JSON.stringify(value, null, "\t")}\n`;
  put(app, layoutRelative("keptOutputs", "sn-curve.svg"), FIGURE);
  put(app, layoutRelative("keptOutputRecords", "sn-curve.svg.artifact.json"), JSON.stringify({ source: { notebook: "analysis/fatigue-sn-fit.ipynb" } }));
  put(app, `maps/${MAP}.canvas`, canvas(empty ? SECOND : CANVAS));
  put(app, "maps/Test programme B3.canvas", canvas(SECOND));
  if (!empty) await seedMapSuggestion(app);
}

/** The card the agent suggests on the map, waiting for the person. */
async function seedMapSuggestion(app: LibraryApp): Promise<void> {
  await app.call("library.source.edit", { qualifiedRef: OTHER, fields: { title: "Cycle-block tests of bonded joints", authors: ["Haverkamp, J."], year: "2018" } });
  const title = "Rainflow counting discards block order";
  seedSuggestion(
    app,
    "P-map-card",
    notePath(title),
    { type: "create", content: noteText(title, "Haverkamp 2018, §4: cycle-block tests keep the sequence.", []) },
    "It answers the question of this map: if counting drops the order of the blocks, it cannot see the damage the order causes.",
    undefined,
    { map: `maps/${MAP}.canvas`, to: "q", reference: OTHER, page: 4 },
  );
}

const main = (page: Page) => page.getByRole("main");
const row = (page: Page, title: string) => page.getByRole("grid", { name: "Notes" }).getByRole("row", { name: new RegExp(title) });
const openNote = async (page: Page, title: string) => {
  await row(page, title).dblclick();
  await expect(page.getByRole("region", { name: "Note text" })).toBeVisible();
};
const noteMenu = async (page: Page, title: string, item: string) => {
  await row(page, title).click({ button: "right" });
  await page.getByRole("menuitem", { name: item }).click();
};
const edit = async (page: Page) => {
  await openNote(page, "Spectrum loading hypotheses");
  await page.getByRole("button", { name: "Editing", exact: true }).click();
  await expect(page.locator(".note-editor .monaco-editor .view-line").first()).toBeVisible();
};
const card = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const pick = (id: string) => async (page: Page) => {
  await card(page, id).click({ position: { x: 20, y: 20 } });
};
const adding = (item: string) => async (page: Page) => {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
  await expect(page.getByRole("radiogroup").getByRole("radio").first()).toBeVisible();
};

interface State {
  readonly hash: string;
  readonly empty?: true;
  /** What a person does to reach it. */
  drive?(page: Page, app: LibraryApp): Promise<void>;
}
export const NOTES_STATES: Readonly<Record<string, State>> = {
  notes: { hash: "" },
  "notes graph": { hash: "#graph", drive: async (page) => {
    await page.getByRole("button", { name: "Graph", exact: true }).click();
    await expect(page.locator(".gc-node")).toHaveCount(5);
  } },
  "notes filter": { hash: "#filter", drive: async (page) => {
    await page.getByRole("button", { name: /^Filters/ }).click();
    await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
  } },
  "notes selected": { hash: "#selected", drive: async (page) => {
    await row(page, "Rainflow counting").click({ modifiers: ["Control"] });
    await row(page, "Load ratio drifts").click({ modifiers: ["Control"] });
  } },
  "notes empty": { hash: "#empty", empty: true },
  "notes note": { hash: "#note=spectrum", drive: (page) => openNote(page, "Spectrum loading hypotheses") },
  "notes note on a source": { hash: "#note=okonkwo", drive: (page) => openNote(page, "Load ratio drifts between blocks") },
  "notes retracted": { hash: "#retracted", drive: async (page, app) => {
    await openNote(page, "Load ratio drifts between blocks");
    await app.call("ledger.source.retract", { ref: REF, reason: "The journal withdrew it." });
    await expect(page.getByRole("complementary", { name: "Dock" }).getByText("Retracted")).toBeVisible();
    await dismissToast(page);
  } },
  "notes edit": { hash: "#edit", drive: edit },
  "notes conflict": { hash: "#conflict", drive: async (page, app) => {
    await edit(page);
    await page.locator(".note-editor .view-line").first().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    // Another file, the same words: what was suggested for them stays.
    appendFileSync(join(app.fixture.projectDir, notePath("Spectrum loading hypotheses")), "\n");
    await expect(page.getByRole("alert").filter({ hasText: "This note changed outside the app" })).toBeVisible({ timeout: 20_000 });
  } },
  "notes new": { hash: "#new", drive: async (page) => {
    await main(page).getByRole("button", { name: "New note" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Test plan B3");
  } },
  "notes rename": { hash: "#rename", drive: (page) => noteMenu(page, "Spectrum loading", "Rename…") },
  "notes delete": { hash: "#delete", drive: async (page) => {
    // The keys act on the row they are on; the selection stays where it was.
    await row(page, "Interface failure").focus();
    await page.keyboard.press("Delete");
  } },
  "notes offer": { hash: "#offer", drive: (page) => noteMenu(page, "Spectrum loading", "Add “block-order” to the vocabulary…") },
  "notes share": { hash: "#share", drive: async (page) => {
    await noteMenu(page, "Load ratio drifts", "Share…");
    await expect(page.getByRole("radio", { name: /Everyone who uses/ })).toBeEnabled();
  } },
  "notes in-use": { hash: "#in-use", drive: async (page) => {
    await noteMenu(page, "Spectrum loading", "Delete…");
    await expect(page.getByRole("dialog", { name: "This note is in use" })).toBeVisible();
  } },
  map: { hash: "", drive: pick("q") },
  "map suggestion": { hash: "#suggestion", drive: async (page) => {
    await page.getByRole("article", { name: /^Suggested by the agent/ }).click({ position: { x: 20, y: 20 } });
    await expect(page.getByRole("region", { name: "Suggested card" }).getByRole("link", { name: "Haverkamp 2018 · p. 4" })).toBeVisible();
  } },
  "map note": { hash: "#note=spectrum", drive: async (page) => {
    await page.getByRole("tree", { name: "Notes", exact: true }).getByRole("treeitem", { name: /Spectrum loading/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Spectrum loading hypotheses" })).toBeVisible();
  } },
  "map note outside": { hash: "#note=interface", drive: async (page) => {
    await page.getByRole("tree", { name: "Notes", exact: true }).getByRole("treeitem", { name: /Interface failure/ }).click();
    await expect(page.getByRole("button", { name: "Add to this map" })).toBeVisible();
  } },
  "map claim": { hash: "#claim", drive: pick("claim") },
  "map reference": { hash: "#reference", drive: pick("ref") },
  "map retracted": { hash: "#retracted", drive: async (page, app) => {
    await app.call("ledger.source.retract", { ref: REF, reason: "The journal withdrew it." });
    await expect(page.getByRole("article", { name: /^Reference: / }).getByText("Retracted")).toBeVisible();
    await dismissToast(page);
    await pick("ref")(page);
  } },
  "map line": { hash: "#line", drive: async (page) => {
    await page.locator(".edge-label").first().click();
    await expect(page.getByRole("button", { name: "Delete line" })).toBeVisible();
  } },
  "map nothing": { hash: "#nothing" },
  "map add-note": { hash: "#add-note", drive: async (page) => { await pick("q")(page); await adding("A note…")(page); } },
  "map add-reference": { hash: "#add-reference", drive: async (page) => { await pick("q")(page); await adding("A reference…")(page); } },
  "map add-claim": { hash: "#add-claim", drive: async (page) => { await pick("q")(page); await adding("A claim…")(page); } },
  "map add-image": { hash: "#add-image", drive: async (page) => { await pick("q")(page); await adding("An image or a file…")(page); } },
};

const isMap = (screen: string) => screen.startsWith("map");
export const NOTES_SCREENS = Object.entries(NOTES_STATES).map(([screen, { hash }]) => ({
  screen,
  mockup: isMap(screen) ? "map.html" : "notes.html",
  route: isMap(screen) ? "#/map" : "#/notes",
  ...(hash === "" ? {} : { mockupHash: hash }),
}));

/** Opens Notes or the map in the application, with what the mockups draw in it, and brings it to the state. */
export async function openNotesState(page: Page, app: LibraryApp, screen: string): Promise<void> {
  const state = NOTES_STATES[screen];
  if (state === undefined) throw new Error(`no such state: ${screen}`);
  await seedNotes(app, { empty: state.empty ?? false });
  await openApp(page, app, isMap(screen) ? `#/map?${new URLSearchParams({ path: `maps/${MAP}.canvas` })}` : "#/notes");
  if (isMap(screen)) await expect(page.locator(".react-flow__node")).toHaveCount(CANVAS.nodes.length + 1, { timeout: 20_000 });
  else if (state.empty) await expect(page.getByRole("heading", { name: "No notes yet" })).toBeVisible({ timeout: 20_000 });
  else await expect(row(page, "Spectrum loading")).toBeVisible({ timeout: 20_000 });
  await state.drive?.(page, app);
}
