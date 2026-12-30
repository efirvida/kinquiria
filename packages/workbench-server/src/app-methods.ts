/** The application, its project and the work it does in the background: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, libraryId, TASK_STATES } from "./common-schemas.js";
import { importedFile } from "./imports-methods.js";
import { startupReadiness } from "./methods/project.js";
import { preparationProgress } from "./methods/project-preparation.js";
import {
  array,
  bool,
  type Infer,
  int,
  lit,
  nonEmpty,
  object,
  oneOf,
  record,
  type Schema,
  str,
  tagged,
} from "./schema.js";

/** Getting the full texts of a library's references, several at a time (ADR-0028). */
const fullTextCounts = object({
  stored: int(),
  no_open_copy: int(),
  open_it_yourself: int(),
  failed: int(),
});

export const PROTOCOL_VERSION = 1;

const counts = object({
  identified: int(),
  identified_from_header: int(),
  ambiguous: int(),
  unidentified: int(),
  failed: int(),
  skipped_known: int(),
});

const folderImportTask = object(
  {
    id: nonEmpty(),
    kind: lit("folder_import"),
    owner: lit("app"),
    state: oneOf(TASK_STATES),
    /** The folder and the library the import was started for, as given to `import.folder.start`. */
    folder: nonEmpty(),
    libraryId,
  },
  {
    progress: object(
      { done: int(), total: int(), nonPdf: int(), counts },
      /** The file being read: `index` is 1-based among the PDFs, `path` is inside the folder. */
      { current: object({ index: int(), path: str() }) },
    ),
    result: object({
      counts,
      nonPdf: int(),
      /** The first of them, by path inside the folder. */
      leftOut: array(nonEmpty()),
      cancelled: bool(),
      files: array(importedFile),
    }),
    error: str(),
  },
);

/** `watch` is present only when the project cannot be watched; absent means it is. */
const appInfo = object(
  { protocol: lit(PROTOCOL_VERSION), projectName: str(), serverPid: int() },
  {
    watch: lit("unavailable"),
    /** What is deleted goes to the trash of the system; without it, it is deleted for good. */
    trash: lit(true),
    /** The project is a copy to review: its main file (ADR-0086 decision 9). */
    reviewCopy: nonEmpty(),
  },
);

const fullTextsTask = object(
  {
    id: nonEmpty(),
    kind: lit("full_texts"),
    owner: lit("app"),
    state: oneOf(TASK_STATES),
    libraryId: str(),
  },
  {
    progress: object({ done: int(), total: int(), counts: fullTextCounts, current: array(str()) }),
    /** A site waiting for the person to pass its robot check in the window that opened. */
    waiting: object({ host: nonEmpty(), url: nonEmpty(), references: int(), queued: int() }),
    /** References whose site asked for a check or a sign-in: for the person to open. */
    yours: array(
      object({ qualifiedRef: nonEmpty(), title: str(), url: nonEmpty(), reason: str() }),
    ),
    error: str(),
    /** It failed because the network is off for this project. */
    offline: lit(true),
  },
);

/** Asking the databases for what a library's references lack (ADR-0010 decision 2), one reference after another. */
const enrichmentTask = object(
  {
    id: nonEmpty(),
    kind: lit("enrichment"),
    owner: lit("app"),
    state: oneOf(TASK_STATES),
    libraryId: str(),
  },
  {
    progress: object({
      done: int(),
      total: int(),
      counts: object({ enriched: int(), nothing_to_add: int(), not_found: int(), failed: int() }),
      current: array(str()),
    }),
    /** The application began it by itself, for the references that entered: nobody waits for it. */
    automatic: lit(true),
    error: str(),
    /** It failed because the network is off for this project. */
    offline: lit(true),
  },
);

