import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { InvalidParams, refusal } from "./errors.js";
import { DEFAULT_LANGUAGE, isLtexLanguage } from "./ltex-languages.js";
import {
  BUILT_IN_SCHEMES,
  CLASSIC_SCHEMES,
  INTERFACE_LANGUAGES,
  INTERFACE_LETTERS,
  INTERFACE_SCALES,
  METHODS,
  type Methods,
  NOTIFICATION_KINDS,
  PERSONAL_KEYS,
  REMEMBERED_PLACES,
  SETTING_KEYS,
  THINKING_LEVELS,
  type WorkKind,
} from "./methods.js";
import { isName } from "./person.js";
import { validate } from "./schema.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Scope = "user" | "project";
type Value = Methods["settings.set"]["params"]["value"];
type Route = Omit<Methods["routing.set"]["params"], "scope" | "kind" | "reset">;
type Data = { values: Record<string, Value>; routing: Record<string, Route> };
const defaults: Record<string, Value> = {
  "appearance.theme": "system",
  "appearance.contrast": "system",
  "appearance.interfaceScale": 100,
  "appearance.interfaceLetters": "sans",
  "appearance.editorFontSize": 14,
  "appearance.editorScheme": "default",
  // The classic schemes the person has installed (ADR-0065 decision 4), comma-separated ids.
  "appearance.installedSchemes": "",
  "appearance.ownSchemes": "",
  "appearance.language": "system",
  "appearance.sideNames": false,
  "appearance.pdfPages": "theme",
  "appearance.editorFont": "plex",
  "appearance.editorLigatures": false,
  "appearance.editorLineHeight": "normal",
  "appearance.editorTabSize": 2,
  "appearance.editorWrap": true,
  "appearance.editorMinimap": false,
  "appearance.editorBlanks": false,
  "appearance.editorCaret": "line",
  "appearance.editorBlinking": true,
  "appearance.editorPastEnd": true,
  "appearance.editorKeys": "vscode",
  "appearance.keys": "{}",
  "files.openWithoutAsking": "",
  "startup.guideSeen": false,
  thinkingCeiling: "high",
  "packages.mirror": "",
  "manuscript.engine": "pdflatex",
  "manuscript.latex": "own",
  "manuscript.autoBuild": true,
  "manuscript.quietSeconds": 3,
  "manuscript.language": DEFAULT_LANGUAGE,
  "manuscript.translate": true,
  "manuscript.pieces": true,
  "computers.stay": false,
  "library.complete": true,
  "library.retractions": true,
  "updates.look": true,
  "sources.contactEmail": "",
  "person.name": "",
  "notifications.longTask": true,
  "notifications.longTaskMinutes": 10,
  "notifications.quietHours": {
    enabled: false,
    start: "22:00",
    end: "07:00",
    days: [1, 2, 3, 4, 5],
  },
};
/** ADR-0053 decisions 1, 3, 4: seconds. Job deadline floor and grace range are the implementer's reading, open to the owner. */
const NOTEBOOK_LIMITS: Record<
  string,
  { label: string; fallback: number; min: number; max: number }
> = {
  "notebook.idleSeconds": {
    label: "Stop an idle kernel after",
    fallback: 1800,
    min: 60,
    max: 21600,
  },
  "notebook.cellSeconds": { label: "Time limit for a cell", fallback: 600, min: 10, max: 86400 },
};
for (const [key, limit] of Object.entries(NOTEBOOK_LIMITS)) defaults[key] = limit.fallback;
const duration = (seconds: number): string =>
  seconds % 3600 === 0
    ? `${seconds / 3600} h`
    : seconds % 60 === 0
      ? `${seconds / 60} min`
      : `${seconds} s`;
for (const kind of NOTIFICATION_KINDS) {
  defaults[`notifications.${kind}.inApp`] = true;
  defaults[`notifications.${kind}.toast`] = true;
  defaults[`notifications.${kind}.native`] = kind === "needs_you" || kind === "failed";
  defaults[`notifications.${kind}.sound`] = false;
}

const isPersonal = (name: string): boolean => (PERSONAL_KEYS as readonly string[]).includes(name);

/** A comma-separated list of some of `known`, each once. */
/** What the interface keeps here for itself, of a size for a file of settings. */
const isJsonList = (value: unknown): boolean => {
  if (typeof value !== "string" || value.length > 20_000) return false;
  try {
    return value === "" || Array.isArray(JSON.parse(value));
  } catch {
    return false;
  }
};
const isListOf = (value: unknown, known: readonly string[]): boolean => {
  if (typeof value !== "string") return false;
  const ids = value === "" ? [] : value.split(",");
  return ids.every((id) => known.includes(id)) && new Set(ids).size === ids.length;
};

