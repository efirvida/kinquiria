import { join } from "node:path";

/**
 * Where a project keeps its files (ADR-0067). This module is the only place that knows a name inside the
 * project: the application's hidden folder and every path in it, and the defaults for where new things go.
 * Callers ask for an entry; none of them writes `notes/` or `.workbench/` as a string.
 *
 * Two tables of the same entries exist on purpose. `ADOPTED_LAYOUT` is the layout the ADR decides and the one every
 * caller gets. `LEGACY_LAYOUT` is the layout of the projects made before ADR-0067: it is read by `projectState`
 * (what an old project looks like) and by the migration (L6), which moves each entry from its `LEGACY_LAYOUT` path
 * to its `ADOPTED_LAYOUT` path. The two tables are the only list of what moves.
 *
 * Paths are project-relative with `/`, never absolute, so they can be stored and compared.
 */

export interface LayoutTable {
  /** The hidden folder: everything the application keeps for the project lives under it (ADR-0067 d.1). */
  readonly applicationFolder: string;
  /** The descriptor: where things are, and what the project is called (ADR-0025). */
  readonly projectFile: string;
  /** The project's research record (a ledger root). */
  readonly ledger: string;
  /** The project's default library (a library root, holding `library/` and its blobs). */
  readonly defaultLibrary: string;
  readonly notes: string;
  /** The agent's proposals and decisions. */
  readonly proposals: string;
  /** The comments on the manuscripts, one file for each conversation (ADR-0034, amendment of 2026-12-24). */
  readonly comments: string;
  /** The versions of the project's texts (ADR-0086). */
  readonly history: string;
  /** The files the person keeps as they came, with their fingerprints. */
  readonly originals: string;
  /** Where the files copied from another computer came from (ADR-0108). */
  readonly cameFrom: string;
  /** The last time the analyses ran from the beginning, and what came out other than what was kept. */
  readonly resultsCheck: string;
  /** What Lean said of each file of proofs the last time it was checked (ADR-0085). */
  readonly proofs: string;
  /** Which theorem proves each equation of the manuscripts, and the two texts that were compared (ADR-0085). */
  readonly equationTies: string;
  /** The plan of the study, every version as it was fixed, and what each claim says of it (ADR-0092). */
  readonly studyPlan: string;
  /** What each column of a table is, and its unit (ADR-0097). */
  readonly columns: string;
  /** What the person marked to read or as read, and what they take from each work (ADR-0096). */
  readonly reading: string;
  /** What the person said of the package to deposit, and the last one that was made (ADR-0093). */
  readonly deposit: string;
  /** The check before submitting: rules of journals, checklists, checks and what the person said of them (ADR-0023). */
  readonly submission: string;
  /** The keyword records: concepts, taxonomy, proposals, assertions. */
  readonly vocabulary: string;
  /** The libraries of the project before `project.yaml` held them (`libraries.json`); read, never written by default. */
  readonly librarySelection: string;
  /** The project's own registry of libraries (ids to folders). */
  readonly libraryRegistry: string;
  readonly discover: string;
  readonly keywords: string;
  readonly selection: string;
  readonly retrieval: string;
  readonly imports: string;
  readonly sessions: string;
  /** The reviews of important results, one folder each: the review and the texts it froze (ADR-0079). */
  readonly reviews: string;
  /** The copies of a manuscript that were sent for review, one record each (ADR-0086). */
  readonly sentCopies: string;
  /** What a project that is itself a copy to review says of it: who sent it, and what they ask. */
  readonly reviewCopy: string;
  readonly build: string;
  readonly settings: string;
  readonly notebookPermissions: string;
  /** The runs of the project's scripts, one JSON line each, and what is kept for each script: its arguments and folder (ADR-0073). */
  readonly scriptRuns: string;
  /** The names that files had, one JSON line for each change: what was written down of a file is followed to its name of now. */
  readonly renames: string;
  /** What ended lately (a task, a session of the agent, a review), for "For you". */
  readonly endedWork: string;
  readonly scriptSettings: string;
  /** One file for each job: what it was, how it ended and what it printed (ADR-0053). */
  readonly jobs: string;
  readonly environment: string;
  /** The manifest and the lock of the environment the project uses, so that another computer can make the same one. */
  readonly environmentCopy: string;
  /** The packages the agent suggested for an environment, and what the person decided. */
  readonly packageProposals: string;
  readonly citationKeys: string;
  readonly projectIndex: string;
  /** Where a kept output (a figure, a table) is written: a file the person owns (ADR-0067 d.6). */
  readonly keptOutputs: string;
  /** The records of kept outputs, one per file: the application's. */
  readonly keptOutputRecords: string;
}

