import { chmod, mkdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { binOf } from "./manuscript-build-fake.ts";
import { installWord } from "./manuscript-parity.ts";
import type { LibraryApp } from "./library-app.ts";
import { NOW } from "../../../packages/workbench-server/src/test-support.ts";

/** The pages of Settings and their states: the mockup's address, the folds a person opens, and what they press. */
interface SettingsState {
  readonly screen: string;
  readonly mockup: string;
  readonly route: string;
  readonly mockupHash?: string;
  readonly folds?: readonly string[];
  readonly press?: string | RegExp;
  /** An item of the menu the press opened. */
  readonly item?: string;
}
export const SETTINGS_STATES: readonly SettingsState[] = [
  { screen: "Settings models", mockup: "settings-models.html", route: "#/settings/models" },
  { screen: "Settings models none", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#none" },
  { screen: "Settings models usage", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#usage-rows", folds: ["usage-rows"] },
  { screen: "Settings models outside", mockup: "settings-models.html", route: "#/settings/models/outside", mockupHash: "#outside-on" },
  { screen: "Settings models connect", mockup: "settings-models.html", route: "#/settings/models/connect", mockupHash: "#dlg-connect" },
  { screen: "Settings models any", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#models-any", press: /^Models for any work/ },
  { screen: "Settings models memory", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#memory", folds: ["adv", "memory"] },
  { screen: "Settings models memory edit", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#dlg-memory&memory", folds: ["adv", "memory"], press: /^More for Batch B2 was cured at 60/, item: "Edit…" },
  { screen: "Settings models memory new", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#dlg-remind&memory", folds: ["adv", "memory"], press: "Add a reminder…" },
  { screen: "Settings models memory delete", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#dlg-forget&memory", folds: ["adv", "memory"], press: "Delete all…" },
  { screen: "Settings models memory off", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#memory-off", folds: ["adv", "memory"] },
  { screen: "Settings models memory missing", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#memory-missing", folds: ["adv", "memory"] },
  { screen: "Settings models analysis", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#models-analysis", press: /^Models for analysis/ },
  { screen: "Settings models reviewing", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#models-reviewing", press: /^Models for reviewing/ },
  { screen: "Settings models judging", mockup: "settings-models.html", route: "#/settings/models", mockupHash: "#models-judging", press: /^Models for judging/ },
  { screen: "Settings models find", mockup: "settings-models.html", route: "#/settings/models/plugins", mockupHash: "#plugins" },
  { screen: "Settings models failed", mockup: "settings-models.html", route: "#/settings/models/plugins", mockupHash: "#plugin-failed" },
  { screen: "Settings project", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#details", folds: ["adv", "details"] },
  { screen: "Settings project conflict", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#conflict" },
  { screen: "Settings project long", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#long" },
  { screen: "Settings project broken", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#broken" },
  { screen: "Settings project voice", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#voice&written-sections", folds: ["written-sections"] },
  { screen: "Settings project voice own", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#voice-own&written-sections-own", folds: ["written-sections"] },
  { screen: "Settings project voice follows", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#voice-follows" },
  { screen: "Settings project voice few", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#voice-few" },
  { screen: "Settings project voice texts", mockup: "settings-project.html", route: "#/settings/project", mockupHash: "#voice-texts", press: "Learn from texts…" },
  { screen: "Settings sources", mockup: "settings-sources.html", route: "#/settings/sources" },
  { screen: "Settings sources model", mockup: "settings-sources.html", route: "#/settings/sources", mockupHash: "#meaning=confirm", press: "Download the search model…" },
  { screen: "Settings sources key", mockup: "settings-sources.html", route: "#/settings/sources", mockupHash: "#dlg-key", press: "Add a key for Scopus" },
  { screen: "Settings sources advanced", mockup: "settings-sources.html", route: "#/settings/sources", mockupHash: "#terms&publishers", folds: ["adv", "terms", "publishers"] },
  { screen: "Settings sources connectors", mockup: "settings-sources.html", route: "#/settings/sources", mockupHash: "#connected&connectors", folds: ["adv", "connectors"] },
  { screen: "Settings sources connector web", mockup: "settings-sources.html", route: "#/settings/sources", mockupHash: "#connectors&dlg-mcp&mcp=web", folds: ["adv", "connectors"], press: "Add a connector…" },
  { screen: "Settings sources connector here", mockup: "settings-sources.html", route: "#/settings/sources", mockupHash: "#connectors&dlg-mcp&mcp=here", folds: ["adv", "connectors"], press: "Add a connector…" },
  { screen: "Settings notebooks", mockup: "settings-notebooks.html", route: "#/settings/notebooks" },
  { screen: "Settings notebooks advanced", mockup: "settings-notebooks.html", route: "#/settings/notebooks", mockupHash: "#mirror", folds: ["adv", "mirror"] },
  { screen: "Settings latex", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&latex-tools", folds: ["adv", "latex-tools"] },
  { screen: "Settings latex ignored", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&dlg-ignored", press: "See them…" },
  { screen: "Settings latex words", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&dlg-words", press: "See the words…" },
  { screen: "Settings latex none", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#none&ltex=missing" },
  { screen: "Settings latex steps", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#none&dlg-steps", press: "Show how…" },
  { screen: "Settings latex both", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#both&tectonic=ready" },
  { screen: "Settings latex managed", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#managed&tectonic=ready&tectonic-cache", folds: ["adv", "tectonic-cache"] },
  { screen: "Settings appearance", mockup: "settings-appearance.html", route: "#/settings/appearance" },
  { screen: "Settings appearance large", mockup: "settings-appearance.html", route: "#/settings/appearance", mockupHash: "#large" },
  { screen: "Settings appearance classics", mockup: "settings-appearance.html", route: "#/settings/appearance", mockupHash: "#classics", folds: ["adv", "more-schemes"] },
  { screen: "Settings notifications", mockup: "settings-notifications.html", route: "#/settings/notifications" },
  { screen: "Settings notifications advanced", mockup: "settings-notifications.html", route: "#/settings/notifications", mockupHash: "#channels&days&long-tasks", folds: ["adv", "channels", "days", "long-tasks"] },
  { screen: "Settings permissions", mockup: "settings.html", route: "#/settings/permissions" },
  { screen: "Settings permissions open", mockup: "settings.html", route: "#/settings/permissions", mockupHash: "#not-isolated&dlg-isolate", press: "Show how to fix it…" },
  { screen: "Settings permissions forbidden", mockup: "settings.html", route: "#/settings/permissions", mockupHash: "#forbidden&dlg-allow", press: "Show how to fix it…" },
  { screen: "Settings about", mockup: "settings-about.html", route: "#/settings/about", mockupHash: "#more-tools&licences", folds: ["adv", "more-tools", "licences"] },
  { screen: "Settings about clean", mockup: "settings-about.html", route: "#/settings/about", mockupHash: "#dlg-clean", press: /^Clean up/ },
  { screen: "Settings about update", mockup: "settings-about.html", route: "#/settings/about", mockupHash: "#update", press: "Check for updates" },
];

/** Claude Code is let in, and uses these tools. */
export async function workFromOutside(app: LibraryApp, tools: readonly string[]): Promise<void> {
  await app.call("agent.outside.set", { does: "suggests", hidden: [] });
  let answered: () => void = () => {};
  const peer = app.server.outside(() => answered(), "claude-code");
  for (const name of tools)
    await new Promise<void>((resolve) => {
      answered = resolve;
      peer.receive(JSON.stringify({ jsonrpc: "2.0", id: name, method: "tools/call", params: { name, arguments: {} } }));
    });
}

/** Puts reminders in what the agent remembers. */
export function remember(app: LibraryApp, titles: readonly string[]): void {
  titles.forEach((title, at) => app.memory.observations.push({ id: at + 1, sync_id: `obs-${at + 1}`, type: at === 2 ? "person" : "preference", title, content: title, updated_at: "2026-10-23 09:00:00" }));
}

/** `project.yaml` of settings-project.html and its states. */
export async function seedProject(app: LibraryApp, screen = ""): Promise<void> {
  const about = "How spectrum loading shortens the life of GFRP blades. Coupons from two batches and a finite element model of the root.";
  const text = {
    schema: "kinquiria.project/1",
    project: { ...(screen.endsWith("broken") ? {} : { title: "Fatigue of blades in glass fibre" }), description: screen.endsWith("long") ? `${about} `.repeat(20) : about, field: "Mechanics of composite materials", languages: ["en", "es"] },
    libraries: [{ id: "fatigue", name: "Fatigue of composites", description: "Papers of this project" }, { id: "lab", name: "Lab library", description: "Standards and test methods" }],
    conventions: { citation_style: "Harvard", notes: ["Stress in MPa and life in cycles, never normalised", "Batch B2 was cured at 60 °C: do not pool it with B1", "British spelling in the manuscript"] },
  };
  // JSON is YAML too.
  await writeFile(projectFile(app), JSON.stringify(text, null, 2));
}
export const projectFile = (app: LibraryApp): string => layoutPath(app.fixture.projectDir, "projectFile");
/** Another program changes a word of the file. */
export const changeByHand = async (app: LibraryApp, from: string, to: string): Promise<void> =>
  writeFile(projectFile(app), (await readFile(projectFile(app), "utf8")).replace(from, to));

/** The voice of the project as settings-project.html draws it: written, with too few texts, or with the texts to choose from. */
async function seedVoice(app: LibraryApp, state: "written" | "few" | "texts"): Promise<void> {
  const at = (day: number, hour: number, minute: number) => new Date(new Date().getFullYear(), 11, day, hour, minute).toISOString();
  const left = { id: "lab:S-0003", kind: "source", title: "A handbook of test methods", words: 0, used: false, leftOut: true, library: "lab", sourceId: "S-0003" };
  const learned = {
    at: at(20, 16, 40),
    own: { texts: state === "written" ? 2 : 0, least: 1, enough: state === "written", parts: {} },
    field: { texts: state === "few" ? 3 : 31, least: 5, enough: state !== "few", parts: {} },
    texts: state === "texts" ? [...["main.tex", "thesis-chapter-3.tex"].map((id) => ({ id, kind: "own", title: id, words: 1, used: true, leftOut: false })), left] : [],
    truncated: false,
  };
  const written = {
    text: "Sentences have about 22 words; most have between 15 and 30.\nParagraphs have about 110 words.\nAuthors are named in the sentence when their work is cited: the name is part of what is said.\nBritish spelling.",
    sections: {
      introduction: "It is written in the present tense.",
      methods: "The passive is the usual form: about 71 of every hundred sentences.\nIt is written in the past tense.",
      results: "It is written in the past tense.",
      discussion: "The first person is common: about 38 of every hundred sentences say we or our.",
    },
  };
  const nothing = { text: "", sections: {} };
  const record = {
    schemaVersion: 1, kind: "voice", manuscripts: state === "written" ? { "talk.tex": { text: "Short sentences, for slides.", sections: {} } } : {}, own: [], leftOut: [], learned,
    ...(state === "written"
      ? { version: 3, savedAt: at(21, 9, 0), ...written, earlier: [[1, at(18, 9, 12)], [2, at(20, 16, 40)]].map(([version, when]) => ({ version, at: when, ...written, manuscripts: {} })) }
      : { version: 0, ...nothing, earlier: [] }),
  };
  const file = layoutPath(app.fixture.projectDir, "applicationFolder", "voice.json");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(record));
  if (state !== "texts") return;
  // The texts the dialog lists are those of the mockup; which ones the fixture has decides nothing here.
  const words: Record<string, number> = { "main.tex": 4180, "thesis-chapter-3.tex": 9640 };
  const row = { libraryId: "main", libraryName: "Fatigue of composites", sourceId: "S-0001", citeKey: "key", pdf: "attached", searchable: "full_text", workKind: "article", attachments: [] };
  const rows = [
    { ...row, qualifiedRef: "main:S-0001", title: "Fatigue life prediction of composite joints under variable amplitude loading", firstAuthor: "Okonkwo, A.", year: 2019, venue: "International Journal of Fatigue" },
    { ...row, qualifiedRef: "main:S-0002", title: "Size effects in the static strength of adhesive joints", firstAuthor: "Brandt, L.", year: 2021, venue: "Journal of Adhesion" },
    { ...row, qualifiedRef: left.id, title: left.title, libraryName: "Lab library" },
  ];
  const handle = app.server.handle.bind(app.server);
  app.server.handle = async (request, ...rest) => {
    const { method, params } = request as { method: string; params: { path?: string; searchable?: string } };
    const answer = await handle(method === "voice.words" ? { ...(request as object), params: { path: app.fixture.manuscript } } : request, ...rest);
    if (!answer.ok) return answer;
    if (method === "manuscript.list") (answer.result as { files: object[] }).files = [];
    if (method === "voice.words") answer.result = { path: params.path, words: words[params.path ?? ""] };
    if (method === "library.sources" && params.searchable === "full_text") answer.result = { total: rows.length, rows };
    return answer;
  };
}

/** What the models used this month, as settings-models.html draws it: [kind of work, tokens, cost in dollars]. */
export async function seedUsage(app: LibraryApp, used: readonly (readonly [string, number, number?])[] = USED): Promise<void> {
  const folder = join(dirname(app.fixture.registry), "usage");
  await mkdir(folder, { recursive: true });
  // The clock of the tests (`NOW`) says the month.
  const at = NOW.toISOString();
  await writeFile(join(folder, `${at.slice(0, 7)}.jsonl`), used.map(([work, tokens, cost]) => `${JSON.stringify({ at, work, tokens, ...(cost === undefined ? {} : { cost }) })}\n`).join(""));
}
const USED = [["conversation", 4_820_000, 18.4], ["reviewing", 4_710_000, 14.37], ["reading", 2_350_000, 4.71], ["writing", 1_640_000, 6.38], ["searching", 1_100_000], ["analysis", 1_080_000, 3.5], ["judging", 400_000, 0.96]] as const;

/** The disk of settings-about.html: files with a size and nothing in them. Which pixi this computer has decides nothing here. */
export async function seedDisk(app: LibraryApp, ownPixi = false): Promise<void> {
  const data = dirname(app.fixture.registry);
  for (const [path, bytes] of [["environments/fatigue/packages", 6.4e9], ["tools/other/program", 0.5e9], ["downloads/packages/archives", 1.9e9], ["tools/tectonic/cache/bundle", 0.4e9]] as const) {
    await mkdir(dirname(join(data, path)), { recursive: true });
    await writeFile(join(data, path), "");
    await truncate(join(data, path), bytes);
  }
  const handle = app.server.handle.bind(app.server);
  app.server.handle = async (request, ...rest) => {
    const answer = await handle(request, ...rest);
    if ((request as { method: string }).method.startsWith("disk.") && answer.ok) (answer.result as { ownPixi: boolean }).ownPixi = ownPixi;
    // The mockup has pixi installed; the one of this computer, or its absence, is not the page's.
    if ((request as { method: string }).method === "startup.readiness" && answer.ok) {
      const { pixi } = answer.result as { pixi: { found: boolean; version?: string } };
      Object.assign(pixi, { found: true, version: pixi.version ?? "0.59.0" });
    }
    return answer;
  };
}

/** What the page of a state needs to show what its mockup shows. */
export async function seedSettingsParity(app: LibraryApp, screen: string): Promise<void> {
  if (screen.startsWith("Settings models")) {
    if (screen.endsWith("outside")) await workFromOutside(app, ["ledger_claims"]);
    const kept = ["Fit the S–N curves of B1 and B2", "Prefers Basquin parameters in MPa and cycles, not normalised", "Batch B2 was cured at 60 °C; do not pool it with B1", "Batch B2 was cured at 80 °C", "The journal is Composite Structures; British spelling"];
    remember(app, Array.from({ length: 12 }, (_, at) => kept[at] ?? `Reminder ${at + 1}`));
    // As in the mockup: what a session came to, one that a later one replaced, and one with an earlier version.
    const [session, , cured, old, journal] = app.memory.observations;
    Object.assign(session ?? {}, { type: "conversation" });
    Object.assign(cured ?? {}, { type: "preference", history: [{ version: 1, title: "", content: "The person thinks that batch B2 was cured at 60 °C; to be checked with the workshop.", created_at: "2026-10-22 09:00:00" }] });
    Object.assign(journal ?? {}, { type: "person" });
    app.memory.relations.push({ relation: "supersedes", source_id: cured?.sync_id, target_id: old?.sync_id });
    app.memory.running = !screen.endsWith("memory off");
    app.memory.missing = screen.endsWith("memory missing");
    if (screen.endsWith("none")) {
      for (const id of ["anthropic", "openrouter", "ollama", "acme"]) await app.call("providers.disconnect", { id });
      const { plugins } = (await app.call("plugins.list", {})) as { plugins: { id: string }[] };
      for (const { id } of plugins) await app.call("plugins.remove", { id });
      await rm(join(binOf(app), "claude"), { force: true });
    } else {
      await seedSettingsModelsParity(app);
      await seedUsage(app);
    }
  }
  if (screen.startsWith("Settings appearance")) await seedSettingsAppearanceParity(app, screen.endsWith("large") ? "large" : screen.endsWith("classics") ? "classics" : "default");
  if (screen.startsWith("Settings latex")) {
    await seedLatexParity(app, /none|steps/.test(screen) ? "none" : screen.endsWith("managed") ? "managed" : "found");
    if (screen.endsWith("both")) await seedLatexParity(app, "managed");
    if (!screen.endsWith("none")) await seedGrammarParity(app);
    await app.call("settings.set", { scope: "project", key: "manuscript.engine", value: "xelatex" });
    await app.call("settings.set", { scope: "project", key: "manuscript.language", value: "en-GB" });
    // The words are those of a language: the one just chosen.
    for (const word of ["Basquin", "delamination", "GFRP", "spectrum-loaded", "strain-gauge"]) await app.call("manuscript.grammar.addWord", { word });
    for (const [rule, sentence] of [["SUBJECT_VERB_AGREEMENT", "^\\QThe results shows that \\E(?:Dummy|Ina)[0-9]+\\Q is stable \\E(?:Dummy|Ina)[0-9]+\\Q.\\E$"], ["THIS_NNS", "^\\QThis are a small sample.\\E$"]])
      await app.call("manuscript.grammar.ignoreHere", { here: JSON.stringify({ rule, sentence }) });
    await app.call("manuscript.grammar.ignoreRule", { rule: "SUBJECT_VERB_AGREEMENT" });
  }
  if (screen.startsWith("Settings project")) await seedProject(app, screen);
  if (screen.startsWith("Settings project voice")) await seedVoice(app, screen.endsWith("few") ? "few" : screen.endsWith("texts") ? "texts" : "written");
  if (screen.startsWith("Settings about")) {
    await seedGrammarParity(app);
    installWord(app);
    await seedDisk(app);
    const handle = app.server.handle.bind(app.server);
    app.server.handle = async (request, ...rest) =>
      (request as { method: string }).method === "app.versions.look"
        ? { id: (request as { id: string }).id, ok: true, result: { state: "newer", version: "0.5.0", page: "https://github.com/efirvida/kinquiria/releases/tag/v0.5.0" } }
        : handle(request, ...rest);
  }
  if (screen.startsWith("Settings sources")) {
    const rules = join(dirname(app.credentialsPath), "publisher-profiles");
    await mkdir(rules, { recursive: true });
    await writeFile(join(rules, "my-society.yaml"), 'id: my-society\nname: Journal of Our Society\ndoiPrefixes: ["10.9999"]\n');
    await writeFile(join(rules, "old-press.yaml"), 'id: old-press\nname: Old Press\ndoiPrefixes: ["10.9998"]\nversion: 0\n');
    // A key whose variable is empty is one that is not used, as the refused key of the mockup.
    await app.call("sources.credentials.set", { name: "WOS_API_KEY", credential: { kind: "environment", name: "WOS_KEY_OF_THE_LAB" } });
  }
  if (screen === "Settings sources connectors") {
    const one = (name: string, target: string, tools: number, more = {}) => ({ id: `${name}-1`, name, target, tools: Array.from({ length: tools }, (_, at) => `tool_${at}`), ...more });
    await writeFile(join(dirname(app.fixture.registry), "connectors.json"), JSON.stringify({ connectors: [one("Materials", "uvx materials-mcp", 3), one("Lab archive", "https://archive.lab.example/mcp", 6, { problem: "It asks you to sign in again: choose Test in its menu, in Settings, Library and sources." })] }));
  }
  if (screen.startsWith("Settings notebooks")) {
    await app.call("settings.set", { scope: "user", key: "notebook.idleSeconds", value: 3600 });
    await app.call("settings.set", { scope: "project", key: "notebook.idleSeconds", value: 1800 });
  }
  if (screen.startsWith("Settings permissions")) {
    // Whether this machine has bubblewrap decides nothing here: the state says it.
    const handle = app.server.handle.bind(app.server);
    app.server.handle = async (request, ...rest) => {
      const answer = await handle(request, ...rest);
      if ((request as { method: string }).method === "startup.readiness" && answer.ok) (answer.result as { sandbox: object }).sandbox = screen.endsWith("open") ? { available: false, problem: "missing" } : screen.endsWith("forbidden") ? { available: false, problem: "forbidden" } : { available: true };
      return answer;
    };
    const grant = (answers: readonly object[]) => JSON.stringify({ grants: answers.map((answer) => ({ ...answer, grantedAt: "2026-10-22T10:00:00.000Z" })) });
    await writeFile(layoutPath(app.fixture.projectDir, "notebookPermissions"), grant([{ kind: "run", scope: "notebook", notebook: "analysis/fatigue-sn-fit.ipynb" }, { kind: "edit", scope: "project" }, { kind: "site", scope: "project", site: "data.mendeley.com" }]));
    await app.call("settings.set", { scope: "user", key: "files.openWithoutAsking", value: "analysis" });
    await writeFile(join(dirname(app.fixture.registry), "notebook-permissions.json"), grant([{ kind: "run", scope: "everywhere" }]));
  }
}

/** Opens the folds and the dialog of a state, as a person does. */
export async function driveSettings(page: Page, screen: string, byHand?: () => Promise<void>): Promise<void> {
  const state = SETTINGS_STATES.find((one) => one.screen === screen);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const id of state?.folds ?? []) {
    const fold = page.locator(`details#${id}`);
    await expect(fold).toBeVisible();
    if ((await fold.getAttribute("open")) === null) await fold.locator(":scope > summary").click();
  }
  // The mockup's address goes to the last place it opens.
  const last = state?.folds?.at(-1);
  if (last !== undefined) await page.locator(`details#${last}`).evaluate((element) => element.scrollIntoView({ block: "start" }));
  if (screen.endsWith("project conflict")) {
    // The person writes while the file is changed by hand, and then leaves the text.
    const field = page.getByRole("textbox", { name: "What it is about" });
    await field.press("End");
    await field.pressSequentially(" ");
    await byHand?.();
    await field.blur();
    await expect(page.getByRole("alert")).toContainText("This text was changed in the file");
  }
  if (state?.press !== undefined) await page.getByRole("button", { name: state.press, exact: true }).click();
  if (screen.startsWith("Settings sources connector ")) {
    const here = screen.endsWith("here");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(here ? "Materials" : "Lab archive");
    await page.getByRole("textbox", { name: "Command or address" }).fill(here ? "uvx materials-mcp" : "https://archive.lab.example/mcp");
  }
  // The texts are counted before the dialog opens.
  if (/voice (own|follows)$/.test(screen)) {
    // The manuscripts of the project are listed apart from those that have a text of their own.
    await expect(page.getByRole("combobox", { name: "Used for" }).getByRole("option")).toHaveCount(3);
    await page.getByRole("combobox", { name: "Used for" }).selectOption({ index: screen.endsWith("own") ? 2 : 1 });
    await expect(page.getByText(screen.endsWith("own") ? "This manuscript has its own text" : "This manuscript follows the text of all the manuscripts")).toBeVisible();
  }
  if (screen === "Settings project voice texts") await expect(page.getByRole("dialog", { name: "Learn how it is written" })).toBeVisible();
  if (state?.item !== undefined) await page.getByRole("menuitem", { name: state.item }).click();
  if (screen === "Settings models find" || screen === "Settings models failed") {
    // The mockup shows what a search found.
    const dialog = page.getByRole("dialog", { name: "Find more providers" });
    await dialog.getByRole("searchbox").fill("acme");
    await dialog.getByRole("button", { name: "Search", exact: true }).click();
    await expect(dialog.getByRole("list", { name: "Plugins found" })).toBeVisible();
    if (screen.endsWith("find")) return;
    await dialog.getByRole("button", { name: "Install pi-example-gateway" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
  }
}

/** The choices settings-models.html draws: the agent has a model, analysis and reviewing have two, and the rest work as the agent does. */
async function seedSettingsModelsParity(app: LibraryApp): Promise<void> {
  const of = (id: string, family: string, provider = "anthropic") => ({ provider, id, family });
  const [sonnet, opus] = [of("claude-sonnet", "claude"), of("claude-opus", "claude")];
  await app.call("routing.set", { scope: "user", kind: "conversation", model: sonnet, thinking: "medium" });
  const qwen = of("qwen3", "qwen", "openrouter");
  await app.call("routing.set", { scope: "user", kind: "analysis", models: [qwen, opus] });
  await app.call("routing.set", { scope: "user", kind: "reviewing", models: [sonnet, qwen] });
}

/**
 * settings-appearance.html and its two states (ADR-0065): #large is 150 % and 24 px; #classics has every classic scheme
 * installed and Dracula chosen. Appearance is personal, so these are user settings.
 */
async function seedSettingsAppearanceParity(app: LibraryApp, state: "default" | "large" | "classics"): Promise<void> {
  const set = (key: string, value: string | number) => app.call("settings.set", { scope: "user", key, value });
  if (state === "large") {
    await set("appearance.interfaceScale", 150);
    await set("appearance.editorFontSize", 24);
  }
  if (state === "classics") {
    await set("appearance.installedSchemes", "dark-plus,monokai,solarized-dark,solarized-light,dracula,github-dark,github-light");
    await set("appearance.editorScheme", "dracula");
  }
}

/**
 * settings-latex.html#found draws a computer with TeX Live 2025: pdfLaTeX, XeLaTeX, LuaLaTeX and BibTeX found, latexmk and Biber not.
 * The server's PATH is one directory, so those four are stand-ins that state their version as the real tools do; #none and #steps
 * draw a computer with no LaTeX, so the directory stays empty.
 */
export async function seedLatexParity(app: LibraryApp, state: "found" | "none" | "managed"): Promise<void> {
  const bin = binOf(app);
  await mkdir(bin, { recursive: true });
  if (state === "none") return;
  if (state === "managed") {
    // The Tectonic the application keeps: fetched from the stand-in release, with a package cache of some size.
    const { taskId } = (await app.call("manuscript.tectonic.download", { consent: true })) as { taskId: string };
    for (let attempt = 0; attempt < 400; attempt++) {
      const { tasks } = (await app.call("tasks.list", {})) as { tasks: { id: string; state: string }[] };
      const task = tasks.find((candidate) => candidate.id === taskId);
      if (task?.state === "done") break;
      if (task !== undefined && task.state !== "queued" && task.state !== "running") throw new Error(`the Tectonic fetch ended ${task.state}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const report = (await app.call("manuscript.toolchain", {})) as { managed?: { cacheDir: string } };
    await mkdir(report.managed?.cacheDir as string, { recursive: true });
    // A cache of 42 MB: a sparse file, so no disk is used.
    const index = join(report.managed?.cacheDir as string, "bundle-index");
    await writeFile(index, "");
    await truncate(index, 42_000_000);
    return;
  }
  const says: Record<string, string> = {
    pdflatex: "pdfTeX 3.141592653-2.6-1.40.27 (TeX Live 2025)",
    xelatex: "XeTeX 3.141592653-2.6-0.999996 (TeX Live 2025)",
    lualatex: "This is LuaTeX, Version 1.22.0 (TeX Live 2025)",
    bibtex: "BibTeX 0.99d (TeX Live 2025)",
  };
  for (const [name, line] of Object.entries(says)) {
    await writeFile(join(bin, name), `#!/bin/sh\necho "${line}"\n`);
    await chmod(join(bin, name), 0o755);
  }
}

/** settings-latex.html#found&g=installed: LTeX+ kept by the application, fetched from the stand-in release the way a person does. */
export async function seedGrammarParity(app: LibraryApp): Promise<void> {
  const { taskId } = (await app.call("manuscript.ltex.download", { consent: true })) as { taskId: string };
  for (let attempt = 0; attempt < 400; attempt++) {
    const { tasks } = (await app.call("tasks.list", {})) as { tasks: { id: string; state: string }[] };
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (task?.state === "done") {
      // The stand-in release holds no language module; the real one holds one per language. The five the mockup lists are put in lib/.
      const { path } = (await app.call("manuscript.ltex.status", {})) as { path: string };
      for (const module of ["en", "es", "fr", "de", "pt"]) await writeFile(join(dirname(path), "..", "lib", `language-${module}-6.8.jar`), "");
      return;
    }
    if (task !== undefined && task.state !== "queued" && task.state !== "running") throw new Error(`the LTeX+ fetch ended ${task.state}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("the LTeX+ fetch did not finish");
}
