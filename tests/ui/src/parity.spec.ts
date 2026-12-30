import { STARTUP_PARITY_STATES } from "./startup-parity.ts";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { openApp, test, watch } from "./library-app.ts";
import { seedPanelCounts } from "./keyword-parity.ts";
import { seedLiteratureParity } from "./literature-parity.ts";
import { NOTES_SCREENS, NOTES_STATES, openNotesState } from "./notes-parity.ts";
import { ASK_EDIT, ASK_EDIT_SCRIPT, ASK_MOVED_SCRIPT, ASK_NEW_SCRIPT, ASK_RUN, ASK_RUN_SCRIPT, driveEnvironments, driveNotebook, driveScript, CARRIED_STATES, ENVIRONMENT_STATES, NOTEBOOK_STATES, notebookAgent, SCRIPT_STATES, seedAnalysis } from "./analysis-parity.ts";
import { applyAllowlist, compare, inventory, validateAllowlist, type Difference, type HonestUnavailable } from "./parity-lib.ts";
import { LEAN_SCREENS } from "./lean-parity.ts";
import { FILES_SCREENS, seedFilesProject, stubDesktopSession } from "./files-parity.ts";
import { changeByHand, driveSettings, seedSettingsParity, SETTINGS_STATES } from "./settings-parity.ts";
import { PLACE_SCREENS } from "./place-parity.ts";
import { askGroundedInTheDock, startGroundedFromTheDock } from "./grounded-dock-seed.ts";
import { mainScript as groundedParityScript } from "./agent-grounded.ts";
import { seedInboxParity } from "./inbox-parity.ts";
import { MANUSCRIPT_SCREENS, seedManuscript } from "./manuscript-parity.ts";
import { SUBMISSION_SCREENS } from "./submission-parity.ts";
import { fakeLatexmk, release } from "./manuscript-build-fake.ts";
import { guardNetwork } from "./network.ts";
import { openVocabularyPage, seedVocabulary, VOCABULARY_SCREENS, vocabularyState } from "./vocabulary-parity.ts";
import { openReaderState, READER_SCREENS, READER_STATES } from "./reader-parity.ts";
import { LIBRARY_SCREENS, libraryState, openLibraryPage, seedReference, startWithSources } from "./library-parity.ts";
import { CHART_SCREENS } from "./chart-parity.ts";
import { FIGURE_SCREENS } from "./figure-parity.ts";
import { DISCOVER_STATES, openDiscoverParity, seedDiscoverParity, seedDiscoverVocabulary, startDiscoverApp } from "./discover-parity.ts";
import { startServer } from "./server.ts";

/** The window it is looked at in. `PARITY_WIDTH=1920 PARITY_HEIGHT=1080` is a maximized one. */
const WIDE = Number(process.env.PARITY_WIDTH ?? 1440);

/**
 * The mockups draw a few icons with two geometries under one name (for example `i-download`). The
 * app has one drawing per name, so every geometry any mockup uses for a name must resolve to that name.
 */
function allMockupSymbols(): Record<string, string> {
  const ignored = new Set(["style", "class", "fill", "stroke", "stroke-width", "data-parity-id"]);
  const known: Record<string, string> = {};
  const dir = join(root, "docs/design/mockups");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".html"))) {
    for (const symbol of readFileSync(join(dir, file), "utf8").matchAll(/<symbol id="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)) {
      const shapes = [...symbol[2]!.matchAll(/<(path|rect|circle|ellipse|line|polyline|polygon)\b([^>]*?)\/?>/g)].map((shape) => {
        const attributes = [...shape[2]!.matchAll(/([\w-]+)="([^"]*)"/g)]
          .filter((attribute) => !ignored.has(attribute[1]!))
          .map((attribute) => `${attribute[1]}=${attribute[2]}`)
          .sort();
        return `${shape[1]}:${attributes.join(";")}`;
      });
      known[shapes.join("|")] ??= symbol[1]!;
    }
  }
  return known;
}