export type LayoutEntry = keyof LayoutTable;

export const LEGACY_LAYOUT: LayoutTable = Object.freeze({
  applicationFolder: ".workbench",
  projectFile: "project.yaml",
  ledger: "ledger",
  defaultLibrary: "library",
  notes: "notes",
  proposals: "proposals",
  comments: ".workbench/comments",
  history: ".workbench/history",
  originals: ".workbench/originals.json",
  cameFrom: ".workbench/came-from.json",
  resultsCheck: ".workbench/results-check",
  proofs: ".workbench/proofs",
  equationTies: ".workbench/equation-ties.json",
  studyPlan: ".workbench/study-plan.json",
  reading: ".workbench/reading.json",
  columns: ".workbench/columns.json",
  deposit: ".workbench/deposit",
  submission: ".workbench/submission",
  vocabulary: "vocabulary",
  librarySelection: "libraries.json",
  libraryRegistry: ".workbench/libraries.json",
  discover: ".workbench/discover",
  keywords: ".workbench/keywords",
  selection: ".workbench/selection",
  retrieval: ".workbench/retrieval",
  imports: ".workbench/imports",
  sessions: ".workbench/sessions",
  reviews: ".workbench/reviews",
  sentCopies: ".workbench/sent-copies",
  reviewCopy: ".workbench/review-copy.json",
  build: ".workbench/build",
  settings: ".workbench/settings.json",
  notebookPermissions: ".workbench/notebook-permissions.json",
  scriptRuns: ".workbench/script-runs.jsonl",
  renames: ".workbench/renames.jsonl",
  endedWork: ".workbench/ended-work.json",
  scriptSettings: ".workbench/scripts.json",
  jobs: ".workbench/jobs",
  environment: ".workbench/environment.json",
  environmentCopy: ".workbench/environment",
  packageProposals: ".workbench/package-proposals.jsonl",
  citationKeys: ".workbench/citation-keys.json",
  projectIndex: ".workbench/project-index.sqlite",
  keptOutputs: "artifacts",
  keptOutputRecords: "artifacts",
});

/**
 * ADR-0067. `libraries.json` of the old root and `.workbench/libraries.json` would both be `libraries.json` in
 * the hidden folder, so the old selection file takes `libraries-selection.json` (decision of L1, reversible here).
 * The records of kept outputs go to `kept-outputs/` (the ADR names no folder).
 */
export const ADOPTED_LAYOUT: LayoutTable = Object.freeze({
  applicationFolder: ".kinquiria",
  projectFile: ".kinquiria/project.yaml",
  ledger: ".kinquiria/ledger",
  defaultLibrary: ".kinquiria/library",
  notes: ".kinquiria/notes",
  proposals: ".kinquiria/proposals",
  comments: ".kinquiria/comments",
  history: ".kinquiria/history",
  originals: ".kinquiria/originals.json",
  cameFrom: ".kinquiria/came-from.json",
  resultsCheck: ".kinquiria/results-check",
  proofs: ".kinquiria/proofs",
  equationTies: ".kinquiria/equation-ties.json",
  studyPlan: ".kinquiria/study-plan.json",
  reading: ".kinquiria/reading.json",
  columns: ".kinquiria/columns.json",
  deposit: ".kinquiria/deposit",
  submission: ".kinquiria/submission",
  vocabulary: ".kinquiria/vocabulary",
  librarySelection: ".kinquiria/libraries-selection.json",
  libraryRegistry: ".kinquiria/libraries.json",
  discover: ".kinquiria/discover",
  keywords: ".kinquiria/keywords",
  selection: ".kinquiria/selection",
  retrieval: ".kinquiria/retrieval",
  imports: ".kinquiria/imports",
  sessions: ".kinquiria/sessions",
  reviews: ".kinquiria/reviews",
  sentCopies: ".kinquiria/sent-copies",
  reviewCopy: ".kinquiria/review-copy.json",
  build: ".kinquiria/build",
  settings: ".kinquiria/settings.json",
  notebookPermissions: ".kinquiria/notebook-permissions.json",
  scriptRuns: ".kinquiria/script-runs.jsonl",
  renames: ".kinquiria/renames.jsonl",
  endedWork: ".kinquiria/ended-work.json",
  scriptSettings: ".kinquiria/scripts.json",
  jobs: ".kinquiria/jobs",
  environment: ".kinquiria/environment.json",
  environmentCopy: ".kinquiria/environment",
  packageProposals: ".kinquiria/package-proposals.jsonl",
  citationKeys: ".kinquiria/citation-keys.json",
  projectIndex: ".kinquiria/project-index.sqlite",
  keptOutputs: ".kinquiria/kept-outputs/files",
  keptOutputRecords: ".kinquiria/kept-outputs",
});

