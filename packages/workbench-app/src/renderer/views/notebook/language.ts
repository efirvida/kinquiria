import type { Notebook } from "../../outputs/types";

/** The languages of kernels, by the names a person gives them. One that is not here says its own name. */
const NAMES: Readonly<Record<string, string>> = { python: "Python", r: "R", julia: "Julia" };

/** `r` is `R`; a kernel that does not say its language is Python's. */
export const languageName = (language = "python"): string =>
  NAMES[language] ?? `${language.charAt(0).toUpperCase()}${language.slice(1)}`;

/** The first two numbers of a version: `3.12.4` is `3.12`. */
export const shortVersion = (version: string): string => version.split(".").slice(0, 2).join(".");

/** A language and its version, as far as they are known: `R 4.4`. */
export const runtime = (language: string | undefined, version: string | undefined): string =>
  [languageName(language), version].filter((part) => part !== undefined).join(" ");

/** What an environment is for: its first kernel's language, which is Python's when it has several, and its version. */
export function runtimeOf(environment: {
  readonly kernels: readonly { readonly language: string; readonly version?: string }[];
  readonly pythonVersion?: string;
}): { readonly language: string; readonly version: string | undefined } {
  const kernel =
    environment.kernels.find(({ language }) => language === "python") ?? environment.kernels[0];
  return kernel === undefined || kernel.language === "python"
    ? { language: "python", version: environment.pythonVersion }
    : { language: kernel.language, version: kernel.version };
}

const named = (value: unknown, key: string): string | undefined => {
  const found = (value as Record<string, unknown> | null | undefined)?.[key];
  return typeof found === "string" && found !== "" ? found.toLowerCase() : undefined;
};

/** The language a notebook's cells are written in, as its file says it. */
export const notebookLanguage = (notebook: Notebook | undefined): string =>
  named(notebook?.metadata.kernelspec, "language") ??
  named(notebook?.metadata.language_info, "name") ??
  // An older file names its kernel and not its language.
  (named(notebook?.metadata.kernelspec, "name") === "ir" ? "r" : "python");
