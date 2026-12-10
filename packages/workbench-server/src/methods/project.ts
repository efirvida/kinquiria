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
 * What this computer has for the first run, read without a project (the Welcome checklist): what was found, never
 * fetched. Looking runs the programs found with `--version` and reads folders and files; it opens no connection.
 */
export const startupReadiness = object({
  /** The providers that are connected, by name, and where each one's key is kept. */
  provider: object({
    connected: array(
      object({ name: nonEmpty(), keptIn: oneOf(["file", "environment", "none"] as const) }),
    ),
  }),
  pixi: object({ found: bool() }, { path: nonEmpty(), version: nonEmpty() }),
  /** The isolation commands and kernels run in (bubblewrap on Linux). */
  sandbox: object({ available: bool() }),
  /** The way a build would take: LaTeX on the PATH, else the Tectonic the app manages. */
  tex: object(
    { found: bool() },
    { tool: nonEmpty(), version: nonEmpty(), managed: bool(), distribution: nonEmpty() },
  ),
  /** The search model (embedding): installed means its files are on this computer. */
  model: object({ name: nonEmpty(), installed: bool() }),
});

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
  "startup.readiness": { params: object({}), result: startupReadiness },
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