/** The only screen map. */
const screens = [
  // The five Library pages of the simplified mockups (ADR-0075), each at rest and in the states the application reaches.
  ...LIBRARY_SCREENS,
  ...VOCABULARY_SCREENS,
  // Files (files.html, files-text.html, files-media.html and what files-shell.js draws on each of them): files-parity.ts has the states and how a person reaches them.
  ...FILES_SCREENS.map(({ screen, mockup, mockupHash }) => ({ screen, mockup, mockupHash, route: "#/files" })),
  // A Lean file (files-lean.html, ADR-0085), with a stand-in Lean.
  ...LEAN_SCREENS.map(({ screen, mockup, mockupHash }) => ({ screen, mockup, mockupHash, route: "#/files" })),
  // The data behind a chart (chart-data.html, ADR-0082), which is a file of Files: chart-parity.ts has the states.
  ...CHART_SCREENS.map(({ screen, mockup, mockupHash }) => ({ screen, mockup, mockupHash, route: "#/files" })),
  // A figure of several panels (figure-panels.html, ADR-0088), which is one too: figure-parity.ts has the states.
  ...FIGURE_SCREENS.map(({ screen, mockup, mockupHash }) => ({ screen, mockup, mockupHash, route: "#/files" })),
  // Discover (discover-search.html, ADR-0074): the results, the new search and the builder, in every state the mockup reaches.
  ...Object.entries(DISCOVER_STATES).map(([screen, { route, hash }]) => ({ screen, mockup: "discover-search.html", route, mockupHash: hash })),
  // The manuscript inside Files (files-manuscript.html): manuscript-parity.ts has the states and how a person reaches them.
  ...MANUSCRIPT_SCREENS.map(({ screen, mockup, mockupHash }) => ({ screen, mockup, mockupHash, route: "#/files" })),
  // The check before submitting (submission-check.html): submission-parity.ts has the states and how a person reaches them.
  ...SUBMISSION_SCREENS.map(({ screen, mockup, mockupHash }) => ({ screen, mockup, mockupHash, route: "#/files" })),
  // Notes and the map (ADR-0075): the pages at rest and every state a person reaches (notes-parity.ts).
  ...NOTES_SCREENS,
  // Analysis (ADR-0061, 0062, 0064, 0073): the notebook at rest and in the states of notebook.html, the outputs, the keys and the first use.
  { screen: "script", mockup: "analysis.html", route: "#/notebook" },
  ...SCRIPT_STATES.map((state) => ({ screen: `script ${state}`, mockup: "analysis.html", route: "#/notebook", mockupHash: `#${state}` })),
  { screen: "notebook", mockup: "notebook.html", route: "#/notebook" },
  ...NOTEBOOK_STATES.map((state) => ({ screen: `notebook ${state}`, mockup: "notebook.html", route: "#/notebook", mockupHash: `#${state.replace("-dialog", "")}` })),
  { screen: "notebook output", mockup: "notebook-output.html", route: "#/notebook" },
  { screen: "notebook keys", mockup: "notebook-keys.html", route: "#/notebook" },
  { screen: "notebook first-use", mockup: "notebook-first-use.html", route: "#/notebook" },
  ...CARRIED_STATES.map((state) => ({ screen: `notebook ${state}`, mockup: "notebook-first-use.html", route: "#/notebook", mockupHash: `#${state}` })),
  // The same place with one grounded turn in the Agent tab (ADR-0029 amendment 13): the tab is the mockup's own.
  { screen: "notebook grounded", mockup: "agent-dock-grounded.html", route: "#/notebook" },
  // Claims (ledger.html) and the Agent (agent.html): ledger-parity.ts and agent-parity.ts have the states and how a person reaches them.
  ...PLACE_SCREENS.map(({ screen, mockup, mockupHash, route }) => ({ screen, mockup, mockupHash, route })),
  { screen: "environments", mockup: "environments.html", route: "#/environments" },
  ...ENVIRONMENT_STATES.map((state) => ({ screen: `environments ${state}`, mockup: "environments.html", route: "#/environments", mockupHash: `#${state}` })),
  ...SETTINGS_STATES,
  // The reader (ADR-0056): reader-parity.ts has the states and how a person reaches them.
  ...READER_SCREENS,
];
/**
 * Pages again with no model set up (`?model=none` of every mockup, ADR-0075 amendment of 2026-12-24): what needs the agent is not
 * there, and its places say what they need. They take the allowances of the page, and their own beside them.
 */
const NO_MODEL = [
  "agent empty", "claims C-011", "claims menu-check", "claims agent", "claims comments", "problems", "problems menu-more", "problems empty", "reviewer-panel answer",
  "library", "keywords", "keywords empty", "taxonomy empty", "keyword review empty", "discover start", "discover works", "discover more",
  "files text agent", "files text menu-text", "files table menu-cell", "files tree-menu", "files chart axes-empty", "files manuscript review", "files manuscript comment",
  "check not-run", "check write-list", "check list", "notes", "notes note", "map", "map note", "notebook", "notebook agent", "notebook menu-cell", "script agent",
  "environments", "reader", "reader selection", "reader figure", "reader extract equation",
] as const;
/** The screens of work that goes on, which ends on its own while the page is compared; and of the check of a manuscript, where opening a part closes the others. */
const AS_FOUND = /(^check .*|running|installing|adding|asking|new-colab|building|building-first|writing-checking|scan reading|citing reading|zotero reading)$/;
/** Opens every fold, so that what is in it is compared too; which of them were closed is part of the page, and is kept. */
async function openFolds(page: Page): Promise<void> {
  for (let depth = 0; depth < 6; depth++) {
    const opened = await page.evaluate(() => {
      const closed = [...document.querySelectorAll<HTMLDetailsElement>("details:not([open])")].filter((fold) => fold.checkVisibility());
      for (const fold of closed) {
        fold.dataset.parityShut = "";
        fold.open = true;
      }
      return closed.length;
    });
    if (opened === 0) return;
    // What is asked for when a fold opens has to be there. "networkidle" does not say it: it is kept from the first load.
    await expect(page.locator("details[data-parity-shut] p.meta", { hasText: /^Looking…$/ })).toHaveCount(0, { timeout: 15_000 });
  }
  throw new Error("There are folds in folds that were not opened");
}

