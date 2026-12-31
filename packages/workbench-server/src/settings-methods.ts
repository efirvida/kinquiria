/** Settings, and which model does which work: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, libraryId, TASK_STATES } from "./common-schemas.js";
import { model } from "./providers-methods.js";
import {
  array,
  bool,
  type Infer,
  int,
  lit,
  nonEmpty,
  nullable,
  num,
  object,
  oneOf,
  record,
  type Schema,
  str,
} from "./schema.js";

/** Settings are person-owned. Secrets and environment references have NO project scope.
 * `scope: project` reads effective values; reset removes an override (user reset restores
 * the built-in default). Every non-secret value carries its own `overridden` marker.
 * Changes affect new runs. Unsupported backing features return `not_available`, never success.
 */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** What the agent does, one setting each (ADR-0078). */
export const WORK_KINDS = [
  "conversation",
  "searching",
  "reading",
  "analysis",
  "writing",
  "reviewing",
  "judging",
] as const;

export type WorkKind = (typeof WORK_KINDS)[number];

/** What models are chosen for: each kind of work, and `any`, which serves the ones with none of their own (ADR-0110). */
export const ROUTE_KINDS = [...WORK_KINDS, "any"] as const;

export type RouteKind = (typeof ROUTE_KINDS)[number];

export const NOTIFICATION_KINDS = ["needs_you", "agent_done", "app_done", "failed"] as const;

/** ADR-0065 decision 4: the scheme ids. The four built in, then the seven classics a person may install. */
export const BUILT_IN_SCHEMES = ["light", "dark", "black", "hc-dark", "hc-light"] as const;

export const CLASSIC_SCHEMES = [
  "dark-plus",
  "monokai",
  "solarized-dark",
  "solarized-light",
  "dracula",
  "github-dark",
  "github-light",
] as const;

/** ADR-0065 decision 1: personal settings; they have a user value and no project level. */
export const APPEARANCE_KEYS = [
  "appearance.theme",
  /** Of the interface: high, normal, or what the computer asks for (ADR-0065). */
  "appearance.contrast",
  "appearance.interfaceScale",
  "appearance.interfaceLetters",
  "appearance.editorFontSize",
  "appearance.editorScheme",
  "appearance.installedSchemes",
  // The schemes the person brought from a file, as a JSON list of the colours the interface read in it.
  "appearance.ownSchemes",
  // The language of the interface (ADR-0076) and the names under the side bar's icons (ADR-0075).
  "appearance.language",
  "appearance.sideNames",
  /** Pages of a PDF in the dark theme: in the theme's colours, or in the document's own (ADR-0071 decision 9). */
  "appearance.pdfPages",
  // The editor of every text (Settings › Manuscript and LaTeX › Editor).
  "appearance.editorFont",
  "appearance.editorLigatures",
  "appearance.editorLineHeight",
  "appearance.editorTabSize",
  "appearance.editorWrap",
  "appearance.editorMinimap",
  "appearance.editorBlanks",
  "appearance.editorCaret",
  "appearance.editorBlinking",
  "appearance.editorPastEnd",
  "appearance.editorKeys",
  /** The keys the person gave to the commands: a JSON object of the original ones to the new ones. */
  "appearance.keys",
] as const;

/** The languages of the interface; `system` follows the computer. */
export const INTERFACE_LANGUAGES = ["system", "en", "es"] as const;

export const INTERFACE_SCALES = [85, 100, 115, 130, 150] as const;

/** The family of letters of the interface: the two that come with the application, or the computer's own. */
export const INTERFACE_LETTERS = ["sans", "serif", "system"] as const;

/** The places Files goes to without asking once the person said so (ADR-0060 §4b). The reader never asks. */
export const REMEMBERED_PLACES = ["analysis", "notes", "claims", "library"] as const;

/** Settings that belong to the person and never to a project. */
export const PERSONAL_KEYS = [
  ...APPEARANCE_KEYS,
  /** The places above the person asked to remember, comma-separated. */
  "files.openWithoutAsking",
  /** Where conda packages come from instead of the public server: a matter of this computer's network. */
  "packages.mirror",
  /** The assistant of the first start opened once, so it does not open by itself again (ADR-0090). */
  "startup.guideSeen",
  /** Which LaTeX builds when the computer has one: the person's own, or the application's Tectonic (ADR-0090). */
  "manuscript.latex",
] as const;

export const SETTING_KEYS = [
  ...PERSONAL_KEYS,
  "thinkingCeiling",
  // The engine that compiles the manuscripts of a project (M0 of Phase M); saved in the project, read by `manuscript.build`.
  "manuscript.engine",
  // The manuscript builds by itself after a pause in writing, and how long the pause is, in seconds (ADR-0071 decisions 1, 2).
  "manuscript.autoBuild",
  "manuscript.quietSeconds",
  // The language of the project's manuscripts for grammar and spelling (a LanguageTool code); saved in the project (M8b).
  "manuscript.language",
  // Whether the agent may put the person's text in another language (ADR-0022 decision 6).
  "manuscript.translate",
  // Whether the editor offers pieces of LaTeX ready to fill in (ADR-0111).
  "manuscript.pieces",
  // What a new reference lacks is asked of the databases by itself (ADR-0010 decision 2).
  "library.complete",
  // The references are asked about a retraction again every month (ADR-0020).
  "library.retractions",
  // An installed application asks once a day whether there is a newer version (ADR-0013).
  "updates.look",
  "sources.contactEmail",
  // How the person signs what others read (ADR-0086 decision 12).
  "person.name",
  "notifications.quietHours",
  "notifications.longTask",
  "notifications.longTaskMinutes",
  // The notebook kernel's limits, in seconds (ADR-0053); ranges are enforced in settings.ts.
  "notebook.idleSeconds",
  "notebook.cellSeconds",
  // No job of the project is sent to another computer (ADR-0087 decision 4).
  "computers.stay",
  ...NOTIFICATION_KINDS.flatMap((kind) =>
    ["inApp", "toast", "native", "sound"].map((channel) => `notifications.${kind}.${channel}`),
  ),
] as const;

