/**
 * Every method and event of the workbench protocol, declared once. The TypeScript types in
 * `protocol.ts` are inferred from these schemas, and the server validates params, the contract
 * test validates results and events, with the same declarations.
 */

import { FORMAT_IDS, INVARIANT_KINDS, TEXT_ENCODINGS } from "@kinquiria/formats";
import {
  ANNOTATION_METHODS,
  annotation,
  annotationAnchor,
  annotationColor,
  annotationKind,
  annotationTags,
  annotationWhere,
} from "./annotations-methods.js";
import { BIBLIOMETRIC_METHODS } from "./bibliometrics-schemas.js";
import { citationsMethods } from "./citations-methods.js";
import { CITING_METHODS } from "./citing-methods.js";
import { FOLDER_IMPORT_METHODS, typedByPerson } from "./folder-import-methods.js";
import { GRAMMAR_METHODS } from "./grammar-methods.js";
import { type NbOutput, type Notebook, validateNotebook, validateOutput } from "./ipynb.js";
import { type Canvas, validateCanvas } from "./json-canvas.js";
import { KEYWORD_INFERENCE_METHODS } from "./keyword-inference-methods.js";
import { KEYWORD_PROVENANCE_METHODS } from "./keyword-provenance-methods.js";
import { KEYWORD_SELECTION_METHODS } from "./keyword-selection-methods.js";
import { KEYWORD_VARIANTS_METHODS } from "./keyword-variants-methods.js";
import { claimStates, LEDGER_EVENTS, LEDGER_METHODS } from "./ledger-methods.js";
import { LIBRARY_COPY_METHODS } from "./library-copy-methods.js";
import { MEMORY_METHODS } from "./memory-methods.js";
import { PROJECT_METHODS, projectSession, startupReadiness } from "./methods/project.js";
import {
  bindPreparedReadSchemas,
  preparationProgress,
  SERVER_PROJECT_METHODS,
} from "./methods/project-preparation.js";
import { NOTES_TAG_METHODS } from "./notes-tags-methods.js";
import { PROBLEMS_METHODS } from "./problems-methods.js";
import { READER_METHODS, scanReading } from "./reader-methods.js";
import { REVIEW_EVENTS, REVIEW_METHODS } from "./review-methods.js";
import {
  anything,
  array,
  bool,
  type Infer,
  int,
  lit,
  nonEmpty,
  nullable,
  num,
  object,
  oneOf,
  record,
  type Schema,
  str,
  tagged,
  variants,
} from "./schema.js";
import { SUBMISSION_EVENTS, SUBMISSION_METHODS } from "./submission-methods.js";
import { SYSTEMATIC_EVENTS, SYSTEMATIC_METHODS } from "./systematic-methods.js";
import { THEME_PROPOSALS_METHODS } from "./theme-proposals-methods.js";
import { VOCABULARY_METHODS } from "./vocabulary-methods.js";
import { VOCABULARY_MIGRATION_METHODS } from "./vocabulary-migration-methods.js";
import { VOCABULARY_PROPOSALS_METHODS } from "./vocabulary-proposals-methods.js";
import { VOCABULARY_TAXONOMY_METHODS } from "./vocabulary-taxonomy-methods.js";
import { VOICE_METHODS } from "./voice-methods.js";
import { WORK_DONE } from "./work-trace.js";
import { ZOTERO_METHODS } from "./zotero-methods.js";

export const PROTOCOL_VERSION = 1;

const empty = object({});

const buildEngines = ["pdflatex", "xelatex", "lualatex"] as const;
const buildTools = ["latexmk", "tectonic", ...buildEngines] as const;
/** What one step of a build ran, in order: the tool, how long, and its exit status (`null` when it was killed). */
const buildSteps = array(
  object({
    tool: oneOf([...buildTools, "bibtex", "biber"]),
    durationMs: int(),
    exit: nullable(int()),
  }),
);
const chartAxisReading = object({
  label: str(),
  scale: oneOf(["linear", "log10", "log2", "ln", "date", "category"]),
  from: str(),
  to: str(),
});
const chartReading = object(
  { shows: str(), x: chartAxisReading, y: chartAxisReading, series: array(str()) },
  { kind: oneOf(["points", "lines", "bars"]) },
);
const foundTool = object(
  {
    name: oneOf(["pdflatex", "xelatex", "lualatex", "latexmk", "tectonic", "bibtex", "biber"]),
    path: nonEmpty(),
  },
  { version: nonEmpty() },
);

const syncNone = ["not_built", "not_there", "outside"] as const;
/** What the build says about the bibliography it wrote (`manuscript.build`); each is absent when there is nothing to say. */
const chartArea = object({ left: num(), top: num(), right: num(), bottom: num() });
/** One number of a kept table, for the text: `result` is the table's reference; the places count from 1, under the header. */
const ownValue = {
  entity: nonEmpty(),
  /** As it is printed, and as the table has it. */
  value: nonEmpty(),
  exact: nonEmpty(),
  /** What the table calls the row and the column; empty when it does not. */
  row: str(),
  column: str(),
  rowAt: int(),
  columnAt: int(),
  result: nonEmpty(),
  resultTitle: nonEmpty(),
  file: nonEmpty(),
};
const ownValueOptional = {
  from: nonEmpty(),
  estimate: lit(true),
  uncertainty: nonEmpty(),
  /** The TeX that says an estimate was read from a figure, and cites it. */
  credit: nonEmpty(),
  notebook: nonEmpty(),
};
const cellAsked = { result: nonEmpty(), row: int(), column: int() };

const artifactChoiceFields = {
  id: nonEmpty(),
  title: str(),
  artifact: nonEmpty(),
  format: str(),
  state: oneOf(["kept", "changed", "missing", "too_large", "unsupported"]),
  insertable: bool(),
} as const;
const artifactChoiceOptional = {
  notebook: nonEmpty(),
  cell: nonEmpty(),
  cellNumber: int(),
  run: int(),
  /** The figure of several panels it is the picture of (ADR-0088). */
  composed: nonEmpty(),
  /** When it was kept, as an ISO date. */
  keptAt: nonEmpty(),
  reason: nonEmpty(),
} as const;
const artifactChoice = object(artifactChoiceFields, artifactChoiceOptional);

const bibliographyFields = {
  // `file` and `line` are the first place the key is cited (project-relative, 1-based).
  unresolvedCitations: array(object({ key: nonEmpty() }, { file: nonEmpty(), line: int() })),
  // ADR-0068 decision 6: a `kq` macro whose reference could not be used. `id` is the reference id (or the entity/field of
  // `\kqvalue`; empty for a macro written without an argument); `file` and `line` are its first use.
  unresolvedReferences: array(
    object(
      {
        id: str(),
        macro: oneOf(["kqcite", "kqfigure", "kqtable", "kqcaption", "kqvalue", "kqnote"]),
        reason: nonEmpty(),
      },
      { file: nonEmpty(), line: int() },
    ),
  ),
  bibliographyNotes: array(nonEmpty()),
};
/** The fields a person may edit on a reference already in a library (ADR-0057). Keywords are added elsewhere. */
const sourceEditField = oneOf([
  "title",
  "authors",
  "year",
  "container",
  "doi",
  "isbn",
  "issn",
  "url",
  "abstract",
  "volume",
  "pages",
  "publisher",
  "entryType",
]);
const libraryId = nonEmpty();
/** The metadata a document carries, under the library's own field names. Every field is optional. */
const inboxFields = object(
  {},
  {
    title: nonEmpty(),
    authors: array(nonEmpty()),
    year: str(),
    container: str(),
    doi: str(),
    isbn: str(),
    issn: str(),
    url: str(),
    abstract: str(),
    keywords: array(nonEmpty()),
    volume: str(),
    pages: str(),
    publisher: str(),
    entryType: str(),
  },
);
/** What rests on a reference and what a person wrote about it (ADR-0058). Notes are kept, whatever happens. */
const dependants = object({
  claims: array(nonEmpty()),
  artifacts: array(nonEmpty()),
  questions: array(nonEmpty()),
  evidenceLinks: array(nonEmpty()),
  notes: array(object({ id: nonEmpty(), notePath: nonEmpty() })),
});
/** How a reference is marked wherever it is shown (ADR-0020): a report waits for the person, or they accepted it. */
/** `concern`: its journal published an expression of concern, or retracted a part of it. */
const retractionMark = oneOf(["reported", "retracted", "concern"]);
const workNotice = object(
  { kind: oneOf(["correction", "concern", "partial_retraction"]) },
  { doi: nonEmpty(), on: nonEmpty() },
);
const inboxDocument = object(
  {
    id: nonEmpty(),
    state: oneOf(["waiting", "promoted"]),
    format: oneOf(["bibtex", "ris", "csl-json", "pdf"]),
    /** The file in the project the document came from. */
    source: str(),
    libraryId,
    importedAt: nonEmpty(),
    outcome: oneOf(["identified", "from_header", "from_bib", "nothing"]),
    fields: inboxFields,
    /** The field names a person typed (their value differs from what was read). */
    typed: array(nonEmpty()),
    problems: array(str()),
  },
  {
    /** The entry's key in its .bib file; a PDF has none. */
    entryKey: nonEmpty(),
    /** A PDF waits with it, and enters the library with it. */
    hasPdf: lit(true),
    identifiedBy: object({ scheme: nonEmpty(), value: nonEmpty() }),
    /**
     * A reference that may be the work of this waiting document: one of the project's libraries has its DOI or ISBN, or
     * a library held the document back for its title, or for its authors and year. Absent once a person said they are
     * two works.
     */
    heldBy: object({
      scheme: oneOf(["doi", "isbn", "title", "authors"]),
      qualifiedRef: nonEmpty(),
    }),
    /** The references a person said are other works than this waiting document. */
    apart: array(nonEmpty()),
    /** Works found by the title of this waiting document, for the person to say which one it is (`imports.settle`). */
    candidates: array(
      object(
        { title: nonEmpty(), doi: nonEmpty() },
        {
          authors: array(str()),
          year: str(),
          container: str(),
          /** Whether the first author and the year are the ones read from the file; absent when one does not say. */
          sameAuthor: bool(),
          sameYear: bool(),
        },
      ),
    ),
    /** The person's answer about those works. */
    settled: object({ answer: oneOf(["work", "none", "new"]), by: nonEmpty(), ts: nonEmpty() }),
    /** Set when the document is a library reference a person excluded: promoting it into that library restores it. */
    excludedFrom: object(
      {
        libraryId,
        sourceId: nonEmpty(),
        qualifiedRef: nonEmpty(),
        exclusionId: nonEmpty(),
        by: nonEmpty(),
        ts: nonEmpty(),
      },
      { reason: nonEmpty() },
    ),
    promotedTo: object({
      libraryId,
      sourceId: nonEmpty(),
      importId: nonEmpty(),
      by: nonEmpty(),
      ts: nonEmpty(),
    }),
  },
);

const policy = object(
  {},
  { share: oneOf(["never", "group", "user", "public"]), read_only: bool() },
);
const location = object(
  { id: nonEmpty(), status: oneOf(["ok", "missing", "id_mismatch", "unnamed"]) },
  { root: str(), name: str(), sourceCount: int(), policy, problems: array(str()) },
);
const searchable = oneOf(["full_text", "abstract_only", "not_indexed"]);
const sourceRow = object(
  {
    qualifiedRef: nonEmpty(),
    libraryId,
    libraryName: str(),
    sourceId: nonEmpty(),
    /**
     * The key a manuscript cites this source by (M1 of Phase M): the key of the .bib it was imported with, else the
     * first author's family name and the year, unique across the project's libraries and stored. A name for the
     * source, never its identity: `qualifiedRef` is.
     */
    citeKey: nonEmpty(),
    title: str(),
    pdf: oneOf(["attached", "none"]),
    searchable,
    /** The kind of work, with the key the Document types tree uses; `unknown` when none is recorded. */
    workKind: nonEmpty(),
    /** One entry per distinct attached file (PDF, XML, HTML); empty when none is attached. */
    attachments: array(object({ kind: oneOf(["pdf", "xml", "html"]) }, { name: str() })),
  },
  {
    /** The latest citation count a provider stated; absent when none did. */
    citedBy: int(),
    /** The day the reference entered its library. */
    added: str(),
    /** A database says the work is retracted and the person has not decided, they accepted it, or there is a concern (ADR-0020). */
    retraction: retractionMark,
    /** How many claims rest on the reference; present when it was asked for (`includeClaims`) and there are some. */
    claims: int(),
    firstAuthor: str(),
    /** How many authors the reference states. */
    authorCount: int(),
    year: int(),
    venue: str(),
    importedFrom: str(),
    keywords: array(str()),
    typed: typedByPerson,
    // A provider's or a .bib's descriptor, as read; absent when no record states it.
    issn: str(),
    language: str(),
  },
);
const assertion = object({ scheme: str(), value: str(), origin: str() });
const provenance = object({
  sourceId: nonEmpty(),
  assertions: array(assertion),
  versions: array(
    object({ id: nonEmpty(), versionKind: str(), assetIds: array(str()) }, { issued: str() }),
  ),
  authorships: array(
    object({ versionId: str(), authorId: str(), displayName: str(), position: int() }),
  ),
  importIds: array(str()),
  edgeIds: array(str()),
});
const fullText = object(
  { byteHash: nonEmpty(), bytes: int() },
  { retrievedFrom: str(), importId: str(), importedAt: str(), pages: int() },
);
/** One attached file of a reference, for a chip each (library.html, Full text). */
const attachedFile = object({
  kind: oneOf(["PDF", "XML", "HTML"]),
  byteHash: nonEmpty(),
  bytes: int(),
});
const hit = object(
  {
    sourceId: nonEmpty(),
    libraryId,
    qualifiedRef: nonEmpty(),
    textAssetId: str(),
    extractor: str(),
    locator: anything(),
    text: str(),
    block: object({ start: int(), end: int() }),
    section: str(),
    kind: str(),
    score: num(),
    matchedTerms: int(),
    queryTerms: int(),
    signals: array(str()),
  },
  { degraded: lit("abstract-only") },
);

/**
 * What the databases did for a reference (ADR-0010): `not_enriched` until an enrichment has run for it, with the
 * reason the latest attempt failed, if one did; `enriched` with the database, the day and the fields it filled.
 */
const enrichmentState = object(
  { status: oneOf(["enriched", "not_enriched"]) },
  {
    provider: nonEmpty(),
    at: nonEmpty(),
    fields: array(sourceEditField),
    reason: str(),
    triedAt: nonEmpty(),
  },
);

/** One reference as the detail shows it: the answer of `library.source` and of every edit of it. */
const sourceDetail = object({
  qualifiedRef: nonEmpty(),
  libraryId,
  libraryName: str(),
  sourceId: nonEmpty(),
  metadata: object(
    {
      title: str(),
      authors: array(str()),
      identifiers: array(assertion),
      keywords: array(str()),
      /** Whether a database has been asked for this reference, and what it filled. */
      enrichment: enrichmentState,
    },
    {
      venue: str(),
      year: int(),
      abstract: str(),
      doi: str(),
      typed: typedByPerson,
      issn: str(),
      language: str(),
      /** The kind of work (`unknown` when none is recorded) and the day the source entered the library. */
      workKind: nonEmpty(),
      added: str(),
      /** The file or the source it came from when it entered the library. */
      importedFrom: str(),
      /**
       * What the sources state about a retraction, and what the person decided; absent when nobody was asked. `silent`
       * are the ones that were asked and do not report it. `notice` is the DOI of the notice.
       */
      retraction: object(
        { reported: bool(), by: array(nonEmpty()), asOf: str() },
        {
          silent: array(nonEmpty()),
          on: str(),
          notice: nonEmpty(),
          /** Its corrections and the expressions of concern about it, oldest first; absent when there are none. */
          notices: array(workNotice),
          /** How it is marked where it is shown: a report waits for the person, or they accepted it. */
          mark: retractionMark,
          decision: object(
            { accepted: bool(), at: nonEmpty(), by: nonEmpty() },
            { reason: str(), byYou: lit(true) },
          ),
        },
      ),
      /** A work with the same title that may be this reference, which has no DOI: it waits for the person (ADR-0010). */
      doiMatch: object(
        { doi: nonEmpty(), by: nonEmpty(), title: nonEmpty(), asOf: nonEmpty() },
        {
          authors: array(str()),
          year: str(),
          venue: str(),
          /** Whether the first author and the year are the same; absent when one of the two does not say. */
          sameAuthor: bool(),
          sameYear: bool(),
        },
      ),
      /** It is made of several records a person joined, and can split again: how many, who joined the last and when. */
      joined: object({ records: int(), by: nonEmpty(), at: nonEmpty() }),
      volume: str(),
      pages: str(),
      publisher: str(),
      /** The declared entry type (`article`, `book`...), when a record or a person states it. */
      entryType: str(),
      /** The latest count a provider stated, with the provider and the day it was observed. */
      citedBy: object({ count: int(), provider: nonEmpty(), asOf: nonEmpty() }),
      /** Same order and length as `authors`; ORCID and affiliations only where a record states them. */
      authorDetails: array(object({ name: str() }, { orcid: str(), affiliations: array(str()) })),
    },
  ),
  fullText: nullable(fullText),
  files: array(attachedFile),
  searchable,
  provenance,
});