/** What the server says of an agent that never had a model. */
async function stubNoModel(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const { id, method } = route.request().postDataJSON() as { id: string; method: string };
    // The server lists then only the conversations of other programs, and there are none here.
    if (method === "agent.sessions") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ id, ok: true, result: { sessions: [] } }) });
    if (method !== "agent.status") return route.fallback();
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ id, ok: true, result: { available: false, setUp: false, reason: "No agent is connected." } }) });
  });
}
const withoutModel = NO_MODEL.map((name) => {
  const page = screens.find(({ screen }) => screen === name);
  if (page === undefined || !("route" in page)) throw new Error(`No parity screen is called ${name}`);
  return { ...page, model: "none" as const };
});
const titleOf = (pair: { screen: string; model?: unknown }) => (pair.model === undefined ? pair.screen : `${pair.screen} with no model`);
const output = join(root, "tests/ui/test-results");
interface Result { screen: string; theme: string; status: string; missing: number; extra: number; unavailable: number; honestUnavailable: HonestUnavailable[]; differences: Difference[]; error?: string }

function report(): void {
  mkdirSync(output, { recursive: true });
  const results: Result[] = readdirSync(output, { recursive: true }).filter((file) => String(file).endsWith("parity-result.json")).map((file) => JSON.parse(readFileSync(join(output, String(file)), "utf8")));
  results.sort((a, b) => a.screen.localeCompare(b.screen) || a.theme.localeCompare(b.theme));
  const lines = ["# Mockup structural parity", "", "Counts include state, icon and ordering differences. This is not visual parity evidence.", "", "| Screen | Theme | Status | Missing | Extra | Unavailable (honest) |", "| --- | --- | --- | ---: | ---: | ---: |", ...results.map((r) => `| ${r.screen} | ${r.theme} | ${r.status} | ${r.missing} | ${r.extra} | ${r.unavailable} |`)];
  for (const result of results) {
    lines.push("", `## ${result.screen} (${result.theme})`, "", "| Kind | Item |", "| --- | --- |");
    for (const diff of result.differences) lines.push(`| ${diff.kind} | ${diff.item.replaceAll("|", "\\|").replaceAll("\n", " ")} |`);
    lines.push("", `### unavailable (honest) — ${result.unavailable}`, "", "| Item | Reason |", "| --- | --- |");
    for (const entry of result.honestUnavailable) lines.push(`| ${entry.item.replaceAll("|", "\\|").replaceAll("\n", " ")} | ${entry.reason.replaceAll("|", "\\|").replaceAll("\n", " ")} |`);
    if (result.error) lines.push("", `Error: ${result.error}`);
  }
  writeFileSync(join(output, "parity-report.json"), `${JSON.stringify({ screens: results }, null, 2)}\n`);
  writeFileSync(join(output, "parity-report.md"), `${lines.join("\n")}\n`);
  console.table(results.map(({ screen, theme, status, missing, extra, unavailable }) => ({ screen, theme, status, missing, extra, unavailable })));
}

test.afterAll(() => report());
const extraApps: { close(): Promise<void>; release?(): void }[] = [];
test.afterEach(async () => { for (const app of extraApps.splice(0)) { app.release?.(); await app.close(); } });

/** The Library pages whose mockups draw the side panel's "Documents to review" row with its waiting chip (14). */

test("Literature parity seed matches the manager path and import preview", async ({ app }) => {
  await seedLiteratureParity(app, { includeImport: true });
  const libraries = await app.call("library.libraries", {}) as {
    path: { id: string; status: string }[];
    registered: { id: string; status: string }[];
  };
  expect(libraries.path.map((entry) => entry.id)).toEqual(["thesis", "lab-shared", "personal-notes"]);
  expect(libraries.path.at(-1)?.status).toBe("missing");
  expect(libraries.registered.find((entry) => entry.id === "archive-2019")?.status).toBe("ok");
  expect(libraries.path.map((entry) => entry.id)).not.toContain("archive-2019");
  const preview = await app.call("import.folder.preview", { folder: "papers", libraryId: "thesis" }) as {
    pdfs: number; nonPdf: number; alreadyKnown: number;
  };
  expect(preview).toMatchObject({ pdfs: 52, nonPdf: 4, alreadyKnown: 2, online: false });
});

// Reuse the existing offline scripted driver so Agent is compared as an open
// session, not an unrelated no-provider empty state.
test.use({ agent: JSON.parse(readFileSync(join(root, "packages/workbench-server/src/fixtures/agent-demo.json"), "utf8")) });

