/** The vocabulary migration protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, bool, int, lit, object, oneOf, str } from "./schema.js";

const kind = oneOf(["concept", "proposal", "assertion", "taxonomy"] as const);
/** `label` is what the record is called: the preferred label, the keyword form, or "taxonomy". */
const issue = object({ kind, id: str(), label: str(), reason: str() }, { library: str() });
const report = object({
  /** What moves (plan) or moved (run), per library; a library with nothing to take is absent. */
  libraries: array(
    object({
      library: str(),
      concepts: int(),
      proposals: int(),
      assertions: int(),
      taxonomy: bool(),
    }),
  ),
  /** Records whose forms or refs span libraries and were divided, with the id each part has. */
  splits: array(
    object({
      kind,
      id: str(),
      label: str(),
      parts: array(
        object({ library: str(), id: str() }, { forms: array(str()), refs: array(str()) }),
      ),
    }),
  ),
  /** Records a library already holds something different for. They are not merged and stay in the project. */
  conflicts: array(issue),
  /** Records or forms that stay in the project, and why. */
  skipped: array(issue),
  /** Records an earlier run already moved. */
  alreadyMigrated: int(),
  /** What became of a theme's references to project concept ids: pointed at the library's id, replaced by keyword forms, or dropped. */
  themeReferences: array(
    object({
      kind: lit("theme-reference"),
      theme: str(),
      side: oneOf(["includes", "excludes"] as const),
      id: str(),
      action: oneOf(["rewritten", "replaced", "dropped"] as const),
      to: array(str()),
    }),
  ),
});

export const VOCABULARY_MIGRATION_METHODS = {
  /** What moving the project's own vocabulary into its libraries would do (ADR-0038 decision 6). Reads only. */
  "vocabulary.migration.plan": { params: object({}), result: report },
  /** Do it, on request. Nothing is written to a read-only library; running again changes nothing; the project's files stay. */
  "vocabulary.migration.run": { params: object({}), result: report },
  /**
   * After a run, move the project's own vocabulary files into `vocabulary-migrated-<time>/` (nothing is deleted).
   * Refused with `migration_incomplete` while records can still move. Leftovers that cannot move (forms of no
   * library, records that need a read-only library, conflicts) are listed in the refusal and allowed with
   * `acknowledgeLeftovers: true`; the archive then holds `leftovers.txt`.
   */
  "vocabulary.migration.cleanup": {
    params: object({}, { acknowledgeLeftovers: bool() }),
    result: object({ archived: array(str()), leftovers: int() }),
  },
} as const;
