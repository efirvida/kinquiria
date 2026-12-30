/** The agent's sessions, what it writes and what it asks: the schemas of the protocol. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import { RUNS_ON } from "./computers-methods.js";
import { proposalStatus, suggestion } from "./manuscript-methods.js";
import {
  anything,
  array,
  bool,
  type Infer,
  int,
  lit,
  nonEmpty,
  num,
  object,
  oneOf,
  type Schema,
  str,
  tagged,
} from "./schema.js";
import { WORK_KINDS } from "./settings-methods.js";
import { WORK_DOES, WORK_DONE, WORK_PLACES } from "./work-trace.js";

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
    /** The program whose agent works in it from its own window (ADR-0083): nothing is written to it here. */
    outside: nonEmpty(),
  },
);

/** Each lets it do what the ones before let it (`OUTSIDE_DOES`). */
const outsideDoes = oneOf(["reads", "suggests", "works"]);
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
    /** `from`: the conversation this one went on apart from, with this message in the place of another. */
    { ts: str(), files: array(attached), from: nonEmpty() },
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
       * The records of the project named in `text`, in order: the characters `at` to `end` are its name. `card`: a claim or a
       * kept figure or table alone on its line, drawn there; `newer`: what changed from `id` to it. A result named and
       * not drawn is drawn after the text. Without `card`, a claim in a sentence.
       */
      records: array(
        object({ at: int(), end: int(), id: nonEmpty() }, { newer: nonEmpty(), card: lit(true) }),
      ),
      /**
       * Where the statements before the character `at` come from, when it is not the project: a database of the web, or the
       * agent's `own` knowledge; and what it looked for and is `missing`, or names and has `unread`.
       */
      origins: array(
        object(
          { at: int(), from: oneOf(["web", "own", "missing", "unread"] as const) },
          {
            name: nonEmpty(),
            /** The references of the library that `name` says, when the application knows them. */
            sources: array(object({ ref: nonEmpty(), name: nonEmpty() })),
          },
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
    {
      detail: str(),
      ms: int(),
      ts: str(),
      /** Passages a search found. */ found: int(),
      looked,
      /** In a conversation: what it does, and where it looks. */ does: oneOf(WORK_DOES),
      place: oneOf(WORK_PLACES),
    },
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
  /**
   * Something the agent offers to accept or reject; `agent.suggestions` says what it is and how it stands. An id that
   * begins with `W-` is a group of works to add to a library: `discover.proposed`.
   */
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
    // `fresh`: the agent suggested it, and allowing adds it to the project before it runs.
    script: object({ lines: int() }, { from: int(), to: int(), fresh: bool() }),
    leftOut: int(),
    moved: bool(),
    // The folder of another computer that the file is in.
    there: object({ folder: nonEmpty(), computer: nonEmpty(), path: nonEmpty() }),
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
  // A tool of another program (ADR-0116): `sent` is what goes to it.
  connector: object(
    {
      kind: lit("connector"),
      connector: nonEmpty(),
      name: nonEmpty(),
      tool: nonEmpty(),
      sent: str(),
    },
    { leftOut: int() },
  ),
  analyses: object({ kind: lit("analyses"), analyses: array(str()) }),
  // A job for another computer (ADR-0087): `code` is what runs there, and `moved` that a file changed since it was asked.
  job: object(
    {
      kind: lit("job"),
      computer: nonEmpty(),
      path: nonEmpty(),
      queue: nonEmpty(),
      maxSeconds: int(),
      cores: int(),
      memoryGb: int(),
      gpus: int(),
      before: str(),
      runsOn: oneOf(RUNS_ON),
      holder: str(),
      files: array(object({ path: nonEmpty(), bytes: int() })),
      code: str(),
    },
    // `fresh`: the agent suggested the script, and allowing adds it to the project before it is sent.
    // `environment`: of the project, sent with it when it is not there yet; without it, the Python of there.
    {
      leftOut: int(),
      moved: bool(),
      fresh: bool(),
      environment: object({ name: nonEmpty(), lock: nonEmpty() }, { bytes: num() }),
    },
  ),
  // A line in a folder of another computer (ADR-0108): `code` is what the file `path` of there has.
  line: object(
    {
      kind: lit("line"),
      computer: nonEmpty(),
      folder: nonEmpty(),
      path: nonEmpty(),
      line: nonEmpty(),
      modules: array(nonEmpty()),
      code: str(),
    },
    { leftOut: int(), moved: bool() },
  ),
  // Something of there, to the project; with `there`, of the project to there.
  copy: object(
    {
      kind: lit("copy"),
      computer: nonEmpty(),
      path: nonEmpty(),
      to: nonEmpty(),
      files: int(),
      bytes: int(),
    },
    { there: lit(true), moved: lit(true) },
  ),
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

/** A place in a text, 1-based. */
const textPlace = object({ line: int(), column: int() });

/** A message to the agent, wherever it goes. */
const message = {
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
};

export const AGENT_METHODS = {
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
        // `folder`: the path is in that folder of another computer.
        file: object(
          { path: nonEmpty() },
          { from: textPlace, to: textPlace, cells: str(), folder: nonEmpty() },
        ),
        ids: array(nonEmpty()),
        // Where in it: the page of a PDF, the places of the cells of a notebook (from 0), or the cards of a map.
        part: object(
          {},
          { page: int(), cells: object({ from: int(), to: int() }), cards: array(nonEmpty()) },
        ),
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
  /** The agents of other programs that may work with this project (ADR-0083). */
  "agent.outside.get": {
    params: object({}),
    result: object(
      { libraries: array(object({ id: nonEmpty(), name: str(), shown: bool() })) },
      {
        /** Absent: no other program may do anything. */
        does: outsideDoes,
        last: object({ name: str(), at: str() }),
        /** The program and the arguments that another one starts it with. */
        command: array(str()),
      },
    ),
  },
  "agent.outside.set": {
    params: object({ hidden: array(nonEmpty()) }, { does: outsideDoes }),
    result: object({}),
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
    params: object({ ...sessionRef, text: nonEmpty() }, message),
    result: empty,
  },
  /**
   * Go on another way (ADR-0107): a new session with the conversation as it was before the message `itemId`, and `text` sent
   * in its place. The first session stays as it is. What that message was about, and what it named and `text` still names, go
   * with it. Refused while the agent works, and for a session that is not a research one.
   */
  "agent.session.branch": {
    params: object({ ...sessionRef, itemId: nonEmpty(), text: nonEmpty() }, message),
    result: object(sessionRef),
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
} as const;

export const AGENT_EVENTS = {
  // What the agent remembers was corrected or deleted by the person.
  "agent.memory.changed": object({}),
  "agent.item": object({ ...sessionRef, item: agentItem }),
  "agent.dialog": object({ ...sessionRef, dialogId: nonEmpty(), request: dialogRequest }),
  "agent.state": object({ ...sessionRef, state: sessionState }, { message: str() }),
  /** The list of sessions changed: one was renamed, deleted, or has another model. */
  "agent.sessions.changed": object({}),
  /** What other programs may do in the project was changed, or one of them used it. */
  "agent.outside.changed": object({}),
  /** The scope or the counts of a grounded session changed: the header's data, whole. */
  "agent.scope": object({ ...sessionRef, grounded: groundedSummary }),
} as const;
