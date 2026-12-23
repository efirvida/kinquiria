import { STARTUP_PARITY_STATES } from "./startup-parity.ts";
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { fakeKernel, openApp, test, watch } from "./library-app.ts";
import { seedInferredParity, seedKeywordMapParity, seedKeywordParity, seedPanelCounts, seedQueuePair, seedReviewQueueParity, seedTaxonomyParity, seedThemeProposalsParity } from "./keyword-parity.ts";
import { seedLiteratureParity } from "./literature-parity.ts";
import { type MapNotesState, openMapNotesParity, seedMapParity } from "./map-parity.ts";
import { seedLegacyVocabulary } from "./vocabulary-migration-seed.ts";
import { seedNotebookDockParity, seedNotebookKeysParity, seedNotebookParity, seedNotebookRunFilesParity } from "./notebook-parity.ts";
import { applyAllowlist, compare, inventory, validateAllowlist, type Difference, type HonestUnavailable } from "./parity-lib.ts";
import { type FilesTreeState, openFilesTreeParity, seedFilesTreeParity, type FilesCloseState, type FilesCsvState, type FilesTextState, openFilesBinaryParity, openFilesCloseParity, seedFilesCloseParity, stubDesktopSession, stubFullDisk, openFilesCsvParity, openFilesParity, openFilesTextParity, seedFilesBinaryParity, seedFilesCsvParity, seedFilesParity, seedFilesTextParity, sortByCycles } from "./files-parity.ts";
import { seedGrammarParity, seedLatexParity, seedSettingsAppearanceParity, seedSettingsModelsParity } from "./settings-parity.ts";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { agentParityScript, openAgentParity } from "./agent-parity.ts";
import { askGroundedInTheDock, startGroundedFromTheDock } from "./grounded-dock-seed.ts";
import { mainScript as groundedParityScript, openGroundedParity, seedGrounded } from "./agent-grounded.ts";
import { driveReferencesState, type FilesManuscriptState, type GrammarParityState, openManuscriptParity, REFERENCES_STATES, type ReferencesState, seedManuscriptParity, seedReferencesParity, seedUnresolvedParity } from "./manuscript-parity.ts";
import { type BuildParityState, driveBuildState, release } from "./manuscript-build-fake.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { guardNetwork } from "./network.ts";
import { ENRICHMENT_STATES, type EnrichmentState, enrichFirstReference, startEnrichmentApp } from "./enrichment-parity.ts";
import { DISCOVER_STATES, type DiscoverState, driveDiscoverParity, seedDiscover, startDiscoverParityApp } from "./discover-parity.ts";
import { startServer } from "./server.ts";
import { type InboxDraft, recordInboxDocuments } from "../../../packages/library/dist/index.js";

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