/** Keys for commands: each a chord such as `Ctrl+Alt+B`, and none given to two of them. */
const isKeys = (value: unknown): boolean => {
  if (typeof value !== "string" || value.length > 20_000) return false;
  try {
    const read: unknown = JSON.parse(value);
    if (typeof read !== "object" || read === null || Array.isArray(read)) return false;
    const chord = /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[^\s+]{1,9})$/;
    const news = Object.values(read);
    return (
      Object.keys(read).every((one) => chord.test(one)) &&
      news.every((one) => typeof one === "string" && chord.test(one)) &&
      new Set(news).size === news.length
    );
  } catch {
    return false;
  }
};
/** The settings that are one of a few words. */
const ONE_OF: Readonly<Record<string, readonly string[]>> = {
  "appearance.theme": ["system", "light", "dark"],
  "appearance.contrast": ["system", "high", "normal"],
  "appearance.interfaceLetters": INTERFACE_LETTERS,
  "appearance.language": INTERFACE_LANGUAGES,
  "appearance.pdfPages": ["theme", "original"],
  "appearance.editorFont": ["plex", "jetbrains", "fira", "system"],
  "appearance.editorLineHeight": ["compact", "normal", "wide"],
  "appearance.editorCaret": ["line", "block", "underline"],
  "appearance.editorKeys": ["vscode", "vim", "emacs"],
};

export function validateSetting(key: string, value: unknown): void {
  if (!SETTING_KEYS.includes(key)) throw new InvalidParams("Unknown non-secret setting.");
  const limit = NOTEBOOK_LIMITS[key];
  if (limit) {
    // Never clamped: a value outside its range is refused and the message names the range (ADR-0053 decision 6).
    if (
      !Number.isSafeInteger(value) ||
      (value as number) < limit.min ||
      (value as number) > limit.max
    )
      throw new InvalidParams(
        `${limit.label} must be a whole number of seconds between ${duration(limit.min)} and ${duration(limit.max)}.`,
      );
    return;
  }
  let valid = false;
  const words = ONE_OF[key];
  if (words !== undefined) valid = words.includes(value as string);
  else if (key === "appearance.interfaceScale") valid = INTERFACE_SCALES.includes(value as never);
  else if (key === "appearance.editorFontSize")
    valid = Number.isSafeInteger(value) && (value as number) >= 10 && (value as number) <= 32;
  else if (key === "appearance.editorTabSize")
    valid = Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= 8;
  else if (key === "appearance.editorScheme")
    valid =
      value === "default" ||
      [...BUILT_IN_SCHEMES, ...CLASSIC_SCHEMES].includes(value as never) ||
      (typeof value === "string" && /^own-[a-z0-9-]{1,40}$/.test(value));
  else if (key === "appearance.installedSchemes") valid = isListOf(value, CLASSIC_SCHEMES);
  else if (key === "appearance.keys") valid = isKeys(value);
  else if (key === "appearance.ownSchemes") valid = isJsonList(value);
  else if (key === "files.openWithoutAsking") valid = isListOf(value, REMEMBERED_PLACES);
  else if (key === "thinkingCeiling") valid = THINKING_LEVELS.includes(value as never);
  else if (key === "notifications.quietHours") {
    const v = value as { enabled?: unknown; start?: unknown; end?: unknown; days?: unknown } | null;
    const time = (s: unknown) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
    valid =
      !!v &&
      typeof v.enabled === "boolean" &&
      time(v.start) &&
      time(v.end) &&
      Array.isArray(v.days) &&
      v.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) &&
      new Set(v.days).size === v.days.length &&
      Object.keys(v).length === 4;
  } else if (key === "notifications.longTaskMinutes")
    valid = Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= 1440;
  else if (key === "packages.mirror") valid = value === "" || safeEndpoint(value);
  else if (key === "sources.contactEmail")
    valid = typeof value === "string" && (value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
  else if (key === "person.name") valid = isName(value);
  else if (key === "manuscript.engine")
    valid = value === "pdflatex" || value === "xelatex" || value === "lualatex";
  else if (key === "manuscript.latex") valid = value === "own" || value === "application";
  else if (key === "manuscript.quietSeconds")
    valid = Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= 60;
  else if (key === "manuscript.language") valid = isLtexLanguage(value);
  else valid = typeof value === "boolean";
  if (!valid) throw new InvalidParams("Invalid setting value.");
  if (key === "notifications.needs_you.inApp" && value !== true)
    throw new InvalidParams(
      "Needs you cannot be switched off in the app; it can be silenced only outside the app.",
    );
}

