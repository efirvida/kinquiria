/** Searches of the literature, what they found and what was decided: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, isRecord, libraryId } from "./common-schemas.js";
import {
  array,
  bool,
  type Infer,
  int,
  lit,
  nonEmpty,
  nullable,
  object,
  oneOf,
  record,
  type Schema,
  str,
} from "./schema.js";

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
  packet: oneOf(["titles_only", "with_abstract", "with_beginning"]),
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
    /** What a source says of it now and did not say before, oldest first: `at` is when it was noticed. */
    changes: array(
      object(
        {
          field: oneOf(["title", "year", "container", "retracted"]),
          now: str(),
          provider: nonEmpty(),
          at: nonEmpty(),
        },
        { was: str() },
      ),
    ),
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

const proposedWorks = object(
  {
    id: nonEmpty(),
    ts: str(),
    /** What the library does not say. */
    gap: str(),
    works: array(object({ work: discoverWork, reason: str() }, { packet: judgmentFields.packet })),
  },
  {
    decision: object({ status: oneOf(["accepted", "rejected"]) }, { added: int(), libraryId }),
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
        { yearFrom: int(), yearTo: int(), cites: array(nonEmpty()) },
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
  /** It started from the works that state this open problem; `question` is what a work found is judged by. */
  about: object({ problem: nonEmpty(), text: str(), question: nonEmpty() }),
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
    /** The same for the works that a source describes otherwise now: what changed is in `changes` of each. */
    changedCount: int(),
    changedKeys: array(str()),
    /** Since when they are new, or changed: the time of the run before. */
    newSince: nonEmpty(),
    weekly: bool(),
    checkedAt: nonEmpty(),
    failure: object({ at: nonEmpty(), reason: str() }),
    cites: array(nonEmpty()),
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

const importResult = object(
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
);

export const DISCOVER_METHODS = {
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
        /** What of the vocabulary its words were chosen from: `kw:<library>/<keyword>`, `term:<library>/<id>`, `theme:<library>/<id>`. */
        cites: array(nonEmpty()),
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
    result: importResult,
  },
  /** Works the agent proposes to add, for what the library does not say (ADR-0018 decision 20), as they stand now. */
  "discover.proposed": {
    params: object({ proposalId: nonEmpty() }),
    result: object({ proposed: nullable(proposedWorks) }),
  },
  /** The person's decision. Accepted: the works of `keys` go to `libraryId`; it stays open when none could be added. */
  "discover.proposed.decide": {
    params: object(
      { proposalId: nonEmpty(), decision: oneOf(["accept", "reject"]) },
      { keys: array(nonEmpty()), libraryId },
    ),
    result: object({ proposed: proposedWorks, problems: array(str()) }),
  },
  "discover.expand": {
    params: object(
      {
        libraryId,
        direction: expansionFields.direction,
        depth: int(),
        budget: int(),
      },
      /** `problem`: only from the works of the library that state this open problem (ADR-0017). */
      { ...years, searchId: nonEmpty(), problem: nonEmpty() },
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
} as const;

export const DISCOVER_EVENTS = {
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
} as const;
