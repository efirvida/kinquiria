import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { Route } from "../../route";

export type Readiness = Methods["startup.readiness"]["result"];

/** One line of the Welcome checklist: what was found on this computer, in the words `welcome-ready.html` draws. */
export interface ReadyStep {
  readonly id: "provider" | "pixi" | "sandbox" | "tex" | "model";
  readonly done: boolean;
  /** Not needed for the first journey: it does not count in "required steps done". */
  readonly optional: boolean;
  readonly title: string;
  readonly meta: string;
  /** A short fact beside the text (the version, the platform). */
  readonly tag?: string;
  /** The fetch the line would offer; it is drawn, and unavailable with the reason, until the fetch can run with no project. */
  readonly action?: { readonly label: string; readonly because: string };
  /** The setting that changes this line. */
  readonly setting?: { readonly label: string; readonly route: Route };
}

const KEPT = {
  file: "key kept in an owner-only file",
  environment: "key read from an environment variable",
  none: "no key kept by the application",
} as const;

export function readinessSteps(found: Readiness): ReadyStep[] {
  const { provider, pixi, sandbox, tex, model } = found;
  return [
    {
      id: "provider",
      done: provider.connected.length > 0,
      optional: false,
      title: "Connect a model provider",
      meta:
        provider.connected.length === 0
          ? "No provider is connected."
          : provider.connected.map((p) => `${p.name} · ${KEPT[p.keptIn]}`).join("; "),
      setting: { label: "Settings > Providers", route: "settings-providers" },
    },
    {
      id: "pixi",
      done: pixi.found,
      optional: false,
      title: pixi.found
        ? "Notebook environments: pixi found"
        : "Notebook environments: pixi not found",
      meta: pixi.found
        ? "Each notebook asks you to create its environment the first time you use it, from conda-forge. Nothing is downloaded now."
        : "Notebooks get their Python from pixi. Install it, then open a notebook. Nothing is downloaded now.",
      ...(pixi.version === undefined ? {} : { tag: pixi.version }),
      ...(pixi.found
        ? {}
        : {
            action: {
              label: "Install…",
              because: "fetching pixi after you confirm",
            },
          }),
      setting: { label: "Settings > Tools and packages", route: "settings-tools" },
    },
    {
      id: "sandbox",
      done: sandbox.available,
      optional: false,
      title: sandbox.available ? "Sandbox: bubblewrap found" : "Sandbox: bubblewrap not found",
      meta: sandbox.available
        ? "Commands and kernels run isolated"
        : "Commands and kernels cannot run isolated here.",
      ...(sandbox.available ? { tag: "Linux" } : {}),
    },
    {
      id: "tex",
      done: tex.found,
      optional: true,
      title: tex.found
        ? `Documents: ${tex.tool ?? "LaTeX"} found`
        : "Documents: no LaTeX or Tectonic found",
      meta: tex.found
        ? [
            tex.distribution,
            tex.version,
            tex.managed === true ? "managed by the application" : undefined,
          ]
            .filter((part): part is string => part !== undefined)
            .join(" · ") || "Found on this computer."
        : "Without one, Build says so and nothing is compiled. Tectonic can be fetched after you confirm.",
      ...(tex.found
        ? {}
        : {
            action: {
              label: "Install…",
              because: "fetching Tectonic needs an open project",
            },
          }),
      setting: { label: "Settings > LaTeX", route: "settings-latex" },
    },
    {
      id: "model",
      done: model.installed,
      optional: true,
      title: model.installed
        ? `Search model: ${model.name} installed`
        : "Search model: not installed",
      meta: model.installed
        ? "Search by meaning is on. Kept on this computer."
        : "Search works by words without it. The model is fetched only after you confirm.",
      ...(model.installed
        ? {}
        : {
            action: {
              label: "Download…",
              because: "fetching the model needs an open project",
            },
          }),
      setting: { label: "Settings > Tools and packages", route: "settings-tools" },
    },
  ];
}

/** "2 of 3 required steps done." plus the sentence that the person may open a project anyway. */
export function readinessSummary(steps: readonly ReadyStep[]): string {
  const required = steps.filter((step) => !step.optional);
  const done = required.filter((step) => step.done).length;
  return `${done} of ${required.length} required steps done. You can open a project at any time.`;
}
