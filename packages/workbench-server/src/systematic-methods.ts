/** The protocol of systematic reviews (ADR-0019). Browser-safe. */
import { array, bool, int, nonEmpty, object, oneOf, record, str } from "./schema.js";

const id = nonEmpty();
/** How a work in a library of the project is marked, as its row there is. */
const retraction = oneOf(["reported", "retracted", "concern"]);
const stage = oneOf(["abstract", "full"]);
const outcome = oneOf(["include", "exclude", "unclear"]);
/** Where a work stands in a stage. Only a person closes it; `conflict`: the two readers decided differently. */
const STANDINGS = ["todo", "conflict", "include", "exclude", "unclear"] as const;
const standing = oneOf(STANDINGS);
const criterion = object({ id, kind: oneOf(["include", "exclude"]), text: nonEmpty() });
const field = object(
  { id, name: nonEmpty(), kind: oneOf(["text", "number", "choice"]) },
  { definition: str(), choices: array(nonEmpty()) },
);
const protocol = object({
  question: str(),
  criteria: array(criterion),
  fields: array(field),
  /** The person alone, or the person with the agent as second reader. */
  readers: oneOf(["one", "agent"]),
  search: object(
    { query: str(), providers: array(nonEmpty()) },
    { yearFrom: int(), yearTo: int() },
  ),
});
const counts = object({
  todo: int(),
  conflict: int(),
  unclear: int(),
  include: int(),
  exclude: int(),
  excludedBy: array(object({ criterion: str(), count: int() })),
});
/** What one reader said about a work. `found`: the words were found where they are said to be. */
const said = object(
  { outcome, ts: nonEmpty() },
  { criterion: str(), quote: str(), page: int(), found: bool(), reason: str(), version: int() },
);
const work = object(
  { key: nonEmpty(), title: str(), meta: str() },
  {
    /** The reference of the work in a library of the project. */
    ref: str(),
    retraction,
  },
);
const onWork = { id, stage, key: nonEmpty() };
const searched = object({ status: oneOf(["ok", "offline"]), found: int(), added: int() });
/** Where a work that no search found was heard of. */
const from = oneOf(["references", "person", "other"]);
const PARTS = [
  "found",
  "twice",
  "elsewhere",
  "screened",
  "excluded",
  "unclear",
  "todo",
  "conflict",
  "toRead",
  "noText",
  "read",
  "fullExcluded",
  "fullTodo",
  "included",
  "retracted",
] as const;