export const FOLDER_IMPORT_STATUSES = [
  "identified",
  "identified_from_header",
  "ambiguous",
  "unidentified",
  "failed",
  "skipped_known",
] as const;
const importStatus = oneOf(FOLDER_IMPORT_STATUSES);
const counts = object({
  identified: int(),
  identified_from_header: int(),
  ambiguous: int(),
  unidentified: int(),
  failed: int(),
  skipped_known: int(),
});
/** One file of a folder import and what came of it. `documentId`: the document to review the file waits as. */
const importedFile = object(
  { path: str(), status: importStatus, reason: str() },
  { sourceId: str(), pendingId: str(), documentId: nonEmpty() },
);
export const TASK_STATES = ["queued", "running", "done", "failed", "cancelled"] as const;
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
    /** The project is a copy to review: its main file (ADR-0086 decision 9). */
    reviewCopy: nonEmpty(),
  },
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Getting the full texts of a library's references, several at a time (ADR-0028). */
const fullTextCounts = object({
  stored: int(),
  no_open_copy: int(),
  open_it_yourself: int(),
  failed: int(),
});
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
const artifactView = object(
  {
    name: nonEmpty(),
    file: nonEmpty(),
    kind: oneOf(["figure", "table", "text"]),
    mime: nonEmpty(),
    bytes: int(),
    hash: nonEmpty(),
    createdAt: nonEmpty(),
    intact: bool(),
    cellIndex: int(),
    output: int(),
  },
  { cellId: nonEmpty(), executionCount: int(), environment: nonEmpty(), lockDigest: nonEmpty() },
);
const environmentSummary = object(
  {
    name: nonEmpty(),
    ready: bool(),
    isDefault: bool(),
    requested: array(str()),
    // The kernels it brings, Python's first: a notebook runs in the one of its language.
    kernels: array(
      object(
        { name: nonEmpty(), language: nonEmpty(), label: nonEmpty() },
        { version: nonEmpty() },
      ),
    ),
    jupyterLab: bool(),
  },
  {
    python: nonEmpty(),
    pythonVersion: nonEmpty(),
    lockDigest: nonEmpty(),
    createdAt: nonEmpty(),
    // When its exact versions last changed (the time of pixi.lock).
    changedAt: nonEmpty(),
    sizeBytes: num(),
  },
);
const environmentsResult = object(
  {
    // `managed` is true for the pixi the application keeps; `release` is what a download would fetch (absent when the release
    // has no build for this computer).
    pixi: object(
      { found: bool() },
      {
        path: nonEmpty(),
        version: nonEmpty(),
        reason: nonEmpty(),
        managed: bool(),
        release: object(
          { version: nonEmpty(), host: nonEmpty(), bytes: int() },
          { programBytes: int() },
        ),
      },
    ),
    platform: nonEmpty(),
    environments: array(environmentSummary),
  },
  {
    default: nonEmpty(),
    creating: object({
      name: nonEmpty(),
      phase: oneOf(["preparing", "installing", "finishing"]),
      lines: array(str()),
    }),
  },
);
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
    tool: oneOf(["tectonic", "ltex-plus", "pixi", "pandoc"]),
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
const task = tagged("kind", {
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

/** A stretch of a text: its start and its end, as offsets. */
const span: Schema<readonly [number, number]> = {
  check: (value, path, problems) => {
    if (!Array.isArray(value) || value.length !== 2)
      return void problems.push(`${path}: expected a [start, end] pair`);
    int().check(value[0], `${path}[0]`, problems);
    int().check(value[1], `${path}[1]`, problems);
  },
};

const fileEntry = object(
  { path: nonEmpty(), name: nonEmpty(), kind: oneOf(["file", "dir"]) },
  { size: int(), status: oneOf(["modified", "new"]), generated: lit(true) },
);

const fileContent = tagged("kind", {
  text: object({ kind: lit("text"), text: str(), truncated: bool() }),
  image: object({ kind: lit("image"), mediaType: str(), dataUrl: str(), bytes: int() }),
  pdf: object({ kind: lit("pdf"), bytes: int(), byteHash: nonEmpty() }),
  binary: object({ kind: lit("binary"), bytes: int() }, { mediaType: str() }),
});

const formatId = oneOf(FORMAT_IDS);

/**
 * `files.read2` (ADR-0060 §2): the document service's read, told apart by `format`. `facts` are what the server derives
 * from the file; `content` is the text, or the parsed JSON for a notebook and a canvas, and is absent when the file is
 * streamed or above `maxBytes`, with `limit` saying why. `revision` is `sha256:<hex>` of the bytes.
 */
const documentBase = {
  path: nonEmpty(),
  candidates: array(formatId),
  bytes: int(),
  revision: nonEmpty(),
  /** When the file was last written, as an ISO date. */
  modified: nonEmpty(),
};
const documentContent: Schema<{ text: string } | { json: unknown }> = {
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "text" && typeof value.text === "string") return;
    if (keys.length === 1 && keys[0] === "json") return;
    problems.push(`${path}: expected { text: string } or { json: unknown }`);
  },
};
const documentOptional = {
  mediaType: str(),
  /** The viewer that opens it (ADR-0060 §3): an association of `project.yaml`, the manuscript location, or the default. */
  viewer: nonEmpty(),
  viewerFrom: oneOf(["association", "location", "default"]),
  /** Associations of `project.yaml` that could not apply (a broken glob, a text viewer on binary bytes). */
  problems: array(str()),
  content: documentContent,
  /** How a text file is written; a save keeps it unless it is given another. */
  encoding: oneOf(TEXT_ENCODINGS),
  /** Present when the content is not offered or must not be edited, with the reason in words. */
  limit: object({ editable: lit(false), reason: nonEmpty() }),
};
const documentRead = variants("format", {
  text: object({ ...documentBase, facts: object({}) }, documentOptional),
  markdown: object({ ...documentBase, facts: object({}) }, documentOptional),
  latex: object(
    {
      ...documentBase,
      facts: object(
        { outline: array(object({ level: int(), title: str(), line: int() })) },
        { title: str() },
      ),
    },
    documentOptional,
  ),
  csv: object(
    {
      ...documentBase,
      facts: object({
        delimiter: oneOf([",", "\t"]),
        columns: array(str()),
        totalRows: int(),
      }),
    },
    documentOptional,
  ),
  ipynb: object(
    { ...documentBase, facts: object({ cells: int() }, { language: nonEmpty(), problem: str() }) },
    documentOptional,
  ),
  canvas: object(
    { ...documentBase, facts: object({ nodes: int(), edges: int() }, { problem: str() }) },
    documentOptional,
  ),
  image: object({ ...documentBase, facts: object({}) }, documentOptional),
  /** The data read from a chart (ADR-0082): how much there is in it, or why it cannot be read. */
  chart: object(
    { ...documentBase, facts: object({ series: int(), points: int() }, { problem: str() }) },
    documentOptional,
  ),
  /** A figure of several panels (ADR-0088): how many it has, or why it cannot be read. */
  figure: object(
    { ...documentBase, facts: object({ panels: int() }, { problem: str() }) },
    documentOptional,
  ),
  pdf: object({ ...documentBase, facts: object({ byteHash: nonEmpty() }) }, documentOptional),
  media: object({ ...documentBase, facts: object({}) }, documentOptional),
  /** An HDF5 file: what it holds is asked of `hdf5.tree`, never read with the file. */
  hdf5: object({ ...documentBase, facts: object({}) }, documentOptional),
  binary: object({ ...documentBase, facts: object({}) }, documentOptional),
});

/**
 * A JSON Canvas 1.0 document. Only the first problem is reported, so it is also the message of an
 * `invalid_params`. Unknown keys are allowed at every level: the file outlives the app.
 */
const canvas: Schema<Canvas> = {
  check: (value, path, problems) => {
    const [first] = validateCanvas(value);
    if (first !== undefined) problems.push(`${path}: ${first}`);
  },
};
/**
 * An nbformat 4 notebook. Only the first problem is reported, so it is also the message of an
 * `invalid_params`. Unknown keys are allowed at every level: the file outlives the app.
 */
const notebook: Schema<Notebook> = {
  check: (value, path, problems) => {
    const [first] = validateNotebook(value);
    if (first !== undefined) problems.push(`${path}: ${first}`);
  },
};
/** One cell output, as nbformat stores it. */
const notebookOutput: Schema<NbOutput> = {
  check: (value, path, problems) => {
    const [first] = validateOutput(value, path);
    if (first !== undefined) problems.push(first);
  },
};
const started = object({ runId: nonEmpty() });
const unavailable = object({ status: lit("kernel_unavailable"), reason: nonEmpty() });
/** A run that started, or the reason none can: told apart by `runId`. */
/** One thing that ran in a console (ADR-0073): a script's file or some of its lines, or code typed there. */
const consoleEntry = object(
  {
    id: nonEmpty(),
    console: nonEmpty(),
    kind: oneOf(["file", "lines", "typed"]),
    at: nonEmpty(),
    status: oneOf(["running", "ok", "error", "cancelled"]),
    outputs: array(notebookOutput),
  },
  {
    path: nonEmpty(),
    // The lines that ran, counted from 1; an error's line in a cell counts from `from`.
    from: int(),
    to: int(),
    // What was typed.
    source: str(),
    by: lit("agent"),
    seconds: num(),
    // While it runs: what `console.cancel` stops, and the `input()` it waits on.
    runId: nonEmpty(),
    question: object({ prompt: str(), password: bool() }),
    // The console was emptied: only its plots are kept, for Results.
    hidden: lit(true),
  },
);
const kernelInfo = object(
  { available: bool() },
  {
    language: nonEmpty(),
    reason: nonEmpty(),
    python: nonEmpty(),
    environment: nonEmpty(),
    lockfile: nonEmpty(),
    sandboxed: bool(),
    needsEnvironment: bool(),
    // The version of the language, when it is not Python (`python` says that one).
    version: nonEmpty(),
    // The environment has kernels, and none for this language: the one the notebook is written in.
    missingLanguage: nonEmpty(),
    // JupyterLab is installed in the environment (`notebook.openLab`).
    jupyterLab: bool(),
    // Its process: whether there is one, since when, and that the last one stopped by itself after this long
    // without use; `ended` says that one ran and there is none now (ADR-0053 decision 1). Absent when the kernel cannot say.
    running: bool(),
    startedAt: str(),
    stoppedAfterSeconds: num(),
    ended: bool(),
    idleSeconds: num(),
  },
);
const completions = object(
  {
    completions: array(object({ name: nonEmpty(), kind: str(), detail: str() })),
    from: int(),
  },
  { busy: bool() },
);
const nameHelp = object({ found: bool() }, { text: str(), busy: bool() });
const kernelVariables = object(
  {
    running: bool(),
    variables: array(object({ name: nonEmpty(), type: str(), summary: str(), size: int() })),
  },
  { busy: bool() },
);
const kernelVariable = object(
  { found: bool() },
  {
    name: nonEmpty(),
    type: str(),
    summary: str(),
    size: int(),
    text: str(),
    table: object({
      columns: array(str()),
      rows: array(array(str())),
      shape: array(int()),
    }),
  },
);
const scriptState = object({
  // The arguments as they are typed, and the folder it runs in (empty: the project's own).
  arguments: str(),
  folder: str(),
  // The console it runs in, and every console there is.
  console: nonEmpty(),
  consoles: array(nonEmpty()),
});
const inConsole = { console: nonEmpty() };
const plotInConsole = { ...inConsole, id: nonEmpty(), output: int() };
const consoleRunStart: Schema<
  | { readonly runId: string; readonly console: string; readonly id: string }
  | { readonly status: "kernel_unavailable"; readonly reason: string }
> = {
  check: (value, path, problems) => {
    const branch =
      isRecord(value) && value.runId !== undefined
        ? object({ runId: nonEmpty(), ...inConsole, id: nonEmpty() })
        : unavailable;
    branch.check(value, path, problems);
  },
};
const runStart: Schema<
  { readonly runId: string } | { readonly status: "kernel_unavailable"; readonly reason: string }
> = {
  check: (value, path, problems) => {
    const branch = isRecord(value) && value.runId !== undefined ? started : unavailable;
    branch.check(value, path, problems);
  },
};
/**
 * The two addresses `notebook.run` accepts for a cell, of which it takes exactly one: `cellId`,
 * the nbformat `id` the cell carries (the canonical address), or `cellIndex`, its zero-based place
 * in the document's own order — the only address a notebook whose cells carry no ids has. Giving
 * both, or neither, is a problem that says which (feature agent-notebook-tools, S2).
 */
type CellAddress = { readonly cellId: string } | { readonly cellIndex: number };
const notebookRunParams: Schema<{ readonly path: string } & CellAddress> = {
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    for (const key of Object.keys(value))
      if (key !== "path" && key !== "cellId" && key !== "cellIndex")
        problems.push(`${path}.${key}: unknown field`);
    if (value.path === undefined) problems.push(`${path}.path: required`);
    else nonEmpty().check(value.path, `${path}.path`, problems);
    const byId = value.cellId !== undefined;
    const byIndex = value.cellIndex !== undefined;
    if (byId && byIndex)
      return void problems.push(`${path}: expected cellId or cellIndex, not both`);
    if (!byId && !byIndex) return void problems.push(`${path}: expected cellId or cellIndex`);
    if (byId) nonEmpty().check(value.cellId, `${path}.cellId`, problems);
    else int().check(value.cellIndex, `${path}.cellIndex`, problems);
  },
};
const mapEmbed = tagged("kind", {
  // `quote`: the passage the note is anchored on, as its reference holds it (ADR-0063).
  note: object(
    { kind: lit("note"), title: str(), excerpt: str() },
    { anchor: str(), quote: str() },
  ),
  // `madeIn`: the notebook whose output the file is, when it was kept from one (ADR-0062 decision 7).
  image: object({ kind: lit("image") }, { madeIn: nonEmpty() }),
  missing: object({ kind: lit("missing") }),
  file: object({ kind: lit("file"), mediaType: nonEmpty() }, { madeIn: nonEmpty() }),
});
const mapLink = object(
  { target: nonEmpty(), kind: oneOf(["ref", "claim", "other"]), resolved: bool() },
  { unchecked: lit(true) },
);

/** The typed boolean query of `packages/discovery`, restated so the renderer imports nothing else. */
export type QueryNode =
  | { readonly kind: "term" | "phrase"; readonly value: string; readonly field?: QueryField }
  | { readonly kind: "and" | "or"; readonly items: readonly QueryNode[] }
  | { readonly kind: "not"; readonly item: QueryNode };
type QueryField = "title" | "abstract" | "author";
const queryNode: Schema<QueryNode> = {
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    const leaf = object(
      { kind: oneOf(["term", "phrase"]), value: nonEmpty() },
      {
        field: oneOf(["title", "abstract", "author"]),
      },
    );
    const group = object({ kind: oneOf(["and", "or"]), items: array(queryNode) });
    const negation = object({ kind: lit("not"), item: queryNode });
    const branch = { term: leaf, phrase: leaf, and: group, or: group, not: negation };
    const kind = value.kind;
    if (typeof kind !== "string" || !Object.hasOwn(branch, kind))
      return void problems.push(`${path}.kind: expected one of ${Object.keys(branch).join(", ")}`);
    (branch[kind as keyof typeof branch] as Schema<unknown>).check(value, path, problems);
  },
};
const parsedQuery = object(
  { ok: lit(true), query: queryNode, formatted: record(str()) },
  { unsupported: record(str()) },
);
const unreadableQuery = object({
  ok: lit(false),
  error: object({ message: str() }, { at: int() }),
});
/** A syntax error is a result, not a protocol error, so the union is told apart by `ok`. */
const parseResult: Schema<Infer<typeof parsedQuery> | Infer<typeof unreadableQuery>> = {
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    (value.ok === true ? parsedQuery : unreadableQuery).check(value, path, problems);
  },
};
const providerId = nonEmpty();
const verdict = oneOf(["relevant", "not_relevant", "unclear"]);
const judgmentFields = {
  reason: str(),
  packet: oneOf(["titles_only", "with_abstract"]),
  model: str(),
  ts: str(),
};
export const discoverWork = object(
  {
    key: nonEmpty(),
    foundBy: array(object({ runId: nonEmpty(), query: int(), provider: str() })),
    relevance: object(
      { by: oneOf(["person", "agent", "none"]) },
      {
        verdict,
        ...judgmentFields,
        proposal: object(
          { verdict, ts: str() },
          { reason: str(), packet: judgmentFields.packet, model: str() },
        ),
      },
    ),
    library: nullable(object({ libraryId, sourceId: nonEmpty() })),
    /** Whether an open full text is known, and where: what the provider said, not a promise it downloads. */
    access: object({ open: bool(), pdfUrls: array(str()) }),
  },
  {
    /** Set for a work in the Citations mode: the library articles it cites (from the DOIs it lists). */
    citing: object({
      cites: array(object({ sourceId: nonEmpty(), title: str() }, { doi: str() })),
    }),
    title: str(),
    authors: array(str()),
    year: str(),
    venue: str(),
    doi: str(),
    doiStatus: lit("unverified"),
    arxiv: str(),
    abstract: str(),
    providers: array(str()),
    /** Everything else the providers said about the work, combined. */
    details: object(
      {},
      {
        publisher: str(),
        volume: str(),
        pages: str(),
        issn: str(),
        language: str(),
        entryType: str(),
        sourceType: str(),
        url: str(),
        providerId: str(),
        keywords: array(str()),
        subjects: array(str()),
        fieldsOfStudy: array(str()),
        funders: array(str()),
        citations: int(),
        pageCount: int(),
        retracted: bool(),
        authors: array(object({ name: nonEmpty() }, { orcid: str(), affiliations: array(str()) })),
      },
    ),
    reached: object({
      expansionId: nonEmpty(),
      citedBy: int(),
      cites: int(),
      depth: int(),
      accepted: bool(),
    }),
  },
);
export type DiscoverWork = Infer<typeof discoverWork>;
const doiChecks = object({
  requested: int(),
  cached: int(),
  checked: int(),
  skipped: int(),
  unverified: int(),
});
const discoverRun = object(
  {
    id: nonEmpty(),
    ts: str(),
    origin: oneOf(["person", "agent"]),
    queries: array(
      object(
        {
          query: str(),
          providers: array(str()),
          coverage: array(
            object(
              { provider: str(), status: str() },
              {
                returned: int(),
                detail: str(),
                /** Whether the connector had been run against the live service, and when (ADR-0008); absent in older runs. */
                liveCheck: object(
                  { status: oneOf(["verified_live", "not_verified_live"]) },
                  { date: str() },
                ),
                /** What the search asked this provider for, what was kept, what was left out, and the provider's stated total. */
                requested: int(),
                kept: int(),
                omitted: int(),
                total: int(),
              },
            ),
          ),
          count: int(),
        },
        { yearFrom: int(), yearTo: int() },
      ),
    ),
    found: int(),
    hidden: int(),
    hits: int(),
    screened: int(),
    relevant: int(),
    notRelevant: int(),
    unclear: int(),
    notAssessed: int(),
  },
  {
    question: str(),
    model: str(),
    /** The agent session that made the run: its later runs belong to the same search. */
    sessionId: nonEmpty(),
    /** The DOI checks of the search that made this run; a run an agent recorded has none. */
    doiChecks,
  },
);
const relevanceCounts = object({
  relevant: int(),
  notRelevant: int(),
  unclear: int(),
  byPerson: int(),
  byAgent: int(),
});
const expansionFields = {
  id: nonEmpty(),
  ts: str(),
  direction: oneOf(["references", "citations", "both"]),
  depth: int(),
  budget: int(),
  used: int(),
  seeds: int(),
  stoppedBy: oneOf(["done", "budget", "offline", "error"]),
};
const expansionOptional = {
  detail: str(),
  /** Library DOIs left out by the 200-seed cap, and frontier works left out by the 50 cap. */
  seedsDropped: int(),
  frontierDropped: int(),
  doiChecks,
  libraryId,
  yearFrom: int(),
  yearTo: int(),
};
const expansionSummary = object(expansionFields, expansionOptional);
const hiddenWorks = array(
  object(
    { doi: str(), provider: str(), reason: lit("doi_not_found") },
    { title: str(), year: str(), venue: str() },
  ),
);
const expansionResult = object({
  expansion: expansionSummary,
  candidates: array(discoverWork),
  hidden: hiddenWorks,
});
const savedFields = { name: nonEmpty(), query: nonEmpty(), providers: array(providerId) };
const years = { yearFrom: int(), yearTo: int() };
const savedSearch = object(
  { id: nonEmpty(), ...savedFields, ts: str() },
  {
    ...years,
    lastRunId: str(),
    count: int(),
    /** The new works the person has not opened yet; `newKeys` stay marked until it runs again. */
    newCount: int(),
    newKeys: array(str()),
    /** Since when they are new: the time of the run they were not in. */
    newSince: nonEmpty(),
    weekly: bool(),
    checkedAt: nonEmpty(),
    failure: object({ at: nonEmpty(), reason: str() }),
  },
);
const searchResult = object(
  {
    status: oneOf(["offline", "ok"]),
    perProvider: array(
      object(
        { id: providerId, status: oneOf(["offline", "ok", "error", "inactive_no_key"]) },
        {
          count: int(),
          reason: str(),
          /** What the search asked this provider for, what it sent, what was kept and left out. */
          requested: int(),
          returned: int(),
          kept: int(),
          omitted: int(),
          /** Records that match in all, when the provider states it. */
          total: int(),
          /** The requests this provider received (keys redacted): the query as it was sent. */
          requests: array(str()),
        },
      ),
    ),
    results: array(discoverWork),
    hidden: hiddenWorks,
    hits: int(),
    unique: int(),
  },
  {
    runId: nonEmpty(),
    /** Rows left out over all providers because a provider sent more than was asked. */
    omitted: int(),
    doiChecks,
  },
);
const importedAction = oneOf(["admitted", "matched", "pending"]);
const importFormat = oneOf(["bibtex", "ris", "csl-json"]);

