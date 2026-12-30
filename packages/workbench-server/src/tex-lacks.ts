/**
 * All that a LaTeX lacks for a document. LaTeX stops at the first package it does not find, so a person who brings a
 * finished work to a small LaTeX would install and build again a dozen times. Here the packages that the document names are
 * looked for at once, and what the packages found ask for in their turn.
 */
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { maskHidden } from "@kinquiria/formats";
import type { Toolchain } from "./manuscript-build.js";
import { namedIn, usedOf } from "./tex-commands.js";

const NAMED =
  /\\(usepackage|RequirePackage(?:WithOptions)?|documentclass|LoadClass(?:WithOptions)?)\s*(?:\[[^\]]*\])?\s*\{([^{}#\\]*)\}/g;
const BROUGHT = /\\(?:input|InputIfFileExists)\s*\{([\w./-]+)\}/g;
/** Packages ask for packages: this deep, and no more. */
const ROUNDS = 12;
const MAX_LACKED = 40;
const LOOK_MS = 10_000;

/** The packages and classes a source names, as files. */
export function packagesOf(source: string): string[] {
  const text = source.replace(/(?<!\\)%.*$/gm, "");
  // One that is loaded if it is there is never lacking.
  const optional = new Set(
    [...text.matchAll(/\\IfFileExists\s*\{([^{}]*)\}/g)].map(([, name = ""]) => name.trim()),
  );
  return [...text.matchAll(NAMED)].flatMap(([, command = "", names = ""]) =>
    names
      .split(",")
      .map((name) => name.trim())
      .filter((name) => /^(?:\.\/)?[A-Za-z0-9][\w./-]*$/.test(name))
      .map((name) => `${name}${command.toLowerCase().includes("class") ? ".cls" : ".sty"}`)
      .filter((name) => !optional.has(name)),
  );
}

const textOf = (path: string) => readFile(path, "latin1").catch(() => undefined);

/** What an installed file asks for and names: it does not change while the application runs. */
interface Installed {
  readonly asks: readonly string[];
  readonly names: ReadonlySet<string>;
}

export interface Lacked {
  readonly file: string;
  /**
   * Where the person's own files name it: the manuscript, or a package or class of theirs. Absent when it is an installed
   * package that asks for it, which may only do so in a case of its own.
   */
  readonly at?: { readonly path: string; readonly line: number };
}

/** A command of the text with no package that has it. */
export interface NotLoaded {
  readonly name: string;
  readonly package: string;
  readonly path: string;
  readonly line: number;
}

export interface TexLook {
  readonly lacked: readonly Lacked[];
  readonly notLoaded: readonly NotLoaded[];
}

/**
 * A package that is loaded only in some cases is not lacking when the case is another one. A text whose cases are not
 * balanced (`\csname iftrue\endcsname`) is taken whole.
 */
const withoutCases = (source: string): string => {
  let depth = 0;
  const kept = source
    .replace(/(?<!\\)%.*$/gm, "")
    // These name a condition, or are not one.
    .replace(/\\newif\s*\\if[A-Za-z@]*|\\(?:ifthenelse|ifdefinable|iff)(?![A-Za-z@])/g, " ")
    .split(/(\\(?:if[A-Za-z@]*|fi)(?![A-Za-z@]))/)
    .map((part) => {
      if (part.startsWith("\\if")) depth++;
      else if (part === "\\fi") depth--;
      return depth > 0 ? " " : part;
    })
    .join("");
  return depth === 0 ? kept : source;
};

const lineAt = (text: string, at: number): number => text.slice(0, at).split("\n").length;

/** Looks in the LaTeX of this computer. What it has is looked for once; what it lacks, every time: the person installs it. */
export function createTexShelf({
  find,
  run,
  env,
}: {
  find: Toolchain["find"];
  run: Toolchain["run"];
  env: Readonly<Record<string, string | undefined>>;
}) {
  const places = new Map<string, string>();
  const installed = new Map<string, Installed>();

  /** Puts the files that this LaTeX has in `places`; false when it could not be asked. */
  async function locate(names: readonly string[], folder: string): Promise<boolean> {
    const kpsewhich = find("kpsewhich");
    if (kpsewhich === undefined) return false;
    if (names.length === 0) return true;
    const looked = await run({
      command: kpsewhich,
      args: [...names],
      cwd: folder,
      env,
      timeoutMs: LOOK_MS,
      maxLogBytes: 1024 * 1024,
    });
    // It ends with 1 when one of them is not there, which is the question.
    if (looked.startError !== undefined || looked.timedOut) return false;
    for (const path of looked.log.split(/\r?\n/)) if (path !== "") places.set(basename(path), path);
    return true;
  }

  async function read(path: string): Promise<Installed> {
    let known = installed.get(path);
    if (known === undefined) {
      const source = (await textOf(path)) ?? "";
      known = { asks: packagesOf(withoutCases(source)), names: namedIn(source) };
      installed.set(path, known);
    }
    return known;
  }

  /** All that `main` and its files load, followed from package to package. `undefined`: this LaTeX cannot be asked. */
  return async function look(main: string, files: readonly string[]): Promise<TexLook | undefined> {
    const folder = dirname(main);
    const sources = await Promise.all(
      [...new Set([main, ...files])].map(async (path) => ({
        path,
        text: maskHidden((await textOf(path)) ?? ""),
      })),
    );
    const lacked: Lacked[] = [];
    const seen = new Set<string>();
    const named = new Set<string>();
    /** What the person's files load, also in some case only: enough not to say that it is not loaded. */
    const loaded = new Set(sources.flatMap(({ text }) => packagesOf(text)));
    const beside = [...sources];
    let asked = sources.flatMap(({ text }) => packagesOf(withoutCases(text)));
    for (let round = 0; round < ROUNDS && asked.length > 0; round++) {
      const fresh = [...new Set(asked)].filter((name) => !seen.has(name));
      for (const name of fresh) seen.add(name);
      const own = await Promise.all(fresh.map((name) => textOf(join(folder, name))));
      const elsewhere = fresh.filter((_, i) => own[i] === undefined);
      const known = await locate(
        elsewhere.filter((name) => !places.has(basename(name))),
        folder,
      );
      if (!known) return undefined;
      // A class of the person may bring in a file of packages too.
      const brought = await Promise.all(
        own.flatMap((source) =>
          [...(source ?? "").matchAll(BROUGHT)].map(([, name = ""]) =>
            textOf(join(folder, /\.\w+$/.test(name) ? name : `${name}.tex`)),
          ),
        ),
      );
      asked = [...own, ...brought].flatMap((source, i) => {
        if (source === undefined) return [];
        const name = fresh[i];
        if (name !== undefined) beside.push({ path: join(folder, name), text: source });
        for (const one of packagesOf(source)) loaded.add(one);
        for (const name of namedIn(source)) named.add(name);
        return packagesOf(withoutCases(source));
      });
      for (const name of elsewhere) {
        const path = places.get(basename(name));
        if (path === undefined) {
          const from = beside.find(({ text }) => packagesOf(text).includes(name));
          const at = from === undefined ? -1 : placeOf(from.text, name);
          lacked.push({
            file: name,
            ...(from === undefined || at < 0
              ? {}
              : { at: { path: from.path, line: lineAt(from.text, at) } }),
          });
          continue;
        }
        const { asks, names } = await read(path);
        asked.push(...asks);
        for (const one of names) named.add(one);
      }
    }
    return {
      lacked: lacked.slice(0, MAX_LACKED),
      // With a package missing, what it would bring is not known.
      notLoaded:
        lacked.length > 0 ? [] : notLoadedIn(sources, new Set([...seen, ...loaded]), named),
    };
  };
}
export type TexShelf = ReturnType<typeof createTexShelf>;

/** Where a source names a package or a class: the name itself, inside the braces. */
function placeOf(text: string, file: string): number {
  const name = file.replace(/\.(?:sty|cls)$/, "");
  for (const match of text.matchAll(NAMED)) {
    const names = (match[2] ?? "").split(",").map((one) => one.trim());
    if (names.includes(name))
      return match.index + match[0].lastIndexOf("{") + 1 + (match[2] ?? "").indexOf(name);
  }
  return -1;
}

function notLoadedIn(
  sources: readonly { readonly path: string; readonly text: string }[],
  loaded: ReadonlySet<string>,
  named: ReadonlySet<string>,
): NotLoaded[] {
  const found = new Map<string, NotLoaded>();
  for (const { path, text } of sources)
    for (const { name, packages, at } of usedOf(text)) {
      if (named.has(name) || packages.some((one) => loaded.has(`${one}.sty`))) continue;
      const own = name.replace(/^\\/, "").replace("*", "\\*");
      // The document may define it, in its own words.
      const defined = new RegExp(
        `\\\\(?:(?:re|provide)?newcommand|providecommand|(?:New|Renew|Provide|Declare)DocumentCommand|DeclareRobustCommand|DeclareMathOperator|def|let|newtheorem|(?:re)?newenvironment|(?:New|Renew)DocumentEnvironment|newfloat|DeclareFloatingEnvironment)\\*?\\s*(?:\\[[^\\]]*\\])?\\s*\\{?\\s*\\\\?${own}(?![A-Za-z])`,
      );
      if (found.has(name) || sources.some((one) => defined.test(one.text))) continue;
      found.set(name, { name, package: packages[0] ?? "", path, line: lineAt(text, at) });
    }
  return [...found.values()].slice(0, MAX_LACKED);
}

/** The files of `first`, which stopped the build, and after them the others that this LaTeX does not have either. */
export async function allLacked(
  shelf: TexShelf,
  main: string,
  files: readonly string[],
  first: readonly string[],
): Promise<string[]> {
  const looked = await shelf(main, files);
  return [...new Set([...first, ...(looked?.lacked ?? []).map(({ file }) => file)])].slice(
    0,
    MAX_LACKED,
  );
}