/** URLs may contain no embedded credentials, query secrets or fragments. */
export function safeEndpoint(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return (
      ["http:", "https:"].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash
    );
  } catch {
    return false;
  }
}

/**
 * Settings of earlier versions that nothing reads (ADR-0013, amendment of 2026-12-24). A file may still have them: they are
 * left out when it is read and go at the next change. The mirror is the computer's, so a project's is one of them.
 */
const RETIRED: ReadonlySet<string> = new Set([
  "packages.condaForge",
  "packages.juliaForge",
  "packages.pypi",
  "packages.cranBioconductor",
  "tools.texEngine",
  "notebook.jobDeadlineSeconds",
  "notebook.jobGraceSeconds",
  "notifications.onlyMine",
  ...["inApp", "toast", "native", "sound"].map((c) => `notifications.background_started.${c}`),
]);
const retired = (scope: Scope, key: string): boolean =>
  RETIRED.has(key) || (scope === "project" && key === "packages.mirror");

/** The kinds of work stored before ADR-0078, and the one each choice moves to; the other kinds of code are dropped. */
const MOVED: Readonly<Record<string, WorkKind>> = {
  literature_search: "searching",
  extraction: "reading",
  code_writing: "analysis",
  verification: "reviewing",
  method_review: "reviewing",
  review_comparison: "judging",
};
const DROPPED = ["code_exploration", "code_verification", "code_review", "independent_code_review"];
type StoredRoute = Route & { secondModel?: Route["model"] };

/** Routes as they are named now. A choice made under a new name stands over one made under an old name. */
function currentRoutes(
  stored: Record<string, StoredRoute>,
  below: Record<string, Route> = {},
): Record<string, Route> {
  const now: Record<string, Route> = {};
  for (const [kind, route] of Object.entries(stored))
    if (!Object.hasOwn(MOVED, kind) && !DROPPED.includes(kind)) now[kind] = route;
  for (const [old, kind] of Object.entries(MOVED)) {
    const route = stored[old];
    if (route === undefined || Object.hasOwn(stored, kind)) continue;
    if (
      typeof route !== "object" ||
      route === null ||
      Object.keys(route).some((key) => !["model", "thinking", "secondModel"].includes(key))
    )
      throw refusal("rejected", "Invalid routing settings.");
    const { model, secondModel, thinking } = route;
    const before = now[kind];
    if (kind !== "reviewing" && kind !== "judging") {
      now[kind] = {
        ...(model === undefined ? {} : { model }),
        ...(thinking === undefined ? {} : { thinking }),
      };
      continue;
    }
    const key = (m: { provider: string; id: string }) => `${m.provider}/${m.id}`;
    const models = [...(before?.models ?? [])];
    for (const one of [model, secondModel])
      if (one && !models.some((m) => key(m) === key(one))) models.push(one);
    const level = before?.thinking ?? thinking;
    now[kind] = {
      ...(models.length === 0 ? {} : { models }),
      ...(level === undefined ? {} : { thinking: level }),
    };
  }
  return severalModels(now, below);
}

/**
 * Before ADR-0110 a kind of work had one model, and light and hard tasks one each: they are now among the allowed ones.
 * `below`: the person's own routes, which a project that had only one of them goes on using for the rest.
 */
function severalModels(
  routes: Record<string, Route>,
  below: Record<string, Route>,
): Record<string, Route> {
  const { light, hard, ...rest } = routes;
  const now: Record<string, Route> = {};
  for (const [kind, { model, ...route }] of Object.entries(rest))
    now[kind] =
      kind === "conversation" || model === undefined
        ? { ...route, ...(model === undefined ? {} : { model }) }
        : { models: model === null ? [] : [model], ...route };
  const own = below.any?.models ?? [];
  const byDifficulty = [
    ...[light, rest.conversation ?? below.conversation, hard].flatMap(
      (route) => route?.model ?? [],
    ),
    ...(light?.model && hard?.model ? [] : own),
  ];
  if (now.any === undefined && (light?.model || hard?.model))
    now.any = {
      models: byDifficulty.filter(
        (one, at) =>
          byDifficulty.findIndex((m) => m.provider === one.provider && m.id === one.id) === at,
      ),
    };
  return now;
}