const revision = nonEmpty();
const proposalStatus = oneOf(["pending", "accepted", "rejected", "stale"]);
const proposalChange = tagged("type", {
  replace: object({
    type: lit("replace"),
    quote: str(),
    prefix: str(),
    suffix: str(),
    replacement: str(),
  }),
  create: object({ type: lit("create"), content: str() }),
});
const replaceChange = object({
  quote: str(),
  prefix: str(),
  suffix: str(),
  replacement: str(),
});
/** The place of a passage in a text that goes on changing (`text-anchor.ts` of the formats). */
const textAnchor = object({ exact: nonEmpty(), prefix: str(), suffix: str(), start: int() });
/** Who said something and when; `byYou`: the person at the keyboard. */
const saidBy = { by: nonEmpty(), at: str() };
const byYou = { byYou: lit(true) };
/** It came in a review file (ADR-0086). */
const guest = { guest: lit(true) };
const commentKind = oneOf(["comment", "question", "suggestion", "todo"]);
const manuscriptComment = object(
  {
    id: nonEmpty(),
    path: nonEmpty(),
    kind: commentKind,
    ...saidBy,
    text: str(),
    /** The words it was made on, as they were then. */
    words: str(),
    /** Of a note of a PDF without a place in the text, all of it is empty. */
    anchor: object({ exact: str(), prefix: str(), suffix: str(), start: int() }),
    answers: array(object({ id: nonEmpty(), ...saidBy, text: str() }, byYou)),
  },
  {
    ...byYou,
    ...guest,
    resolved: object(saidBy, byYou),
    /** It was written on a PDF. `on`: the figure or the table; `struck`: its words were struck out. */
    printed: object({ page: int() }, { on: nonEmpty(), struck: lit(true) }),
    /** It is a note of the person's own, for nobody else: the path of the note. It has no answers and is not resolved. */
    note: nonEmpty(),
  },
);
const proposalShape = {
  id: nonEmpty(),
  path: nonEmpty(),
  status: proposalStatus,
  /** True when something the proposal read has changed since: always so for a stale one. */
  inputsChanged: bool(),
  ts: str(),
  /** Who suggests it: the agent, or a person by name. */
  by: object({ kind: oneOf(["agent", "person"]), name: nonEmpty() }, { ...byYou, ...guest }),
  change: proposalChange,
};
const proposalExtras = {
  rationale: str(),
  /** Where its words are; absent in a record made before suggestions had a place of their own. */
  anchor: textAnchor,
  /**
   * For a waiting suggestion of the agent in its place: what it changes that a rewording may not. Empty: it was checked and
   * nothing of that changes. `blocked`: it changes something nobody asked for, or it repeats a source (`repeats`), so it
   * cannot be accepted.
   */
  invariants: array(
    object({
      kind: oneOf(INVARIANT_KINDS),
      change: oneOf(["added", "removed"]),
      item: str(),
    }),
  ),
  blocked: lit(true),
  /** The words it has in a row as a source of the libraries has them (ADR-0080 decision 6), with that source. */
  repeats: array(
    object({
      words: str(),
      count: int(),
      source: object({ id: nonEmpty(), title: str(), library: nonEmpty() }),
    }),
  ),
  /** An answer to reviewers: how many points they made, and those it does not quote whole. */
  quotes: object({
    points: int(),
    missing: array(object({ point: int() }, { by: nonEmpty() })),
  }),
  /** The person's words that asked for that change. */
  asked: str(),
  /** The map a suggested note goes on too. */
  map: nonEmpty(),
  /** The language the person's words were put into, as a code (ADR-0022): what is replaced is what they wrote. */
  language: nonEmpty(),
  /** The model that wrote it. */
  model: nonEmpty(),
  /** The person's reason, when the decision carries one. */
  reason: str(),
  /** Files that changed since the proposal read them, when it went stale. */
  changed: array(object({ path: nonEmpty(), recorded: str(), current: str() })),
};
const manuscriptProposal = object(proposalShape, proposalExtras);
/** A suggestion as the conversation draws it (ADR-0035): on any file, with what its card says besides the change. */
const suggestion = object(proposalShape, {
  ...proposalExtras,
  /** A new note: what it says, without the front matter of its file. */
  note: object({
    title: str(),
    text: str(),
    /** `used`: a note of the project has the tag already. */
    tags: array(object({ name: str(), used: bool() })),
  }),
  /** A change that waits, in whole lines with the one above, and how many other lines the file has. */
  lines: object({ before: str(), after: str(), unchanged: int() }, { above: str() }),
});

/** A file that came with a message. `part`: the agent was given its beginning; `name`: its name only, it is not text. */
const attached = object(
  { name: nonEmpty(), given: oneOf(["whole", "part", "name"] as const) },
  { path: nonEmpty() },
);

const sessionState = oneOf(["idle", "working", "needs_you", "error"]);
/**
 * The scope of a grounded Research session (ADR-0029 decision 1), as asked for: the ids of the project's libraries
 * and whether the project's notes are included. Both are optional; a grounded session created with neither
 * (`grounded: {}`) answers from every library of the project, notes included.
 */