/** The only screen map. not-built entries are reported, never silently skipped tests. */
const screens = [
  // library-enrichment.html (an agent draft, ADR-0010 amendment of 2026-12-10, units G2 and A10) is library.html with what enrichment adds: the toolbar button and its dialog, and the reference's Enrichment block. It supersedes library.html here, as files-csv-sheet.html supersedes files-csv-edit.html.
  { screen: "library", mockup: "library-enrichment.html", route: "#/library" },
  ...ENRICHMENT_STATES.map((state) => ({ screen: `library enrichment ${state}`, mockup: "library-enrichment.html", route: "#/library", mockupHash: `#${state}` })),
  { screen: "keywords", mockup: "keywords.html", route: "#/library/keywords" },
  { screen: "bibliometrics", mockup: "library-bibliometrics.html", route: "#/library/bibliometrics" },
  { screen: "library manager", mockup: "library-manager.html", route: "#/library/manage" },
  { screen: "folder import", mockup: "folder-import.html", route: "#/library/import" },
  { screen: "imports inbox", mockup: "imports-inbox.html", route: "#/library/imports" },
  { screen: "files", mockup: "files.html", route: "#/files" },
  // A text file open in the editor (files-text.html): its three states, the conflict card, a dirty edit, and a file above the edit limit.
  // A name being typed in the tree (files-new.html, drafted by the agent: ADR-0060 note): New file, New folder, and an existing name refused.
  { screen: "files new", mockup: "files-new.html", route: "#/files", mockupHash: "#file" },
  { screen: "files new folder", mockup: "files-new.html", route: "#/files", mockupHash: "#folder" },
  { screen: "files new error", mockup: "files-new.html", route: "#/files", mockupHash: "#error" },
  // Renaming and deleting in the tree (files-tree-actions.html, drafted by the agent for T3.5: not reviewed by the owner): the menu, the name row, a name refused, and the delete question.
  ...(["menu", "rename", "rename-refused", "delete-file", "delete-unsaved", "delete-folder", "delete-refused"] as const).map((state) => ({ screen: `files tree ${state}`, mockup: "files-tree-actions.html", route: "#/files", mockupHash: `#${state}` })),
  { screen: "files text", mockup: "files-text.html", route: "#/files", mockupHash: "#conflict" },
  { screen: "files text edit", mockup: "files-text.html", route: "#/files", mockupHash: "#edit" },
  { screen: "files text too-large", mockup: "files-text.html", route: "#/files", mockupHash: "#too-large" },
  // The question asked before a tab with unsaved changes closes (files-close-unsaved.html, ADR-0066 s.4): one file, several, a save that failed, and the tab alone.
  ...(["one", "many", "save-failed", "tab"] as const).map((state) => ({ screen: `files close unsaved ${state}`, mockup: "files-close-unsaved.html", route: "#/files", mockupHash: `#${state}` })),
  // A CSV open for editing (files-csv-edit.html, ADR-0060 U3): a cell being edited, the Text mode, and the conflict card over the table.
  // files-csv-sheet.html supersedes files-csv-edit.html (drawn by the agent, ADR-0060 U3 spreadsheet behaviour): its states.
  { screen: "files csv edit", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#edit" },
  { screen: "files csv text", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#text" },
  { screen: "files csv conflict", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#conflict" },
  { screen: "files csv select", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#select" },
  { screen: "files csv find", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#find" },
  { screen: "files csv rename", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#rename" },
  { screen: "files csv cell", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#cell" },
  { screen: "files csv row", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#row" },
  { screen: "files csv column", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#column" },
  { screen: "files csv corner", mockup: "files-csv-sheet.html", route: "#/files", mockupHash: "#corner" },
  { screen: "files binary", mockup: "files-media.html", route: "#/files", mockupHash: "#binary" },
  { screen: "agent", mockup: "agent.html", route: "#/agent" },
  // The grounded research session of agent.html (#grounded): a session made grounded through the server, one answer with citations.
  { screen: "agent grounded", mockup: "agent.html", route: "#/agent", mockupHash: "#grounded" },
  { screen: "discover", mockup: "discover.html", route: "#/discover" },
  // A search in progress, its cancelled and busy states, the session criteria and the run's Details (discover.html, T13/T14).
  { screen: "discover progress", mockup: "discover.html", route: "#/discover/build", mockupHash: "#progress" },
  { screen: "discover progress saved", mockup: "discover.html", route: "#/discover", mockupHash: "#progress-saved" },
  { screen: "discover progress expand", mockup: "discover.html", route: "#/discover/sources", mockupHash: "#progress-expand" },
  { screen: "discover cancelled", mockup: "discover.html", route: "#/discover/build", mockupHash: "#cancelled" },
  { screen: "discover cancelled expand", mockup: "discover.html", route: "#/discover/sources", mockupHash: "#cancelled-expand" },
  { screen: "discover busy", mockup: "discover.html", route: "#/discover/build", mockupHash: "#busy" },
  { screen: "discover criteria", mockup: "discover.html", route: "#/discover", mockupHash: "#criteria" },
  { screen: "discover details", mockup: "discover.html", route: "#/discover", mockupHash: "#details" },
  // The manuscript as a viewer inside Files (files-manuscript.html, ADR-0060 U2): the dock on Proposals, the \cite{ list open, and the other dock tabs.
  // The Manuscript route is retired (U8): its page, manuscript.html, stays a mockup until the owner retires it, and is no longer compared.
  { screen: "files manuscript", mockup: "files-manuscript.html", route: "#/files", mockupHash: "#proposals" },
  { screen: "files manuscript complete", mockup: "files-manuscript.html", route: "#/files", mockupHash: "#complete" },
  { screen: "files manuscript comments", mockup: "files-manuscript.html", route: "#/files", mockupHash: "#comments" },
  { screen: "files manuscript build", mockup: "files-manuscript.html", route: "#/files", mockupHash: "#build" },
  // The build states (files-manuscript-build.html): a build that failed, was stopped at its limit, had no toolchain, is running, and worked.
  ...(["failed", "timeout", "unavailable", "building", "built", "built-unresolved", "built-notes"] as const).map((state) => ({ screen: `files manuscript build ${state}`, mockup: "files-manuscript-build.html", route: "#/files", mockupHash: `#${state}` })),
  // Using references in the editor (files-manuscript-references.html, an agent draft): the Insert submenu of the context menu, its three pickers, an inserted figure, the completion, the line added to the preamble and the line missing.
  ...REFERENCES_STATES.map((state) => ({ screen: `files manuscript references ${state}`, mockup: "files-manuscript-references.html", route: "#/files", mockupHash: `#${state}` })),
  { screen: "files manuscript agent", mockup: "files-manuscript.html", route: "#/files", mockupHash: "#agent" },
  // The grammar item of the status bar in the states files-manuscript.html does not draw (files-manuscript-grammar.html, an agent draft; "found" is files-manuscript.html's own).
  ...(["clean", "checking", "not-installed", "stopped"] as const).map((state) => ({ screen: `files manuscript grammar ${state}`, mockup: "files-manuscript-grammar.html", route: "#/files", mockupHash: `#${state}` })),
  { screen: "map", mockup: "map.html", route: "#/map" },
  // The note pane after a person presses Editing, and the dialog of "+" (map-notes.html, an agent draft for the owner's review, L7).
  { screen: "map notes editing", mockup: "map-notes.html", route: "#/map", mockupHash: "#editing" },
  { screen: "map notes conflict", mockup: "map-notes.html", route: "#/map", mockupHash: "#conflict" },
  { screen: "map notes new", mockup: "map-notes.html", route: "#/map", mockupHash: "#new" },
  { screen: "map notes empty", mockup: "map-notes.html", route: "#/map", mockupHash: "#empty" },
  { screen: "notebook", mockup: "notebook.html", route: "#/notebook" },
  // A notebook with no environment: the create-environment screen (ADR-0050).
  // What "Files this run touched" says for a run that opened files, none, a file that was not there and a cut list (notebook-run-files.html, an agent draft; ADR-0043).
  { screen: "notebook-run-files", mockup: "notebook-run-files.html", route: "#/notebook" },
  { screen: "notebook-first-use", mockup: "notebook-first-use.html", route: "#/notebook" },
  // The notebook's command-mode keys (ADR-0064): a collapsed heading, hidden output, a Markdown cell beside its source and the restart question.
  { screen: "notebook-keys", mockup: "notebook-keys.html", route: "#/notebook" },
  // The notebook with its dock open on Variables, and a cell being edited with the kernel's completions (ADR-0062).
  { screen: "notebook-dock", mockup: "notebook-dock.html", route: "#/notebook" },
  // The same notebook with its dock on the Agent tab, holding one grounded turn (ADR-0029 amendment 13).
  { screen: "agent-dock-grounded", mockup: "agent-dock-grounded.html", route: "#/notebook" },
  { screen: "ledger", mockup: "ledger.html", route: "#/ledger" },
  { screen: "environments", mockup: "environments.html", route: "#/environments" },
  { screen: "environments-new", mockup: "environments-new.html", route: "#/environments" },
  { screen: "environments-add", mockup: "environments-add.html", route: "#/environments" },
  ...["models", "providers", "sources", "tools", "notifications"].map((name) => ({ screen: `Settings ${name}`, mockup: `settings-${name}.html`, route: `#/settings/${name}` })),
  // Appearance (ADR-0065) and its two reachable states: #large (150 %, 24 px) and #classics (every classic installed, Dracula chosen).
  // Editor and LaTeX (settings-latex.html): what a computer with TeX Live 2025 shows (#found), with none (#none) and the system installer's steps (#steps).
  // The Grammar and spelling section is drawn in its LTeX+-is-not-installed state (&g=none), the only one this application can be in.
  // #confirm-tinytex and the grammar section's other states need an installer the server does not have: nothing reaches them.
  { screen: "Settings latex", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&g=none" },
  { screen: "Settings latex none", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#none&g=none" },
  { screen: "Settings latex steps", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#steps&g=none" },
  // The Tectonic the application fetches (M0): the confirmation, the download in progress (a stand-in release that stops at 38 %),
  // a download that broke (a release that drops the connection), no network (a release nobody answers for) and the tool kept.
  { screen: "Settings latex confirm", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#confirm&g=none" },
  { screen: "Settings latex fetching", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#fetching&g=none" },
  { screen: "Settings latex failed", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#failed&g=none" },
  { screen: "Settings latex offline", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#offline&g=none" },
  { screen: "Settings latex managed", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#managed&g=none" },
  // The grammar section's own states (M8a): LTeX+ kept (g=installed), the confirmation, the download in progress (a stand-in release that
  // stops at 38 %), a download that broke and no network. The LaTeX section above them is the found computer of #found.
  { screen: "Settings latex grammar installed", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&g=installed" },
  { screen: "Settings latex grammar confirm", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&g=confirm" },
  { screen: "Settings latex grammar fetching", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&g=fetching" },
  { screen: "Settings latex grammar failed", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&g=failed" },
  { screen: "Settings latex grammar offline", mockup: "settings-latex.html", route: "#/settings/latex", mockupHash: "#found&g=offline" },
  { screen: "Settings appearance", mockup: "settings-appearance.html", route: "#/settings/appearance" },
  { screen: "Settings appearance large", mockup: "settings-appearance.html", route: "#/settings/appearance", mockupHash: "#large" },
  { screen: "Settings appearance classics", mockup: "settings-appearance.html", route: "#/settings/appearance", mockupHash: "#classics" },
  { screen: "keyword-review", mockup: "keyword-review.html", route: "#/library/review-queue" },
  { screen: "taxonomy", mockup: "taxonomy.html", route: "#/library/taxonomy" },
  { screen: "vocabulary-map", mockup: "vocabulary-map.html", route: "#/library/vocabulary-map" },
  // The Keywords screen while the project still holds its own vocabulary (ADR-0038 decision 6).
  { screen: "vocabulary migration", mockup: "vocabulary-migration.html", route: "#/library/keywords" },
  { screen: "reader", mockup: "reader.html", route: "#/reader?path=papers%2Fokonkwo-2019.pdf" },
  ...["library-chart", "ledger", "notifications", "manuscript-comment"].map((name) => ({ screen: name, mockup: `${name}.html`, status: "not-built" as const })),
];
const output = join(root, "tests/ui/test-results");
/** files.html draws "5 changed" (3 modified, 2 new) and the legend with them: a git project with that many changes. */
async function seedFilesChanges(dir: string, notes = ["batch-notes.txt", "spectrum-notes.txt", "results-notes.txt"]): Promise<void> {
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "ignore", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
  for (const name of notes) writeFileSync(join(dir, name), "first\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  for (const name of notes) appendFileSync(join(dir, name), "second\n");
  for (const name of ["sn-curve.txt", "fractograph-notes.txt"]) writeFileSync(join(dir, name), "new\n");
}

interface Result { screen: string; theme: string; status: string; missing: number; extra: number; unavailable: number; honestUnavailable: HonestUnavailable[]; differences: Difference[]; error?: string }

function report(): void {
  mkdirSync(output, { recursive: true });
  const results: Result[] = readdirSync(output, { recursive: true }).filter((file) => String(file).endsWith("parity-result.json")).map((file) => JSON.parse(readFileSync(join(output, String(file)), "utf8")));
  for (const pair of screens) if ("status" in pair) results.push({ screen: pair.screen, theme: "both", status: pair.status, missing: 0, extra: 0, unavailable: 0, honestUnavailable: [], differences: [] });
  results.sort((a, b) => a.screen.localeCompare(b.screen) || a.theme.localeCompare(b.theme));
  const lines = ["# Mockup structural parity", "", "Unbuilt screens are informational; built screens with drift fail normally. Counts include state, icon and ordering differences. This is not visual parity evidence.", "", "| Screen | Theme | Status | Missing | Extra | Unavailable (honest) |", "| --- | --- | --- | ---: | ---: | ---: |", ...results.map((r) => `| ${r.screen} | ${r.theme} | ${r.status} | ${r.missing} | ${r.extra} | ${r.unavailable} |`)];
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
const INBOX_PANEL = ["imports inbox", "library", "bibliometrics", "library manager", "folder import", "discover", "keyword-review", "keywords", "taxonomy", "vocabulary-map", "vocabulary migration", "reader"];

/** The fourteen documents imports-inbox.html draws, in its order, recorded the way the server records an import. */
async function seedInboxParity(app: { fixture: { projectDir: string } }): Promise<void> {
  const pdf = (source: string, fields: InboxDraft["entry"]["fields"], resolved = false): InboxDraft => ({
    format: "pdf", source, libraryId: "thesis", adapterVersion: "parity", payloadHash: `pdf-${source}`,
    entry: { position: 0, raw: JSON.stringify(fields), rawHash: `h-${source}`, fields, problems: [] },
    ...(resolved ? { resolved: true } : {}),
  });
  const bib = (source: string, key: string, fields: InboxDraft["entry"]["fields"]): InboxDraft => ({
    format: "bibtex", source, libraryId: "thesis", adapterVersion: "parity", payloadHash: `bib-${source}`,
    entry: { position: 0, key, raw: JSON.stringify(fields), rawHash: `h-${key}`, fields, problems: [] },
  });
  const rows: [InboxDraft, string][] = [
    [pdf("papers/fatigue/ruiz2020-cohesive.pdf", { title: "Cohesive-zone calibration under spectrum loading in joints", authors: ["Ruiz, J.", "Perez, A.", "Lee, K."], year: "2020", container: "Int. J. Fatigue", doi: "10.5555/ijf.2020.014", entryType: "article" }, true), "2026-10-25T10:12:00.000Z"],
    [pdf("papers/fatigue/lindqvist2021-mixed.pdf", { title: "Mode-mixity effects on fatigue delamination in bonded laminates", authors: ["Lindqvist, A."], year: "2021", container: "Eng. Fract. Mech.", doi: "10.5555/efm.2021.088", entryType: "article" }, true), "2026-10-25T10:13:00.000Z"],
    [pdf("papers/fatigue/adler2017-scarf.pdf", { title: "Scarf repair under constant and variable amplitude fatigue", authors: ["Adler, K.", "Brandt, M."], year: "2017", container: "Compos. Part B", doi: "10.5555/cpb.2017.231", entryType: "article" }, true), "2026-10-25T10:14:00.000Z"],
    [bib("referencias.bib", "brandt2016bond", { title: "Bond-line thickness and static strength of scarf joints", authors: ["Brandt, M.", "Ito, S.", "Mora, R."], year: "2016", container: "J. Adhes.", doi: "10.5555/jad.2016.007", entryType: "article" }), "2026-10-26T09:02:00.000Z"],
    [bib("referencias.bib", "sato2015chapter", { title: "Fatigue life prediction of bonded joints from coupon data", authors: ["Sato, T."], year: "2015", container: "Fatigue of adhesive joints", isbn: "978-0-5555-0456-7", entryType: "incollection" }), "2026-10-26T09:02:00.000Z"],
    [bib("referencias.bib", "nkeng2019book", { title: "Environmental ageing of structural adhesives", authors: ["Nkeng, E."], year: "2019", container: "Adhesion series", isbn: "978-1-5555-0789-0", entryType: "book" }), "2026-10-26T09:03:00.000Z"],
    [bib("referencias.bib", "wu2022preprint", { title: "Learned cohesive laws from digital image correlation", authors: ["Wu, L.", "Park, H.", "Ortiz, M."], year: "2022", container: "Preprint", url: "https://repository.example.org/preprints/wu-2022", entryType: "preprint" }), "2026-10-26T09:03:00.000Z"],
    [pdf("papers/review/hassan2023-review.pdf", { title: "A review of cohesive-zone models for fatigue of bonded joints", authors: ["Hassan, R."], year: "2023", container: "Int. J. Adhes. Adhes.", doi: "10.5555/ijaa.2023.112", entryType: "article" }, true), "2026-10-25T10:20:00.000Z"],
    [pdf("papers/fatigue/tanaka2014.pdf", { title: "Fatigue crack growth rates in epoxy adhesives at low temperature", authors: ["Tanaka, H."], year: "2014", container: "Polym. Test.", doi: "10.5555/pt.2014.019", entryType: "article" }, true), "2026-10-25T10:21:00.000Z"],
    [pdf("papers/misc/smith2019.pdf", { title: "Fatigue behaviour of adhesively bonded scarf repairs", authors: ["Smith, J."], year: "2019", doi: "10.5555/misc.2019.501" }), "2026-10-25T10:22:00.000Z"],
    [pdf("papers/misc/draft-2019.pdf", { title: "Fatigue model draft, version 3" }), "2026-10-25T10:23:00.000Z"],
    [pdf("scans/scan-0042.pdf", {}), "2026-10-25T10:24:00.000Z"],
    [pdf("scans/scan-0043.pdf", {}), "2026-10-25T10:24:00.000Z"],
    [bib("referencias.bib", "rep2009", { title: "Report on bonded joint testing", authors: ["Ferreira, L."], year: "2009", container: "Technical report" }), "2026-10-26T09:04:00.000Z"],
  ];
  rows.forEach(([draft, ts], position) => {
    recordInboxDocuments(app.fixture.projectDir, [{ ...draft, entry: { ...draft.entry, position } }], "parity", ts);
  });
}

/** A person opens a reference from the table; the dock then shows it, whichever Library view they go to next. */
async function openReference(page: Page): Promise<void> {
  await page.getByRole("tab", { name: "References", exact: true }).click();
  await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
  await expect(page.getByRole("complementary", { name: "Dock" }).getByRole("heading", { level: 2 })).toBeVisible();
}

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
  expect(preview).toEqual({ pdfs: 52, nonPdf: 4, alreadyKnown: 2 });
});

// Reuse the existing offline scripted driver so Agent is compared as an open
// session, not an unrelated no-provider empty state.
test.use({ agent: JSON.parse(readFileSync(join(root, "packages/workbench-server/src/fixtures/agent-demo.json"), "utf8")) });

for (const pair of screens) {
  if (!("route" in pair)) continue;
  // The agent screen replays its own script, so that the session is the one agent.html draws.
  // notebook-keys.html draws the restart question, which a kernel's Restart asks: this pair has the fake kernel the e2e journeys use.
  const group = (register: () => void) => (pair.screen === "notebook-keys" ? test.describe("with a kernel", () => { test.use({ kernel: fakeKernel }); register(); }) : pair.screen === "agent" || pair.screen === "agent grounded" || pair.screen === "agent-dock-grounded" ? test.describe("agent session", () => { test.use({ agent: pair.screen === "agent" ? agentParityScript : groundedParityScript }); register(); }) : register());
  group(() => test(`parity ${pair.screen}`, async ({ page, app: shared, browser }, info) => {
    let readerRoute: string | undefined;
    // The discover states of a search in progress need providers that answer when the test says: their own app, with the discover.html project's data.
    const discoverState = pair.screen in DISCOVER_STATES ? (pair.screen as DiscoverState) : undefined;
    const enrichmentState = pair.screen.startsWith("library enrichment ") ? (pair.screen.slice("library enrichment ".length) as EnrichmentState) : undefined;
    const app = enrichmentState !== undefined ? await startEnrichmentApp(enrichmentState) : discoverState === undefined ? shared : await startDiscoverParityApp();
    if (enrichmentState !== undefined) {
      extraApps.push(app as { close(): Promise<void>; release(): void });
      await seedPanelCounts(app);
      await seedInboxParity(app);
      await enrichFirstReference(app, enrichmentState);
    }
    if (discoverState !== undefined) {
      extraApps.push(app as { close(): Promise<void>; release(): void });
      seedDiscover(app, undefined, true);
      await seedPanelCounts(app);
      await seedInboxParity(app);
    }
    // The vocabulary fixture imports hundreds of sources through the server before the page opens: about 2 minutes on a loaded machine, as long as the default timeout.
    if (pair.screen === "vocabulary-map") test.setTimeout(300_000);
    if (pair.screen === "keywords") {
      await seedKeywordParity(app);
    }
    if (pair.screen === "vocabulary-map") {
      await seedKeywordMapParity(app, { select: true, fixture: true });
      await seedReviewQueueParity(app);
    }
    if (pair.screen === "keyword-review") {
      await seedReviewQueueParity(app);
      await seedInferredParity(app);
      // keyword-review.html draws the Taxonomy count in the side panel: a taxonomy exists.
      await seedTaxonomyParity(app);
    }
    if (pair.screen === "map" || pair.screen.startsWith("map notes ")) await seedMapParity(app);
    if (pair.screen === "agent grounded") await seedGrounded(app);
    if (pair.screen === "vocabulary migration") {
      await seedLegacyVocabulary(app);
      // vocabulary-migration.html draws the Review queue chip in the side panel: a proposal waits.
      await seedQueuePair(app);
    }
    if (pair.screen === "notebook" || pair.screen === "notebook-first-use") await seedNotebookParity(app);
    if (pair.screen === "notebook-dock" || pair.screen === "agent-dock-grounded") await seedNotebookDockParity(app);
    if (pair.screen === "notebook-keys") await seedNotebookKeysParity(app);
    if (pair.screen === "notebook-run-files") await seedNotebookRunFilesParity(app);
    if (pair.screen === "ledger") await seedLedger(app.fixture.thesisRoot);
    // The mockup's environment, made through the server by a pixi that needs no network.
    if (pair.screen === "environments" || pair.screen === "environments-new" || pair.screen === "environments-add") await app.call("environments.create", { name: "fatigue-fe", packages: ["python"] });
    if (pair.screen === "taxonomy") {
      await seedTaxonomyParity(app);
      // taxonomy.html draws the Review queue chip in the side panel: a proposal waits.
      await seedQueuePair(app);
      // ...and, under the toolbar, "N proposals waiting in the review queue": theme proposals wait (fixture.themeProposals).
      await seedThemeProposalsParity(app);
    }
    if (pair.screen === "files" || pair.screen.startsWith("files new") || pair.screen.startsWith("files tree ")) {
      await seedFilesParity(app);
      await seedFilesChanges(app.fixture.projectDir);
      if (pair.screen.startsWith("files tree ")) await seedFilesTreeParity(app);
    }
    // files-text.html: data/batch-notes.txt is not one of the changed files; the same 3 modified and 2 new are other notes.
    const filesText: FilesTextState | undefined = pair.screen === "files text" ? "conflict" : pair.screen === "files text edit" ? "edit" : pair.screen === "files text too-large" ? "too-large" : undefined;
    if (filesText !== undefined) {
      await seedFilesTextParity(app, filesText);
      await seedFilesChanges(app.fixture.projectDir, ["spectrum-notes.txt", "results-notes.txt", "field-notes.txt"]);
    }
    const filesClose: FilesCloseState | undefined = pair.screen.startsWith("files close unsaved ") ? (pair.screen.slice("files close unsaved ".length) as FilesCloseState) : undefined;
    if (filesClose !== undefined) {
      await seedFilesCloseParity(app);
      await seedFilesChanges(app.fixture.projectDir, ["spectrum-notes.txt", "results-notes.txt", "field-notes.txt"]);
    }
    const filesCsv: FilesCsvState | undefined = pair.screen.startsWith("files csv ") ? (pair.screen.slice("files csv ".length) as FilesCsvState) : undefined;
    if (filesCsv !== undefined) {
      await seedFilesCsvParity(app);
      await seedFilesChanges(app.fixture.projectDir, ["spectrum-notes.txt", "results-notes.txt", "field-notes.txt"]);
    }
    if (pair.screen === "files binary") {
      await seedFilesBinaryParity(app);
      await seedFilesChanges(app.fixture.projectDir, ["spectrum-notes.txt", "results-notes.txt", "field-notes.txt"]);
    }
    // Every Library mockup in INBOX_PANEL draws the side panel's Documents to review chip with 14 waiting.
    if (INBOX_PANEL.includes(pair.screen)) await seedInboxParity(app);
    if (pair.screen === "Settings models") await seedSettingsModelsParity(app);
    if (pair.screen.startsWith("Settings appearance")) await seedSettingsAppearanceParity(app, pair.screen.endsWith("large") ? "large" : pair.screen.endsWith("classics") ? "classics" : "default");
    if (pair.screen.startsWith("Settings latex")) await seedLatexParity(app, pair.screen === "Settings latex" || pair.screen.startsWith("Settings latex grammar") ? "found" : pair.screen === "Settings latex managed" ? "managed" : "none");
    if (pair.screen === "Settings latex grammar installed") await seedGrammarParity(app);
    const grammarState = pair.screen.startsWith("files manuscript grammar ") ? (pair.screen.split(" ")[3] as GrammarParityState) : undefined;
    const filesManuscript: FilesManuscriptState | undefined = pair.screen.startsWith("files manuscript") ? (pair.screen.startsWith("files manuscript references") || grammarState !== undefined ? "proposals" : ((pair.screen.split(" ")[2] ?? "proposals") as FilesManuscriptState)) : undefined;
    const referencesState = pair.screen.startsWith("files manuscript references ") ? (pair.screen.split(" ")[3] as ReferencesState) : undefined;
    if (filesManuscript !== undefined) {
      await seedManuscriptParity(app, grammarState);
      // Every state but #unavailable has a LaTeX tool on the server's PATH (a stand-in latexmk); with none the Build panel says so on its own.
      if (pair.screen !== "files manuscript build unavailable") await fakeLatexmk(app, "built");
      // files-manuscript.html draws "5 changed" (3 modified, 2 new) in the status bar and the legend: a git project with that many changes.
      await seedFilesChanges(app.fixture.projectDir);
      if (pair.screen === "files manuscript build built-unresolved") await seedUnresolvedParity(app);
      // The references the pickers list live in artifacts/, notes/ and a library's ledger: only these screens have them.
      if (referencesState !== undefined) await seedReferencesParity(app);
    }
    // reader.html reads a PDF: the project holds one (a two-page fixture).
    if (pair.screen === "reader") {
      mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
      copyFileSync(join(root, "tests/ui/fixtures/reader/okonkwo-2019.pdf"), join(app.fixture.projectDir, "papers/okonkwo-2019.pdf"));
      // The mockup's dock shows a reference: a person opens the PDF of a reference (Open PDF), so one reference gets the file.
      const listed = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; libraryId: string; sourceId: string; attachments: unknown[] }[] };
      const row = listed.rows.find((r) => r.attachments.length === 0);
      if (row === undefined) throw new Error("the fixture has no reference without a file");
      const attached = (await app.call("library.attachFile", { libraryId: row.libraryId, sourceId: row.sourceId, path: join(app.fixture.projectDir, "papers/okonkwo-2019.pdf") })) as { accepted: boolean };
      expect(attached.accepted).toBe(true);
      readerRoute = `#/reader?ref=${encodeURIComponent(row.qualifiedRef)}`;
    }
    if (["library manager", "folder import"].includes(pair.screen)) {
      await seedLiteratureParity(app, { includeImport: pair.screen === "folder import" });
    }
    // Every Library mockup draws the same side panel, with a count on Review queue and on Taxonomy.
    if (["library", "bibliometrics", "library manager", "folder import", "discover", "imports inbox", "reader"].includes(pair.screen)) await seedPanelCounts(app);
    const result: Result = { screen: pair.screen, theme: info.project.name, status: "error", missing: 0, extra: 0, unavailable: 0, honestUnavailable: [], differences: [] };
    const server = await startServer();
    const context = await browser.newContext({ colorScheme: info.project.name === "dark" ? "dark" : "light", viewport: { width: 1440, height: Number(process.env.PARITY_HEIGHT ?? 900) }, reducedMotion: "reduce", serviceWorkers: "block" });
    try {
      const allowlist = validateAllowlist(JSON.parse(readFileSync(join(root, "tests/ui/parity-allowlist.json"), "utf8")));
      expect(allowlist.filter((entry) => !screens.some((s) => s.screen === entry.screen && "route" in s) && !STARTUP_PARITY_STATES.some((state) => state === entry.screen)), "allowances for unknown or unbuilt screens are stale").toEqual([]);
      const blocked: string[] = [];
      await guardNetwork(context, server.origin, blocked);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/${pair.mockup}?theme=${info.project.name}${"mockupHash" in pair ? pair.mockupHash : ""}`, { waitUntil: "networkidle" });
      // reader.html is read on its Annotations tab, where the open note's row is (the app's driver below opens that tab).
      if (pair.screen === "reader") await mockup.evaluate(() => { location.hash = "#annotations"; });
      // The per-provider table is in stage 2, which #details leaves closed: a person opens it, in the app and in the mockup.
      if (pair.screen === "discover details") await mockup.locator("#run-details .rd-list > li").nth(1).locator("summary").click();
      await mockup.evaluate(() => document.fonts.ready);
      const seen = await watch(page, app.origin);
      await page.addInitScript((theme) => { localStorage.setItem("gs-theme", theme); }, info.project.name);
      // notebook.html and notebook-first-use.html draw the dock collapsed to its rail.
      if (pair.screen === "notebook" || pair.screen === "notebook-first-use" || pair.screen === "notebook-keys" || pair.screen === "notebook-run-files" || filesText !== undefined || filesClose !== undefined || filesCsv !== undefined || pair.screen === "files binary") await page.addInitScript(() => { localStorage.setItem("gs-panels", JSON.stringify({ dock: { hidden: true } })); });
      await page.emulateMedia({ colorScheme: info.project.name === "dark" ? "dark" : "light" });
      // PARITY_HEIGHT makes both pages tall, so a long page is photographed whole.
      if (process.env.PARITY_HEIGHT) await page.setViewportSize({ width: 1440, height: Number(process.env.PARITY_HEIGHT) });
      if (pair.screen === "agent-dock-grounded") await startGroundedFromTheDock(page);
      if (filesClose === "save-failed") await stubFullDisk(page);
      if (filesClose === "many") await stubDesktopSession(page, app.fixture.projectDir, "Blade fatigue study");
      await openApp(page, app, readerRoute ?? pair.route);
      await page.evaluate((theme) => document.documentElement.setAttribute("data-theme", theme), info.project.name);
      if (pair.screen === "keywords") {
        const table = page.getByRole("table", { name: "Keywords in All libraries in the path", exact: true });
        await expect(table.locator("tbody tr").first().locator("td").first()).toContainText("FEM");
        await expect(page.getByRole("heading", { level: 2, name: "FEM", exact: true })).toBeVisible();
        await expect(page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Keywords/ }).locator(".badge-count")).toBeVisible();
      } else if (pair.screen === "vocabulary-map") {
        const nodes = page.getByRole("figure", { name: /^Vocabulary map:/ }).locator(".gc-node");
        await expect(nodes.first()).toBeVisible();
        // The mockup shows "cohesive zone model" selected: a person clicks it.
        await nodes.filter({ hasText: "cohesive zone model" }).locator("circle").click();
        await expect(page.getByRole("complementary", { name: "Dock" }).getByRole("heading", { level: 2, name: "cohesive zone model" })).toBeVisible();
      } else if (pair.screen === "vocabulary migration") {
        await expect(page.getByRole("heading", { name: "This project has its own vocabulary from before" })).toBeVisible();
      } else if (pair.screen === "keyword-review") {
        await expect(page.getByRole("article").first()).toBeVisible();
      } else if (pair.screen === "taxonomy") {
        const themes = page.getByRole("table", { name: "Themes and their sources", exact: true });
        await expect(themes.locator("tbody tr").nth(1)).toBeVisible();
        // The mockup's dock describes Variable-amplitude loading: a person selects it.
        await themes.getByRole("row", { name: /^Variable-amplitude loading/ }).click();
        await expect(page.getByRole("list", { name: "Articles in this theme" }).getByRole("listitem")).toHaveCount(5);
      } else if (pair.screen === "imports inbox") {
        await expect(page.getByRole("table", { name: "Documents waiting for a library", exact: true })).toBeVisible();
        await expect(page.getByRole("complementary", { name: "Dock" }).getByRole("heading", { level: 2 })).toBeVisible();
      } else if (pair.screen === "library" || enrichmentState !== undefined) {
        const grid = page.getByRole("grid", { name: /^References in/ });
        // ADR-0013 defaults References to the ordered project-path aggregate (12 + 6 sources).
        await expect(grid.getByRole("row")).toHaveCount(19);
        // A mockup state with its dialog open covers the page behind it: only the others can be clicked through.
        if (enrichmentState !== "enrich-library-failed") {
          const mockupTree = mockup.getByRole("tree", { name: "Libraries and collections" });
          const mockupAll = mockupTree.getByRole("treeitem", { name: /All libraries in the path/ });
          await expect(mockupAll).toHaveAttribute("aria-selected", "true");
          await mockupTree.getByRole("treeitem", { name: /Lab shared/ }).click();
          await expect(mockup.getByRole("grid", { name: "References in Lab shared" }).getByRole("row")).toHaveCount(6);
          await expect(mockup.getByRole("searchbox", { name: "Filter this library" })).toBeVisible();
          await mockupAll.click();
          await expect(mockup.getByRole("grid", { name: "References in All libraries in the path" }).getByRole("row")).toHaveCount(9);
        }
        await openReference(page);
        // The request is refused for want of a network grant, and the block says so; the dialog's pass fails and says why.
        if (enrichmentState === "offline") {
          await page.getByRole("button", { name: "Enrich this reference", exact: true }).click();
          await expect(page.getByRole("region", { name: "Enrichment" }).getByRole("alert")).toBeVisible();
        }
        if (enrichmentState === "enrich-library-failed") {
          await page.getByRole("button", { name: "Enrich references…", exact: true }).click();
          await expect(page.getByRole("dialog", { name: /^Enrich references in / }).getByRole("alert")).toContainText("cannot reach the network");
        }
      } else if (pair.screen === "bibliometrics") {
        await openReference(page);
        await page.getByRole("tab", { name: "Bibliometrics", exact: true }).click();
        await expect(page.locator("#scope-note")).toContainText("selected works");
        await expect(page.locator("#network-note")).toContainText("Provider completeness unknown");
      } else if (pair.screen === "folder import") {
        await page.getByRole("textbox", { name: "Folder", exact: true }).fill("papers");
        await page.getByRole("button", { name: "Start import", exact: true }).click();
        const review = page.getByRole("table", { name: "One row per file" });
        await expect(review).toBeVisible({ timeout: 60_000 });
        // The mockup's dock shows an imported reference: a person opens one from the review.
        await review.getByRole("link", { name: /^\S+:S-\d+$/ }).first().click();
        await expect(page.getByRole("complementary", { name: "Dock" }).getByRole("heading", { level: 2 })).toBeVisible();
      } else if (pair.screen === "files") {
        await openFilesParity(page);
        // files.html draws the table sorted by cycles, ascending.
        await sortByCycles(page);
        await expect(page.getByRole("heading", { level: 1, name: /coupons\.csv/ })).toBeVisible();
      } else if (pair.screen.startsWith("files new")) {
        // files-new.html: coupons.csv is open (the folder data/ is its folder), and a name is being typed under data/.
        await openFilesParity(page);
        await page.getByRole("button", { name: pair.screen === "files new folder" ? "New folder" : "New file", exact: true }).click();
        const input = page.getByRole("textbox", { name: pair.screen === "files new folder" ? "New folder name" : "New file name" });
        await input.fill(pair.screen === "files new folder" ? "analysis" : pair.screen === "files new error" ? "coupons.csv" : "notes.md");
        if (pair.screen === "files new error") {
          await input.press("Enter");
          await expect(page.getByRole("alert").filter({ hasText: "already exists" })).toBeVisible();
        }
      } else if (pair.screen.startsWith("files tree ")) {
        await openFilesTreeParity(page, pair.screen.slice("files tree ".length) as FilesTreeState);
      } else if (pair.screen === "files binary") {
        await openFilesBinaryParity(page);
      } else if (filesCsv !== undefined) {
        await openFilesCsvParity(page, app.fixture.projectDir, filesCsv);
      } else if (filesText !== undefined) {
        await openFilesTextParity(page, app.fixture.projectDir, filesText);
      } else if (filesClose !== undefined) {
        await openFilesCloseParity(page, app.fixture.projectDir, filesClose);
      } else if (filesManuscript !== undefined) {
        await openManuscriptParity(page, filesManuscript, grammarState ?? "found");
        const buildState = pair.screen.startsWith("files manuscript build ") ? (pair.screen.split(" ")[3] as BuildParityState) : undefined;
        if (buildState !== undefined) await driveBuildState(page, app, buildState);
        if (referencesState !== undefined) await driveReferencesState(page, app, referencesState);
      } else if (pair.screen === "reader") {
        await expect(page.locator('.rd-slot[data-page="1"] .rd-text')).toContainText("Fatigue tests");
        // The mockup is on page 2 with one highlight selected: a person goes to page 2, marks a passage and opens its row.
        const number = page.getByRole("textbox", { name: "Page number" });
        await number.fill("2");
        await number.press("Enter");
        await expect(page.getByRole("article", { name: /^Page 2 of / })).toBeVisible();
        await expect(page.locator('.rd-slot[data-page="2"] .rd-text')).toContainText("Life to failure");
        // Reading is the default tool: the person turns Highlight on to mark the passage and off again (the mockup has Hand on, and the note's card open).
        const tools = page.getByRole("group", { name: "Annotation tool" });
        await tools.getByRole("button", { name: "Highlight" }).click();
        await page.evaluate(() => {
          const spans = [...document.querySelectorAll<HTMLElement>(".rd-text > span")];
          const first = spans.find((s) => s.textContent?.includes("Life to failure"));
          if (!first?.firstChild) throw new Error("text not found");
          const range = document.createRange();
          range.setStart(first.firstChild, 0);
          range.setEnd(first.firstChild, (first.textContent as string).length);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);
          first.closest(".rd-page")?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        });
        // The notes are in the dock's Annotations tab; the mockup is read on its Annotations tab (reader.html#annotations), where the open note's row is.
        const dockTabs = page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("tab");
        await dockTabs.getByText("Annotations").click();
        const list = page.getByRole("list", { name: "Notes on this source" });
        await expect(list.getByRole("listitem")).toHaveCount(1);
        await tools.getByRole("button", { name: "Highlight" }).click();
        await list.getByRole("listitem").first().click();
        // The mockup's note has text: the person adds it from the card, saves, and the read-only card is what shows.
        await page.getByRole("dialog", { name: "Note", exact: true }).getByRole("button", { name: "Add note" }).click();
        await page.getByRole("textbox", { name: "Note text" }).fill("The 38 % gain holds only for spectrum B. Check it against [[C-004]] before citing it");
        await page.getByRole("dialog", { name: "Selected passage" }).getByRole("button", { name: "Save" }).click();
        await expect(page.getByRole("dialog", { name: "Note", exact: true })).toBeVisible();
        // The mockup's highlight is green: the card's swatch row changes it.
        await page.getByRole("dialog", { name: "Note", exact: true }).getByRole("radio", { name: "Green" }).click();
        await expect(page.getByRole("dialog", { name: "Note", exact: true }).getByRole("radio", { name: "Green" })).toHaveAttribute("aria-checked", "true");
      } else if (pair.screen === "map") {
        await expect(page.locator(".react-flow__node")).toHaveCount(10);
        // The mockup reads the note spectrum-loading-hypotheses: a person opens it from the Notes tree.
        await page.getByRole("tree", { name: "Notes", exact: true }).getByRole("treeitem", { name: /spectrum-loading-hypotheses/ }).click();
        await expect(page.getByRole("heading", { level: 1, name: "Spectrum loading hypotheses" })).toBeVisible();
      } else if (pair.screen.startsWith("map notes ")) {
        await expect(page.locator(".react-flow__node")).toHaveCount(10);
        await openMapNotesParity(page, app.fixture.projectDir, pair.screen.slice("map notes ".length) as MapNotesState);
      } else if (pair.screen === "notebook-dock") {
        // The mockup has fatigue-sn-fit open, its second code cell being edited with completions open.
        const notebooks = page.getByRole("tree", { name: "Notebooks", exact: true });
        await notebooks.getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
        await expect(page.getByRole("main", { name: "Notebook fatigue-sn-fit" })).toBeVisible();
        await expect(page.getByRole("table", { name: "Variables in the kernel" })).toBeVisible();
        const second = page.getByRole("region", { name: "Code cell, run 2" });
        await second.focus();
        await page.keyboard.press("Enter");
        await expect(second.getByRole("textbox", { name: "Python source" })).toBeFocused();
        await page.keyboard.press("Control+End");
        await page.keyboard.type("\nb, logA = np.poly");
        await expect(second.locator(".suggest-widget .monaco-list-row").first()).toBeVisible();
        await page.getByRole("row", { name: /coupons/ }).click();
      } else if (pair.screen === "agent-dock-grounded") {
        // The mockup is fatigue-sn-fit with its dock on the Agent tab, after one grounded question.
        await askGroundedInTheDock(page, { kernel: true });
        // ...and its second code cell being edited with the kernel's completions open, as in notebook-dock.html.
        const second = page.getByRole("region", { name: "Code cell, run 2" });
        await second.focus();
        await page.keyboard.press("Enter");
        await expect(second.getByRole("textbox", { name: "Python source" })).toBeFocused();
        await page.keyboard.press("Control+End");
        await page.keyboard.type("\nb, logA = np.poly");
        await expect(second.locator(".suggest-widget .monaco-list-row").first()).toBeVisible();
      } else if (pair.screen === "notebook-first-use") {
        await expect(page.getByRole("main", { name: "Create an environment" })).toBeVisible();
      } else if (pair.screen === "ledger") {
        // The mockup's dock shows draft C-019: a person selects its row.
        const claims = page.getByRole("table", { name: "Claims", exact: true });
        await claims.getByRole("button", { name: /^Claim C-019\./ }).click();
        await expect(page.getByRole("heading", { level: 3, name: "Promote draft C-019?" })).toBeVisible();
      } else if (pair.screen === "environments") {
        await expect(page.getByRole("main", { name: "Environment fatigue-fe" })).toBeVisible();
      } else if (pair.screen === "environments-add") {
        // The mockup is the state after typing “meshio” in the search and pressing Add on its first row.
        await page.getByRole("main", { name: "Environment fatigue-fe" }).getByRole("searchbox", { name: "Search packages" }).fill("meshio");
        await page.getByRole("button", { name: "Add meshio to fatigue-fe" }).click();
        await expect(page.getByRole("group", { name: "Add meshio to fatigue-fe?" })).toBeVisible();
      } else if (pair.screen === "environments-new") {
        // The mockup has the form open on a name the person has typed.
        await page.getByRole("button", { name: "New environment" }).click();
        await page.getByLabel("Environment name").fill("fatigue-fe-py313");
        await expect(page.getByRole("main", { name: "New environment" })).toBeVisible();
      } else if (pair.screen === "notebook" || pair.screen === "notebook-run-files") {
        // The mockup has one notebook open, fatigue-sn-fit, selected, with its second code cell selected.
        const notebooks = page.getByRole("tree", { name: "Notebooks", exact: true });
        // The first notebook opens by itself; the mockup has only fatigue-sn-fit open, so that one is closed and fatigue-sn-fit opened.
        await page.getByRole("img", { name: "Close coupon-cleaning.ipynb" }).click();
        await notebooks.getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
        await page.getByRole("tab", { name: /^fatigue-sn-fit\.ipynb/ }).click();
        await expect(page.getByRole("main", { name: "Notebook fatigue-sn-fit" })).toBeVisible();
        await page.getByRole("region", { name: "Code cell, run 2" }).getByLabel("Python source").click();
        await expect(page.getByRole("region", { name: "Code cell, run 2, selected" })).toBeVisible();
      } else if (pair.screen === "notebook-keys") {
        // As notebook.html: one notebook open, fatigue-sn-fit. Then the states notebook-keys.html draws, reached by the keys it is about.
        const notebooks = page.getByRole("tree", { name: "Notebooks", exact: true });
        await page.getByRole("img", { name: "Close coupon-cleaning.ipynb" }).click();
        await notebooks.getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
        await page.getByRole("tab", { name: /^fatigue-sn-fit\.ipynb/ }).click();
        const cells = page.getByRole("region", { name: /^(Code|Markdown|Raw) cell/ });
        await expect(cells).toHaveCount(4);
        // Shift+R on the last Markdown cell draws it beside its source; the heading of the S–N fit is the selected cell; 0 0 asks.
        await cells.nth(3).focus();
        await page.keyboard.press("Shift+r");
        await expect(cells.nth(3).getByLabel("Markdown source")).toBeVisible();
        await cells.nth(1).focus();
        await page.keyboard.press("0");
        await page.keyboard.press("0");
        await expect(page.getByRole("alertdialog", { name: "Restart the kernel?" })).toBeVisible();
      } else if (pair.screen.startsWith("Settings")) {
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        // The mockup shows the Scopus key box open: that is a state, reached by pressing "Set key…".
        // The mockup shows the results of a search: a state, reached by searching.
        if (pair.screen === "Settings providers") {
          await page.getByRole("searchbox", { name: "Search the plugin registry" }).fill("pi-");
          await page.getByRole("button", { name: "Search", exact: true }).click();
          await expect(page.getByRole("list", { name: "Search results" })).toBeVisible();
        }
        // The page reads the person's settings once the server answers: the state the mockup draws is on screen when they are.
        // settings-latex.html#steps is reached from the choices: Show the steps.
        if (pair.screen === "Settings latex") await expect(page.getByRole("heading", { name: "TeX Live 2025 found" })).toBeVisible();
        if (pair.screen === "Settings latex none") await expect(page.getByRole("heading", { name: "No LaTeX environment found" })).toBeVisible();
        if (pair.screen === "Settings latex steps") {
          await page.getByRole("list", { name: "LaTeX environments you can set up" }).getByRole("button", { name: "Show the steps…" }).first().click();
          await expect(page.getByRole("heading", { name: "Install TeX Live or MiKTeX with your system" })).toBeVisible();
        }
        // The states of the Tectonic fetch are reached as a person reaches them: Set up Tectonic…, then Download Tectonic.
        const setUp = async () => page.getByRole("list", { name: "LaTeX environments you can set up" }).getByRole("button", { name: "Set up Tectonic…" }).click();
        if (["Settings latex confirm", "Settings latex fetching", "Settings latex failed", "Settings latex offline"].includes(pair.screen)) {
          await expect(page.getByRole("heading", { name: "No LaTeX environment found" })).toBeVisible();
          await setUp();
          await expect(page.getByRole("heading", { name: "Download and set up Tectonic?" })).toBeVisible();
        }
        if (["Settings latex fetching", "Settings latex failed", "Settings latex offline"].includes(pair.screen)) await page.getByRole("button", { name: "Download Tectonic" }).click();
        if (pair.screen === "Settings latex fetching") {
          await expect(page.getByRole("heading", { name: "Downloading Tectonic" })).toBeVisible();
          await expect(page.getByRole("progressbar", { name: "Tectonic download" })).toHaveAttribute("aria-valuenow", "38");
        }
        if (pair.screen === "Settings latex failed") await expect(page.getByRole("heading", { name: "Tectonic could not be downloaded" })).toBeVisible();
        if (pair.screen === "Settings latex offline") await expect(page.getByRole("heading", { name: "No network connection" })).toBeVisible();
        if (pair.screen === "Settings latex managed") await expect(page.getByRole("heading", { name: /^Tectonic \d/ })).toBeVisible();
        // The grammar section's states are reached as a person reaches them: Set up LTeX+…, then Download LTeX+.
        if (pair.screen.startsWith("Settings latex grammar")) {
          await expect(page.getByRole("heading", { name: "TeX Live 2025 found" })).toBeVisible();
          if (pair.screen.endsWith("installed")) await expect(page.getByRole("heading", { name: "LTeX+ 19.0.0" })).toBeVisible();
          else {
            await expect(page.getByRole("heading", { name: "LTeX+ is not installed" })).toBeVisible();
            await page.getByRole("button", { name: "Set up LTeX+…" }).click();
            await expect(page.getByRole("heading", { name: "Download and set up LTeX+?" })).toBeVisible();
          }
          if (!pair.screen.endsWith("installed") && !pair.screen.endsWith("confirm")) await page.getByRole("button", { name: "Download LTeX+" }).click();
          if (pair.screen.endsWith("fetching")) {
            await expect(page.getByRole("heading", { name: "Downloading LTeX+" })).toBeVisible();
            await expect(page.getByRole("progressbar", { name: "LTeX+ download" })).toHaveAttribute("aria-valuenow", "38");
          }
          if (pair.screen.endsWith("failed")) await expect(page.getByRole("heading", { name: "LTeX+ could not be downloaded" })).toBeVisible();
          if (pair.screen.endsWith("offline")) await expect(page.getByRole("heading", { name: "No network connection" })).toBeVisible();
        }
        if (pair.screen === "Settings appearance large") await expect(page.locator("#scale-seg [aria-pressed=true]")).toHaveText("150 %");
        if (pair.screen === "Settings appearance classics") await expect(page.locator("#reset-note")).toContainText("Dracula");
        if (pair.screen === "Settings sources")
          await page.getByRole("row", { name: /Scopus/ }).getByRole("button", { name: "Set key…" }).click();
      } else if (pair.screen === "library manager") {
        await expect(page.getByRole("heading", { name: "Registered libraries" })).toBeVisible();
        await openReference(page);
        await page.getByRole("tab", { name: "Libraries", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Registered libraries" })).toBeVisible();
        // The mockup shows the path being edited: the list of libraries to add open, and an edit waiting to be saved.
        await page.getByRole("button", { name: "Add a library to the path", exact: true }).click();
        await page.getByRole("combobox", { name: "Share personal-notes" }).selectOption("group");
        await expect(page.getByRole("button", { name: "Save path", exact: true })).toBeEnabled();
      } else if (pair.screen === "discover") {
        await expect(page.getByRole("tab", { name: /Ask the agent/ })).toBeVisible();
      } else if (discoverState !== undefined) {
        await driveDiscoverParity(page, app, discoverState);
      } else if (pair.screen === "agent") {
        await openAgentParity(page);
      } else if (pair.screen === "agent grounded") {
        await openGroundedParity(page);
      }
      await page.evaluate(() => document.fonts.ready);
      // PARITY_SHOTS=<dir> saves the app and the mockup for a person to look at side by side.
      if (process.env.PARITY_SHOTS) {
        const slug = pair.screen.replaceAll(" ", "-");
        // The reader is on page 2 (the page number follows the scroll): scrolling it back would change what is compared.
        if (pair.screen !== "reader") await page.evaluate(() => { for (const element of document.querySelectorAll("*")) if (element.scrollTop > 0) element.scrollTop = 0; });
        // The app's page is the one in front, as it is for a person: a page behind draws no focus ring.
        await page.bringToFront();
        // A key press tells the page the last input was the keyboard, as it was for the person who pressed Ctrl+W: the focus ring is drawn.
        if ((filesClose !== undefined && filesClose !== "tab") || pair.screen.startsWith("files tree delete")) await page.keyboard.press("Shift");
        await page.screenshot({ path: join(process.env.PARITY_SHOTS, `${slug}-app-${info.project.name}.png`) });
        await mockup.screenshot({ path: join(process.env.PARITY_SHOTS, `${slug}-mockup-${info.project.name}.png`) });
      }
      const infoResult = await app.call("app.info", {}) as { projectName: string };
      const mock = await inventory(mockup, infoResult.projectName);
      const actual = await inventory(page, infoResult.projectName, { ...allMockupSymbols(), ...mock.symbols });
      const differences = compare(mock.items, actual.items, result.honestUnavailable);
      result.unavailable = result.honestUnavailable.length;
      // The build states of files-manuscript-build.html share the page's host chrome (tabs, comment gutters, the splitters) with files-manuscript.html#build:
      // they take that screen's allowances, none of their own. Each state shows a subset of them, so unused ones are not stale there.
      // The close question's states share the host chrome of files-text.html#edit (same tree, tabs and status bar): they take that screen's allowances, none of their own.
      // Editor and LaTeX has no allowance of its own: it is a Settings page with the Settings host chrome (the retired Manuscripts entry and the side panel's splitter), which "Settings notifications" lists and nothing else.
      // The references states of files-manuscript-references.html have the dock on Proposals, as files-manuscript.html does: they take that screen's allowances.
      const allowanceScreen = discoverState !== undefined ? "discover" : pair.screen.startsWith("files tree ") ? "files new" : pair.screen.startsWith("files manuscript references ") || pair.screen.startsWith("files manuscript grammar ") ? "files manuscript" : pair.screen.startsWith("files manuscript build ") ? "files manuscript build" : pair.screen.startsWith("files close unsaved ") ? "files text edit" : pair.screen.startsWith("Settings latex") ? "Settings notifications" : pair.screen.startsWith("map notes ") ? "map" : enrichmentState !== undefined ? "library" : pair.screen;
      // The close question's own entries (the dock-rail ordering, ADR-0062) sit beside the host chrome's, which it takes from files text edit.
      const entries = pair.screen.startsWith("files close unsaved ") ? allowlist.map((entry) => (entry.screen === pair.screen ? { ...entry, screen: allowanceScreen } : entry)) : allowlist;
      const checked = applyAllowlist(allowanceScreen, differences, entries);
      result.differences = checked.remaining;
      result.missing = checked.remaining.filter((d) => d.kind === "missing").length;
      result.extra = checked.remaining.filter((d) => d.kind === "extra").length;
      result.status = result.missing + result.extra ? "drift" : "match";
      await info.attach("parity-inventory", { body: JSON.stringify({ mock: mock.items, app: actual.items, differences, honestUnavailable: result.honestUnavailable, stale: checked.stale }, null, 2), contentType: "application/json" });
      expect.soft(allowanceScreen === pair.screen ? checked.stale : [], "stale parity allowances").toEqual([]);
      expect.soft(blocked, "mockup remote requests").toEqual([]);
      expect.soft(seen.forbidden, "app remote requests").toEqual([]);
      expect(checked.remaining.map((d) => `${d.kind}: ${d.item}`), `Structural drift: ${pair.screen} (${info.project.name})`).toEqual([]);
    } catch (error) {
      if (result.status === "error") result.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      // The running build of files-manuscript-build.html#building is held by a stand-in until it is let go.
      if (pair.screen === "files manuscript build building") await release(app);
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
