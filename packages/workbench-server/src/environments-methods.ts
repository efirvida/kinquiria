/** The environments that code runs in: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, TASK_STATES } from "./common-schemas.js";
import { array, bool, int, lit, nonEmpty, num, object, oneOf, str } from "./schema.js";

const environmentSummary = object(
  {
    name: nonEmpty(),
    ready: bool(),
    isDefault: bool(),
    requested: array(str()),
    // The kernels it brings, Python's first: a notebook runs in the one of its language.
    kernels: array(
      object(
        { name: nonEmpty(), language: nonEmpty(), label: nonEmpty() },
        { version: nonEmpty() },
      ),
    ),
    jupyterLab: bool(),
  },
  {
    python: nonEmpty(),
    pythonVersion: nonEmpty(),
    lockDigest: nonEmpty(),
    createdAt: nonEmpty(),
    // When its exact versions last changed (the time of pixi.lock).
    changedAt: nonEmpty(),
    sizeBytes: num(),
  },
);

const environmentsResult = object(
  {
    // `managed` is true for the pixi the application keeps; `release` is what a download would fetch (absent when the release
    // has no build for this computer).
    pixi: object(
      { found: bool() },
      {
        path: nonEmpty(),
        version: nonEmpty(),
        reason: nonEmpty(),
        managed: bool(),
        release: object(
          { version: nonEmpty(), host: nonEmpty(), bytes: int() },
          { programBytes: int() },
        ),
      },
    ),
    platform: nonEmpty(),
    environments: array(environmentSummary),
  },
  {
    default: nonEmpty(),
    creating: object({
      name: nonEmpty(),
      phase: oneOf(["fetching", "preparing", "installing", "finishing"]),
      lines: array(str()),
    }),
    // What the project brings and this computer does not have: with the same lock when `exact`.
    carried: object(
      {
        name: nonEmpty(),
        packages: array(nonEmpty()),
        exact: bool(),
        platforms: array(nonEmpty()),
        another: bool(),
      },
      { total: int() },
    ),
    // It brings one that is not made here: it cannot be read, or takes packages from other places.
    carriedProblem: oneOf(["unreadable", "elsewhere"]),
  },
);

export const ENVIRONMENTS_METHODS = {
  // Cancels the notebook's runs and stops its kernel (namespace lost); false when it has no kernel (ADR-0053).
  // The environments notebooks run in, made with pixi in the app's data folder (ADR-0048).
  "environments.status": { params: empty, result: environmentsResult },
  // Looks for pixi again, for a person who has just installed it.
  "environments.check": { params: empty, result: environmentsResult },
  // Fetches the pixi the application keeps (ADR-0061, amendment of 2026-12-23). `consent` must be the literal `true`: the person
  // confirmed. The work is the `managed_tool` task; a failed or cancelled run leaves nothing on disk.
  "environments.pixi.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "environments.pixi.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  // Deletes the application's own pixi; the environments stay. Refused while it downloads or while an environment is being made.
  "environments.pixi.remove": { params: empty, result: environmentsResult },
  // Creates an environment from the packages asked for, plus the kernel's; answers when it is done. `fetchPixi`: the person
  // agreed that the application downloads its own pixi first, when this computer has none.
  "environments.create": {
    params: object(
      { name: nonEmpty(), packages: array(nonEmpty()) },
      { makeDefault: bool(), language: oneOf(["python", "r"]), fetchPixi: lit(true) },
    ),
    result: environmentsResult,
  },
  // Makes on this computer the environment the project brings, and answers when it is done.
  "environments.restore": {
    params: object({}, { fetchPixi: lit(true) }),
    result: environmentsResult,
  },
  "environments.setDefault": { params: object({ name: nonEmpty() }), result: environmentsResult },
  // The packages on conda-forge that match a query (at most 20, the ones the environment has left out).
  "environments.search": {
    params: object({ query: nonEmpty() }, { name: nonEmpty() }),
    result: object(
      {
        packages: array(object({ name: nonEmpty(), version: nonEmpty() }, { summary: nonEmpty() })),
      },
      { lastDependency: nonEmpty() },
    ),
  },
  // Adds packages to an environment (pixi re-solves and writes a new pixi.lock); answers when it is done.
  "environments.add": {
    params: object({ name: nonEmpty(), packages: array(nonEmpty()) }),
    result: environmentsResult,
  },
  // The packages the agent suggests for an environment, and that wait for the person (ADR-0061). `exists`: false when accepting
  // would make the environment. `installing`: it was accepted and is on its way.
  "environments.suggestions": {
    params: empty,
    result: object({
      suggestions: array(
        object(
          {
            id: nonEmpty(),
            environment: nonEmpty(),
            exists: bool(),
            packages: array(nonEmpty()),
            reason: nonEmpty(),
            ts: nonEmpty(),
          },
          { language: oneOf(["python", "r"]), installing: lit(true) },
        ),
      ),
    }),
  },
  // What would change if one were accepted, as pixi works it out: nothing is installed. `sizeBytes`: what is downloaded.
  "environments.suggestion.preview": {
    params: object({ id: nonEmpty() }),
    result: object({
      exists: bool(),
      manifest: object({ before: str(), after: str() }),
      added: array(object({ name: nonEmpty(), version: str() }, { sizeBytes: num() })),
      changed: array(object({ name: nonEmpty(), from: str(), to: str() })),
      removed: array(nonEmpty()),
    }),
  },
  // The person's decision. An accepted one answers when it is installed; one that could not be installed waits again.
  "environments.suggestion.accept": { params: object({ id: nonEmpty() }), result: empty },
  "environments.suggestion.reject": { params: object({ id: nonEmpty() }), result: empty },
  // Asks an address, once, whether it has the packages of conda-forge. It saves nothing.
  "environments.mirror.test": {
    params: object({ address: nonEmpty() }),
    result: object({ works: bool(), reached: bool() }),
  },
  // Stops the installation that is going on; false when there is none. What was asked for then ends as a refusal.
  "environments.cancel": { params: empty, result: object({ cancelled: bool() }) },
  // What was asked for, as pixi.toml says it.
  "environments.manifest": {
    params: object({ name: nonEmpty() }),
    result: object({ text: str() }),
  },
  "environments.packages": {
    params: object({ name: nonEmpty() }),
    result: object({
      packages: array(
        object({ name: nonEmpty(), version: str() }, { channel: nonEmpty(), sizeBytes: num() }),
      ),
    }),
  },
} as const;

export const ENVIRONMENTS_EVENTS = {
  /** An environment began, advanced or finished being created or changed, or the default changed: read `environments.status`. */
  "environments.changed": object({}),
} as const;
