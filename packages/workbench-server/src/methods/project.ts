import { array, bool, int, nonEmpty, nullable, object, oneOf, str } from "../schema.js";

import { preparationSnapshot } from "./project-preparation.js";

const project = object({ path: nonEmpty(), name: str() });
export const projectSession = object(
  {
    active: nullable(project),
    recent: array(project),
    last: nullable(project),
    /** Restoration/history failures are visible even when no project could be opened. */
    error: nullable(str()),
  },
  { prepared: preparationSnapshot },
);

/**
 * What migrating an old-layout project would do (ADR-0067 d.8), as the person is told before they confirm: what
 * moves, what is rewritten, what is not touched, and what stops it.
 */
export const projectMigration = object({
  path: nonEmpty(),
  name: str(),
  /** An earlier attempt was interrupted: confirming finishes it. */
  resuming: bool(),
  moves: array(object({ label: str(), from: str(), to: str(), files: int() })),
  rewrites: array(object({ label: str(), files: int(), changes: int() })),
  untouched: array(str()),
  warnings: array(object({ path: str(), message: str() })),
  blockers: array(
    object({
      code: oneOf(["destination_exists", "linked", "no_descriptor", "unreadable"] as const),
      path: str(),
      message: str(),
    }),
  ),
});

/** Desktop host methods. HTTP remains bound to its explicitly started project. */
export const PROJECT_METHODS = {
  "project.session": { params: object({}), result: projectSession },
  "project.open": { params: object({ path: nonEmpty() }), result: projectSession },
  "project.create": {
    params: object({ parent: nonEmpty(), name: nonEmpty() }),
    result: projectSession,
  },
  /** An old-layout project says what migrating it would do. Nothing is changed. */
  "project.migration": { params: object({ path: nonEmpty() }), result: projectMigration },
  /** Migrate an old-layout project, then open it. Answers like `project.open`; a failure leaves it as it was. */
  "project.migrate": { params: object({ path: nonEmpty() }), result: projectSession },
  "project.clearRecent": { params: object({}), result: projectSession },
  "project.cancel": { params: object({}), result: projectSession },
} as const;