for (const pair of [...screens, ...withoutModel]) {
  if (!("route" in pair)) continue;
  const noModel = "model" in pair;
  // The agent screen replays its own script, so that the session is the one agent.html draws.
  const placed = PLACE_SCREENS.find(({ screen }) => screen === pair.screen);
  const script = placed?.script !== undefined ? placed.script : pair.screen === "notebook grounded" ? groundedParityScript
    : pair.screen === "notebook ask" ? notebookAgent(ASK_RUN) : pair.screen === "notebook ask-edit" ? notebookAgent(ASK_EDIT) : pair.screen === "script ask" ? notebookAgent(ASK_RUN_SCRIPT) : pair.screen === "script ask-edit" ? notebookAgent(ASK_EDIT_SCRIPT) : pair.screen === "script ask-moved" ? notebookAgent(ASK_MOVED_SCRIPT) : pair.screen === "script ask-new" ? notebookAgent(ASK_NEW_SCRIPT) : /^(notebook|script)/.test(pair.screen) ? notebookAgent() : undefined;
  const group = (register: () => void) => ([...CHART_SCREENS, ...FIGURE_SCREENS].find(({ screen }) => screen === pair.screen)?.offline === true ? test.describe("no model", () => { test.use({ agent: undefined }); register(); }) : script === undefined ? register() : test.describe("agent session", () => { test.use({ agent: script }); register(); }));
  group(() => test(`parity ${titleOf(pair)}`, async ({ page, app: shared, browser }, info) => {
    // Discover needs sources that answer and an agent: its own app.
    const discoverState = DISCOVER_STATES[pair.screen];
    // The search model is not on this computer; the mockups offer it under an answer in one state only.
    if (pair.screen !== "agent meaning") await page.addInitScript(() => localStorage.setItem("kinquiria.meaning-offer", "later"));
    const library = libraryState(pair.screen);
    const vocabulary = vocabularyState(pair.screen);
    // The pages of the Library draw the same side panel, and their states share the allowances of the page.
    const ofLibrary = library ?? vocabulary;
    const reader = READER_STATES[pair.screen];
    const notes = NOTES_STATES[pair.screen] !== undefined;
    // The reference that is read was completed before (reader.html), so its sources know it.
    const sources = reader === undefined ? library?.sources : "nothing";
    const app = sources !== undefined ? await startWithSources(sources) : discoverState === undefined ? shared : await startDiscoverApp();
    if (sources !== undefined) extraApps.push({ close: () => app.close(), release: () => {} });
    if (discoverState !== undefined) {
      extraApps.push({ close: () => app.close() });
      if (discoverState.route.endsWith("build")) await seedDiscoverVocabulary(app);
      else await seedPanelCounts(app);
      await seedDiscoverParity(app, pair.screen === "discover new", pair.screen === "discover coverage untried");
      await seedInboxParity(app);
    }
    // The vocabulary fixture imports hundreds of sources through the server before the page opens: about 2 minutes on a loaded machine, as long as the default timeout.
    if (vocabulary?.page === "vocabulary map") test.setTimeout(300_000);
    if (vocabulary !== undefined) await seedVocabulary(app, vocabulary);
    if (/^(notebook|script|environments)/.test(pair.screen)) await seedAnalysis(app, pair.screen);
    await placed?.seed(app);
    const filesScreen: (typeof FILES_SCREENS)[number] | (typeof CHART_SCREENS)[number] | (typeof FIGURE_SCREENS)[number] | (typeof LEAN_SCREENS)[number] | undefined = [...FILES_SCREENS, ...CHART_SCREENS, ...FIGURE_SCREENS, ...LEAN_SCREENS].find(({ screen }) => screen === pair.screen);
    if (filesScreen !== undefined) await seedFilesProject(app, "large" in filesScreen ? filesScreen.large : false);
    // The dock of Files draws the model that answers.
    if (/^(files (text|manuscript)|check|reader) agent$/.test(pair.screen)) await app.call("routing.set", { scope: "project", kind: "conversation", model: { provider: "anthropic", id: "claude-sonnet", family: "claude" }, thinking: "medium" });
    // Every Library mockup, and the reader's, draws the side panel's Documents to review chip with 14 waiting.
    if (ofLibrary !== undefined || reader !== undefined) await seedInboxParity(app);
    if (pair.screen.startsWith("Settings")) await seedSettingsParity(app, pair.screen);
    const manuscriptScreen = MANUSCRIPT_SCREENS.find(({ screen }) => screen === pair.screen);
    if (manuscriptScreen !== undefined) {
      await seedManuscript(app, manuscriptScreen.seed);
      if (!manuscriptScreen.noTool) await fakeLatexmk(app, "built");
    }
    const submissionScreen = SUBMISSION_SCREENS.find(({ screen }) => screen === pair.screen);
    if (submissionScreen !== undefined) await seedManuscript(app, { grammar: "missing", proposals: false });
    if (library?.page === "library manager" || library?.page === "folder import") {
      await seedLiteratureParity(app, { includeImport: library.page === "folder import" });
    }
    if (library?.page === "library") await seedReference(app);
    // Every Library mockup draws the same side panel, with a count on Suggestions and on Taxonomy.
    if (library !== undefined || reader !== undefined) await seedPanelCounts(app);
    const result: Result = { screen: titleOf(pair), theme: info.project.name, status: "error", missing: 0, extra: 0, unavailable: 0, honestUnavailable: [], differences: [] };
    const server = await startServer();
    const context = await browser.newContext({ colorScheme: info.project.name === "dark" ? "dark" : "light", viewport: { width: WIDE, height: Number(process.env.PARITY_HEIGHT ?? 900) }, reducedMotion: "reduce", serviceWorkers: "block" });
    try {
      const allowlist = validateAllowlist(JSON.parse(readFileSync(join(root, "tests/ui/parity-allowlist.json"), "utf8")));
      expect(allowlist.filter((entry) => ![...screens, ...withoutModel].some((s) => titleOf(s) === entry.screen && "route" in s) && !STARTUP_PARITY_STATES.some((state) => state === entry.screen)), "allowances for unknown or unbuilt screens are stale").toEqual([]);
      const blocked: string[] = [];
      await guardNetwork(context, server.origin, blocked);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/${pair.mockup}?theme=${info.project.name}${noModel ? "&model=none" : ""}${"mockupHash" in pair ? pair.mockupHash : ""}`, { waitUntil: "networkidle" });
      await mockup.evaluate(() => document.fonts.ready);
      await placed?.mock?.(mockup);
      const seen = await watch(page, app.origin);
      await page.addInitScript((theme) => { localStorage.setItem("gs-theme", theme); }, info.project.name);
      await page.emulateMedia({ colorScheme: info.project.name === "dark" ? "dark" : "light" });
      // PARITY_HEIGHT makes both pages tall, so a long page is photographed whole.
      if (process.env.PARITY_HEIGHT) await page.setViewportSize({ width: WIDE, height: Number(process.env.PARITY_HEIGHT) });
      if (pair.screen === "notebook grounded") {
        await app.call("routing.set", { scope: "project", kind: "conversation", model: { provider: "anthropic", id: "claude-sonnet", family: "claude" }, thinking: "medium" });
        await startGroundedFromTheDock(page);
      }
      if (filesScreen !== undefined || manuscriptScreen !== undefined || submissionScreen !== undefined) await stubDesktopSession(page, app.fixture.projectDir, "Blade fatigue study");
      await filesScreen?.prepare?.(page, app);
      // The seeds need an agent that answers (a review, a session that wrote a cell); the page is told afterwards that no model was set up.
      if (noModel) await stubNoModel(page);
      // The mark and the project of the title bar are links in the desktop application.
      if (ofLibrary !== undefined || placed !== undefined || discoverState !== undefined || reader !== undefined) await stubDesktopSession(page, app.fixture.projectDir, "Blade fatigue study");
      if (reader !== undefined) await openReaderState(page, app, reader);
      else if (notes) await openNotesState(page, app, pair.screen);
      else await openApp(page, app, pair.route);
      await page.evaluate((theme) => document.documentElement.setAttribute("data-theme", theme), info.project.name);
      if (vocabulary !== undefined) {
        await openVocabularyPage(page, app, vocabulary);
      } else if (library !== undefined) {
        await openLibraryPage(page, library.page);
        await library.state?.drive(page, app);
      } else if (filesScreen !== undefined) {
        await filesScreen.open(page, app);
      } else if (manuscriptScreen !== undefined) {
        await manuscriptScreen.open(page, app);
      } else if (submissionScreen !== undefined) {
        await submissionScreen.open(page);
      } else if (pair.screen === "notebook grounded") {
        await askGroundedInTheDock(page);
      } else if (noModel && /^(notebook|script) agent$/.test(pair.screen)) {
        // There is nothing to ask: the tab itself is what is compared.
        if (pair.screen.startsWith("script")) await driveScript(page, "");
        else await driveNotebook(page, app, "");
        await page.getByRole("complementary", { name: "Dock" }).getByRole("tab", { name: "Agent" }).click();
      } else if (pair.screen.startsWith("script")) {
        await driveScript(page, pair.screen.slice("script ".length));
      } else if (pair.screen.startsWith("notebook")) {
        await driveNotebook(page, app, pair.screen.slice("notebook ".length));
      } else if (pair.screen.startsWith("environments")) {
        await driveEnvironments(page, app, pair.screen.slice("environments ".length));
      } else if (placed !== undefined) {
        await placed.open(page, app);
      } else if (pair.screen.startsWith("Settings")) {
        await driveSettings(page, pair.screen, () => changeByHand(app, "from two batches", "from three batches"));
      } else if (discoverState !== undefined) {
        await openDiscoverParity(page, mockup, discoverState, app);
      }
      // A message that comes and goes on its own is not part of these pages; on a slow computer it is still there.
      if (placed !== undefined || pair.screen.startsWith("environments")) await page.addStyleTag({ content: ".workbench > .toasts { display: none; }" });
      await page.evaluate(() => document.fonts.ready);
      // PARITY_SHOTS=<dir> saves the app and the mockup for a person to look at side by side.
      if (process.env.PARITY_SHOTS) {
        const slug = titleOf(pair).replaceAll(" ", "-");
        // A page that opens scrolled (the reader is on page 2) is compared as it is.
        if (!/^(reader|notebook|script|notes|map|Settings|deposit)/.test(pair.screen)) await page.evaluate(() => { for (const element of document.querySelectorAll("*")) if (element.scrollTop > 0) element.scrollTop = 0; });
        // The app's page is the one in front, as it is for a person: a page behind draws no focus ring.
        await page.bringToFront();
        // A key press tells the page the last input was the keyboard, as it was for the person who pressed Ctrl+W: the focus ring is drawn.
        if (/^files (?:close|delete|save|rename|media leave)/.test(pair.screen)) await page.keyboard.press("Shift");
        await page.screenshot({ path: join(process.env.PARITY_SHOTS, `${slug}-app-${info.project.name}.png`) });
        await mockup.screenshot({ path: join(process.env.PARITY_SHOTS, `${slug}-mockup-${info.project.name}.png`) });
      }
      // After the pictures, which show the screen as it is found. What is only for a moment would be gone by then.
      if (!AS_FOUND.test(pair.screen)) for (const side of [mockup, page]) await openFolds(side);
      const infoResult = await app.call("app.info", {}) as { projectName: string };
      const mock = await inventory(mockup, infoResult.projectName);
      const actual = await inventory(page, infoResult.projectName, { ...allMockupSymbols(), ...mock.symbols });
      if (pair.screen === "notebook grounded") {
        // The page around this dock, and the names of its tabs, are those of analysis.html, which has its own screens.
        const inDock = ({ region }: { region: string }) => region.startsWith('complementary "Dock"') && !region.includes("Dock panels");
        mock.items = mock.items.filter(inDock);
        actual.items = actual.items.filter(inDock);
      }
      const differences = compare(mock.items, actual.items, result.honestUnavailable);
      result.unavailable = result.honestUnavailable.length;
      // The states of Settings take the allowances of their page at rest, and their own beside them.
      const allowanceScreen = discoverState !== undefined ? "discover" : pair.screen.startsWith("Settings") ? pair.screen.split(" ").slice(0, 2).join(" ") : pair.screen.startsWith("notebook ") ? "notebook" : pair.screen.startsWith("script ") ? "script" : pair.screen.startsWith("environments ") ? "environments" : pair.screen.startsWith("manuscript versions ") ? "manuscript versions versions" : pair.screen.startsWith("check ") ? "check check" : pair.screen.startsWith("files figure ") ? "files figure panels" : pair.screen.startsWith("files lean ") ? "files lean proved" : (ofLibrary?.page ?? placed?.page ?? (reader !== undefined ? "reader" : notes ? pair.screen.split(" ")[0]! : pair.screen));
      // The states of the Analysis pages take the allowances of the page at rest, and their own beside them.
      const entries = ofLibrary?.state !== undefined || placed !== undefined || reader !== undefined || notes || /^(discover|notebook|script|environments|check|files figure|files lean|manuscript versions|Settings \w+) /.test(pair.screen) ? allowlist.map((entry) => (entry.screen === pair.screen || entry.screen === titleOf(pair) ? { ...entry, screen: allowanceScreen } : entry)) : allowlist.map((entry) => (entry.screen === titleOf(pair) ? { ...entry, screen: allowanceScreen } : entry));
      const checked = applyAllowlist(allowanceScreen, differences, entries);
      result.differences = checked.remaining;
      result.missing = checked.remaining.filter((d) => d.kind === "missing").length;
      result.extra = checked.remaining.filter((d) => d.kind === "extra").length;
      result.status = result.missing + result.extra ? "drift" : "match";
      await info.attach("parity-inventory", { body: JSON.stringify({ mock: mock.items, app: actual.items, differences, honestUnavailable: result.honestUnavailable, stale: checked.stale }, null, 2), contentType: "application/json" });
      expect.soft(noModel ? allowlist.filter((entry) => entry.screen === titleOf(pair) && checked.stale.some((stale) => stale.kind === entry.kind && stale.item === entry.item)) : allowanceScreen === pair.screen ? checked.stale : allowlist.filter((entry) => ((ofLibrary ?? placed) !== undefined || discoverState !== undefined) && entry.screen === pair.screen && checked.stale.some((stale) => stale.kind === entry.kind && stale.item === entry.item)), "stale parity allowances").toEqual([]);
      expect.soft(blocked, "mockup remote requests").toEqual([]);
      expect.soft(seen.forbidden, "app remote requests").toEqual([]);
      expect(checked.remaining.map((d) => `${d.kind}: ${d.item}`), `Structural drift: ${titleOf(pair)} (${info.project.name})`).toEqual([]);
    } catch (error) {
      if (result.status === "error") result.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      // The running build of files-manuscript.html#building is held by a stand-in until it is let go.
      if (pair.screen === "files manuscript building") await release(app);
      mkdirSync(info.outputDir, { recursive: true });
      writeFileSync(info.outputPath("parity-result.json"), JSON.stringify(result));
      await context.close();
      await server.close();
    }
  }));
}

// Mutations affect only disposable browser DOMs: no mockup, app source or baseline
// is ever rewritten. A zero-diff comparison must become a real missing/extra item.
test("parity detector mutations and data boundaries", async ({ page }) => {
  await page.setContent('<header><button aria-label="Keep">Keep</button><button aria-label="Remove">Remove</button></header><main aria-label="Workspace"><h1>Records 24</h1><table><thead><tr><th scope="col">Title</th></tr></thead><tbody><tr><td><button>Demo A</button></td></tr></tbody></table><ul aria-label="Records"><li><button>Demo B</button></li></ul></main>');
  const baseline = (await inventory(page, "Fixture")).items;
  expect(compare(baseline, baseline)).toEqual([]);
  expect(baseline.some((i) => i.role === "columnheader" && i.name === "Title")).toBe(true);
  expect(baseline.some((i) => i.name.startsWith("Demo"))).toBe(false);
  expect(baseline.some((i) => i.role === "list")).toBe(true);
  await page.setContent('<main aria-label="Settings"><ul aria-label="Package sources"><li><button role="switch" aria-checked="true">Use PyPI</button></li></ul><table aria-label="Tools and packages"><tbody><tr><td><button>Install TeX</button></td></tr></tbody></table></main>');
  const settings = (await inventory(page, "Fixture")).items;
  expect(settings.some((i) => i.name === "Use PyPI")).toBe(true);
  expect(settings.some((i) => i.name === "Install TeX")).toBe(true);
  await page.setContent('<header><button aria-label="Keep">Keep</button><button aria-label="Remove">Remove</button></header><main aria-label="Workspace"><h1>Records 24</h1><table><thead><tr><th scope="col">Title</th></tr></thead><tbody><tr><td><button>Different demo</button></td></tr></tbody></table><ul aria-label="Records"><li><button>Different demo</button></li></ul></main>');
  expect(compare(baseline, (await inventory(page, "Fixture")).items)).toEqual([]);
  await page.evaluate(() => { const button = document.createElement("button"); button.textContent = "Fake parity probe"; document.querySelector("header")!.append(button); });
  const mutated = (await inventory(page, "Fixture")).items;
  expect(compare(mutated, baseline)).toContainEqual(expect.objectContaining({ kind: "missing", item: expect.stringContaining('button "Fake parity probe"') }));
  expect(compare(baseline, mutated)).toContainEqual(expect.objectContaining({ kind: "extra", item: expect.stringContaining('button "Fake parity probe"') }));
  await page.getByRole("button", { name: "Remove", exact: true }).evaluate((el) => el.remove());
  expect(compare(baseline, (await inventory(page, "Fixture")).items)).toContainEqual(expect.objectContaining({ kind: "missing", item: expect.stringContaining('button "Remove"') }));
  expect(() => validateAllowlist([{ screen: "library", kind: "extra", item: "probe", adr: "", reason: "probe" }])).toThrow();
  expect(() => validateAllowlist([{ screen: "library", kind: "extra", item: "probe", adr: "docs/decisions/0013-desktop-workbench.md#nonexistent-heading", reason: "probe" }])).toThrow();
  expect(() => validateAllowlist([{ screen: "library", kind: "extra", item: "probe", adr: "docs/decisions/9999-no-such-decision.md#context", reason: "probe" }])).toThrow();
  const entry = { screen: "library", kind: "extra" as const, item: "probe", adr: "docs/decisions/0013-desktop-workbench.md#decision-18", reason: "Test only" };
  expect(validateAllowlist([entry])).toEqual([entry]);
  expect(applyAllowlist("library", [], [entry]).stale).toEqual([entry]);
  expect(applyAllowlist("library", [{ kind: "extra", item: "probe" }], [entry]).remaining).toEqual([]);
});

test("parity detector treats a count or version badge on an unavailable row as data", async ({ page }) => {
  await page.setContent('<nav aria-label="Vocabulary"><a href="#">Keywords 318</a><a href="#">Taxonomy v3</a></nav>');
  const mock = (await inventory(page, "Fixture")).items;
  await page.setContent('<nav aria-label="Vocabulary"><a href="#" aria-disabled="true" title="Keywords: not yet available">Keywords</a><a href="#" aria-disabled="true" title="Taxonomy: not yet available">Taxonomy</a></nav>');
  const unavailable: { item: string; reason: string }[] = [];
  expect(compare(mock, (await inventory(page, "Fixture")).items, unavailable)).toEqual([]);
  expect(unavailable).toHaveLength(2);
  // An enabled row that lost its badge, or a renamed one, is still a difference.
  await page.setContent('<nav aria-label="Vocabulary"><a href="#">Keywords</a><a href="#">Taxonomy</a></nav>');
  expect(compare(mock, (await inventory(page, "Fixture")).items)).not.toEqual([]);
  await page.setContent('<nav aria-label="Vocabulary"><a href="#" aria-disabled="true" title="Not yet available">Vocabulary map</a><a href="#" aria-disabled="true" title="Not yet available">Taxonomy</a></nav>');
  expect(compare(mock, (await inventory(page, "Fixture")).items)).not.toEqual([]);
});

test("parity detector honest unavailable controls", async ({ page }) => {
  await page.setContent('<main aria-label="Settings"><button>Send a test notification</button></main>');
  const mock = (await inventory(page, "Fixture")).items;
  for (const markup of [
    '<button aria-disabled="true" title="Not yet available: notification service is missing">Send a test notification</button>',
    '<button disabled aria-describedby="reason">Send a test notification</button><p id="reason">Not available: notification service is missing</p>',
    '<button disabled aria-description="Not yet available: notification service is missing">Send a test notification</button>',
  ]) {
    await page.setContent(`<main aria-label="Settings">${markup}</main>`);
    const unavailable: { item: string; reason: string }[] = [];
    expect(compare(mock, (await inventory(page, "Fixture")).items, unavailable)).toEqual([]);
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0]).toEqual({
      item: expect.stringContaining('button "Send a test notification"'),
      reason: expect.stringMatching(/not (yet )?available/i),
    });
  }
  for (const markup of [
    '<button aria-disabled="true">Send a test notification</button>',
    '<button disabled title="Waiting for service">Send a test notification</button>',
    '<button aria-disabled="true" title="Not yet available">Renamed notification</button>',
    '<button role="link" aria-disabled="true" title="Not yet available">Send a test notification</button>',
    '<button disabled title="Not yet available"><svg><circle cx="5" cy="5" r="2"/></svg>Send a test notification</button>',
    '<button disabled aria-expanded="true" title="Not yet available">Send a test notification</button>',
  ]) {
    await page.setContent(`<main aria-label="Settings">${markup}</main>`);
    const unavailable: { item: string; reason: string }[] = [];
    const differences = compare(mock, (await inventory(page, "Fixture")).items, unavailable);
    expect(differences.map((d) => d.kind)).toEqual(["missing", "extra"]);
    expect(unavailable).toEqual([]);
  }
  // The exception must not erase ordering drift among otherwise matching controls.
  await page.setContent('<main><button>First</button><button>Second</button></main>');
  const ordered = (await inventory(page, "Fixture")).items;
  await page.setContent('<main><button>Second</button><button disabled title="Not available">First</button></main>');
  const unavailable: { item: string; reason: string }[] = [];
  expect(compare(ordered, (await inventory(page, "Fixture")).items, unavailable).map((d) => d.item)).toEqual([
    expect.stringContaining("ordering in"), expect.stringContaining("ordering in"),
  ]);
  expect(unavailable).toHaveLength(1);
});

test("parity detector on real mockup and app DOM mutations", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext();
  try {
    const blocked: string[] = [];
    await guardNetwork(context, server.origin, blocked);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/library.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    const original = (await inventory(mockup, "Fixture")).items;
    await mockup.evaluate(() => {
      const probe = document.createElement("button");
      probe.id = "parity-mutation-probe";
      probe.textContent = "Fake parity probe";
      document.querySelector("header")!.append(probe);
    });
    const changed = (await inventory(mockup, "Fixture")).items;
    const missing = compare(changed, original);
    expect(missing).toContainEqual(expect.objectContaining({ kind: "missing", item: expect.stringContaining('button "Fake parity probe"') }));
    expect(() => expect(missing).toEqual([])).toThrow();
    await mockup.locator("#parity-mutation-probe").evaluate((el) => el.remove());
    expect(compare(original, (await inventory(mockup, "Fixture")).items)).toEqual([]);
    await watch(page, app.origin);
    await openApp(page, app);
    const before = (await inventory(page, "Fixture")).items;
    // Hide and restore an actual app control, without editing the other worker's UI.
    const button = page.locator("header button").first();
    const previous = await button.getAttribute("style");
    try {
      await button.evaluate((el) => { el.style.display = "none"; });
      const removed = compare(before, (await inventory(page, "Fixture")).items);
      expect(removed.some((d) => d.kind === "missing" && d.item.startsWith("button "))).toBe(true);
      expect(() => expect(removed).toEqual([])).toThrow();
    } finally {
      await button.evaluate((el, style) => { if (style === null) el.removeAttribute("style"); else el.setAttribute("style", style); }, previous);
    }
    expect(compare(before, (await inventory(page, "Fixture")).items)).toEqual([]);
    expect(blocked).toEqual([]);
  } finally {
    await context.close();
    await server.close();
  }
});
