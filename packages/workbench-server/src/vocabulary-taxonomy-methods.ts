/** The project taxonomy protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { inProject } from "./keyword-selection-methods.js";
import { array, bool, int, nonEmpty, object, oneOf, str } from "./schema.js";

const themeId = nonEmpty();
/** The library whose taxonomy is meant. Absent: the project's destination library (the first writable one on its path). */
const libraryId = nonEmpty();
const counts = object({ confirmed: int(), proposed: int() });
/** One entry of a theme's includes or excludes: a keyword normal form or a concept, with the sources that carry it. */
const form = object({
  /** As written in the theme. */
  entry: nonEmpty(),
  /** `concept` when the entry is a concept id or a normal form a concept binds. */
  kind: oneOf(["keyword", "concept"]),
  /** The concept's preferred label, or the keyword itself. */
  label: nonEmpty(),
  /** Sources of the project path with that keyword (any form of the concept). */
  sources: int(),
});
const theme = object(
  {
    id: themeId,
    label: str(),
    definition: str(),
    includes: array(str()),
    excludes: array(str()),
    includeForms: array(form),
    excludeForms: array(form),
    reserved: bool(),
    counts,
  },
  {
    parentId: themeId,
    /** Selected by the project and where the project cites it, directly or through the taxonomy. Always set by the server. */
    inProject,
  },
);
/** A theme as a person wrote it, in the log. */
const snapshot = object(
  { id: themeId, label: str(), definition: str(), includes: array(str()), excludes: array(str()) },
  { parentId: themeId },
);
/** One line of the log: what was done to a theme, by whom, when. The theme as it was and as it became are there when they exist. */
const historyEntry = object(
  {
    kind: oneOf([
      "taxonomy.theme.saved",
      "taxonomy.theme.moved",
      "taxonomy.theme.deleted",
      "taxonomy.assign.added",
      "taxonomy.assign.confirmed",
      "taxonomy.assign.moved",
    ]),
    themeId,
    /**
     * In words: "Created", "Renamed, Includes changed", "Moved up", "Deleted"; for a person's
     * decisions on sources "Added <title> by hand", "Added 2 sources by hand", "Confirmed <title>",
     * "Confirmed 3 proposals", "Moved <title> from <theme> to <theme>".
     */
    what: str(),
    by: str(),
    ts: str(),
  },
  {
    note: str(),
    before: snapshot,
    after: snapshot,
    /** Assignment lines: how many sources the entry stands for (consecutive lines of one person within 60 seconds are one entry); `ts` is the newest. */
    count: int(),
    /** Assignment lines about one source: its title. */
    title: str(),
    /** Assignment lines: the sources, newest first. */
    sourceRefs: array(str()),
    /** A move: the theme the sources left; `themeId` is the one they joined. */
    fromThemeId: themeId,
  },
);
const assignment = object(
  {
    sourceRef: nonEmpty(),
    title: str(),
    state: oneOf(["proposed", "confirmed"]),
    origin: oneOf(["rule", "person", "agent"]),
    by: str(),
    ts: str(),
  },
  {
    year: int(),
    firstAuthor: str(),
    /** The keyword or preferred term of the theme that the source has. */
    matches: str(),
  },
);
const summary = object({
  sources: int(),
  confirmedInTheme: int(),
  confirmedInMoreThanOneTheme: int(),
  confirmedAssignments: int(),
  confirmedToReserved: int(),
  proposedOnly: int(),
  notClassified: int(),
  notRun: int(),
});