/** What every pass over the references of a library states; `libraryId` is empty when it is for all that can be written to. */
const passTask = <K extends string, C extends Record<string, Schema<number>>>(kind: K, counts: C) =>
  object(
    {
      id: nonEmpty(),
      kind: lit(kind),
      owner: lit("app"),
      state: oneOf(TASK_STATES),
      libraryId: str(),
    },
    {
      progress: object({ done: int(), total: int(), counts: object(counts) }),
      /** The application began it by itself: nobody waits for it. */
      automatic: lit(true),
      error: str(),
      /** It failed because the network is off for this project. */
      offline: lit(true),
    },
  );
/**
 * Asking the databases whether the references of a library were retracted (ADR-0020). `not_found`: no database knows the
 * DOI. `no_doi`: never looked up. Both stay not checked. `noticed`: with a correction or an expression of concern.
 */
const retractionTask = passTask("retraction_check", {
  checked: int(),
  reported: int(),
  noticed: int(),
  not_found: int(),
  failed: int(),
  no_doi: int(),
});

/**
 * Looking for the DOI of the references with none (ADR-0010). `found`: another identifier led to it. `by_title`: a work
 * with that title waits for the person. `taken`: the DOI belongs to another reference of the library.
 */
const doiLookupTask = passTask("doi_lookup", {
  found: int(),
  by_title: int(),
  not_found: int(),
  taken: int(),
  failed: int(),
});

/** Reading again how often the references were cited (ADR-0010). */
const citationCountsTask = passTask("citation_counts", {
  read: int(),
  not_found: int(),
  failed: int(),
  no_doi: int(),
});

/** Vectors for a library's search index (settings.index.embed): the model download and the embedding run. */
export const EMBEDDING_PHASES = ["downloading_model", "embedding"] as const;

const embeddingTask = object(
  {
    id: nonEmpty(),
    kind: lit("embedding"),
    owner: lit("app"),
    state: oneOf(TASK_STATES),
    /** Empty for the model download, which belongs to the app and not to a library. */
    libraryId: str(),
  },
  {
    /** Chunks embedded of chunks in the index; bytes fetched of bytes expected while the phase is `downloading_model`. */
    progress: object({ done: int(), total: int() }),
    phase: oneOf(EMBEDDING_PHASES),
    error: str(),
    /** The model's host could not be reached at all; absent for any other failure. */
    offline: bool(),
  },
);

/** The programs that the application fetches and keeps. */
export const MANAGED_TOOLS = ["tectonic", "ltex-plus", "pixi", "pandoc", "lean", "engram"] as const;

/**
 * A tool the application fetches and keeps (the managed Tectonic, M0 of Phase M; LTeX+, M8a). `progress` is bytes fetched of bytes
 * expected; `offline` is true when the host could not be reached at all, and false or absent for any other failure.
 */
const managedToolTask = object(
  {
    id: nonEmpty(),
    kind: lit("managed_tool"),
    owner: lit("app"),
    state: oneOf(TASK_STATES),
    tool: oneOf(MANAGED_TOOLS),
  },
  {
    progress: object({ done: int(), total: int() }),
    error: str(),
    offline: bool(),
    /** What arrived was not the file expected, and it was deleted. */
    mismatch: bool(),
    host: nonEmpty(),
  },
);

/** A script or the cells of a notebook that run as a job (ADR-0053 decision 4); `path` is what it is of. */
const jobTask = object(
  {
    id: nonEmpty(),
    kind: lit("job"),
    owner: lit("app"),
    state: oneOf(TASK_STATES),
    name: nonEmpty(),
    path: nonEmpty(),
  },
  {
    /** It is on another computer (ADR-0087): it goes on when the application is closed. */
    far: bool(),
  },
);

/** The analyses run from the beginning, to compare what comes out with what was kept; `progress` counts analyses. */
const checkTask = object({
  id: nonEmpty(),
  kind: lit("check"),
  owner: lit("app"),
  state: oneOf(TASK_STATES),
  progress: object({ done: int(), total: int() }),
});

const task = tagged("kind", {
  job: jobTask,
  check: checkTask,
  folder_import: folderImportTask,
  full_texts: fullTextsTask,
  enrichment: enrichmentTask,
  retraction_check: retractionTask,
  doi_lookup: doiLookupTask,
  citation_counts: citationCountsTask,
  embedding: embeddingTask,
  managed_tool: managedToolTask,
});