const scope = oneOf(["user", "project"]);

const scoped = object({}, { scope });

const thinking = oneOf(THINKING_LEVELS);

const marked = <T>(value: Schema<T>) => object({ value, overridden: bool() });

const quietHours = object({ enabled: bool(), start: str(), end: str(), days: array(int()) });

const settingValue: Schema<string | number | boolean | Infer<typeof quietHours>> = {
  check(value, path, problems) {
    if (["string", "boolean"].includes(typeof value)) return;
    if (typeof value === "number") return int().check(value, path, problems);
    quietHours.check(value, path, problems);
  },
};

const diskStatus = object({
  environments: num(),
  tools: num(),
  /** What an environment also uses is counted there: this is what deleting them frees. */
  downloads: array(object({ what: oneOf(["packages", "latex"] as const), bytes: num() })),
  /** The person's own pixi is used, and what it keeps is not counted here. */
  ownPixi: bool(),
});

const settingsResult = object({ scope, values: record(marked(settingValue)) });

const routingResult = object({
  scope,
  ceiling: marked(thinking),
  /** What answers a conversation in which no model was chosen: its own here, or one of those of any work. */
  answers: nullable(model),
  rows: array(
    object(
      {
        kind: oneOf(ROUTE_KINDS),
        label: str(),
        /** The one of the conversation; null for the work that is handed over, which has `models`. */
        model: marked(nullable(model)),
        /** Null: what each task needs, for the work that is handed over; the agent's, for the rest. */
        thinking: marked(nullable(thinking)),
        /** The models that may do this work, in the person's order; empty when none is chosen, and for the conversation. */
        models: marked(array(model)),
      },
      { warning: str() },
    ),
  ),
});

const notAvailable = object({ status: lit("not_available"), reason: nonEmpty() });

/** The search index of the library the agent searches (the first of the project's path), derived and rebuildable. */
const searchIndex = object(
  { status: oneOf(["available", "not_available"]) },
  {
    reason: nonEmpty(),
    libraryId: nonEmpty(),
    state: oneOf(["not_built", "built"]),
    builtAt: str(),
    sizeBytes: int(),
    sources: int(),
    fullText: int(),
    abstractOnly: int(),
    notIndexed: int(),
    outOfDate: int(),
    chunks: int(),
    backend: oneOf(["lexical", "hybrid"]),
    languages: array(object({ language: nonEmpty(), sources: int() })),
    embedding: object({
      model: nonEmpty(),
      state: oneOf(["none", "stale", "partial", "ready"]),
      embedded: int(),
      chunks: int(),
      modelInstalled: bool(),
      runtimeAvailable: bool(),
    }),
  },
);

/** `model_missing`: the model is not on this machine; nothing was downloaded. */
const embedStart = object(
  { status: oneOf(["started", "running", "model_missing", "runtime_missing", "nothing_to_embed"]) },
  { taskId: nonEmpty(), reason: nonEmpty() },
);

export const SETTINGS_METHODS = {
  "settings.get": { params: scoped, result: settingsResult },
  "settings.set": {
    params: object({ scope, key: oneOf(SETTING_KEYS) }, { value: settingValue, reset: bool() }),
    result: settingsResult,
  },
  /** What the models used this month in all projects, by kind of work (`usage.ts`). Dates are days of the person's clock. */
  "usage.month": {
    params: empty,
    result: object({
      from: nonEmpty(),
      to: nonEmpty(),
      rows: array(
        // `cost`: dollars at list prices, absent when no price is known; `unpriced`: the tokens that have none.
        object({ work: oneOf(WORK_KINDS), tokens: int(), unpriced: int() }, { cost: num() }),
      ),
    }),
  },
  /** What the application takes on this computer, in bytes (`disk.ts`). */
  "disk.status": { params: empty, result: diskStatus },
  /** Deletes the downloads kept, and only those. `consent` must be the literal `true`: the person confirmed. */
  "disk.clean": { params: object({ consent: lit(true) }), result: diskStatus },
  "routing.get": { params: scoped, result: routingResult },
  "routing.set": {
    params: object(
      { scope, kind: oneOf(ROUTE_KINDS) },
      { model: nullable(model), models: array(model), thinking: nullable(thinking), reset: bool() },
    ),
    result: routingResult,
  },
  "settings.tools": { params: empty, result: notAvailable },
  "settings.index": { params: empty, result: searchIndex },
  "settings.index.rebuild": { params: empty, result: searchIndex },
  "settings.index.embed": { params: object({}, { libraryId }), result: embedStart },
  "settings.index.embed.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  /** Downloads a model of `startup.readiness` from the network, the best one without `model`; `consent` must be the literal `true`. */
  "settings.index.model.download": {
    params: object({ consent: lit(true) }, { model: nonEmpty() }),
    result: object({ taskId: nonEmpty() }),
  },
  /** Deletes the model from the application's folder; the vectors made with it stay. Refused while it downloads or is used. */
  "settings.index.model.remove": { params: empty, result: empty },
} as const;