const groundedScopeParams = object({}, { libraries: array(nonEmpty()), notes: bool() });
/** One line of the scope popover: a library of the project's path, or the project's notes. */
const groundedScopeItem = tagged("kind", {
  library: object({
    kind: lit("library"),
    id: nonEmpty(),
    /** The name of the library: "thesis". */
    label: str(),
    /** Sources in the library (its "N sources"). */
    sources: int(),
    selected: bool(),
    /** False when a library the scope names is no longer on the project's path; it is searched no more. */
    available: bool(),
  }),
  notes: object({
    kind: lit("notes"),
    /** "Notes · <project title>". */
    label: str(),
    /** Notes in the project's notes folder (its "N notes"). */
    count: int(),
    selected: bool(),
  }),
});
/** What the header of a grounded session needs (the mockup's chip, popover, counts and notice). */
const groundedSummary = object({
  /** Every library of the project's path, then the notes: each ticked or not. */
  items: array(groundedScopeItem),
  /** Sources in the ticked libraries ("49 sources"). */
  sources: int(),
  /** Notes in scope: the notes count when ticked, else 0 ("14 notes"). */
  notes: int(),
  /** Ticked sources with no full text: only their abstract is searched ("6 sources have no full text"). */
  abstractOnly: int(),
  /** Distinct sources the session has cited so far ("grounded · N sources cited" in the session list). */
  cited: int(),
});
const sessionModel = object({ provider: nonEmpty(), id: nonEmpty(), family: nonEmpty() });
const sessionThinking = oneOf(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const sessionSummary = object(
  {
    id: nonEmpty(),
    /** `code`: a session kept from before ADR-0077. It is read and written in like any other; none is created. */
    kind: oneOf(["research", "code", "literature"]),
    title: str(),
    state: sessionState,
    /** When the session started: the header's "Started …". */
    createdAt: str(),
  },
  {
    message: str(),
    run: object({ queries: int(), found: int(), screened: int() }, { runIds: array(str()) }),
    /** Present exactly when the session is grounded. */
    grounded: groundedSummary,
    /** The model the person chose for this session, and how long it thinks; absent: as Settings says. */
    model: sessionModel,
    thinking: sessionThinking,
  },
);
const runState = oneOf(["running", "done", "error"]);
/** A trace element. Items are upserts: the same `id` again replaces the earlier item. */
/**
 * One piece of a grounded answer's text, in order (ADR-0029 decision 3): the UI never parses handles. `text` is
 * plain text; `citation` is the citation numbered `n` (see `grounded_turn.citations`), drawn as `[n]` with its
 * passage card; `unresolved` is a citation the server could not resolve (drawn as an unresolved citation, counted
 * in `grounded_turn.unresolved`). Gap lines (see `gaps`) are not part of the segments.
 */
const answerSegment = tagged("kind", {
  text: object({ kind: lit("text"), text: str() }),
  citation: object({ kind: lit("citation"), n: int() }),
  unresolved: object({ kind: lit("unresolved") }),
});
/**
 * A citation of a grounded answer, numbered by first appearance in the turn (ADR-0029 decisions 3, 4, 9 and 10).
 * `quote` is the stored text of the hit, never the model's wording; it is absent when `stale` (the source's text
 * changed since, so the quote no longer matches). The card always says "Passage located. Support not checked."
 * `evidence` tells a statement about the literature from one resting on notes: `agent-note` is never evidence
 * for the literature and the UI says so ("agent-written note").
 */
const citation = object(
  {
    n: int(),
    kind: oneOf(["passage", "note"]),
    evidence: oneOf(["literature", "your-note", "agent-note"]),
    /** "Okonkwo et al. 2019 · p. 7 · §4.1", "Your note · <title>" or "Agent-written note · <title>". */
    label: str(),
    stale: bool(),
    /** sha256 of the quote as stored. */
    quoteHash: str(),
  },
  {
    quote: str(),
    libraryId: str(),
    sourceId: nonEmpty(),
    qualifiedRef: nonEmpty(),
    /** The text asset the passage was read from (content hash). */
    textAssetId: str(),
    /** ADR-0006 locator of the passage: page fragment and quote. */
    locator: anything(),
    /** The character range of the block in that text asset. */
    block: object({ start: int(), end: int() }),
    page: int(),
    section: str(),
    /** The source has no full text: the passage is from its abstract. */
    abstractOnly: bool(),
    noteId: str(),
    notePath: str(),
  },
);
/** A search of the person's sources, as the page says it: where, for what, and what it found once it ended. */
const looked = object(
  { query: str() },
  {
    library: nonEmpty(),
    notes: bool(),
    found: object({
      passages: int(),
      sources: int(),
      libraries: array(str()),
      inNotes: int(),
      meaning: bool(),
    }),
  },
);
/** Every item of a transcript may carry `ts`, the ISO time it began; items stored before it was recorded have none. */
const agentItem = tagged("kind", {
  user_text: object(
    { kind: lit("user_text"), id: nonEmpty(), text: str() },
    { ts: str(), files: array(attached) },
  ),
  agent_text: object(
    { kind: lit("agent_text"), id: nonEmpty(), text: str() },
    /** Grounded sessions only: `text` has each citation as `[n]` (`[?]` when unresolved); `segments` is the structured form. */
    {
      segments: array(answerSegment),
      ts: str(),
      /** The sources named in `text`, in order: the characters `at` to `end` open `ref` at the page of the passage. */
      cites: array(
        object({ at: int(), end: int(), quote: str() }, { ref: nonEmpty(), page: int() }),
      ),
      /**
       * Where the statements before the character `at` come from, when it is not the project: a database of the web, or the
       * agent's `own` knowledge; and what it looked for and is `missing`, or names and has `unread`.
       */
      origins: array(
        object(
          { at: int(), from: oneOf(["web", "own", "missing", "unread"] as const) },
          { name: nonEmpty() },
        ),
      ),
    },
  ),
  tool: object(
    {
      kind: lit("tool"),
      id: nonEmpty(),
      tool: nonEmpty(),
      state: runState,
      summary: str(),
    },
    /**
     * Grounded sessions only, where this item is plain words (ADR-0029 decision 11): `tool` is the work ("Searched
     * your libraries"), `summary` the whole line of the mockup ("Searched your libraries for “q” · 5 passages"),
     * `looked` what a search asked and found, `ms` how long it took. `detail`: a sentence in English, in conversations
     * kept before 2026-12-24. No tool identifier, query syntax or handle in any.
     */
    { detail: str(), ms: int(), ts: str(), /** Passages a search found. */ found: int(), looked },
  ),
  /**
   * Work handed over, named by what it does. `ts` is when it began; `durationMs` is set when it ends (the task row's
   * "1:52"). `detail` says what it did and, when it failed, why ("Read data/coupons.csv. It was stopped."); it grows
   * while the work goes on, and is absent when there is nothing to say.
   */
  work: object(
    { kind: lit("work"), id: nonEmpty(), label: nonEmpty(), state: runState },
    /**
     * `did`: what the work did, by kind, with the files it read when they are few. `reason`: why it failed.
     * `detail`: the same in English, in conversations kept before 2026-12-24.
     */
    {
      ts: str(),
      durationMs: int(),
      did: array(object({ kind: oneOf(WORK_DONE), count: int() }, { places: array(str()) })),
      reason: str(),
      detail: str(),
    },
  ),
  /** Something the agent offers to accept or reject; `agent.suggestions` says what it is and how it stands. */
  suggestion: object(
    { kind: lit("suggestion"), id: nonEmpty(), proposalId: nonEmpty() },
    { ts: str() },
  ),
  /**
   * Grounded sessions only: the end of a turn that answered (one per turn, upserted by id `g<turn>`, after the
   * turn's last text). `ungrounded`: the turn answered with no search over the scope, so the answer is not from the
   * sources (draw it as such, never as an answer from the sources). `citations` is "Cited in this answer",
   * numbered as in the segments; `gaps` are the lines for what the sources do not hold (the UI writes "Not found
   * in the selected sources:" before each `text`); `origin: "search"` is a gap the server added because every
   * search of the turn found nothing and the agent wrote none.
   */
  grounded_turn: object(
    {
      kind: lit("grounded_turn"),
      id: nonEmpty(),
      state: oneOf(["grounded", "ungrounded"]),
      /** Searches over the scope in the turn. */
      searches: int(),
      citations: array(citation),
      /** Citations the agent wrote that no search of the session returned. */
      unresolved: int(),
      gaps: array(object({ text: str(), origin: oneOf(["agent", "search"]) })),
    },
    { ts: str() },
  ),
});
/** A confirmation about a notebook cell that offers "Don't ask again" (ADR-0052): the code, or the change. */
const rememberOffer = object(
  { kind: oneOf(["run", "edit"]), notebook: nonEmpty(), cell: nonEmpty(), after: str() },
  // `script`: `notebook` is a script's path (ADR-0073); how many lines it has, and which this is about.
  // `leftOut`: lines too many to show. `moved`: the file changed since the same question was asked (ADR-0046).
  {
    before: str(),
    script: object({ lines: int() }, { from: int(), to: int() }),
    leftOut: int(),
    moved: bool(),
  },
);
/** What a permission is about: the card says it in the person's language and asks about the next time (ADR-0052). */
const permission = tagged("kind", {
  command: object({
    kind: lit("command"),
    command: nonEmpty(),
    seconds: num(),
    reads: array(str()),
    writes: array(str()),
    sites: array(str()),
  }),
  site: object({ kind: lit("site"), site: nonEmpty() }),
});
const dialogRequest = tagged("kind", {
  confirm: object(
    { kind: lit("confirm"), title: str(), message: str() },
    { remember: rememberOffer, permission },
  ),
  select: object({ kind: lit("select"), title: str(), options: array(str()) }),
  input: object({ kind: lit("input"), title: str() }, { placeholder: str() }),
  editor: object({ kind: lit("editor"), title: str() }, { prefill: str() }),
});
/** The answer to a confirmation that offered "Don't ask again": approval, and the scope when it was ticked. */
const confirmDecision = object(
  { approved: bool() },
  // `session`: only for a permission; until the conversation is closed.
  { remember: object({ scope: oneOf(["session", "notebook", "project", "everywhere"]) }) },
);
const dialogAnswer: Schema<string | boolean | null | Infer<typeof confirmDecision>> = {
  check: (value, path, problems) => {
    if (typeof value === "object" && value !== null)
      return confirmDecision.check(value, path, problems);
    if (value !== null && typeof value !== "string" && typeof value !== "boolean")
      problems.push(`${path}: expected a string, a boolean, a decision or null`);
  },
};
const sessionRef = { sessionId: nonEmpty() };

/** Settings are person-owned. Secrets and environment references have NO project scope.
 * `scope: project` reads effective values; reset removes an override (user reset restores
 * the built-in default). Every non-secret value carries its own `overridden` marker.
 * Changes affect new runs. Unsupported backing features return `not_available`, never success.
 */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
/** What the agent does, one setting each (ADR-0078). `reviewing` and `judging` take several models. */
export const WORK_KINDS = [
  "conversation",
  "searching",
  "reading",
  "analysis",
  "writing",
  "reviewing",
  "judging",
] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
/** Endpoints the person runs or names; every other provider comes from the model library (Pi) catalog. */
export const ENDPOINT_PROVIDERS = ["ollama", "lmstudio", "compatible"] as const;
export const SOURCE_CREDENTIALS = [
  "CORE_API_KEY",
  "IEEE_XPLORE_API_KEY",
  "NCBI_API_KEY",
  "OPENALEX_API_KEY",
  "SCOPUS_API_KEY",
  "SEMANTIC_SCHOLAR_API_KEY",
  "SPRINGER_OA_API_KEY",
  "WOS_API_KEY",
] as const;
export const NOTIFICATION_KINDS = ["needs_you", "agent_done", "app_done", "failed"] as const;
/** ADR-0065 decision 4: the scheme ids. The four built in, then the seven classics a person may install. */
export const BUILT_IN_SCHEMES = ["light", "dark", "black", "hc-dark", "hc-light"] as const;
export const CLASSIC_SCHEMES = [
  "dark-plus",
  "monokai",
  "solarized-dark",
  "solarized-light",
  "dracula",
  "github-dark",
  "github-light",
] as const;
/** ADR-0065 decision 1: personal settings; they have a user value and no project level. */
export const APPEARANCE_KEYS = [
  "appearance.theme",
  "appearance.interfaceScale",
  "appearance.interfaceLetters",
  "appearance.editorFontSize",
  "appearance.editorScheme",
  "appearance.installedSchemes",
  // The language of the interface (ADR-0076) and the names under the side bar's icons (ADR-0075).
  "appearance.language",
  "appearance.sideNames",
  /** Pages of a PDF in the dark theme: in the theme's colours, or in the document's own (ADR-0071 decision 9). */
  "appearance.pdfPages",
] as const;
/** The languages of the interface; `system` follows the computer. */
export const INTERFACE_LANGUAGES = ["system", "en", "es"] as const;
export const INTERFACE_SCALES = [85, 100, 115, 130, 150] as const;
/** The family of letters of the interface: the two that come with the application, or the computer's own. */
export const INTERFACE_LETTERS = ["sans", "serif", "system"] as const;
/** The places Files goes to without asking once the person said so (ADR-0060 §4b). The reader never asks. */
export const REMEMBERED_PLACES = ["analysis", "notes", "claims", "library"] as const;
/** Settings that belong to the person and never to a project. */
export const PERSONAL_KEYS = [
  ...APPEARANCE_KEYS,
  /** The places above the person asked to remember, comma-separated. */
  "files.openWithoutAsking",
  /** Where conda packages come from instead of the public server: a matter of this computer's network. */
  "packages.mirror",
] as const;
export const SETTING_KEYS = [
  ...PERSONAL_KEYS,
  "thinkingCeiling",
  // The engine that compiles the manuscripts of a project (M0 of Phase M); saved in the project, read by `manuscript.build`.
  "manuscript.engine",
  // The manuscript builds by itself after a pause in writing, and how long the pause is, in seconds (ADR-0071 decisions 1, 2).
  "manuscript.autoBuild",
  "manuscript.quietSeconds",
  // The language of the project's manuscripts for grammar and spelling (a LanguageTool code); saved in the project (M8b).
  "manuscript.language",
  // Whether the agent may put the person's text in another language (ADR-0022 decision 6).
  "manuscript.translate",
  "sources.contactEmail",
  // How the person signs what others read (ADR-0086 decision 12).
  "person.name",
  "notifications.quietHours",
  "notifications.longTask",
  "notifications.longTaskMinutes",
  // The notebook kernel's limits, in seconds (ADR-0053); ranges are enforced in settings.ts.
  "notebook.idleSeconds",
  "notebook.cellSeconds",
  ...NOTIFICATION_KINDS.flatMap((kind) =>
    ["inApp", "toast", "native", "sound"].map((channel) => `notifications.${kind}.${channel}`),
  ),
] as const;
const scope = oneOf(["user", "project"]);
const scoped = object({}, { scope });
const thinking = oneOf(THINKING_LEVELS);
const model = object({ provider: nonEmpty(), id: nonEmpty(), family: nonEmpty() });
const marked = <T>(value: Schema<T>) => object({ value, overridden: bool() });
const quietHours = object({ enabled: bool(), start: str(), end: str(), days: array(int()) });
const settingValue: Schema<string | number | boolean | Infer<typeof quietHours>> = {
  check(value, path, problems) {
    if (["string", "boolean"].includes(typeof value)) return;
    if (typeof value === "number") return int().check(value, path, problems);
    quietHours.check(value, path, problems);
  },
};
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
const diskStatus = object({
  environments: num(),
  tools: num(),
  /** What an environment also uses is counted there: this is what deleting them frees. */
  downloads: array(object({ what: oneOf(["packages", "latex"] as const), bytes: num() })),
  /** The person's own pixi is used, and what it keeps is not counted here. */
  ownPixi: bool(),
});
const settingsResult = object({ scope, values: record(marked(settingValue)) });
const routingResult = object({
  scope,
  ceiling: marked(thinking),
  rows: array(
    object(
      {
        kind: oneOf(WORK_KINDS),
        label: str(),
        model: marked(nullable(model)),
        /** Null: the same as the agent. */
        thinking: marked(nullable(thinking)),
        /** The models of `reviewing` and `judging`, in order; empty for the others and when none is chosen. */
        models: marked(array(model)),
      },
      { warning: str() },
    ),
  ),
});
/** Write-only credential input; results carry presence/source, never value or a key suffix. */
const credentialInput = tagged("kind", {
  value: object({ kind: lit("value"), value: nonEmpty() }),
  environment: object({ kind: lit("environment"), name: nonEmpty() }),
});
const credentialStatus = object(
  { set: bool(), source: oneOf(["none", "stored", "environment"]) },
  { environment: str() },
);
const sourceCredentialsResult = object({
  credentials: array(
    object(
      {
        name: oneOf(SOURCE_CREDENTIALS),
        ...{ set: bool(), source: oneOf(["none", "stored", "environment"]) },
      },
      { environment: str() },
    ),
  ),
});
const authMethod = oneOf(["api_key", "subscription", "local", "compatible"]);
export const providerModelSchema = object(
  { id: nonEmpty(), name: nonEmpty(), family: nonEmpty() },
  { contextWindow: int() },
);
const providerRow = object(
  {
    id: nonEmpty(),
    name: str(),
    status: oneOf(["Connected", "Not connected", "Checking", "Error"]),
    authMethod,
    methods: array(authMethod),
    modelCount: int(),
    models: array(providerModelSchema),
    credential: credentialStatus,
  },
  { baseUrl: str(), reason: str() },
);
const providerWrite = object(
  { id: nonEmpty(), authMethod },
  { baseUrl: nonEmpty(), credential: credentialInput },
);
const providerResult = object(
  { status: oneOf(["ok", "offline", "error", "not_available"]), provider: providerRow },
  { reason: str() },
);
const notAvailable = object({ status: lit("not_available"), reason: nonEmpty() });
/** The search index of the library the agent searches (the first of the project's path), derived and rebuildable. */
const searchIndex = object(
  { status: oneOf(["available", "not_available"]) },
  {
    reason: nonEmpty(),
    libraryId: nonEmpty(),
    state: oneOf(["not_built", "built"]),
    builtAt: str(),
    sizeBytes: int(),
    sources: int(),
    fullText: int(),
    abstractOnly: int(),
    notIndexed: int(),
    outOfDate: int(),
    chunks: int(),
    backend: oneOf(["lexical", "hybrid"]),
    languages: array(object({ language: nonEmpty(), sources: int() })),
    embedding: object({
      model: nonEmpty(),
      state: oneOf(["none", "stale", "partial", "ready"]),
      embedded: int(),
      chunks: int(),
      modelInstalled: bool(),
      runtimeAvailable: bool(),
    }),
  },
);
/** `model_missing`: the model is not on this machine; nothing was downloaded. */
const embedStart = object(
  { status: oneOf(["started", "running", "model_missing", "runtime_missing", "nothing_to_embed"]) },
  { taskId: nonEmpty(), reason: nonEmpty() },
);
const subscriptionAvailability = object(
  { status: oneOf(["available", "not_available"]) },
  { reason: nonEmpty() },
);

const pluginRow = object(
  { id: nonEmpty(), name: nonEmpty(), providers: array(str()) },
  { error: str() },
);
const pluginsResult = object({ plugins: array(pluginRow) });
const detectedPlugin = object({ id: nonEmpty(), name: nonEmpty(), package: nonEmpty() });
const registryPackage = object({
  name: nonEmpty(),
  version: nonEmpty(),
  description: str(),
  installed: bool(),
});

const keywordLabel: Schema<string> = {
  check(value, path, problems) {
    if (typeof value !== "string" || value.trim().length < 1 || value.trim().length > 120)
      problems.push(`${path}: label must contain 1 to 120 characters after trimming`);
  },
};
const boundedKeywords = <T>(item: Schema<T>, max: number): Schema<readonly T[]> => ({
  check(value, path, problems) {
    array(item).check(value, path, problems);
    if (Array.isArray(value) && (value.length < 1 || value.length > max))
      problems.push(`${path}: expected 1 to ${max} entries`);
  },
});
const projectKeyword = object({
  id: nonEmpty(),
  label: str(),
  key: str(),
  addedBy: oneOf(["person", "agent"]),
  ts: str(),
});
const projectKeywordList = object({ keywords: array(projectKeyword) });

/** A place in a text, 1-based. */
const textPlace = object({ line: int(), column: int() });

export const METHODS = {
  ...SERVER_PROJECT_METHODS,
  ...BIBLIOMETRIC_METHODS,
  ...KEYWORD_PROVENANCE_METHODS,
  ...KEYWORD_SELECTION_METHODS,
  ...LIBRARY_COPY_METHODS,
  ...FOLDER_IMPORT_METHODS,
  ...ZOTERO_METHODS,
  ...citationsMethods(discoverWork),
  ...CITING_METHODS,
  ...KEYWORD_INFERENCE_METHODS,
  ...THEME_PROPOSALS_METHODS,
  ...KEYWORD_VARIANTS_METHODS,
  ...VOCABULARY_METHODS,
  ...VOCABULARY_MIGRATION_METHODS,
  ...VOCABULARY_PROPOSALS_METHODS,
  ...VOCABULARY_TAXONOMY_METHODS,
  ...READER_METHODS,
  ...GRAMMAR_METHODS,
  ...MEMORY_METHODS,
  ...ANNOTATION_METHODS,
  ...NOTES_TAG_METHODS,
  ...LEDGER_METHODS,
  ...PROBLEMS_METHODS,
  ...REVIEW_METHODS,
  ...SYSTEMATIC_METHODS,
  ...SUBMISSION_METHODS,
  ...VOICE_METHODS,
  "keywords.project.list": { params: empty, result: projectKeywordList },
  "keywords.project.add": {
    params: object({
      labels: boundedKeywords(
        object({ label: keywordLabel }, { libraryId, sourceId: nonEmpty(), workKey: nonEmpty() }),
        100,
      ),
    }),
    result: object({ added: int(), existing: int(), keywords: array(projectKeyword) }),
  },
  "keywords.recognise": {
    params: object({ labels: boundedKeywords(keywordLabel, 200) }),
    result: object({
      recognised: array(
        object({ label: str(), by: oneOf(["project", "concept"]) }, { concept: str() }),
      ),
    }),
  },
  /** Plugins this machine could use: found without running anything (the program they drive is on PATH). */
  "plugins.detect": { params: empty, result: object({ detected: array(detectedPlugin) }) },
  /** The app's own plugins (Pi packages kept in its own environment), global to the user. Loading one runs its code. */
  "plugins.list": { params: empty, result: pluginsResult },
  /** One explicit request to the plugin registry (npm packages tagged for Pi). */
  "plugins.search": {
    params: object({ query: str() }),
    result: object({ results: array(registryPackage) }),
  },
  /** Downloads a package into the app's own environment (install scripts never run), loads it, and keeps it only if it adds a provider. */
  "plugins.install": { params: object({ name: nonEmpty() }), result: pluginsResult },
  /** A local folder or file the person names by its full path. */
  "plugins.add": { params: object({ path: nonEmpty() }), result: pluginsResult },
  "plugins.remove": { params: object({ id: nonEmpty() }), result: pluginsResult },
  "settings.get": { params: scoped, result: settingsResult },
  "settings.set": {
    params: object({ scope, key: oneOf(SETTING_KEYS) }, { value: settingValue, reset: bool() }),
    result: settingsResult,
  },
  /** What the models used this month in all projects, by kind of work (`usage.ts`). Dates are days of the person's clock. */
  "usage.month": {
    params: empty,
    result: object({
      from: nonEmpty(),
      to: nonEmpty(),
      rows: array(
        // `cost`: dollars at list prices, absent when no price is known; `unpriced`: the tokens that have none.
        object({ work: oneOf(WORK_KINDS), tokens: int(), unpriced: int() }, { cost: num() }),
      ),
    }),
  },
  /** What the application takes on this computer, in bytes (`disk.ts`). */
  "disk.status": { params: empty, result: diskStatus },
  /** Deletes the downloads kept, and only those. `consent` must be the literal `true`: the person confirmed. */
  "disk.clean": { params: object({ consent: lit(true) }), result: diskStatus },
  "routing.get": { params: scoped, result: routingResult },
  "routing.set": {
    params: object(
      { scope, kind: oneOf(WORK_KINDS) },
      { model: nullable(model), models: array(model), thinking: nullable(thinking), reset: bool() },
    ),
    result: routingResult,
  },
  "providers.list": {
    params: empty,
    result: object(
      {
        providers: array(providerRow),
        subscription: subscriptionAvailability,
        agentAvailable: bool(),
      },
      { reason: str() },
    ),
  },
  "providers.connect": { params: providerWrite, result: providerResult },
  "providers.edit": { params: providerWrite, result: providerResult },
  "providers.disconnect": {
    params: object({ id: nonEmpty() }),
    result: providerResult,
  },
  /** Starts the provider's own browser login; the person opens `authUrl`, then `providers.list` reports the outcome. */
  "providers.signIn": {
    params: object({ id: nonEmpty() }),
    result: object(
      { status: oneOf(["ok", "offline", "error", "not_available"]), provider: providerRow },
      { reason: str(), authUrl: nonEmpty() },
    ),
  },
  /** Explicit network actions only. Offline returns before invoking the transport. */
  "providers.test": { params: object({ id: nonEmpty() }), result: providerResult },
  "providers.refreshModels": {
    params: object({ id: nonEmpty() }),
    result: providerResult,
  },
  "sources.credentials.list": { params: empty, result: sourceCredentialsResult },
  "sources.credentials.set": {
    params: object({ name: oneOf(SOURCE_CREDENTIALS), credential: credentialInput }),
    result: sourceCredentialsResult,
  },
  "sources.credentials.clear": {
    params: object({ name: oneOf(SOURCE_CREDENTIALS) }),
    result: sourceCredentialsResult,
  },
  "settings.tools": { params: empty, result: notAvailable },
  "settings.index": { params: empty, result: searchIndex },
  "settings.index.rebuild": { params: empty, result: searchIndex },
  "settings.index.embed": { params: object({}, { libraryId }), result: embedStart },
  "settings.index.embed.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  /** Downloads the model (about 118 MB) from the network; `consent` must be the literal `true`. */
  "settings.index.model.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  /** Deletes the model from the application's folder; the vectors made with it stay. Refused while it downloads or is used. */
  "settings.index.model.remove": { params: empty, result: empty },

  /** What this computer has to work with; answered with no project open too. */
  "startup.readiness": { params: empty, result: startupReadiness },
  "app.info": { params: empty, result: appInfo },
  "app.ping": { params: empty, result: object({ pong: lit(true) }) },
  "library.libraries": {
    params: empty,
    result: object({
      path: array(location),
      registered: array(location),
      defaultUnnamed: bool(),
    }),
  },
  "library.sources": {
    params: object(
      {},
      {
        libraryId,
        filter: str(),
        offset: int(),
        limit: int(),
        includeKeywords: bool(),
        includeClaims: bool(),
        workKind: nonEmpty(),
        yearFrom: int(),
        yearTo: int(),
        searchable,
        /** References that carry one of these keywords, whatever the case and the accents. */
        keywords: array(nonEmpty()),
        /**
         * References that carry any keyword of one of these preferred terms (`C-nnnn`), each in its own library: a term
         * groups the keywords of its library only (ADR-0038). With `keywords`, either is enough.
         */
        terms: array(object({ libraryId, id: nonEmpty() })),
        /** References assigned to a theme of a library's taxonomy. */
        theme: object({ libraryId, themeId: nonEmpty() }),
        usedInClaim: bool(),
        retracted: bool(),
        notEnriched: bool(),
        /** Without it, the rows keep the order of the path and of each library. A row without the value is last. */
        sort: object({
          by: oneOf([
            "title",
            "author",
            "year",
            "venue",
            "text",
            "library",
            "citedBy",
            "claims",
            "files",
            "added",
          ]),
          order: oneOf(["asc", "desc"]),
        }),
      },
    ),
    result: object({ total: int(), rows: array(sourceRow) }),
  },
  /**
   * What finds a reference to add: a DOI, an arXiv number, an ISBN, a link that holds one of them, or a title.
   * `known`: a library of the project's path has it already. `nothing_found`: no source knows it. A source that
   * cannot be asked is an error, never an empty answer (ADR-0005). Nothing is written.
   */
  "library.reference.find": {
    params: object({ text: nonEmpty() }),
    result: object(
      { status: oneOf(["found", "known", "nothing_found"]), fields: inboxFields },
      {
        provider: oneOf(["crossref", "openalex"]),
        known: object({ qualifiedRef: nonEmpty(), libraryName: str(), title: str() }),
      },
    ),
  },
  /**
   * Add one reference to a library with these fields, through the admission every document takes. A DOI or an ISBN
   * another record holds is refused (`duplicate`); a read-only library refuses (`read_only_library`).
   */
  "library.reference.add": {
    params: object({ libraryId, fields: inboxFields }),
    result: object({ libraryId, sourceId: nonEmpty(), qualifiedRef: nonEmpty() }),
  },
  /** Where the project uses a reference: claims that rest on it, maps that name it, manuscripts that cite it. */
  "library.source.uses": {
    params: object({ qualifiedRef: nonEmpty() }),
    result: object({
      claims: array(object({ id: nonEmpty(), text: str(), states: claimStates })),
      maps: array(nonEmpty()),
      manuscripts: array(nonEmpty()),
      /** The places of the manuscripts that cite it, by file. */
      passages: array(object({ path: nonEmpty(), lines: array(int()) })),
    }),
  },
  /**
   * The authors that may be one person, in the libraries that can be written to (ADR-0011 decision 5): what waits for a
   * decision, and what was decided. `authorIds` are the records a decision is about; `names` are as the works print
   * them. Nothing joins by itself.
   */
  "library.people.list": {
    params: object({}),
    result: object({
      proposals: array(
        object(
          {
            id: nonEmpty(),
            libraryId,
            authorIds: array(nonEmpty()),
            names: array(object({ name: str(), references: int(), orcid: bool() })),
            references: int(),
            coauthors: array(str()),
            sameOrcid: bool(),
            state: oneOf(["pending", "accepted", "rejected"]),
          },
          { affiliation: str(), decidedBy: str(), decidedTs: str() },
        ),
      ),
    }),
  },
  /** The person's decision; `undecided` takes it back. Bibliometrics counts the authors joined as one. */
  "library.people.decide": {
    params: object({
      libraryId,
      authorIds: array(nonEmpty()),
      decision: oneOf(["same-person", "different-people", "undecided"]),
    }),
    result: object({ accepted: lit(true) }),
  },
  /** A reference as a citation: its text (APA), its BibTeX entry, and the key a manuscript cites it by. */
  "library.source.citation": {
    params: object({ qualifiedRef: nonEmpty() }),
    result: object({ key: nonEmpty(), text: nonEmpty(), bibtex: nonEmpty() }),
  },
  "library.source": {
    params: object({ qualifiedRef: nonEmpty() }),
    result: sourceDetail,
  },
  /**
   * A person's edit of a reference already in a library (ADR-0057). `fields` holds the values to set (the
   * inbox editor's fields, same validation); `clear` names the fields to remove, an explicit act: an empty value
   * in `fields` is refused. A new assertion by the person is recorded, what a provider or the file said stays
   * readable in `library.source.history`. A read-only library refuses (`read_only_library`); a DOI or ISBN that
   * another source of the path holds is refused with `duplicate` naming it. Keywords can be added, never
   * removed (ADR-0011). Answers the updated source, with `metadata.typed` listing the fields a person edited.
   */
  "library.source.edit": {
    params: object(
      { qualifiedRef: nonEmpty(), fields: inboxFields },
      { clear: array(sourceEditField) },
    ),
    result: sourceDetail,
  },
  /**
   * Take a reference out of the library's reading view (ADR-0058). It becomes a waiting document in Documents to
   * review with everything it had; `imports.promote` into the same library brings back the same source id with its
   * edits. `reason` is optional. A read-only library refuses (`read_only_library`). Claims, evidence or notes that
   * rest on it do not refuse an exclusion, they are returned in `dependants` so the person is told.
   */
  "library.source.exclude": {
    params: object({ qualifiedRef: nonEmpty() }, { reason: str() }),
    result: object({
      /** The document to review the reference became. */
      id: nonEmpty(),
      qualifiedRef: nonEmpty(),
      libraryId,
      sourceId: nonEmpty(),
      exclusionId: nonEmpty(),
      dependants,
    }),
  },
  /**
   * Delete a reference for good (ADR-0058): excluded and discarded in one act. `confirm` must be true (the UI asks
   * the person to type the confirmation). A read-only library refuses (`read_only_library`); claims or evidence that
   * rest on it refuse with `has_dependants`, naming them. The person's notes on its PDF are kept (`keptNotes`).
   */
  "library.source.delete": {
    params: object({ qualifiedRef: nonEmpty(), confirm: bool() }),
    result: object({
      qualifiedRef: nonEmpty(),
      /** The document to review the reference passed through, now discarded. */
      id: nonEmpty(),
      exclusionId: nonEmpty(),
      bytesDeleted: bool(),
      keptNotes: array(object({ id: nonEmpty(), notePath: nonEmpty() })),
    }),
  },
  /** The person's edits of one reference, oldest first: one entry per field changed (who, when, from, to). */
  /**
   * Two references of one library that are one work (ADR-0005): what they state differently, by field, and the claims
   * whose evidence names the other one, which have to look for their passages again. Nothing is written.
   */
  "library.merge.preview": {
    params: object({ qualifiedRef: nonEmpty(), otherRef: nonEmpty() }),
    result: object({
      differ: array(object({ field: sourceEditField, mine: anything(), theirs: anything() })),
      claims: array(nonEmpty()),
    }),
  },
  /** The references made of several records, in the libraries of the path; `others`: the refs that were joined to each. */
  "library.merge.list": {
    params: object({}),
    result: object({
      joined: array(object({ qualifiedRef: nonEmpty(), others: array(nonEmpty()) })),
    }),
  },
  /** Joins them: the first stays and shows, for the fields in `keep`, what the other says. */
  "library.merge": {
    params: object({
      qualifiedRef: nonEmpty(),
      otherRef: nonEmpty(),
      keep: array(sourceEditField),
    }),
    result: object({ qualifiedRef: nonEmpty() }),
  },
  /** What undoing the last join of a reference gives back: the two records, and the notes made on it since. */
  "library.split.preview": {
    params: object({ qualifiedRef: nonEmpty() }),
    result: object({
      at: nonEmpty(),
      records: array(
        object(
          { qualifiedRef: nonEmpty(), title: str(), files: int(), notes: int() },
          { year: str(), venue: str(), kind: str() },
        ),
      ),
    }),
  },
  "library.split": {
    params: object({ qualifiedRef: nonEmpty() }),
    result: object({ qualifiedRef: nonEmpty(), otherRef: nonEmpty() }),
  },
  "library.source.history": {
    params: object({ qualifiedRef: nonEmpty() }),
    result: object({
      qualifiedRef: nonEmpty(),
      entries: array(
        object({
          editId: nonEmpty(),
          field: sourceEditField,
          /** What the field said just before (text, a list of names, or null when it said nothing). */
          from: nullable(anything()),
          to: nullable(anything()),
          actor: nonEmpty(),
          at: nonEmpty(),
        }),
      ),
      /** What the person decided about the retractions somebody reported (ADR-0020), oldest first. */
      retractions: array(
        object(
          { accepted: bool(), by: array(nonEmpty()), actor: nonEmpty(), at: nonEmpty() },
          { reason: str() },
        ),
      ),
      /** The times it was joined with another reference and is still, oldest first: how many records it is made of. */
      records: array(object({ before: int(), after: int(), actor: nonEmpty(), at: nonEmpty() })),
    }),
  },
  "library.path.save": {
    params: object({ resolution: array(nonEmpty()) }, { policies: record(policy) }),
    result: object({ path: array(location) }),
  },
  "library.create": {
    // Only the name is the person's: the id and the folder are made by the server unless given.
    params: object({ name: nonEmpty() }, { id: nonEmpty(), root: nonEmpty() }),
    result: object({ id: nonEmpty(), name: str(), root: nonEmpty() }),
  },
  "library.register": {
    params: object({ root: nonEmpty() }),
    result: object({ id: nonEmpty(), name: str() }),
  },
  /** What a folder a person chose holds: a library that can be added, or PDFs without one. Nothing is written. */
  "library.inspect": {
    params: object({ root: nonEmpty() }),
    result: object(
      { library: bool(), pdfs: bool() },
      { id: nonEmpty(), name: str(), sourceCount: int() },
    ),
  },
  /** How much of the project rests on a library: the claims and the manuscripts that cite its references. */
  "library.uses": {
    params: object({ libraryId }),
    result: object({ claims: int(), manuscripts: int() }),
  },
  "library.unregister": {
    params: object({ id: nonEmpty() }),
    result: object({ id: nonEmpty() }),
  },
  "library.rename": {
    params: object({ id: nonEmpty(), name: nonEmpty() }, { confirmed: bool() }),
    result: object({ id: nonEmpty(), name: str() }),
  },
  "library.retrieve": {
    params: object({ query: nonEmpty() }, { match: oneOf(["any", "all"]), limit: int() }),
    result: object({
      status: oneOf(["ok", "no_evidence"]),
      hits: array(hit),
      libraries: array(
        object({
          id: nonEmpty(),
          status: oneOf(["ok", "missing", "id_mismatch", "unnamed", "degraded"]),
          degraded: array(object({ reason: str(), sourceIds: array(str()) })),
          problems: array(str()),
        }),
      ),
    }),
  },
  "import.folder.preview": {
    params: object({ folder: nonEmpty(), libraryId }),
    /** `online`: whether the DOIs the files say can be looked up. */
    result: object({ pdfs: int(), nonPdf: int(), alreadyKnown: int(), online: bool() }),
  },
  "import.folder.start": {
    params: object({ folder: nonEmpty(), libraryId, lookupOnline: bool() }),
    result: object({ taskId: nonEmpty() }),
  },
  /**
   * The files an import has read so far, in the order it reads them (ADR-0036): `from` is how many the caller has. The
   * progress events stay small, since they do not carry the files.
   */
  "import.folder.files": {
    params: object({ taskId: nonEmpty(), from: int() }),
    result: object({ files: array(importedFile) }),
  },
  "import.folder.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  "library.attachFile": {
    /** A file the person chose with the system's file dialog, attached to one reference. */
    params: object({ libraryId, sourceId: nonEmpty(), path: nonEmpty() }),
    result: object(
      { accepted: bool(), textStatus: str(), problems: array(str()) },
      { mediaType: str() },
    ),
  },
  // The rules that say where a publisher keeps the full text of an open article (ADR-0070): how many come with the
  // application, and the person's own files with what is wrong in each. `folder` is where a person puts their own.
  "library.fullTexts.rules": {
    params: empty,
    result: object({
      included: int(),
      folder: nonEmpty(),
      own: array(
        object(
          { path: nonEmpty(), scope: oneOf(["project", "everywhere"]) },
          { name: nonEmpty(), problem: nonEmpty() },
        ),
      ),
    }),
  },
  "library.fullTexts.preview": {
    params: object({}, { libraryId }),
    result: object({ missing: int(), lookable: int(), skipped: int() }),
  },
  "library.fullTexts.start": {
    params: object({}, { libraryId }),
    result: object({ taskId: nonEmpty() }),
  },
  "library.fullTexts.skipSite": {
    params: object({ taskId: nonEmpty(), host: nonEmpty() }),
    result: object({ taskId: nonEmpty() }),
  },
  "library.fullTexts.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  "library.enrich": {
    params: object({ libraryId, sourceId: nonEmpty() }),
    result: object(
      {
        status: oneOf(["enriched", "nothing_to_add", "not_found", "failed"]),
        /** The fields this run filled; empty when the reference already stated everything the database held. */
        filled: array(sourceEditField),
        /** What each database said when asked (ADR-0010 decision 3). */
        coverage: array(
          object(
            { provider: nonEmpty(), outcome: oneOf(["answered", "not_found", "failed"]) },
            { detail: str() },
          ),
        ),
        problems: array(str()),
      },
      { provider: nonEmpty(), reason: str() },
    ),
  },
  "library.enrichments.preview": {
    params: object({}, { libraryId }),
    result: object({ notEnriched: int(), lookable: int(), skipped: int() }),
  },
  "library.enrichments.start": {
    params: object({}, { libraryId }),
    result: object({ taskId: nonEmpty() }),
  },
  "library.enrichments.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  /**
   * Retractions (ADR-0020). `never`: the references nobody was asked about; `skipped`: the ones with no DOI, which cannot
   * be looked up. A run asks again about every reference with a DOI, since a retraction comes after the publication.
   */
  "library.retractions.preview": {
    params: object({}, { libraryId }),
    result: object({ never: int(), skipped: int() }, { last: nonEmpty() }),
  },
  "library.retractions.start": {
    params: object({}, { libraryId }),
    result: object({ taskId: nonEmpty() }),
  },
  "library.retractions.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  /** The references with no DOI (ADR-0010). A run looks for them by their other identifiers, then by title. */
  "library.dois.preview": {
    params: object({}, { libraryId }),
    result: object({ missing: int() }),
  },
  "library.dois.start": {
    params: object({}, { libraryId }),
    result: object({ taskId: nonEmpty() }),
  },
  "library.dois.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  /** The references whose DOI was found only by title and wait for the person. */
  "library.dois.list": {
    params: empty,
    result: object({ pending: array(object({ qualifiedRef: nonEmpty(), asOf: nonEmpty() })) }),
  },
  /** Accepted, the DOI is the person's edit (`duplicate` when another reference holds it); rejected, it is not suggested again. */
  "library.dois.decide": {
    params: object({ qualifiedRef: nonEmpty(), decision: oneOf(["accepted", "rejected"]) }),
    result: object({}),
  },
  /** How often the references with a DOI were cited. `last`: the day a count was last read; `skipped`: the ones with no DOI. */
  "library.citationCounts.preview": {
    params: object({}, { libraryId }),
    result: object({ lookable: int(), skipped: int() }, { last: nonEmpty() }),
  },
  "library.citationCounts.start": {
    params: object({}, { libraryId }),
    result: object({ taskId: nonEmpty() }),
  },
  "library.citationCounts.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  /** The reports that wait for the person, with how many claims rest on each reference. */
  "library.retractions.list": {
    params: object({}),
    result: object({
      pending: array(
        object({
          qualifiedRef: nonEmpty(),
          /** As a person names it: "Haverkamp 2018". */
          name: nonEmpty(),
          by: array(nonEmpty()),
          asOf: nonEmpty(),
          claims: int(),
        }),
      ),
    }),
  },
  /**
   * The person's decision about a report. Accepted, the reference is marked and what rests on it needs its checks again;
   * rejected, with a reason, it is not marked. A source that reports it later asks again.
   */
  "library.retractions.decide": {
    params: object(
      { qualifiedRef: nonEmpty(), decision: oneOf(["accepted", "rejected"]) },
      { reason: str() },
    ),
    result: object({}),
  },
  "library.fullText": {
    params: object({ libraryId, sourceId: nonEmpty() }),
    result: object({
      status: oneOf(["attached", "not_found", "offline", "budget_exhausted", "rejected"]),
      /** Whether text could be read from what was stored: extracted, or not extracted. */
      textStatus: str(),
      attempts: array(object({ source: nonEmpty(), outcome: nonEmpty() }, { detail: str() })),
      problems: array(str()),
    }),
  },
  /**
   * A bibliography file or a `.pdf` goes to the documents to review (S14): one document per entry or
   * file, never admitted by this call. `admitted`, `matched`, `degraded`, `conflicts` and `importIds`
   * are empty for a bibliography file; they keep their meaning for any file that is still admitted
   * directly. The counts describe the documents this call holds.
   */
  "library.importFile": {
    params: object({ path: nonEmpty(), libraryId }, { format: importFormat }),
    result: object({
      importIds: array(nonEmpty()),
      /** A `.pdf` is imported as a single document, read for its identity (decision 19). */
      format: oneOf(["bibtex", "ris", "csl-json", "pdf"]),
      entries: int(),
      /** Source ids made by this import. */
      admitted: array(nonEmpty()),
      /** Source ids the entries already matched. */
      matched: array(nonEmpty()),
      /** Source ids, admitted or matched, whose entry carries no abstract: metadata only. */
      degraded: array(nonEmpty()),
      /** Entries left pending for a person, by pending id. */
      conflicts: array(object({ pendingId: nonEmpty(), reason: nonEmpty() })),
      problems: array(str()),
      /** The inbox documents this file produced or already held, in entry order. */
      documentIds: array(nonEmpty()),
      /** How many documents this file holds: `documentIds.length`. */
      documents: int(),
      /** Documents with an identifier read from the entry or the file. */
      identified: int(),
      /** Documents where no title and no identifier could be read: the file is kept, as it is. */
      nothingRead: int(),
      /** Documents this file already held from an earlier import: nothing was written for them. */
      alreadyInInbox: int(),
    }),
  },
  /** The documents to review: one row per document, waiting or promoted. Nothing enters a library here. */
  "imports.list": {
    params: empty,
    result: object({ documents: array(inboxDocument) }),
  },
  /**
   * A person's hand edit of a waiting document's metadata. Only the values that differ are marked typed. A DOI or
   * ISBN that a library source or another waiting document already holds is refused with `duplicate`, and the
   * message names the record it collides with: `DOI <value> already belongs to <library> as <ref>`.
   */
  "imports.update": {
    params: object({ id: nonEmpty(), fields: inboxFields }),
    result: inboxDocument,
  },
  /**
   * A person's answer to `heldBy` (ADR-0005): this document and that reference are two works. A library no longer holds
   * the document back for it, even with the same DOI. Nothing is written to a library.
   */
  "imports.keepApart": {
    params: object({ id: nonEmpty(), qualifiedRef: nonEmpty() }),
    result: inboxDocument,
  },
  /**
   * Look for the works a waiting document may be by the title a person typed. They come back as its `candidates`; none
   * when no title is like it. Refused as `network_not_granted` when the build has no network.
   */
  "imports.findWorks": {
    params: object({ id: nonEmpty(), title: nonEmpty() }),
    result: inboxDocument,
  },
  /**
   * A person's answer about the works found by the title of a waiting document. `work`, with its DOI: the document is that
   * one, and takes its details. `none`: it is none of them. `new`: it is none of them, and it is kept as it is.
   */
  "imports.settle": {
    params: object({ id: nonEmpty(), answer: oneOf(["work", "none", "new"]) }, { doi: nonEmpty() }),
    result: inboxDocument,
  },
  /**
   * Remove one waiting document for good (ADR-0058). The log keeps the fact; the document is no longer listed;
   * its PDF copy is deleted unless another document names the same bytes; the same DOI can be imported again.
   * A document already in a library is refused (`rejected`). A document that is an excluded library reference is
   * deleted from that library too, and is refused with `has_dependants` when claims or evidence rest on it.
   * The person's annotations and notes on its PDF are never deleted: they are listed in `keptNotes`.
   */
  "imports.discard": {
    params: object({ id: nonEmpty() }),
    result: object({
      id: nonEmpty(),
      /** The PDF copy was deleted from disk (false when there was none or another document shares the bytes). */
      bytesDeleted: bool(),
      /** The document was an excluded library reference and is now deleted from that library as well. */
      deletedFromLibrary: bool(),
      keptNotes: array(object({ id: nonEmpty(), notePath: nonEmpty() })),
    }),
  },
  /** Move one waiting document into a library, through the same admission an import uses. */
  "imports.promote": {
    params: object({ id: nonEmpty(), libraryId }),
    result: object({ id: nonEmpty(), libraryId, sourceId: nonEmpty(), importId: nonEmpty() }),
  },
  /**
   * What the metadata providers hold for one DOI: the answer behind the editor's "fill the other fields".
   * Nothing is written and no document is made. A value that is not a DOI is refused, a DOI no provider
   * knows answers `nothing_found` (a fact about the registries, not an error), and a provider that could not
   * be asked is an error, never an empty answer (ADR-0005).
   */
  "imports.lookupDoi": {
    params: object({ doi: nonEmpty() }),
    result: object(
      {
        status: oneOf(["found", "nothing_found"]),
        /** The DOI as it was looked up: lower case, without a resolver prefix. */
        doi: nonEmpty(),
        /** The providers asked, in the order they were asked. */
        providers: array(oneOf(["crossref", "openalex"])),
        /** The fields the library model stores, and only the ones the record holds. */
        fields: inboxFields,
        /** A provider that answered with something unusable. It is never read as "nothing found". */
        problems: array(str()),
      },
      {
        /** Which provider answered. Absent when none did. */
        provider: oneOf(["crossref", "openalex"]),
      },
    ),
  },
  "discover.parse": {
    params: object({ text: str() }),
    result: parseResult,
  },
  "discover.providers": {
    params: empty,
    result: object({
      providers: array(
        object({
          id: providerId,
          name: nonEmpty(),
          keyed: bool(),
          keyState: oneOf(["not_needed", "set", "missing"]),
          coverage: str(),
        }),
      ),
    }),
  },
  "discover.search": {
    params: object(
      { query: nonEmpty(), providers: array(providerId) },
      {
        /** Per provider; default 100, at most 500. */
        limit: int(),
        ...years,
        question: str(),
        expansion: oneOf(["none", "normal-form", "concepts"]),
        /** A name the caller picks so `discover.progress` events and `discover.cancel` can refer to this call. */
        searchId: nonEmpty(),
      },
    ),
    result: searchResult,
  },
  "discover.cancel": {
    params: object({ searchId: nonEmpty() }),
    result: object({ cancelled: bool() }),
  },
  "discover.runs": {
    params: empty,
    result: object({ runs: array(discoverRun), counts: relevanceCounts }),
  },
  "discover.run": {
    params: object({ runId: nonEmpty() }),
    result: object({ run: discoverRun, results: array(discoverWork), hidden: hiddenWorks }),
  },
  /** What the person set for an agent session (read-only) and how many of its works the agent has screened. */
  "discover.session": {
    params: object({ sessionId: nonEmpty() }),
    result: object(
      { screened: int() },
      {
        include: str(),
        exclude: str(),
        screenLimit: int(),
        providers: array(providerId),
        yearFrom: int(),
        yearTo: int(),
      },
    ),
  },
  "discover.judge": {
    params: object({ keys: array(nonEmpty()), verdict }, { reason: str() }),
    result: object({ judged: int() }),
  },
  "discover.import": {
    params: object({ keys: array(nonEmpty()), libraryId }),
    result: object(
      {
        imported: array(object({ key: nonEmpty(), action: importedAction }, { sourceId: str() })),
        problems: array(str()),
      },
      {
        /** The works `imported` leaves out: those that failed, with the reason, and those already there. */
        outcomes: array(
          object(
            { key: nonEmpty(), action: oneOf(["failed", "already_in_library"]) },
            { sourceId: str(), reason: str() },
          ),
        ),
      },
    ),
  },
  "discover.expand": {
    params: object(
      {
        libraryId,
        direction: expansionFields.direction,
        depth: int(),
        budget: int(),
      },
      { ...years, searchId: nonEmpty() },
    ),
    result: expansionResult,
  },
  "discover.expansions": {
    params: empty,
    result: object({
      expansions: array(
        object(
          /** `undecided`: candidates with no judgment, the agent's or the person's. */
          { ...expansionFields, candidates: int(), accepted: int(), undecided: int() },
          expansionOptional,
        ),
      ),
    }),
  },
  /**
   * The works at least `atLeast` of these references cite and their library does not have, from the last time the
   * references of that library were followed. No network. Without an `expansionId` they never were.
   */
  "discover.citedOutside": {
    params: object({ libraryId, refs: array(nonEmpty()), atLeast: int() }),
    result: object({ works: int() }, { expansionId: nonEmpty() }),
  },
  "discover.expansion": { params: object({ expansionId: nonEmpty() }), result: expansionResult },
  "discover.accept": {
    params: object({ expansionId: nonEmpty(), key: nonEmpty(), libraryId }),
    result: object({ accepted: lit(true), action: importedAction }, { sourceId: str() }),
  },
  "discover.saved.list": { params: empty, result: object({ saved: array(savedSearch) }) },
  "discover.saved.save": {
    /**
     * `runId`: the results on screen, which the saved search opens with. `id`: a search that is saved already, to change its
     * name or its week. `weekly`: look for new works every week, while the application is open.
     */
    params: object(savedFields, { ...years, runId: nonEmpty(), id: nonEmpty(), weekly: bool() }),
    result: object({ id: nonEmpty() }),
  },
  /** The person opened the results of a saved search: its new works stay marked and are no news any more. */
  "discover.saved.seen": { params: object({ id: nonEmpty() }), result: empty },
  "discover.saved.remove": { params: object({ id: nonEmpty() }), result: empty },
  "discover.saved.run": {
    params: object(
      { id: nonEmpty() },
      /** As for `discover.search`: names the run for `discover.progress` and `discover.cancel`. */
      { searchId: nonEmpty() },
    ),
    result: searchResult,
  },
  "discover.concepts": {
    params: object({}, { libraryId }),
    result: object({
      concepts: array(object({ id: str(), name: str(), labels: array(str()) }, { origin: str() })),
      pending: int(),
    }),
  },
  "discover.ask": {
    params: object(
      { question: nonEmpty() },
      {
        ...years,
        providers: array(providerId),
        concepts: bool(),
        /** Works to ask of each provider in each query, 1 to 500. */
        limit: int(),
        /** Most works to screen; 0 or absent screens every work of the run. */
        screenLimit: int(),
        /** What a work must be about / must not be about, in the person's words; at most 1000 characters each. */
        include: str(),
        exclude: str(),
      },
    ),
    result: object({ sessionId: nonEmpty() }),
  },
  /** Starts an agent task: assess one work again with its abstract. The proposal is recorded by the agent. */
  "discover.reassess": {
    params: object({ key: nonEmpty(), question: nonEmpty() }),
    result: object({ sessionId: nonEmpty() }),
  },
  /** Starts an agent task: screen the candidates of one expansion, one blind judge each. Proposals only. */
  "discover.screenExpansion": {
    params: object({ expansionId: nonEmpty(), question: nonEmpty() }),
    result: object({ sessionId: nonEmpty() }),
  },
  "files.tree": {
    params: object({}, { dir: str(), includeHidden: bool() }),
    /** `changed`: what changed in the whole project since the last snapshot, a new folder counting as one. */
    result: object({ entries: array(fileEntry), vcs: oneOf(["git", "none"]), changed: int() }),
  },
  /** Files whose path contains the words, for the search box: names only, folders the tree hides left out. */
  "files.find": {
    /** `only`: the files to look among, as in `files.search`: "*.png, figures/". */
    params: object({ query: str() }, { limit: int(), only: str() }),
    /** `truncated`: more files match, or the project has more files than the search looks at. */
    result: object({
      files: array(object({ path: nonEmpty(), name: nonEmpty() })),
      truncated: bool(),
    }),
  },
  "files.read": {
    params: object({ path: nonEmpty() }, { maxBytes: int() }),
    result: fileContent,
  },
  // ADR-0060: the generic document service. `files.read` keeps its `kind`-tagged result until the renderer moves to
  // `files.read2` (R2); both are answered by the same server.
  "files.read2": {
    // `as: "text"` reads a table, a notebook, a map or an SVG as the text it is (Open as, Text).
    params: object({ path: nonEmpty() }, { maxBytes: int(), as: lit("text") }),
    result: documentRead,
  },
  /**
   * The rows of a table by range (ADR-0072 decision 9): the way to read one that is too large to be offered whole. `from`
   * counts data rows from 0; `revision` says which file the rows are of, so a page of a changed file is not mixed in.
   */
  "files.rows": {
    params: object({ path: nonEmpty(), from: int(), count: int() }),
    result: object({
      columns: array(str()),
      rows: array(array(str())),
      totalRows: int(),
      delimiter: oneOf([",", "\t", ";"]),
      revision: nonEmpty(),
    }),
  },
  /**
   * The lines of the project's text files that hold the words (Search in files). Folders the tree hides, files over 2 MB and
   * files that are not text are left out; `truncated` says that there are more matches, or more files, than were looked at.
   */
  "files.search": {
    params: object(
      { query: nonEmpty() },
      // `only`: globs or folders, with commas between (`*.tex, data/`).
      { matchCase: bool(), wholeWord: bool(), regex: bool(), only: str(), limit: int() },
    ),
    result: object({
      files: array(
        object(
          {
            path: nonEmpty(),
            /** A long line is cut around its first match; `ranges` are the matches in `text`, as offsets. */
            hits: array(object({ line: int(), text: str(), ranges: array(span) })),
          },
          /** The application writes this file, so a change of it by hand is lost. */
          { generated: bool() },
        ),
      ),
      matches: int(),
      truncated: bool(),
    }),
  },
  /**
   * What is in an HDF5 file of the project (ADR-0060 §10): every group and table, a group before what it holds. A table
   * says its `shape` (empty for one value) and the `type` of its values (`float64`, `int16`, `text`, `compound`…); a
   * link to another place is named and never followed. `truncated`: the file holds more than the 5000 that are named.
   */
  "hdf5.tree": {
    params: object({ path: nonEmpty() }),
    result: object({
      entries: array(
        object(
          { path: nonEmpty(), kind: oneOf(["group", "dataset", "link", "type"]) },
          { shape: array(int()), type: nonEmpty(), attributes: int() },
        ),
      ),
      truncated: bool(),
    }),
  },
  /**
   * A page of one table of an HDF5 file, as the text of its cells: 100 rows and 20 columns when nothing is asked, 5000
   * cells at most. The last two axes are the rows and the columns; `at` is the place on each of the others, in their
   * order (the first one when it is not said). A list is one column and one value is one row. A table of records
   * (`compound`) has its fields for `columns` and its last axis for rows; any other has the numbers of its columns,
   * from 1. Every place counts from 0. The answer says where its page begins: one asked past the end is the last page,
   * and a place past the end of an axis is its last. It may hold fewer rows than asked, when each is very long. A kind
   * of values that is not numbers, text or records is refused with the reason in words.
   */
  "hdf5.window": {
    params: object(
      { path: nonEmpty(), dataset: nonEmpty() },
      { rows: int(), columns: int(), fromRow: int(), fromColumn: int(), at: array(int()) },
    ),
    result: object({
      dataset: nonEmpty(),
      shape: array(int()),
      values: oneOf(["number", "text", "compound"]),
      type: nonEmpty(),
      at: array(int()),
      fromRow: int(),
      fromColumn: int(),
      totalRows: int(),
      totalColumns: int(),
      columns: array(str()),
      rows: array(array(str())),
    }),
  },
  /**
   * The attributes of one table of an HDF5 file, each as text: 100 at most, and `more` says how many are left. One
   * that is not shown says why in `notShown`: it holds no value (`empty`), values of a `kind` that is not numbers or
   * text (`type` names it), more than 32 kB (`large`), or it could not be read (`unreadable`).
   */
  "hdf5.attributes": {
    params: object({ path: nonEmpty(), dataset: nonEmpty() }),
    result: object({
      attributes: array(
        object(
          { name: str() },
          {
            value: str(),
            notShown: oneOf(["empty", "kind", "large", "unreadable"]),
            type: nonEmpty(),
          },
        ),
      ),
      more: int(),
    }),
  },
  /** A text file as the last snapshot of the project has it; no `text` when it is not in one, or is not text. */
  "files.snapshot": { params: object({ path: nonEmpty() }), result: object({}, { text: str() }) },
  /** A copy of a file beside it, under a name that is free (`name-copy.ext`). */
  "files.copy": {
    params: object({ path: nonEmpty() }),
    result: object({ path: nonEmpty(), revision: nonEmpty() }),
  },
  "files.write": {
    params: object(
      { path: nonEmpty(), baseRevision: nonEmpty() },
      // `encoding`: how to write the text from now on; without it the file keeps its own.
      { text: str(), json: anything(), encoding: oneOf(TEXT_ENCODINGS) },
    ),
    result: object({ revision: nonEmpty() }),
  },
  /**
   * A new `data/charts/<name>.chart.json` (ADR-0082) for a figure: `picture` is what is seen of it, as a PNG, which is kept
   * beside it; a figure that is an image of the project already is named by `source.path` and has no copy.
   */
  "charts.create": {
    params: object({ chart: anything(), name: nonEmpty() }, { picture: str() }),
    result: object({ path: nonEmpty() }),
  },
  /** Keeps the picture of a part of a figure for a chart that is there already, under a name of its own. */
  "charts.picture": {
    params: object({ path: nonEmpty(), picture: nonEmpty() }),
    result: object({ path: nonEmpty() }),
  },
  /** The parts of a figure that the charts of the project read, by the picture of the whole figure. */
  "charts.parts": {
    params: object({ picture: nonEmpty() }),
    result: object({ parts: array(object({ path: nonEmpty(), part: chartArea })) }),
  },
  /** Who would see a picture that the agent is asked about. `reason`: why it cannot be asked now. */
  "pictures.looker": {
    params: empty,
    result: object({}, { provider: nonEmpty(), local: lit(true), reason: nonEmpty() }),
  },
  /**
   * Sends one picture (a PNG as a data URL) to the person's model, which says the kind of chart, what its axes read and what its
   * series are called; never a value of a point (ADR-0082). Asked only by a person who has seen the picture and who gets it.
   */
  "charts.look": {
    params: object({ picture: nonEmpty() }),
    result: object({ reading: chartReading, by: nonEmpty() }),
  },
  /**
   * Writes the table of a chart from its saved file, `<name>.csv` beside it. `changed` and nothing written when the table there is
   * not the one the chart wrote last (somebody changed it), unless `replace` says to.
   */
  "charts.table": {
    params: object({ path: nonEmpty() }, { replace: lit(true) }),
    result: object({ path: nonEmpty(), rows: int() }, { changed: lit(true) }),
  },
  /**
   * Keeps the table of a saved chart for a manuscript, as a paper prints it, and makes the reference that names it. `title` is its
   * caption. The same table again is the same reference.
   */
  "charts.keep": {
    params: object({ path: nonEmpty(), title: nonEmpty() }),
    result: object({ reference: nonEmpty() }),
  },
  /**
   * A new `figures/<name>.kqfigure` (ADR-0088) with these pictures of the project in its first row; none makes it empty. A name
   * that is taken gets a number.
   */
  "figures.create": {
    params: object({ name: nonEmpty(), pictures: array(nonEmpty()) }),
    result: object({ path: nonEmpty() }),
  },
  /**
   * A picture as a panel: its hash now, its size in its own units, and what is drawn of it in the figure, made safe, as a data URL
   * to look at. `text`: the smallest and the largest letter of a drawing. `leftOut`: some of the drawing cannot be printed.
   * `recorded`: the run that made it is known, with its code. Refused in words when it cannot be a panel.
   */
  "figures.panel": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        hash: nonEmpty(),
        width: num(),
        height: num(),
        kind: oneOf(["raster", "svg"]),
        url: nonEmpty(),
      },
      {
        text: object({ smallest: num(), largest: num() }),
        leftOut: lit(true),
        recorded: lit(true),
      },
    ),
  },
  /**
   * Writes the pictures of a saved figure beside it, `<name>.svg` and `<name>.png`. `changed`, and nothing written, when one that is
   * there is not the one the figure wrote last, unless `replace` says to. Refused while a panel changed or is missing.
   */
  "figures.make": {
    params: object({ path: nonEmpty() }, { replace: lit(true) }),
    result: object({ svg: nonEmpty(), png: nonEmpty() }, { changed: nonEmpty() }),
  },
  /** Keeps the picture of a saved figure for a manuscript, and makes the reference that names it, with its caption. */
  "figures.keep": {
    params: object({ path: nonEmpty() }),
    result: object({ reference: nonEmpty() }),
  },
  /**
   * Asks the person's model once for a caption and an alternative text, from the code and the output recorded for the panels of a
   * saved figure. A sentence with a number that is not in them is left out, and counted. Nothing is written.
   */
  "figures.words": {
    params: object({ path: nonEmpty() }),
    result: object({ caption: str(), alt: str(), by: nonEmpty(), leftOut: int() }),
  },
  /**
   * Keeps a table that was read from a page: its CSV in `data/tables/`, and beside it (`.table.json`) the cells as they are printed,
   * what the person changed and where it is from (ADR-0004, amendment of 2026-12-24). A name that is taken gets a number.
   */
  "tables.create": {
    params: object({ table: anything(), name: nonEmpty() }),
    result: object({ path: nonEmpty(), printed: nonEmpty() }),
  },
  "files.create": {
    params: object({ path: nonEmpty() }, { text: str(), json: anything() }),
    result: object({ revision: nonEmpty() }),
  },
  // A new folder, parents included; an existing path is refused. Confined like `files.create`.
  "files.mkdir": { params: object({ path: nonEmpty() }), result: empty },
  "files.rename": { params: object({ from: nonEmpty(), to: nonEmpty() }), result: empty },
  // A file is deleted at the revision the person saw (`conflict` otherwise); a directory only when it is empty.
  "files.delete": {
    params: object({ path: nonEmpty() }, { revision: nonEmpty() }),
    result: empty,
  },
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
  "manuscript.list": {
    params: empty,
    result: object(
      {
        files: array(object({ path: nonEmpty(), bytes: int(), revision }, { title: str() })),
      },
      // `main`: `locations.manuscript` of project.yaml, when it names a file inside the project.
      // `truncated`: more manuscripts exist than were listed (the scan is bounded).
      { main: nonEmpty(), truncated: lit(true) },
    ),
  },
  "manuscript.read": {
    params: object({ path: nonEmpty() }),
    result: object({
      text: str(),
      revision,
      outline: array(object({ level: int(), title: str(), line: int() })),
    }),
  },
  "manuscript.save": {
    params: object({ path: nonEmpty(), text: str(), baseRevision: nonEmpty() }),
    result: object({ revision }),
  },
  "manuscript.proposals": {
    params: object({}, { path: nonEmpty() }),
    result: object({ proposals: array(manuscriptProposal) }),
  },
  "manuscript.decide": {
    params: object(
      { proposalId: nonEmpty(), decision: oneOf(["accept", "reject"]) },
      { reason: str(), confirmed: bool() },
    ),
    result: object({ status: proposalStatus }),
  },
  // A person takes back a decision of theirs: an accepted change leaves the file (refused when the file moved on since),
  // a rejected one is offered again. The decision is kept; the change is proposed again under `proposalId`, a new id.
  "manuscript.undoDecision": {
    params: object({ proposalId: nonEmpty() }, { confirmed: bool() }),
    result: object({ proposalId: nonEmpty(), reverted: bool() }),
  },
  // Suggesting instead of editing: what the person's text changes of the file, kept as suggestions of theirs. One with an `id`
  // is written over the one that waits; `withdrawn` are taken back. The answer names each suggestion, in order.
  "manuscript.suggest": {
    params: object({
      path: nonEmpty(),
      suggestions: array(object({ change: replaceChange, anchor: textAnchor }, { id: nonEmpty() })),
      withdrawn: array(nonEmpty()),
    }),
    result: object({ ids: array(nonEmpty()) }),
  },
  // The comments on a manuscript, the resolved ones included (ADR-0034, amendment of 2026-12-24).
  "manuscript.comments": {
    params: object({ path: nonEmpty() }),
    /** `you`: the name of the person at the keyboard, as others see it on their comments. */
    result: object(
      { you: nonEmpty(), comments: array(manuscriptComment) },
      /** The person has not said yet how they sign: `you` is their account on this computer. */
      { unsigned: lit(true) },
    ),
  },
  // The versions of the texts (ADR-0086), kept by the application. `id`: of a version, or of one with a name.
  "history.list": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        /** Oldest first; the last is the text as it was last saved. */
        versions: array(
          object({
            id: nonEmpty(),
            at: str(),
            by: array(oneOf(["you", "agent", "outside"])),
            added: int(),
            removed: int(),
          }),
        ),
        /** Those with a name, of the person or (`own`) of the application, that have this file. */
        named: array(
          object(
            { id: nonEmpty(), at: str(), files: int() },
            {
              name: nonEmpty(),
              own: oneOf(["before-agent", "before-restore", "sent", "submission"]),
            },
          ),
        ),
      },
      /** The last save could not be kept: the code of the error. */
      { problem: nonEmpty() },
    ),
  },
  "history.read": {
    params: object({ path: nonEmpty(), id: nonEmpty() }),
    result: object({ text: str() }),
  },
  /** What a version with a name would keep now. */
  "history.covers": {
    params: object({ path: nonEmpty() }),
    result: object({ texts: int(), bibliographies: int(), figures: int() }),
  },
  /** Names the text as it is now with all of its manuscript, or, with `id`, one of the list. */
  "history.name": {
    params: object({ path: nonEmpty(), name: nonEmpty() }, { id: nonEmpty() }),
    result: object({ id: nonEmpty() }),
  },
  "history.unname": { params: object({ id: nonEmpty() }), result: empty },
  /** `files`: how many changed. What was there is a version before anything is written. */
  "history.restore": {
    params: object({ path: nonEmpty(), id: nonEmpty(), baseRevision: revision }),
    result: object({ files: int(), revision }),
  },
  "history.space": {
    params: empty,
    result: object({
      versions: int(),
      files: int(),
      bytes: int(),
      named: int(),
      /** Those without a name older than thirty days, and what removing them would free. */
      old: object({ versions: int(), bytes: int() }),
    }),
  },
  "history.clear": { params: empty, result: empty },
  // A manuscript shared as a file (ADR-0086 decisions 8 to 10). `file`: the bytes of a `.kqreview`, in base64.
  /** What a copy would have in it now. */
  "review.prepare": {
    params: object({ path: nonEmpty() }),
    result: object({
      texts: int(),
      bibliographies: int(),
      figures: int(),
      pdf: bool(),
      /** The open ones, of each. */
      comments: int(),
      suggestions: int(),
    }),
  },
  /** Makes the copy and gives it back: nothing is written until `review.sent` says it was saved. */
  "review.make": {
    /** `pdf`: the PDF alone, for somebody without the application. */
    params: object({ path: nonEmpty(), comments: bool() }, { ask: str(), pdf: lit(true) }),
    result: object({ id: nonEmpty(), name: nonEmpty(), file: nonEmpty() }),
  },
  "review.sent": { params: object({ id: nonEmpty() }), result: empty },
  /** `copy`: this project is a copy to review, with what the person has written on it so far. */
  "review.received": {
    params: empty,
    result: object(
      {},
      {
        copy: object(
          { from: nonEmpty(), at: str(), main: nonEmpty(), suggestions: int(), comments: int() },
          { ask: nonEmpty() },
        ),
      },
    ),
  },
  /** The person's review of the copy, as the file to give back. */
  "review.give": { params: empty, result: object({ name: nonEmpty(), file: nonEmpty() }) },
  /** A review that came back. `comments`: comments and answers; what was here already is not counted. */
  "review.take": {
    /** `path`: the open manuscript; the notes of a PDF are of it. */
    params: object({ file: nonEmpty(), path: nonEmpty() }),
    result: object(
      { from: nonEmpty(), main: nonEmpty(), comments: int(), suggestions: int() },
      /** Of a PDF: how many of its new notes have a place in the text, and how many have none. */
      { notes: object({ placed: int(), unplaced: int() }) },
    ),
  },
  "manuscript.comment": {
    params: object({ path: nonEmpty(), anchor: textAnchor, kind: commentKind, text: nonEmpty() }),
    result: object({ id: nonEmpty() }),
  },
  "manuscript.comment.reply": {
    params: object({ commentId: nonEmpty(), text: nonEmpty() }),
    result: object({ id: nonEmpty() }),
  },
  "manuscript.comment.resolve": {
    params: object({ commentId: nonEmpty(), resolved: bool() }),
    result: empty,
  },
  /** The person chose the place again of a comment that lost it. */
  "manuscript.comment.place": {
    params: object({ commentId: nonEmpty(), anchor: textAnchor }),
    result: empty,
  },
  /** One's own comment nobody else answered, or with `answerId` one's own answer. */
  "manuscript.comment.delete": {
    params: object({ commentId: nonEmpty() }, { answerId: nonEmpty() }),
    result: empty,
  },
  /**
   * The manuscript as a folder that builds without the application: one `.tex`, its bibliography, its figures and the styles
   * beside it. `folder`: where the new folder is made (absolute, chosen by the person), the project when it is left out; in the result, its name. `missing`:
   * files the text names and the project does not have.
   */
  "manuscript.flatten": {
    params: object({ path: nonEmpty(), comments: bool(), pdf: bool() }, { folder: nonEmpty() }),
    result: object({ folder: nonEmpty(), files: int(), missing: array(str()) }),
  },
  /**
   * The manuscript as a Word document (`file`, in base64), with its figures, its numbers and its list of works. `model`: a Word
   * document, in base64, whose styles it takes. `missing`: figures and files that are not in it, and keys of works nobody has.
   * It needs the Pandoc of the application (`manuscript.pandoc.download`).
   */
  "manuscript.word": {
    params: object({ path: nonEmpty() }, { model: nonEmpty() }),
    result: object({ name: nonEmpty(), file: nonEmpty(), missing: array(str()) }),
  },
  "manuscript.build": {
    // M2 of Phase M: before the tool runs, the build writes the generated `refs.bib` beside the manuscript from the keys it
    // cites. `unresolvedCitations` names the keys that matched no source of the project's libraries (the build still ran);
    // `bibliographyNotes` says in words what else the person should know (a `refs.bib` the application did not generate is
    // in the way and was left alone; an included file was missing, outside the project or not text; the preprocessor's own
    // notes: a manuscript that uses a `kq` macro without inputting `kq-generated/references`, a generated file that could not
    // be written or that a file of the person's is in the way of). `unresolvedReferences` is ADR-0068 decision 6: each `kq`
    // macro whose reference could not be used, shown in the PDF as `?? <id>: <reason>`; the build still ran. All are absent
    // when there is nothing to say.
    // Without a path it builds the main file of `locations.manuscript` in `project.yaml`.
    // Without a `tool` it takes latexmk, else Tectonic, else a plain engine run here (with bibtex or biber when the document
    // needs one). `engine` (pdflatex, xelatex, lualatex) overrides the manuscript's `% !TEX program = …` comment, which
    // overrides the default pdflatex; `tool` names the one tool to use. `steps` lists what ran, in order, when something did.
    params: object({}, { path: nonEmpty(), tool: oneOf(buildTools), engine: oneOf(buildEngines) }),
    result: variants("status", {
      toolchain_unavailable: object({ reason: nonEmpty() }),
      // The built PDF and the log, project-relative path; `logTruncated` when the start of the log was dropped.
      // `pdf` is beside the .tex (ADR-0067 d.3); `tool` and `durationMs` are what ran and for how long.
      built: object(
        {
          pdf: nonEmpty(),
          tool: oneOf(buildTools),
          durationMs: int(),
          log: str(),
          logTruncated: bool(),
        },
        { steps: buildSteps, ...bibliographyFields },
      ),
      // `tool` and `durationMs` are absent when no tool ran (`not_started`).
      failed: object(
        {
          cause: oneOf(["exit", "timeout", "cancelled", "no_output", "copy_failed", "not_started"]),
          reason: nonEmpty(),
          exit: nullable(int()),
          errors: array(str()),
          log: str(),
          logTruncated: bool(),
        },
        {
          tool: oneOf(buildTools),
          durationMs: int(),
          steps: buildSteps,
          ...bibliographyFields,
        },
      ),
    }),
  },
  // A label gets another name in every file of the manuscript `path` belongs to: where it is defined (`\label`) and
  // wherever it is referred to (`\ref`, `\eqref`, `\cref` and the others). Refused when the new name is already a
  // label of the manuscript, is not a name a label can have, or no file has the old one. Every file is read and
  // checked before the first is written; each is then written against what was read. `files` lists the ones that
  // changed. The files on disk are what changes: a client saves what the person has typed before it asks.
  "manuscript.label.rename": {
    params: object({ path: nonEmpty(), from: nonEmpty(), to: nonEmpty() }),
    result: object({
      count: int(),
      files: array(object({ path: nonEmpty(), count: int(), revision: nonEmpty() })),
    }),
  },
  // SyncTeX (ADR-0013 decision 5): where a line of the source is in the PDF the last build made, and back. `path` is
  // the manuscript that was built; `file` is the file of the source the line is in, when it is another one (a chapter
  // the manuscript reads); without it, the manuscript itself. Lengths are PDF points from the top left corner of the
  // page. `line` of the answer is the line that was found: the nearest with something on a page when the asked one
  // has nothing. `none` says why: `not_built` (no build has kept it), `not_there` (nothing near that line, or of that
  // file, is in the PDF), `outside` (the place comes from a file that is not in the project: a class, a package).
  "manuscript.sync.forward": {
    params: object({ path: nonEmpty(), line: int() }, { file: nonEmpty() }),
    result: variants("status", {
      found: object({
        pdf: nonEmpty(),
        line: int(),
        rects: array(object({ page: int(), x: num(), y: num(), width: num(), height: num() })),
      }),
      none: object({ why: oneOf(syncNone) }),
    }),
  },
  // The file of the project and the line a place of a page of the built PDF comes from.
  "manuscript.sync.inverse": {
    params: object({ path: nonEmpty(), page: int(), x: num(), y: num() }),
    result: variants("status", {
      found: object({ file: nonEmpty(), line: int() }),
      none: object({ why: oneOf(syncNone) }),
    }),
  },
  // What the editor's pickers, completion and hover list of the project's references (ADR-0068 decisions 3, 8, 9), by `type`:
  // one method, because every picker asks the same question of a different kind of reference and the editor refreshes them
  // all on the same event. Read-only. Each row's `state` and `reason` come from the check the build makes for the same
  // reference, so `reason` is word for word what the PDF would carry after `?? <id>:`. A figure or table is `kept`, or
  // `changed` since it was kept, `missing`, `too_large`, or `unsupported` (a format that cannot be one); a value is
  // `admitted`, or `drifted` (listed by name, with no value); a passage has a `page`, has `no_page`, or has `no_key`.
  // A value's `value` is as the PDF prints it. A row refreshes on `files.changed` (notes, kept files and ledgers of the
  // project are files of the project).
  "manuscript.references": {
    params: object({ type: oneOf(["figure", "table", "value", "passage", "note"]) }),
    result: variants("type", {
      figure: object({ figures: array(artifactChoice) }),
      table: object({
        tables: array(
          object(artifactChoiceFields, {
            ...artifactChoiceOptional,
            rows: int(),
            columns: int(),
            // Read from a figure (ADR-0082). `credit`: the TeX that says so in the caption, and cites the source.
            estimate: object({ chart: nonEmpty(), from: nonEmpty(), credit: nonEmpty() }),
          }),
        ),
      }),
      value: object(
        {
          values: array(
            object(
              {
                name: nonEmpty(),
                entity: nonEmpty(),
                field: nonEmpty(),
                kind: str(),
                state: oneOf(["admitted", "drifted"]),
                insertable: bool(),
              },
              {
                value: str(),
                reason: nonEmpty(),
                // A number of a table the person kept (ADR-0084 decision 7). `state` is of the file it was read from; `newer`, the
                // table kept since from the same place when it says another number, or (no `value`) when it does not have it.
                own: object(
                  { ...ownValue, state: oneOf(["kept", "changed", "missing"]) },
                  {
                    ...ownValueOptional,
                    newer: object({ title: nonEmpty() }, { value: nonEmpty() }),
                  },
                ),
              },
            ),
          ),
        },
        {
          // Why no number of a kept table can be put in the text: it is admitted in a library, and there is none, or none to write in.
          closed: oneOf(["no_library", "read_only"]),
        },
      ),
      passage: object({
        passages: array(
          object(
            {
              id: nonEmpty(),
              source: str(),
              state: oneOf(["page", "no_page", "no_key"]),
              insertable: bool(),
            },
            { quote: str(), citeKey: nonEmpty(), page: int(), reason: nonEmpty() },
          ),
        ),
      }),
      // What `\\kqnote` takes: a free note, or a quoted answer of the agent (`by` says which).
      note: object({
        notes: array(
          object(
            {
              id: nonEmpty(),
              title: nonEmpty(),
              by: oneOf(["person", "agent"]),
              insertable: bool(),
            },
            { reason: nonEmpty() },
          ),
        ),
      }),
    }),
  },
  // One number of a table the person kept (ADR-0084 decision 7): `row` counts from 0 under the header, `column` from 0. The server
  // reads the cell from the kept file; `look` says what would be printed and writes nothing, `keep` admits it in a library, once,
  // and gives the same answer. The text is `\\kqvalue{<entity>/value}`, and `/uncertainty` of an estimate that has one.
  "manuscript.value.look": {
    params: object(cellAsked, { decimals: int() }),
    result: object(ownValue, ownValueOptional),
  },
  "manuscript.value.keep": {
    params: object(cellAsked, { decimals: int() }),
    result: object(ownValue, ownValueOptional),
  },
  // What the build's scan finds in the manuscript and the files it inputs: the `kq` macros it uses (by name) and whether the
  // manuscript or a file it inputs inputs `kq-generated/references` (`own`: the file itself does). The editor's "the definitions are not input" line is this, not its own guess.
  "manuscript.definitions": {
    params: object({ path: nonEmpty() }),
    result: object({ uses: array(nonEmpty()), inputs: bool(), own: bool() }),
  },
  // The manuscript a file belongs to: `root` is the main manuscript of the project when `path` is a part it brings in (a file
  // with no document of its own), else `path` itself. `files` are the .tex files of that manuscript in reading order, and
  // `labels` every `\\label` in them with what it names. Read from the disk, by the scan of the build.
  "manuscript.structure": {
    params: object({ path: nonEmpty() }),
    result: object({
      root: nonEmpty(),
      files: array(nonEmpty()),
      // The sections in reading order: those of a file that is brought in are where it is brought in. `number` as LaTeX gives it.
      outline: array(
        object(
          { level: int(), title: str(), file: nonEmpty(), line: int() },
          { number: nonEmpty() },
        ),
      ),
      // Where a source, a reference or a value of the project is written: `argument` is what is between the braces of the macro.
      // A citation is `cite`, whatever its command, once for each key.
      uses: array(object({ macro: nonEmpty(), argument: str(), file: nonEmpty(), line: int() })),
      labels: array(
        object({
          name: nonEmpty(),
          kind: oneOf(["equation", "figure", "table", "section"]),
          file: nonEmpty(),
          line: int(),
        }),
      ),
    }),
  },
  // What LaTeX is on this computer's PATH and which way a build would take (M0 of Phase M). Read-only; looked at once for the
  // life of the server, `refresh` looks again. A version is the first line the tool prints for `--version`, absent when it
  // did not answer; `distribution` is named only when a version text states it.
  "manuscript.toolchain": {
    params: object({}, { refresh: bool() }),
    result: object(
      {
        engines: array(foundTool),
        drivers: array(foundTool),
        bibliography: array(foundTool),
      },
      {
        distribution: object({ name: oneOf(["TeX Live", "MiKTeX", "Tectonic"]) }, { year: int() }),
        route: object({ tool: nonEmpty(), path: nonEmpty() }),
        // The Tectonic the application manages (ADR-0066 second amendment). Present on a server that has an application folder: `release` says what a download
        // would fetch (absent when the release has no build for this computer); the rest is there once it is installed.
        // `inUse` is whether a build takes it: an environment found on the computer wins, so it is false then.
        managed: object(
          { installed: bool(), inUse: bool(), keptIn: nonEmpty(), cacheDir: nonEmpty() },
          {
            version: nonEmpty(),
            path: nonEmpty(),
            programBytes: int(),
            cacheBytes: int(),
            release: object(
              { version: nonEmpty(), host: nonEmpty(), bytes: int() },
              { programBytes: int() },
            ),
          },
        ),
      },
    ),
  },
  // Fetches the Tectonic the application manages. `consent` must be the literal `true`: the person confirmed. The work is
  // the `managed_tool` task of `tasks.list` / `task.updated`; a failed or cancelled run leaves nothing on disk.
  "manuscript.tectonic.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "manuscript.tectonic.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  // Deletes Tectonic's package cache (the application's own folder), and nothing else.
  "manuscript.tectonic.clearCache": { params: empty, result: object({ freedBytes: int() }) },
  // Deletes Tectonic, its cache and any partial download from the application's folder; refused while a download runs.
  "manuscript.tectonic.remove": { params: empty, result: empty },
  // The Pandoc that writes Word documents: the same three as for Tectonic. What is installed is in `startup.readiness`.
  "manuscript.pandoc.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "manuscript.pandoc.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  "manuscript.pandoc.remove": { params: empty, result: empty },
  // The LTeX+ the application manages (M8a, grammar and spelling): what is installed, measured on the disk, and what a download
  // would fetch (`release`, absent when the release has no build for this computer). `path` is the launcher the next unit starts.
  "manuscript.ltex.status": {
    params: empty,
    result: object(
      { installed: bool(), keptIn: nonEmpty() },
      {
        version: nonEmpty(),
        path: nonEmpty(),
        diskBytes: int(),
        // The languages this installation can check: the modules found in its `lib/`.
        languages: array(object({ code: nonEmpty(), name: nonEmpty() })),
        release: object(
          { version: nonEmpty(), host: nonEmpty(), bytes: int() },
          { programBytes: int() },
        ),
      },
    ),
  },
  // Fetches LTeX+ with its Java runtime. `consent` must be the literal `true`: the person confirmed. The work is the
  // `managed_tool` task of `tasks.list` / `task.updated`; a failed or cancelled run leaves nothing on disk.
  "manuscript.ltex.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "manuscript.ltex.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  // Deletes LTeX+, its Java runtime and any partial download from the application's folder; refused while a download runs.
  "manuscript.ltex.remove": { params: empty, result: empty },
  "map.list": {
    params: empty,
    // `truncated`: more maps exist than were listed (the scan is bounded).
    result: object(
      {
        maps: array(
          object({ path: nonEmpty(), nodes: int(), edges: int(), revision }, { problem: str() }),
        ),
      },
      { truncated: lit(true) },
    ),
  },
  "map.read": {
    params: object({ path: nonEmpty() }),
    result: object({
      canvas,
      revision,
      /** By node id, for each `file` node. */
      embeds: record(mapEmbed),
      /** By node id, for each `text` node that holds a wikilink. */
      links: record(array(mapLink)),
    }),
  },
  // The cards the agent suggests for the map, each where it is drawn; `agent.suggestion.decide` decides one.
  "map.suggestions": {
    params: object({ path: nonEmpty() }),
    result: object({
      path: nonEmpty(),
      cards: array(
        object(
          {
            proposalId: nonEmpty(),
            title: nonEmpty(),
            text: str(),
            place: object({ x: num(), y: num(), width: num(), height: num() }),
          },
          {
            why: str(),
            to: nonEmpty(),
            label: nonEmpty(),
            reference: nonEmpty(),
            page: int(),
          },
        ),
      ),
    }),
  },
  "map.save": {
    params: object({ path: nonEmpty(), canvas, baseRevision: nonEmpty() }),
    result: object({ revision }),
  },
  // A new map at `path`, or, given a bare `name`, in the folder new maps go in (`locations.maps`, else `maps/`). It
  // holds `canvas`, and nothing without it.
  "map.create": {
    params: object({}, { path: nonEmpty(), name: nonEmpty(), canvas }),
    result: object({ path: nonEmpty(), revision }),
  },
  // The map's file under another name in the same folder; a map already called so is refused.
  "map.rename": {
    params: object({ path: nonEmpty(), name: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  // The notes, references and claims a map shows stay: it only names them.
  "map.delete": { params: object({ path: nonEmpty() }), result: empty },
  "notebook.list": {
    params: empty,
    // `truncated`: more notebooks exist than were listed (the scan is bounded).
    result: object(
      {
        notebooks: array(
          object(
            { path: nonEmpty(), cells: int(), revision },
            // `agentCells`: how many code cells the agent wrote and nobody has run, when there are any.
            { language: nonEmpty(), problem: str(), agentCells: int() },
          ),
        ),
      },
      { truncated: lit(true) },
    ),
  },
  "notebook.read": {
    params: object({ path: nonEmpty() }),
    result: object({
      notebook,
      revision,
      kernel: kernelInfo,
    }),
  },
  "notebook.save": {
    params: object({ path: nonEmpty(), notebook, baseRevision: nonEmpty() }),
    result: object({ revision }),
  },
  // A new empty notebook in the folder new notebooks go in (`locations.notebooks`, else `analysis/`), named
  // `untitled.ipynb` or the first free `untitled-N.ipynb`.
  // `data`: a CSV or TSV file of the project the new notebook reads in its first cell.
  "notebook.create": {
    params: object({}, { data: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  "notebook.run": { params: notebookRunParams, result: runStart },
  "notebook.cancel": { params: object({ runId: nonEmpty() }), result: empty },
  // The person's answer to the `input()` / `getpass()` a running cell is waiting on (event `notebook.input.request`).
  // `not_found` when the run is not waiting (it ended, was cancelled, or was already answered). Cancelling a run that
  // waits for input ends the wait (ADR-0064 decision 3).
  "notebook.input": { params: object({ runId: nonEmpty(), value: str() }), result: empty },
  // Cancels the notebook's runs and stops its kernel (namespace lost); false when it has no kernel (ADR-0053).
  // The environments notebooks run in, made with pixi in the app's data folder (ADR-0048).
  "environments.status": { params: empty, result: environmentsResult },
  // Looks for pixi again, for a person who has just installed it.
  "environments.check": { params: empty, result: environmentsResult },
  // Fetches the pixi the application keeps (ADR-0061, amendment of 2026-12-23). `consent` must be the literal `true`: the person
  // confirmed. The work is the `managed_tool` task; a failed or cancelled run leaves nothing on disk.
  "environments.pixi.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "environments.pixi.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  // Deletes the application's own pixi; the environments stay. Refused while it downloads or while an environment is being made.
  "environments.pixi.remove": { params: empty, result: environmentsResult },
  // Creates an environment from the packages asked for, plus the kernel's; answers when it is done.
  "environments.create": {
    params: object(
      { name: nonEmpty(), packages: array(nonEmpty()) },
      { makeDefault: bool(), language: oneOf(["python", "r"]) },
    ),
    result: environmentsResult,
  },
  "environments.setDefault": { params: object({ name: nonEmpty() }), result: environmentsResult },
  // The packages on conda-forge that match a query (at most 20, the ones the environment has left out).
  "environments.search": {
    params: object({ query: nonEmpty() }, { name: nonEmpty() }),
    result: object(
      {
        packages: array(object({ name: nonEmpty(), version: nonEmpty() }, { summary: nonEmpty() })),
      },
      { lastDependency: nonEmpty() },
    ),
  },
  // Adds packages to an environment (pixi re-solves and writes a new pixi.lock); answers when it is done.
  "environments.add": {
    params: object({ name: nonEmpty(), packages: array(nonEmpty()) }),
    result: environmentsResult,
  },
  // The packages the agent suggests for an environment, and that wait for the person (ADR-0061). `exists`: false when accepting
  // would make the environment. `installing`: it was accepted and is on its way.
  "environments.suggestions": {
    params: empty,
    result: object({
      suggestions: array(
        object(
          {
            id: nonEmpty(),
            environment: nonEmpty(),
            exists: bool(),
            packages: array(nonEmpty()),
            reason: nonEmpty(),
            ts: nonEmpty(),
          },
          { language: oneOf(["python", "r"]), installing: lit(true) },
        ),
      ),
    }),
  },
  // What would change if one were accepted, as pixi works it out: nothing is installed. `sizeBytes`: what is downloaded.
  "environments.suggestion.preview": {
    params: object({ id: nonEmpty() }),
    result: object({
      exists: bool(),
      manifest: object({ before: str(), after: str() }),
      added: array(object({ name: nonEmpty(), version: str() }, { sizeBytes: num() })),
      changed: array(object({ name: nonEmpty(), from: str(), to: str() })),
      removed: array(nonEmpty()),
    }),
  },
  // The person's decision. An accepted one answers when it is installed; one that could not be installed waits again.
  "environments.suggestion.accept": { params: object({ id: nonEmpty() }), result: empty },
  "environments.suggestion.reject": { params: object({ id: nonEmpty() }), result: empty },
  // Asks an address, once, whether it has the packages of conda-forge. It saves nothing.
  "environments.mirror.test": {
    params: object({ address: nonEmpty() }),
    result: object({ works: bool(), reached: bool() }),
  },
  // Stops the installation that is going on; false when there is none. What was asked for then ends as a refusal.
  "environments.cancel": { params: empty, result: object({ cancelled: bool() }) },
  // What was asked for, as pixi.toml says it.
  "environments.manifest": {
    params: object({ name: nonEmpty() }),
    result: object({ text: str() }),
  },
  "environments.packages": {
    params: object({ name: nonEmpty() }),
    result: object({
      packages: array(
        object({ name: nonEmpty(), version: str() }, { channel: nonEmpty(), sizeBytes: num() }),
      ),
    }),
  },
  // What can follow the cursor in a cell, from the names the kernel holds (no model, no network).
  "notebook.complete": {
    params: object({ path: nonEmpty(), source: str(), cursor: int() }),
    result: completions,
  },
  // What the name at the cursor is (Jupyter's Shift+Tab): signature and documentation, as the kernel writes them.
  "notebook.help": {
    params: object({ path: nonEmpty(), source: str(), cursor: int() }),
    result: nameHelp,
  },
  // The names the kernel holds now; a kernel that never ran has none.
  "notebook.variables": {
    params: object({ path: nonEmpty() }),
    result: kernelVariables,
  },
  // One variable looked at: a table of its first rows, or its text.
  "notebook.variable": {
    params: object({ path: nonEmpty(), name: nonEmpty() }),
    result: kernelVariable,
  },
  // An output of a cell kept as a file in `artifacts/`, with its hash and where it came from (not a claim).
  "notebook.keepOutput": {
    params: object({ path: nonEmpty(), cellIndex: int(), output: int() }, { name: str() }),
    result: object({ artifact: artifactView }),
  },
  // The artifacts kept from a notebook, and whether each still has the bytes it was kept with.
  "notebook.artifacts": {
    params: object({ path: nonEmpty() }),
    result: object({
      artifacts: array(artifactView),
      candidates: array(
        object({
          cellIndex: int(),
          output: int(),
          file: nonEmpty(),
          kind: oneOf(["figure", "table", "text"]),
          mime: nonEmpty(),
          bytes: int(),
          hash: nonEmpty(),
        }),
      ),
    }),
  },
  /**
   * A note made by a person from text of a grounded answer (ADR-0029 decision 8, ADR-0063 decision 10). `messageId` is
   * the answer's text item. `answer` quotes `quote` (text of the answer, citations as `[n]`); `source-passage` is
   * anchored on citation `citation` of the answer (a library passage, not stale); `note` is free. The note's origin
   * is the agent and the session: it wrote the text. Making the same note twice returns the first (`existing`).
   */
  "references.create": {
    params: variants("from", {
      answer: object(
        {
          sessionId: nonEmpty(),
          messageId: nonEmpty(),
          type: oneOf(["answer", "source-passage", "note"]),
          title: nonEmpty(),
          text: str(),
          tags: array(str()),
        },
        { citation: int(), quote: str() },
      ),
      // A note: a Markdown file in `notes/`, free or made from a cell or an output of a notebook (not a claim).
      // Its type (note, cell, figure, table) follows from the anchor.
      notebook: object(
        { title: nonEmpty(), text: str(), tags: array(str()) },
        {
          anchor: object(
            { notebook: nonEmpty(), cellIndex: int() },
            { output: int(), artifact: nonEmpty() },
          ),
        },
      ),
      // A note about a plot of a script's run: the plot is kept with it.
      console: object({ ...plotInConsole, title: nonEmpty(), text: str(), tags: array(str()) }),
      // An annotation of a PDF (ADR-0056): a `source-passage` note anchored on the page, with its view.
      pdf: object(
        { kind: annotationKind, anchor: annotationAnchor },
        {
          ...annotationWhere,
          text: str(),
          title: str(),
          color: annotationColor,
          tags: annotationTags,
        },
      ),
      // A note of the person's own on some words of a manuscript: listed beside its comments, and in no copy that is sent.
      manuscript: object({ path: nonEmpty(), anchor: textAnchor, text: nonEmpty() }),
    }),
    result: object(
      { id: nonEmpty(), path: nonEmpty(), title: str(), existing: bool() },
      { annotation },
    ),
  },
  "notebook.restart": {
    params: object({ path: nonEmpty() }),
    result: object({ restarted: bool() }),
  },
  // Cancels the notebook's runs and stops its kernel, so its memory is free; false when it had none.
  // The notebook's file in the JupyterLab of the environment: starts it on this computer when it is not running yet, and
  // answers the address to open in the browser.
  "notebook.openLab": {
    params: object({ path: nonEmpty() }),
    result: object({ url: nonEmpty() }),
  },
  "notebook.shutdown": {
    params: object({ path: nonEmpty() }),
    result: object({ stopped: bool() }),
  },
  // The project's scripts (ADR-0073): its `.py` files, in any folder.
  "scripts.list": {
    params: empty,
    result: object({ scripts: array(object({ path: nonEmpty() })) }, { truncated: lit(true) }),
  },
  // A new empty script in the folder new notebooks go in, named `Untitled.py` or the first free `Untitled-N.py`.
  // `data`: a CSV or TSV file of the project the new script reads.
  "scripts.create": {
    params: object({}, { data: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  // A notebook with the script's code beside it, one cell for each `# %%`; the script stays.
  "scripts.asNotebook": {
    params: object({ path: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  "scripts.read": { params: object({ path: nonEmpty() }), result: scriptState },
  // What is kept for the script, and the console it runs in from now on. `rejected` when the folder is not in the
  // project or the arguments have a quote that is not closed.
  "scripts.configure": {
    params: object({ path: nonEmpty() }, { arguments: str(), folder: str(), console: nonEmpty() }),
    result: scriptState,
  },
  // Runs the file as it is on disk, or some of its lines (`columns` when it is a part of one line, both counted from
  // 1), in the script's console. `clean` starts the kernel again first.
  "scripts.run": {
    params: object(
      { path: nonEmpty() },
      {
        lines: object({ from: int(), to: int() }, { columns: object({ from: int(), to: int() }) }),
        clean: bool(),
      },
    ),
    result: consoleRunStart,
  },
  // The runs of a script that are in the project's record, the newest first. `clean`: the whole file, in a kernel
  // nothing had run in before.
  "scripts.runs": {
    params: object({ path: nonEmpty() }),
    result: object({
      runs: array(
        object(
          {
            run: int(),
            at: nonEmpty(),
            clean: bool(),
            status: oneOf(["ok", "error", "cancelled"]),
            seconds: num(),
          },
          { from: int(), to: int(), by: lit("agent") },
        ),
      ),
    }),
  },
  // A console: what ran in it and what it printed, and its kernel. It is kept while the project is open.
  "console.create": { params: empty, result: object(inConsole) },
  "console.read": {
    params: object(inConsole),
    result: object({ entries: array(consoleEntry), kernel: kernelInfo }),
  },
  "console.run": { params: object({ ...inConsole, source: str() }), result: consoleRunStart },
  "console.clear": { params: object(inConsole), result: empty },
  "console.cancel": { params: object({ runId: nonEmpty() }), result: empty },
  "console.input": { params: object({ runId: nonEmpty(), value: str() }), result: empty },
  "console.restart": { params: object(inConsole), result: object({ restarted: bool() }) },
  "console.shutdown": { params: object(inConsole), result: object({ stopped: bool() }) },
  "console.complete": {
    params: object({ ...inConsole, source: str(), cursor: int() }),
    result: completions,
  },
  "console.help": {
    params: object({ ...inConsole, source: str(), cursor: int() }),
    result: nameHelp,
  },
  "console.variables": { params: object(inConsole), result: kernelVariables },
  "console.variable": {
    params: object({ ...inConsole, name: nonEmpty() }),
    result: kernelVariable,
  },
  // A plot kept as a file in `artifacts/`, with its hash and the run it came from.
  "console.keepOutput": {
    params: object(plotInConsole),
    result: object({ artifact: object({ name: nonEmpty(), file: nonEmpty() }) }),
  },
  // What the person chose to stop being asked about (ADR-0052); granted only by an answer to a confirmation.
  "notebook.permissions.list": {
    params: empty,
    result: object({
      permissions: array(
        object(
          {
            kind: oneOf(["run", "edit", "run-script", "edit-script", "restart", "site"]),
            scope: oneOf(["notebook", "project", "everywhere"]),
            grantedAt: nonEmpty(),
          },
          { notebook: nonEmpty(), site: nonEmpty() },
        ),
      ),
    }),
  },
  "notebook.permissions.forget": {
    params: object(
      {
        kind: oneOf(["run", "edit", "run-script", "edit-script", "restart", "site"]),
        scope: oneOf(["notebook", "project", "everywhere"]),
      },
      { notebook: nonEmpty(), site: nonEmpty() },
    ),
    result: object({ forgotten: bool() }),
  },
  // "Do not ask me again" on the restart question of the notebook (ADR-0064): the person's own answer, remembered everywhere.
  // It grants only this kind; the agent's run and edit are granted by its own confirmation (ADR-0052).
  "notebook.permissions.grant": {
    params: object({ kind: oneOf(["restart"]) }),
    result: object({ granted: bool() }),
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
  /**
   * `available`: the agent can be asked now. `setUp`: a model was set up, so one that is not available is told with its `reason`
   * and why it waits (`cause`); without it nobody connected one. `local`: a model runs on this computer, so it needs no network.
   */
  "agent.status": {
    params: empty,
    result: object(
      { available: bool(), setUp: bool() },
      { reason: str(), cause: oneOf(["loading", "checking", "failed"]), local: bool() },
    ),
  },
  /**
   * What the person has in front, for the card the agent gets with each message (ADR-0014 decision 1): identifiers and
   * places, never content. The last call stands; the server adds the revision of the file when a message is sent.
   */
  "agent.looking": {
    params: object(
      { view: nonEmpty() },
      {
        // `cells`: what is selected in a table, as an RFC 7111 fragment.
        file: object({ path: nonEmpty() }, { from: textPlace, to: textPlace, cells: str() }),
        ids: array(nonEmpty()),
      },
    ),
    result: empty,
  },
  "agent.sessions": { params: empty, result: object({ sessions: array(sessionSummary) }) },
  /**
   * There is one kind to create: a session writes code when the work needs it (ADR-0077 decision 6).
   * `grounded` makes the session a grounded one: it answers
   * from the scope, retrieves before answering and cites passages (ADR-0029). `{}` is the default scope: every
   * library of the project's path, and the project's notes. Naming `libraries` ticks exactly those (ids of the
   * path; an unknown id is `not_found`, an empty scope `invalid_params`). Without `grounded` nothing changes.
   */
  "agent.session.create": {
    params: object(
      { kind: oneOf(["research"]) },
      { grounded: groundedScopeParams, model: sessionModel, thinking: sessionThinking },
    ),
    result: object(sessionRef),
  },
  "agent.session.rename": {
    params: object({ ...sessionRef, title: nonEmpty() }),
    result: empty,
  },
  /** Stops the session if it works, and takes away its conversation. What it changed in the project stays. */
  "agent.session.delete": { params: object(sessionRef), result: empty },
  /** The model and the thinking of the next messages of this session; refused while the agent works. */
  "agent.session.setModel": {
    params: object({ ...sessionRef, model: sessionModel, thinking: sessionThinking }),
    result: empty,
  },
  /** What "About this session" folds: the passages its searches returned, and the models that worked in it. */
  "agent.session.about": {
    params: object(sessionRef),
    result: object({
      read: array(
        object(
          { label: str(), cited: bool() },
          { kind: oneOf(["source", "note", "claim"] as const) },
        ),
      ),
      models: array(
        object({ work: oneOf(WORK_KINDS), model: nonEmpty() }, { thinking: sessionThinking }),
      ),
    }),
  },
  /**
   * Change what a grounded session answers from; it applies to the next search. `libraries` is the ids to tick
   * (all others are unticked), `notes` whether the project's notes are in. Refused with `rejected` while the agent
   * is working and for a session that is not grounded. Announces `agent.scope`.
   */
  "agent.session.setScope": {
    params: object({ ...sessionRef, libraries: array(nonEmpty()), notes: bool() }),
    result: object({ grounded: groundedSummary }),
  },
  /** `mentions`: what the person named with "@" in the text. Each is read when the message is sent, and its text and revision go with it. */
  "agent.prompt": {
    params: object(
      { ...sessionRef, text: nonEmpty() },
      {
        /** What the question is about, for the agent only: the conversation shows and is named by `text`. */
        about: nonEmpty(),
        mentions: array(
          object({
            name: nonEmpty(),
            kind: oneOf(["reference", "note", "claim", "file"]),
            ref: nonEmpty(),
          }),
        ),
        /**
         * What the person attached (ADR-0014 decision 2): a file of the project, by `path`, or one from elsewhere, whose
         * `text` they chose to give once. `text` is absent when such a file is not text.
         */
        files: array(object({ name: nonEmpty() }, { path: nonEmpty(), text: str(), cut: bool() })),
      },
    ),
    result: empty,
  },
  "agent.abort": { params: object(sessionRef), result: empty },
  "agent.dialog.answer": {
    params: object({ ...sessionRef, dialogId: nonEmpty(), answer: dialogAnswer }),
    result: empty,
  },
  /** The suggestions a conversation names, as they stand now. One that is not there any more is left out. */
  "agent.suggestions": {
    params: object({ ids: array(nonEmpty()) }),
    result: object({ suggestions: array(suggestion) }),
  },
  /** The person's decision. `stale`: what it was made on changed, so nothing was written. */
  "agent.suggestion.decide": {
    params: object(
      { proposalId: nonEmpty(), decision: oneOf(["accept", "reject"]) },
      { confirmed: bool() },
    ),
    result: object({ status: proposalStatus }),
  },
  "agent.transcript": {
    params: object(sessionRef),
    result: object({
      items: array(agentItem),
      dialogs: array(object({ dialogId: nonEmpty(), request: dialogRequest })),
    }),
  },
} as const satisfies Record<string, { params: Schema<unknown>; result: Schema<unknown> }>;

bindPreparedReadSchemas((method) => METHODS[method]);

export const EVENTS = {
  "project.preparing": preparationProgress,
  /** The person gave the project another title: it is what the project is called everywhere. */
  "project.renamed": object({ name: nonEmpty() }),
  // What the agent remembers was corrected or deleted by the person.
  "agent.memory.changed": object({}),
  "keywords.changed": object({}),
  "vocabulary.changed": object({}),
  "vocabulary.proposals.changed": object({}),
  "taxonomy.changed": object({}),
  "app.pinged": object({ at: str() }),
  "task.updated": object({ task }),
  /** Something ended: read `work.ended` again. */
  "work.ended.changed": object({}),
  "library.changed": object({ libraryId }),
  "discover.changed": object({}, { runId: nonEmpty(), expansionId: nonEmpty() }),
  /** One step of a `discover.search` or `discover.expand` that was given a `searchId`. */
  "discover.progress": object(
    {
      searchId: nonEmpty(),
      operation: oneOf(["search", "expand"]),
      kind: oneOf(["started", "page", "finished"]),
    },
    {
      provider: providerId,
      returned: int(),
      total: int(),
      status: str(),
      used: int(),
      budget: int(),
      fetched: int(),
    },
  ),
  /** A refresh of the Citations snapshot of a library finished (or failed and marked it stale). */
  "discover.citations.changed": object({ libraryId }),
  "reader.scan.changed": scanReading,
  /** The providers on offer changed on their own (plugins finished loading); read `providers.list` again. */
  "providers.changed": object({}),
  /** `revisions` is by path, `absent` for a path that no longer exists, for the changes the document service made. */
  "files.changed": object({ paths: array(nonEmpty()) }, { revisions: record(nonEmpty()) }),
  "annotations.changed": object({}),
  /** The versions of these files are others: read them again. */
  "history.changed": object({ paths: array(nonEmpty()) }),
  "manuscript.changed": object({ path: nonEmpty(), revision }),
  /** A comment or a suggestion on this manuscript was made, changed or decided: read them again. */
  "manuscript.review.changed": object({ path: nonEmpty() }),
  /** A suggestion on this file was made or decided. */
  "suggestions.changed": object({ path: nonEmpty() }),
  "map.changed": object({ path: nonEmpty(), revision }),
  "notebook.changed": object({ path: nonEmpty(), revision }),
  /** An environment began, advanced or finished being created or changed, or the default changed: read `environments.status`. */
  "environments.changed": object({}),
  // A notebook's kernel started, restarted or stopped: `notebook.read` says how it is now.
  "notebook.kernel": object({ path: nonEmpty() }),
  // A console: a run was added to it or what is known of it changed, one output of a run (as `notebook.output`),
  // `clear_output` in it, the console was emptied (read it again), or its kernel started, restarted or stopped.
  "console.entry": object({ entry: consoleEntry }),
  "console.output": object({ ...inConsole, id: nonEmpty(), output: notebookOutput }),
  "console.output.clear": object({ ...inConsole, id: nonEmpty(), wait: bool() }),
  "console.cleared": object(inConsole),
  "console.kernel": object(inConsole),
  ...LEDGER_EVENTS,
  ...REVIEW_EVENTS,
  ...SYSTEMATIC_EVENTS,
  ...SUBMISSION_EVENTS,
  // One output of a running cell, the moment the kernel produced it (ADR-0064): stream chunks (ANSI escapes kept),
  // display_data, execute_result, error. A display_data may carry `display_id`; one that also carries `update: true`
  // is an `update_display_data`: it replaces the earlier output of that cell with the same `display_id`. The outputs
  // of a run, applied in order (with `notebook.output.clear`), are exactly the cell's final outputs.
  "notebook.output": object({ runId: nonEmpty(), cellId: nonEmpty(), output: notebookOutput }),
  // `clear_output(wait)` in a running cell: clear the cell's outputs now, or (wait) when the next output arrives.
  "notebook.output.clear": object({ runId: nonEmpty(), cellId: nonEmpty(), wait: bool() }),
  // The running cell called `input()` / `getpass()` (`password` true): show a field, answer with `notebook.input`.
  "notebook.input.request": object({
    runId: nonEmpty(),
    cellId: nonEmpty(),
    prompt: str(),
    password: bool(),
  }),
  "notebook.run.done": object(
    {
      runId: nonEmpty(),
      status: oneOf(["ok", "error", "cancelled"]),
    },
    {
      executionCount: int(),
      usage: object({ wallSeconds: num(), cpuSeconds: num(), peakRssKb: num() }),
      // The project files the run opened, when its kernel can say (ADR-0043); `via` says how they were seen.
      files: object(
        {
          via: lit("python-audit-hook"),
          entries: array(
            object(
              { path: nonEmpty(), role: oneOf(["read", "written"]) },
              { bytes: int(), mtime: str() },
            ),
          ),
        },
        { dropped: int() },
      ),
    },
  ),
  "agent.item": object({ ...sessionRef, item: agentItem }),
  "agent.dialog": object({ ...sessionRef, dialogId: nonEmpty(), request: dialogRequest }),
  "agent.state": object({ ...sessionRef, state: sessionState }, { message: str() }),
  /** The list of sessions changed: one was renamed, deleted, or has another model. */
  "agent.sessions.changed": object({}),
  /** The scope or the counts of a grounded session changed: the header's data, whole. */
  "agent.scope": object({ ...sessionRef, grounded: groundedSummary }),
} as const satisfies Record<string, Schema<unknown>>;

/** Server-only registries above stay enumerable by server contracts; bridge schemas add host APIs. */
export const BRIDGE_METHODS = { ...METHODS, ...PROJECT_METHODS };
export const BRIDGE_EVENTS = { ...EVENTS, "project.changed": projectSession };

export type Methods = {
  [M in keyof typeof BRIDGE_METHODS]: {
    params: Infer<(typeof BRIDGE_METHODS)[M]["params"]>;
    result: Infer<(typeof BRIDGE_METHODS)[M]["result"]>;
  };
};
export type EventName = keyof typeof BRIDGE_EVENTS;
export type Events = { [E in EventName]: Infer<(typeof BRIDGE_EVENTS)[E]> };
export type AgentItem = Events["agent.item"]["item"];
export type AgentSession = Methods["agent.sessions"]["result"]["sessions"][number];
export type GroundedSummary = NonNullable<AgentSession["grounded"]>;
export type GroundedCitation = Extract<AgentItem, { kind: "grounded_turn" }>["citations"][number];
export type AnswerSegment = NonNullable<
  Extract<AgentItem, { kind: "agent_text" }>["segments"]
>[number];
export type AppInfo = Methods["app.info"]["result"];
export type Task = Events["task.updated"]["task"];
export type FolderImportTask = Extract<Task, { kind: "folder_import" }>;
export type FullTextsTask = Extract<Task, { kind: "full_texts" }>;
export type EnrichmentTask = Extract<Task, { kind: "enrichment" }>;
export type DoiLookupTask = Extract<Task, { kind: "doi_lookup" }>;
export type CitationCountsTask = Extract<Task, { kind: "citation_counts" }>;
export type RetractionTask = Extract<Task, { kind: "retraction_check" }>;
export type EmbeddingTask = Extract<Task, { kind: "embedding" }>;
export type ManagedToolTask = Extract<Task, { kind: "managed_tool" }>;