export const SYSTEMATIC_METHODS = {
  /** The reviews of the project, the oldest first. `waiting`: works that wait for the person, in both stages. */
  "systematic.list": {
    params: object({}),
    result: object({ reviews: array(object({ id, name: nonEmpty(), waiting: int() })) }),
  },
  /**
   * One review: its protocol as it is now, its versions with the decisions made under each, and the counts of each
   * stage. `noText`: included by title and abstract, with no text to read; `missing`: those that are in no library.
   * `reading`: the agent is reading its works now. `run`: its newest search, which Discover can show.
   */
  "systematic.get": {
    params: object({ id }),
    result: object(
      {
        id,
        name: nonEmpty(),
        version: int(),
        protocol,
        versions: array(
          object({ version: int(), ts: nonEmpty(), by: str(), you: bool(), decisions: int() }),
        ),
        total: int(),
        abstract: counts,
        full: counts,
        noText: int(),
        missing: array(nonEmpty()),
        /** Works of each stage that the person decided with an earlier version of the protocol, and can look at again. */
        earlier: object({ abstract: int(), full: int() }),
        /** How many works of each stage the agent has still to read. */
        forAgent: object({ abstract: int(), full: int() }),
        /** The ids that any version of the protocol gave to a part: none is given to another. */
        ids: array(nonEmpty()),
        reading: bool(),
      },
      { run: str() },
    ),
  },
  /** A new review with its first protocol; its search is run at once. Offline, it has no works until `systematic.search`. */
  "systematic.create": {
    params: object({ name: str(), protocol }),
    result: object({ id, search: searched }),
  },
  /** Runs the search of the protocol again. The works it already had keep their decisions. */
  "systematic.search": { params: object({ id }), result: searched },
  /**
   * References of the project's libraries that no search of the review found join it, to be screened as the others.
   * `from`: where the person heard of them. `added` leaves out the ones it had.
   */
  "systematic.add": {
    params: object({ id, refs: array(nonEmpty()), from }),
    result: object({ added: int() }),
  },
  /** A change of the protocol is a new version; the decisions keep the version they were made with. */
  "systematic.protocol.save": {
    params: object({ id, protocol }),
    result: object({ version: int() }),
  },
  /** The works of a stage that stand at `show`, or were decided with an `earlier` version of the protocol, in the order they were found. `suggested`: the agent's proposal waits. */
  "systematic.works": {
    params: object({ id, stage, show: oneOf([...STANDINGS, "earlier"]) }, { limit: int() }),
    result: object({
      rows: array(
        object(
          { key: nonEmpty(), title: str(), meta: str(), standing, suggested: bool() },
          {
            abstract: str(),
            ref: str(),
            retraction,
            person: said,
            agent: said,
            settled: object({ outcome, reason: str(), ts: nonEmpty() }, { criterion: str() }),
          },
        ),
      ),
      total: int(),
    }),
  },
  /**
   * The person decides. An exclusion names a reason to exclude of the protocol and the sentence that shows it, which
   * must be in the title or abstract, or in the text when it is read in full (`rejected` otherwise).
   */
  "systematic.decide": {
    params: object({ ...onWork, outcome }, { criterion: str(), quote: str() }),
    result: object({}),
  },
  /** The person takes the agent's proposal as their own decision, or says no to it (the work goes on waiting). */
  "systematic.accept": { params: object(onWork), result: object({}) },
  "systematic.reject": { params: object(onWork), result: object({}) },
  /** Ends a disagreement with a reason, which is kept with both decisions. */
  "systematic.settle": {
    params: object({ ...onWork, outcome: oneOf(["include", "exclude"]), reason: str() }),
    result: object({}),
  },
  /**
   * The values of the included works. A cell is the person's, else what the agent proposes: `proposed`, `confirmed`,
   * `changed` (by the person), `none` (the text does not report it), `invalid` (its words are not on the page).
   */
  "systematic.values": {
    params: object({ id }),
    result: object({
      fields: array(field),
      rows: array(
        object(
          {
            key: nonEmpty(),
            name: str(),
            cells: record(
              object(
                { shown: oneOf(["proposed", "confirmed", "changed", "none", "invalid"]) },
                { value: str(), quote: str(), page: int() },
              ),
            ),
          },
          { ref: str() },
        ),
      ),
    }),
  },
  /** `confirm` the agent's value, `change` it (a value and the sentence that shows it), or say the text reports `none`. */
  "systematic.value.set": {
    params: object(
      { id, key: nonEmpty(), field: nonEmpty(), act: oneOf(["confirm", "change", "none"]) },
      { value: str(), quote: str() },
    ),
    result: object({}),
  },
  /** The flow, counted from the records now. Nothing of it is stored. */
  "systematic.flow": {
    params: object({ id }),
    result: object(
      {
        found: int(),
        bySource: array(object({ provider: nonEmpty(), kept: int() })),
        notRead: array(object({ provider: nonEmpty(), returned: int(), total: int() })),
        silent: array(object({ provider: nonEmpty() }, { detail: str() })),
        different: int(),
        twice: int(),
        /** Of the different works, those that came from no search. */
        elsewhere: array(object({ from, count: int() })),
        abstract: counts,
        noText: int(),
        full: counts,
        /** Of the included works, those that were retracted or are reported as retracted. */
        retracted: int(),
        agent: object({ decisions: int(), changed: int() }),
      },
      /** When its search was last run. */
      { searched: nonEmpty() },
    ),
  },
  /** The flow as a figure in the language of the person, with its caption in it, and its numbers as rows. */
  "systematic.flow.picture": {
    params: object({ id, language: nonEmpty() }),
    result: object({
      title: nonEmpty(),
      caption: nonEmpty(),
      svg: nonEmpty(),
      width: int(),
      height: int(),
      head: array(nonEmpty()),
      rows: array(array(str())),
    }),
  },
  /** The works behind a number of the flow, the first ones. */
  "systematic.flow.works": {
    params: object({ id, part: oneOf(PARTS) }, { criterion: str() }),
    result: object({ works: array(work), total: int() }),
  },
  /** Asks the agent to read the works that wait in a stage. Its decisions and values are proposals. */
  "systematic.read": {
    params: object({ id, stage }),
    result: object({ taskId: nonEmpty() }),
  },
  /**
   * Writes the report of the review from its records, never over another: as LaTeX with its figure and its references, as a
   * Word document, or as a section of a manuscript, which gets the line that puts it in (`into`: its `.tex`). It says what is
   * not decided yet and which works have no full text. `apart`: works it names with no entry in the list of references, because
   * no library of the project has them.
   */
  "systematic.report": {
    params: object(
      { id, as: oneOf(["latex", "word", "manuscript"]), language: nonEmpty() },
      { into: nonEmpty() },
    ),
    result: object({ files: array(nonEmpty()), apart: int() }),
  },
  /** Writes the decisions and the values as CSV files of the project, and says where. */
  "systematic.export": {
    params: object({ id }),
    result: object({ files: array(nonEmpty()) }),
  },
} as const;

export const SYSTEMATIC_EVENTS = {
  /** Something of a review changed: a decision, a value, its protocol, its works. */
  "systematic.changed": object({ id: nonEmpty() }),
} as const;
