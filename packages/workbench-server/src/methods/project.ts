import { array, bool, int, lit, nonEmpty, nullable, object, oneOf, str } from "../schema.js";

import { preparationSnapshot } from "./project-preparation.js";

const project = object({ path: nonEmpty(), name: str() });
/** A project of the list of recent ones: when it was last open and what it held then. An entry of before has neither. */
const recentProject = object(
  { path: nonEmpty(), name: str() },
  {
    openedAt: nonEmpty(),
    holds: object({ references: int(), manuscripts: int(), notebooks: int() }),
  },
);
export const projectSession = object(
  {
    active: nullable(project),
    recent: array(recentProject),
    last: nullable(project),
    /** Restoration/history failures are visible even when no project could be opened. */
    error: nullable(str()),
  },
  {
    prepared: preparationSnapshot,
    /** The person's home folder, so that a path under it is shown short. */
    home: nonEmpty(),
  },
);

/** What a download of something the application can keep would fetch; absent when there is no build for this computer. */
const release = object(
  { version: nonEmpty(), host: nonEmpty(), bytes: int() },
  { programBytes: int() },
);

/**
 * What this computer has to work with (Welcome's "Getting ready"), with or without a project open: what was found, never
 * fetched. Looking runs the programs found with `--version` and reads folders and files; it opens no connection. `managed`
 * is true for a copy the application keeps, and absent for one of the person's own.
 */
export const startupReadiness = object({
  /** The providers that are connected, by name, and how. */
  provider: object({
    connected: array(
      object({ name: nonEmpty(), how: oneOf(["account", "key", "address"] as const) }),
    ),
  }),
  /** The isolation the agent's commands run in (bubblewrap on Linux); `forbidden`: it is installed and the system stops it. */
  sandbox: object({ available: bool() }, { problem: oneOf(["missing", "forbidden"] as const) }),
  pixi: object({ found: bool() }, { version: nonEmpty(), managed: bool(), release }),
  /** This system, by the name it gives itself, and the commands that install on it what the application does not download (ADR-0090). */
  system: object(
    { name: nonEmpty() },
    { latex: nonEmpty(), biber: nonEmpty(), isolation: nonEmpty(), linux: lit(true) },
  ),
  /** The way a build would take: LaTeX on the PATH, else the Tectonic the app manages, or the one of the two the person chose. */
  tex: object(
    { found: bool() },
    {
      tool: nonEmpty(),
      version: nonEmpty(),
      managed: bool(),
      distribution: nonEmpty(),
      release,
      /** The Tectonic the application keeps is on this computer, in use or not. */
      kept: object({}, { version: nonEmpty() }),
      /** The LaTeX of the person's own, also when it is not the one in use, and the programs of the bibliography it lacks. */
      own: object(
        { at: nonEmpty(), lacks: array(oneOf(["bibtex", "biber"] as const)) },
        { name: nonEmpty() },
      ),
    },
  ),
  /** Grammar and spelling (LTeX+), which only the application's own copy gives. */
  grammar: object({ installed: bool() }, { version: nonEmpty(), release }),
  /** What writes a manuscript as a Word document (Pandoc), which only the application's own copy gives. */
  word: object({ installed: bool() }, { version: nonEmpty(), release }),
  /** What checks a derivation (Lean with Mathlib, ADR-0085), which only the application's own copy gives. */
  lean: object({ installed: bool() }, { version: nonEmpty(), release }),
  /** What keeps the memory of the agent (Engram, ADR-0024), which only the application's own copy does. */
  memory: object({ installed: bool() }, { version: nonEmpty(), release }),
  /**
   * The search model (embedding): installed means its files are on this computer. `choices`: what can be installed, the best
   * first; `found` of 100 answers among the first five passages, and `pace` in passages a second, as our test measured them.
   */
  model: object({
    name: nonEmpty(),
    installed: bool(),
    host: nonEmpty(),
    choices: array(
      object({ id: nonEmpty(), bytes: int(), licence: nonEmpty(), found: int(), pace: int() }),
    ),
  }),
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
  "project.open": { params: object({ path: nonEmpty() }), result: projectSession },
  "project.create": {
    params: object({ parent: nonEmpty(), name: nonEmpty() }),
    result: projectSession,
  },
  /** What a folder that is not a project yet has (ADR-0113). Nothing is changed. */
  "project.look": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        path: nonEmpty(),
        name: nonEmpty(),
        bibliographies: array(object({ path: nonEmpty(), references: int() })),
        pdfs: int(),
      },
      { manuscript: nonEmpty() },
    ),
  },
  /** Makes a project of that folder, where it is, and opens it. Only the folder of the application is added. */
  "project.begin": {
    params: object({ path: nonEmpty() }, { manuscript: nonEmpty() }),
    result: projectSession,
  },
  /** An old-layout project says what migrating it would do. Nothing is changed. */
  "project.migration": { params: object({ path: nonEmpty() }), result: projectMigration },
  /** Migrate an old-layout project, then open it. Answers like `project.open`; a failure leaves it as it was. */
  "project.migrate": { params: object({ path: nonEmpty() }), result: projectSession },
  /** Puts a copy of the example in a new folder inside `parent`, which is the person's from then on, and opens it (ADR-0102). */
  "project.openExample": { params: object({ parent: nonEmpty() }), result: projectSession },
  /** Makes a project of a copy to review (`.kqreview`), in a folder beside the file, and opens it (ADR-0086). */
  "project.openReview": { params: object({ file: nonEmpty() }), result: projectSession },
  "project.clearRecent": { params: object({}), result: projectSession },
  "project.cancel": { params: object({}), result: projectSession },
} as const;
