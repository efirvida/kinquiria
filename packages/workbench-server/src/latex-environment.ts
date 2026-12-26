/**
 * What LaTeX environment is on this computer (ADR-0066 second amendment of 2026-12-07; M0 of Phase M): the engines
 * (`pdflatex`, `xelatex`, `lualatex`), the drivers (`latexmk`, `tectonic`) and the bibliography tools (`bibtex`,
 * `biber`) found on `PATH`, each with the path it resolves to and the version it states, and the way a build
 * would go. Nothing is installed or fetched here, and nothing is guessed: a version that was not stated is absent,
 * and so is a distribution whose name the version text does not give.
 */
import { chooseTool, type Toolchain } from "./manuscript-build.js";
import type { Methods } from "./methods.js";
import type { TectonicTool } from "./tectonic-tool.js";

export const LATEX_TOOLS = {
  engines: ["pdflatex", "xelatex", "lualatex"],
  drivers: ["latexmk", "tectonic"],
  bibliography: ["bibtex", "biber"],
} as const;

export type LatexToolName =
  | (typeof LATEX_TOOLS.engines)[number]
  | (typeof LATEX_TOOLS.drivers)[number]
  | (typeof LATEX_TOOLS.bibliography)[number];

export interface FoundTool {
  readonly name: LatexToolName;
  readonly path: string;
  /** The first line the tool prints for `--version`; absent when it did not answer in time or at all. */
  readonly version?: string;
}

export interface Distribution {
  readonly name: "TeX Live" | "MiKTeX" | "Tectonic";
  readonly year?: number;
}

export interface LatexEnvironment {
  readonly engines: readonly FoundTool[];
  readonly drivers: readonly FoundTool[];
  readonly bibliography: readonly FoundTool[];
  /** Named only when a version text states it. */
  readonly distribution?: Distribution;
  /** What a build with no request parameters would run; absent when neither a driver nor an engine was found. */
  readonly route?: { readonly tool: string; readonly path: string };
}

const VERSION_MAX_CHARS = 200;

/** The first non-empty line of what a tool says, cut to a sensible length. */
const firstLine = (text: string): string | undefined => {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== "");
  return line === undefined ? undefined : line.trim().slice(0, VERSION_MAX_CHARS);
};

/** The distribution a version text states: "TeX Live 2026", "MiKTeX", "Tectonic"; `undefined` when it states none. */
export function distributionOf(text: string): Distribution | undefined {
  const live = /TeX Live (\d{4})/.exec(text);
  if (live !== null) return { name: "TeX Live", year: Number(live[1]) };
  if (/MiKTeX/i.test(text)) return { name: "MiKTeX" };
  if (/^\s*Tectonic\b/im.test(text)) return { name: "Tectonic" };
  return undefined;
}

/**
 * Looks at `PATH` through the toolchain given: where each tool is, what version it states (when the toolchain can ask),
 * and the way a build would take. Versions are read in parallel; one that does not answer does not hold the others.
 */
export async function detectLatex(toolchain: Toolchain): Promise<LatexEnvironment> {
  const look = async (name: LatexToolName): Promise<{ tool?: FoundTool; text?: string }> => {
    const path = toolchain.find(name);
    if (path === undefined) return {};
    const text = toolchain.version === undefined ? undefined : await toolchain.version(path);
    const version = text === undefined ? undefined : firstLine(text);
    return {
      tool: { name, path, ...(version === undefined ? {} : { version }) },
      ...(text === undefined ? {} : { text }),
    };
  };
  const [engines, drivers, bibliography] = await Promise.all([
    Promise.all(LATEX_TOOLS.engines.map(look)),
    Promise.all(LATEX_TOOLS.drivers.map(look)),
    Promise.all(LATEX_TOOLS.bibliography.map(look)),
  ]);
  const found = (list: { tool?: FoundTool }[]) =>
    list.flatMap((x) => (x.tool === undefined ? [] : [x.tool]));
  const route = chooseTool(toolchain.find);
  // The distribution of the tool the build would use, else the first one that states it.
  const texts = new Map<string, string>();
  for (const x of [...engines, ...drivers, ...bibliography])
    if (x.tool !== undefined && x.text !== undefined) texts.set(x.tool.name, x.text);
  const order: (string | undefined)[] = [
    route?.tool,
    ...LATEX_TOOLS.engines,
    ...LATEX_TOOLS.drivers,
    ...LATEX_TOOLS.bibliography,
  ];
  let distribution: Distribution | undefined;
  for (const name of order) {
    const text = name === undefined ? undefined : texts.get(name);
    distribution = text === undefined ? undefined : distributionOf(text);
    if (distribution !== undefined) break;
  }
  return {
    engines: found(engines),
    drivers: found(drivers),
    bibliography: found(bibliography),
    ...(distribution === undefined ? {} : { distribution }),
    ...(route === undefined ? {} : { route: { tool: route.tool, path: route.command } }),
  };
}

/**
 * What `manuscript.toolchain` answers. What was found on PATH is looked at once for the life of the server (a refresh looks
 * again). The managed Tectonic is looked at each time: it is one file and one folder, and an install or a removal is seen
 * at once.
 */
export function createToolchainReport(options: {
  readonly toolchain: Toolchain;
  readonly managed?: Pick<TectonicTool, "status">;
  /** Whether the person chose the application's Tectonic over the LaTeX of the computer. */
  readonly prefersManaged?: () => boolean;
}) {
  let environment: Promise<LatexEnvironment> | undefined;
  return async (
    params: Methods["manuscript.toolchain"]["params"],
  ): Promise<Methods["manuscript.toolchain"]["result"]> => {
    if (environment === undefined || params.refresh === true)
      environment = detectLatex(options.toolchain);
    const found = await environment;
    if (options.managed === undefined) return found;
    const { installed, ...status } = await options.managed.status();
    // An environment found on the computer wins, unless the person chose the managed Tectonic.
    const inUse =
      installed &&
      status.path !== undefined &&
      (found.route === undefined || options.prefersManaged?.() === true);
    return {
      ...found,
      ...(inUse
        ? {
            route: { tool: "tectonic", path: status.path as string },
            distribution: { name: "Tectonic" as const },
            ...(found.distribution === undefined ? {} : { own: found.distribution }),
          }
        : {}),
      managed: { installed, inUse, ...status },
    };
  };
}