/** With no `projectDir` (no project is open) only the person's own level exists: the project's reads as empty and cannot be written. */
export function createSettingsStore(options: { dataDir: string; projectDir?: string }) {
  const { projectDir } = options;
  const paths = {
    user: join(options.dataDir, "settings.json"),
    ...(projectDir === undefined ? {} : { project: layoutPath(projectDir, "settings") }),
  };
  const pathFor = (scope: Scope): string => {
    const path = paths[scope];
    if (path === undefined) throw refusal("no_project", "Open or create a project first");
    return path;
  };
  const read = (scope: Scope): Data => {
    if (scope === "project" && projectDir === undefined) return { values: {}, routing: {} };
    const data = readConfiguration(pathFor(scope));
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw refusal("rejected", "Invalid settings file.");
    // Strict whitelist at every level: credentials (including env references) have no project field.
    if (Object.keys(data).some((key) => !["values", "routing"].includes(key)))
      throw refusal(
        "rejected",
        "Settings files may contain only non-secret settings and routing. Credentials belong only in the user credentials store.",
      );
    const v = data as Partial<Data>;
    for (const entry of [v.values, v.routing])
      if (entry !== undefined && (!entry || typeof entry !== "object" || Array.isArray(entry)))
        throw refusal("rejected", "Invalid settings file.");
    const values = Object.fromEntries(
      Object.entries(v.values ?? {}).filter(([key]) => !retired(scope, key)),
    );
    for (const [key, value] of Object.entries(values)) {
      validateSetting(key, value);
      if (scope === "project" && isPersonal(key))
        throw refusal("rejected", "This setting is personal: a project file cannot hold it.");
    }
    const routing = currentRoutes(v.routing ?? {}, scope === "project" ? read("user").routing : {});
    for (const [kind, route] of Object.entries(routing)) {
      if (
        validate(METHODS["routing.set"].params, { scope, kind, ...route }).length ||
        Object.keys(route).some((key) => !["model", "thinking", "models"].includes(key))
      )
        throw refusal("rejected", "Invalid routing settings.");
    }
    return { values, routing };
  };
  const effective = (scope: Scope) => {
    const user = read("user");
    const project = scope === "project" ? read("project") : ({ values: {}, routing: {} } as Data);
    return { user, project };
  };
  const get = ({
    scope = "project",
  }: {
    scope?: Scope;
  } = {}): Methods["settings.get"]["result"] => {
    const { user, project } = effective(scope);
    return {
      scope,
      values: Object.fromEntries(
        Object.entries(defaults).map(([key, fallback]) => [
          key,
          {
            value: project.values[key] ?? user.values[key] ?? (fallback as NonNullable<Value>),
            overridden: Object.hasOwn(project.values, key),
          },
        ]),
      ),
    } as Methods["settings.get"]["result"];
  };
  return {
    paths,
    effective,
    get,
    set(params: Methods["settings.set"]["params"]) {
      if ((params.reset === true) === (params.value !== undefined))
        throw new InvalidParams("Provide a value or reset, not both.");
      // ADR-0065 decision 1: appearance is a property of the person's eyes and screen, not of a project.
      if (params.scope === "project" && isPersonal(params.key))
        throw new InvalidParams("This setting is personal: it has no project level.");
      const data = read(params.scope);
      if (params.reset) delete data.values[params.key];
      else {
        validateSetting(params.key, params.value);
        data.values[params.key] = params.value;
      }
      // Validate the other level before any write; a credential-bearing project file is refused.
      effective("project");
      writeConfiguration(pathFor(params.scope), data);
      return get({ scope: params.scope });
    },
    setRoute(params: Methods["routing.set"]["params"]) {
      const data = read(params.scope);
      effective("project");
      if (params.reset) {
        if (
          params.model !== undefined ||
          params.thinking !== undefined ||
          params.models !== undefined
        )
          throw new InvalidParams("Reset cannot include routing values.");
        delete data.routing[params.kind];
      } else {
        if ((params.kind === "conversation" ? params.models : params.model) !== undefined)
          throw new InvalidParams("The conversation has one model; other work has a list of them.");
        const route: Route = {
          ...data.routing[params.kind],
          ...(params.model === undefined ? {} : { model: params.model }),
          ...(params.models === undefined ? {} : { models: params.models }),
          ...(params.thinking === undefined ? {} : { thinking: params.thinking }),
        };
        if (!Object.keys(route).length) throw new InvalidParams("Provide routing values or reset.");
        data.routing[params.kind] = route;
      }
      writeConfiguration(pathFor(params.scope), data);
    },
  };
}
export type SettingsStore = ReturnType<typeof createSettingsStore>;

/** Whether the person chose the application's Tectonic over the LaTeX of their computer. */
export const prefersManagedLatex = (settings: Pick<SettingsStore, "get">): boolean =>
  settings.get({ scope: "user" }).values["manuscript.latex"]?.value === "application";
