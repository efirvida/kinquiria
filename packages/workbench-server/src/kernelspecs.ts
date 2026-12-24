/**
 * The kernels an environment brings (ADR-0013 decision 10, ADR-0061): each is a folder of `share/jupyter/kernels` with a
 * `kernel.json`, which is how Jupyter finds them too. Only the environment's own are looked at, never the ones of the person's
 * home or of the system, so what a notebook runs in is what the environment's lock says.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Notebook } from "./ipynb.js";

export interface EnvironmentKernel {
  /** The folder's name, which a notebook keeps as `kernelspec.name`: `python3`, `ir`, `julia-1.11`. */
  readonly name: string;
  /** As the kernel says it, in lower case: `python`, `r`, `julia`. */
  readonly language: string;
  /** What Jupyter shows: `R`, `Julia 1.11.2`. */
  readonly label: string;
  /** The version of the language in this environment, when its package says it. */
  readonly version?: string;
}

/** The conda package that holds a language. */
const LANGUAGE_PACKAGE: Readonly<Record<string, string>> = {
  python: "python",
  r: "r-base",
  julia: "julia",
};

/** The version of a language, read from the environment's own metadata and not by starting it. */
export function languageVersion(prefix: string, language: string): string | undefined {
  const name = LANGUAGE_PACKAGE[language];
  if (name === undefined) return undefined;
  try {
    for (const file of readdirSync(join(prefix, "conda-meta"))) {
      const version = file.startsWith(`${name}-`)
        ? /^(\d+(?:\.\d+)*)-[^-]*\.json$/.exec(file.slice(name.length + 1))?.[1]
        : undefined;
      if (version !== undefined) return version;
    }
  } catch {
    // An environment without metadata says no version.
  }
  return undefined;
}

/** The kernels of an environment, Python's first and the rest by name. A `kernel.json` that cannot be read is no kernel. */
export function readKernels(prefix: string): EnvironmentKernel[] {
  const folder = join(prefix, "share", "jupyter", "kernels");
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  const kernels = names.flatMap((name): EnvironmentKernel[] => {
    try {
      const spec = JSON.parse(readFileSync(join(folder, name, "kernel.json"), "utf8")) as {
        language?: unknown;
        display_name?: unknown;
      };
      if (typeof spec.language !== "string" || spec.language === "") return [];
      const language = spec.language.toLowerCase();
      const version = languageVersion(prefix, language);
      return [
        {
          name,
          language,
          label:
            typeof spec.display_name === "string" && spec.display_name !== ""
              ? spec.display_name
              : name,
          ...(version === undefined ? {} : { version }),
        },
      ];
    } catch {
      return [];
    }
  });
  return kernels.sort(
    (a, b) =>
      Number(b.language === "python") - Number(a.language === "python") ||
      a.name.localeCompare(b.name),
  );
}

/** What a notebook asks to run in; Python when it does not say. */
export interface WantedKernel {
  readonly language: string;
  readonly name?: string;
}
export const PYTHON: WantedKernel = { language: "python" };

/** What the metadata of a notebook asks for: the kernel by its name, and its language. */
export function wantedKernel(metadata: Notebook["metadata"]): WantedKernel {
  const text = (holder: unknown, key: string): string | undefined => {
    const value = (holder as Readonly<Record<string, unknown>> | null | undefined)?.[key];
    return typeof value === "string" && value !== "" ? value : undefined;
  };
  const name = text(metadata.kernelspec, "name");
  const said = text(metadata.kernelspec, "language") ?? text(metadata.language_info, "name");
  // An older file names its kernel and not its language.
  const language =
    said?.toLowerCase() ?? (name === "ir" ? "r" : /^julia/.test(name ?? "") ? "julia" : "python");
  return { language, ...(name === undefined ? {} : { name }) };
}

/**
 * The kernel of the environment that runs what a notebook asks for: the one of that name, else the first of its language.
 * Nothing when the environment has kernels and none of that language.
 */
export function chooseKernel(
  kernels: readonly EnvironmentKernel[],
  wanted: WantedKernel,
): EnvironmentKernel | undefined {
  const same = kernels.filter((kernel) => kernel.language === wanted.language);
  return same.find((kernel) => kernel.name === wanted.name) ?? same[0];
}
