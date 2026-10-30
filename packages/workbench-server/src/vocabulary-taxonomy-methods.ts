/** The project taxonomy protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, bool, int, nonEmpty, object, oneOf, str } from "./schema.js";

const themeId = nonEmpty();
const counts = object({ confirmed: int(), proposed: int(), unstable: int() });
const theme = object(
  {
    id: themeId,
    label: str(),
    definition: str(),
    includes: array(str()),
    excludes: array(str()),
    reserved: bool(),
    /** Added by the version shown, against the one before it. */
    isNew: bool(),
    counts,
  },
  { parentId: themeId },
);
const version = object(
  {
    version: int(),
    status: oneOf(["pending", "approved"]),
    current: bool(),
    themeCount: int(),
    proposedBy: str(),
  },
  { approvedBy: str(), approvedTs: str(), note: str() },
);
const diff = object({
  from: int(),
  to: int(),
  added: array(themeId),
  removed: array(themeId),
  renamed: array(object({ id: themeId, from: str(), to: str() })),
  moved: array(object({ id: themeId }, { from: themeId, to: themeId })),
  changed: array(themeId),
});
const historyEntry = object(
  { version: int(), ts: str(), what: str(), approvedBy: str() },
  { note: str() },
);
const assignment = object(
  {
    sourceRef: nonEmpty(),
    title: str(),
    state: oneOf(["proposed", "confirmed", "overridden", "unstable"]),
    origin: oneOf(["rule", "person", "agent"]),
    version: int(),
    by: str(),
    ts: str(),
  },
  { year: int(), firstAuthor: str() },
);
const summary = object({
  sources: int(),
  reassessment: object({
    total: int(),
    byVersion: array(object({ version: int(), count: int() })),
  }),
  confirmedInTheme: int(),
  confirmedInMoreThanOneTheme: int(),
  confirmedAssignments: int(),
  confirmedToReserved: int(),
  proposedOnly: int(),
  unstableOnly: int(),
  notClassified: int(),
  notRun: int(),
});

export const VOCABULARY_TAXONOMY_METHODS = {
  /** The taxonomy of the project at one version (the current one unless told): themes with counts, versions, the diff, denominators. */
  "taxonomy.get": {
    params: object({}, { versionId: int() }),
    result: object(
      {
        versions: array(version),
        themes: array(theme),
        summary,
      },
      { selected: int(), current: int(), approvedBy: str(), approvedTs: str(), diff },
    ),
  },
  /** A person creates or edits one theme; the tree becomes a new approved version and the old one stays. */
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
      { note: str() },
    ),
    result: object({ version: int(), themeId, created: bool() }),
  },
  /** Propose themes for the sources of the project path from their keywords and concepts. Deterministic, offline; confirms nothing. */
  "taxonomy.assign.run": {
    params: object({}),
    result: object({ examined: int(), proposed: int() }, { version: int() }),
  },
  /** A person confirms a source under a theme, pinning it to the current version. */
  "taxonomy.assign.confirm": {
    params: object({ sourceRef: nonEmpty(), themeId }),
    result: object({ version: int() }),
  },
  /** A person puts a source under this theme and sets aside the proposals for other themes. */
  "taxonomy.assign.override": {
    /** `fromThemeId` makes it a move: the confirmation or proposal in that theme is retracted. */
    params: object({ sourceRef: nonEmpty(), themeId }, { fromThemeId: themeId }),
    result: object({ version: int() }),
  },
  /** The sources under one theme, with the state each counts as, and the theme's own history. */
  "taxonomy.theme.assignments": {
    params: object({ themeId }, { versionId: int() }),
    result: object({
      /** The theme asked about, so a reader can tell an answer from the one before it. */
      themeId,
      assignments: array(assignment),
      counts,
      reassessment: int(),
      history: array(historyEntry),
    }),
  },
} as const;
