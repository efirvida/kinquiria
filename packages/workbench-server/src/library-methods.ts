/** The libraries, their references and what is known of each: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, libraryId, TASK_STATES } from "./common-schemas.js";
import { typedByPerson } from "./folder-import-methods.js";
import { claimStates } from "./ledger-methods.js";
import { credentialInput } from "./providers-methods.js";
import { READING_STATES } from "./reading-methods.js";
import {
  anything,
  array,
  bool,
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
} from "./schema.js";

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

/** The metadata a document carries, under the library's own field names. Every field is optional. */
export const inboxFields = object(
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

const importFormat = oneOf(["bibtex", "ris", "csl-json"]);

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

export const LIBRARY_METHODS = {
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
  "sources.credentials.list": { params: empty, result: sourceCredentialsResult },
  "sources.credentials.set": {
    params: object({ name: oneOf(SOURCE_CREDENTIALS), credential: credentialInput }),
    result: sourceCredentialsResult,
  },
  "sources.credentials.clear": {
    params: object({ name: oneOf(SOURCE_CREDENTIALS) }),
    result: sourceCredentialsResult,
  },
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
        /** The words may be in the abstract too: those references come after the others. */
        inAbstracts: bool(),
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
        /** References the person marked so in this project. */
        reading: oneOf(READING_STATES),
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
        provider: oneOf(["crossref", "openalex", "doi"]),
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
            sameOpenAlex: bool(),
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
  /**
   * What the file of a whole library would hold (ADR-0112 decision 6): its references, the deleted ones that are in its
   * history, and its articles: those that somebody says anybody can read, and all. `folder`: where to propose to keep it.
   */
  "library.file.read": {
    params: object({ libraryId }),
    result: object({
      references: int(),
      deleted: int(),
      open: object({ count: int(), bytes: int() }),
      all: object({ count: int(), bytes: int() }),
      folder: nonEmpty(),
    }),
  },
  /** Makes it in a folder of the person. Answers when it is there; what the folder has is never written over. */
  "library.file.make": {
    params: object({ libraryId, folder: nonEmpty(), articles: oneOf(["none", "open", "all"]) }),
    result: object({ path: nonEmpty(), bytes: int(), references: int(), articles: int() }),
  },
  /** What a file that somebody sent says it is. `known`: this person has that library. Nothing is written. */
  "library.file.look": {
    params: object({ file: nonEmpty() }),
    result: object({ name: nonEmpty(), references: int(), articles: int(), known: bool() }),
  },
  /** Makes a library of it, that is not on any list yet. */
  "library.file.open": {
    params: object({ file: nonEmpty() }),
    result: object({ id: nonEmpty(), name: str(), root: nonEmpty() }),
  },
  /** Stops the one that is being made or opened: nothing of it stays. */
  "library.file.stop": { params: object({}), result: object({}) },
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
} as const;

export const LIBRARY_EVENTS = {
  "keywords.changed": object({}),
  "library.changed": object({ libraryId }),
} as const;