/** Work that ended: a task as it was at its end, a session of the agent that went quiet, or a review that finished. */
const endedWork = tagged("kind", {
  task: object({ kind: lit("task"), key: nonEmpty(), at: int(), task }),
  session: object(
    { kind: lit("session"), key: nonEmpty(), at: int(), id: nonEmpty(), failed: bool() },
    { message: str() },
  ),
  review: object({ kind: lit("review"), key: nonEmpty(), at: int(), id: nonEmpty() }),
});

export type EndedWork = Infer<typeof endedWork>;

/** The texts of `project.yaml` a person edits in Settings; `library` is what one library is for. */
export const DESCRIPTOR_FIELDS = [
  "title",
  "description",
  "field",
  "languages",
  "citationStyle",
  "notes",
  "library",
] as const;

const descriptorView = object(
  {
    /** The file, from the project's folder. */
    path: nonEmpty(),
    title: str(),
    description: str(),
    field: str(),
    languages: str(),
    citationStyle: str(),
    notes: str(),
    libraries: array(object({ id: nonEmpty(), name: nonEmpty(), text: str() })),
    /** The agent does not get all of it at the start of a conversation. */
    cut: bool(),
  },
  /** The file cannot be read, and why: its fields are empty and nothing is written until it is mended. */
  { problem: nonEmpty() },
);

export const APP_METHODS = {
  /** What this computer has to work with; answered with no project open too. */
  "startup.readiness": { params: empty, result: startupReadiness },
  "app.info": { params: empty, result: appInfo },
  /** Whether a newer version was published, asked to GitHub; `have` is the one that is running. */
  "app.versions.look": {
    params: object({ have: nonEmpty() }),
    result: object(
      { state: oneOf(["latest", "newer", "unanswered"]) },
      { version: nonEmpty(), page: nonEmpty() },
    ),
  },
  /** The newest version an installed application found by itself, when it is newer and the person lets it look. */
  "app.versions.newest": {
    params: object({ have: nonEmpty() }),
    result: object({}, { newest: object({ version: nonEmpty(), page: nonEmpty(), at: int() }) }),
  },
  "app.ping": { params: empty, result: object({ pong: lit(true) }) },
  // The project's viewer associations in `project.yaml` (ADR-0060 §3): a glob and a viewer, or the glob to remove.
  "project.viewers.set": {
    params: object({ glob: nonEmpty() }, { viewer: nonEmpty(), remove: lit(true) }),
    result: empty,
  },
  /** What the person writes about the project in `project.yaml` (ADR-0025), one text for each field. */
  "project.descriptor.get": { params: empty, result: descriptorView },
  /**
   * Changes one of them. `was` is the text the person had in front of them: when the file has another one now, nothing is
   * written, `saved` is false and `now` has what the file says.
   */
  "project.descriptor.set": {
    params: object(
      { field: oneOf(DESCRIPTOR_FIELDS), was: str(), text: str() },
      { library: nonEmpty() },
    ),
    result: object({ saved: bool(), now: descriptorView }),
  },
  "tasks.list": { params: empty, result: object({ tasks: array(task) }) },
  /**
   * What ended in this project, newest first, also before the window was opened (ADR-0013 d.16); and since when what runs
   * now runs, by the id of the task, the session or the review. Times are milliseconds.
   */
  "work.ended": {
    params: empty,
    result: object({ ended: array(endedWork), began: record(int()) }),
  },
} as const;

export const APP_EVENTS = {
  "project.preparing": preparationProgress,
  /** The person gave the project another title: it is what the project is called everywhere. */
  "project.renamed": object({ name: nonEmpty() }),
  "app.pinged": object({ at: str() }),
  "task.updated": object({ task }),
  /** Something ended: read `work.ended` again. */
  "work.ended.changed": object({}),
} as const;