/** The layout the code uses (ADR-0067). The legacy table is only what the migration reads. */
const ACTIVE: LayoutTable = ADOPTED_LAYOUT;

/**
 * The folder the old vocabulary clean-up archives the project's own vocabulary files into is `<prefix><time>`. Before
 * ADR-0067 it was made at the project root; now it is made inside the application's folder, and the migration moves
 * the old ones there.
 */
export const VOCABULARY_ARCHIVE_PREFIX = "vocabulary-migrated-";

/**
 * Where the migration of an old project keeps what it needs (ADR-0067 d.8), inside the application's folder: while
 * it runs, `journal.json` (the plan and how far it got); after it, `record.json` (what moved and what was rewritten)
 * and `backup/` (every file it rewrote, as it was). A project that has a journal has an unfinished migration.
 */
export const MIGRATION_FOLDER = `${ADOPTED_LAYOUT.applicationFolder}/migration`;
export const MIGRATION_JOURNAL = `${MIGRATION_FOLDER}/journal.json`;

export const LAYOUT_ENTRIES = Object.freeze(Object.keys(LEGACY_LAYOUT) as LayoutEntry[]);

/** The project-relative path of an entry, with `/`, and what is under it when segments follow. */
export function layoutRelative(entry: LayoutEntry, ...segments: string[]): string {
  return [ACTIVE[entry], ...segments].join("/");
}

/** The absolute path of an entry of the project at `root`. */
export function layoutPath(root: string, entry: LayoutEntry, ...segments: string[]): string {
  return join(root, ACTIVE[entry], ...segments);
}

/**
 * Whether a project-relative path is the application's hidden folder or inside it: the file methods refuse it
 * (ADR-0067 d.7). The path is read as the file system would: `.` and empty parts are nothing, `..` takes the
 * previous part away (a path that climbs above the project is not inside it), a backslash separates like `/`, and the
 * name is compared without regard to case, because on a case-insensitive file system `.Kinquiria` is the same
 * folder. Symlinks are not decided here (no file system is read): the caller resolves the path first.
 */
export function isInsideApplicationFolder(relativePath: string): boolean {
  const parts: string[] = [];
  for (const part of relativePath.split(/[\\/]/)) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.pop() === undefined) return false;
      continue;
    }
    parts.push(part);
  }
  return parts[0]?.toLowerCase() === ACTIVE.applicationFolder.toLowerCase();
}

export interface DefaultLocation {
  readonly name: string;
  readonly path: string;
  readonly description: string;
}

/**
 * Where a new thing is made when the person does not say where (ADR-0067 d.5); also what the descriptor lists
 * when the project has the folder. The folders of the person's own work are theirs: these are only defaults.
 */
export function defaultLocations(): readonly DefaultLocation[] {
  return [
    {
      name: "ledger",
      path: ACTIVE.ledger,
      description: "Research record: claims, evidence links, checks and runs.",
    },
    { name: "notes", path: ACTIVE.notes, description: "The person's notes (Markdown)." },
    { name: "maps", path: "maps", description: "Concept maps (JSON Canvas)." },
    { name: "notebooks", path: "analysis", description: "Analysis notebooks." },
    { name: "data", path: "data", description: "Data files." },
    {
      name: "proposals",
      path: ACTIVE.proposals,
      description: "Changes proposed by the agent, awaiting a decision.",
    },
    { name: "manuscript", path: "manuscript", description: "The manuscript sources." },
  ];
}
