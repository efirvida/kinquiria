/** The vocabulary migration protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, int, object, str } from "./schema.js";

const skip = object({ id: str(), reason: str() });
const conflict = object({
  concept: str(),
  forms: array(str()),
  projectConceptIds: array(str()),
});

export const VOCABULARY_MIGRATION_METHODS = {
  /** What moving the path libraries' concepts and taxonomy into the project vocabulary would do. Reads only. */
  "vocabulary.migration.plan": {
    params: object({}),
    result: object({
      concepts: array(object({ id: str(), preferredLabel: str(), forms: array(str()) })),
      conceptsSkipped: array(skip),
      conflicts: array(conflict),
      taxonomyVersions: array(object({ id: str(), version: int(), themes: int() })),
      taxonomySkipped: array(skip),
    }),
  },
  /** Do it, on request: the libraries are only read, and running again changes nothing. */
  "vocabulary.migration.run": {
    params: object({}),
    result: object({
      conceptsMigrated: int(),
      conceptsSkipped: array(skip),
      conflicts: array(conflict),
      taxonomyImported: int(),
      taxonomySkipped: array(skip),
    }),
  },
} as const;