export const VOCABULARY_TAXONOMY_METHODS = {
  /**
   * The taxonomy of one library (ADR-0038): the themes as they are now with their counts, the
   * denominators, and `history`, the log of how the themes were changed, newest first. `themeId`
   * narrows the history to one theme (`not_found` when the log has nothing about it).
   */
  "taxonomy.get": {
    params: object({}, { themeId, libraryId }),
    result: object(
      {
        themes: array(theme),
        summary,
        history: array(historyEntry),
      },
      { libraryId },
    ),
  },
  /**
   * A person creates or edits one theme; the change is appended to the log. `proposalId` names the
   * agent's theme proposal (`taxonomy.themes.list`) the theme is saved from: the proposal is marked
   * `accepted` (who, when) in the same call, and a save that fails leaves it pending. The theme saved
   * is what the person sends, which may differ from the proposal. Extra errors: `not_found` (no pending
   * proposal with that id; nothing is saved).
   */
  "taxonomy.theme.save": {
    params: object(
      {
        theme: object(
          { label: nonEmpty(), definition: nonEmpty() },
          {
            id: themeId,
            parentId: themeId,
            includes: array(nonEmpty()),
            excludes: array(nonEmpty()),
          },
        ),
      },
      { note: str(), libraryId, proposalId: nonEmpty() },
    ),
    result: object({ themeId, created: bool() }),
  },
  /**
   * A person moves a theme one place among its siblings; the move is appended to the log.
   * Errors: `not_found`, `reserved_theme` (none, other, unclear), `at_edge` (already first or last).
   */
  "taxonomy.theme.move": {
    params: object({ themeId, direction: oneOf(["up", "down"]) }, { libraryId }),
    result: object({}),
  },
  /** What deleting the theme would do, without doing it. Same errors as `taxonomy.theme.delete`. */
  "taxonomy.theme.delete.preview": {
    params: object({ themeId }, { libraryId }),
    result: object({
      themeId,
      /** Confirmed assignments that become "Not classified". */
      confirmed: int(),
      /** Proposed assignments that are withdrawn. */
      proposed: int(),
      /** Themes below it, which move to the top level. */
      children: int(),
    }),
  },
  /**
   * A person deletes a theme; the deletion is appended to the log with the theme as it was. Its
   * confirmed assignments become "Not classified", its proposals are withdrawn and the themes below it
   * move to the top level. Errors: `not_found`, `reserved_theme`.
   */
  "taxonomy.theme.delete": {
    params: object({ themeId }, { libraryId }),
    result: object({ themeId, confirmed: int(), proposed: int(), children: int() }),
  },
  /**
   * A person takes back their last `changes` changes to this taxonomy, whatever they were: a theme saved, moved or
   * deleted, a reference confirmed, moved or added. The log keeps them; they stop counting. `rejected` when there are not so many.
   */
  "taxonomy.undo": {
    params: object({ changes: int() }, { libraryId }),
    result: object({}),
  },
  /** Propose themes for the sources of the project path from their keywords and concepts. Deterministic, offline; confirms nothing. */
  "taxonomy.assign.run": {
    params: object({}, { libraryId }),
    result: object({ examined: int(), proposed: int() }),
  },
  /** A person confirms a source under a theme. */
  "taxonomy.assign.confirm": {
    params: object({ sourceRef: nonEmpty(), themeId }, { libraryId }),
    result: object({}),
  },
  /**
   * A person adds a source of the library to a theme by hand: a confirmed assignment of origin
   * `person`, logged with who and when. `added` is false when the theme already has it confirmed (nothing is written).
   * Errors: `not_found` (theme, or a source that is not in the library), `read_only_library`.
   */
  "taxonomy.assign.add": {
    params: object({ ref: nonEmpty(), themeId }, { libraryId }),
    result: object({ added: bool() }),
  },
  /**
   * A person moves a source into this theme: it is `confirmed` there (origin `person`) and the
   * proposals for other themes are withdrawn. `fromThemeId` names the theme it comes from: the source
   * leaves it, and the log line records who, when and from where.
   */
  "taxonomy.assign.override": {
    params: object({ sourceRef: nonEmpty(), themeId }, { fromThemeId: themeId, libraryId }),
    result: object({}),
  },
  /**
   * The themes one reference is in, and the ones of its library it can be added to (`taxonomy.assign.add`). The places that
   * always exist (none, other, unclear) are not themes. The library is the one of the reference.
   */
  "taxonomy.reference": {
    params: object({ ref: nonEmpty() }),
    result: object({
      themes: array(object({ id: themeId, label: str(), state: oneOf(["confirmed", "proposed"]) })),
      others: array(object({ id: themeId, label: str() })),
    }),
  },
  /** The sources under one theme, with the state each counts as, and the theme's own history. */
  "taxonomy.theme.assignments": {
    params: object({ themeId }, { libraryId }),
    result: object({
      /** The theme asked about, so a reader can tell an answer from the one before it. */
      themeId,
      assignments: array(assignment),
      counts,
      history: array(historyEntry),
    }),
  },
} as const;
