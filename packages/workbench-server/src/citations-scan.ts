/**
 * Which keys a manuscript cites (M2 of Phase M): the citation commands of natbib and biblatex in the `.tex` file
 * and in every file it brings in with `\input`, `\include` and `\subfile`. Comments, verbatim environments and
 * `\verb` are not LaTeX and are skipped. Files are named relative to the manuscript's own folder, as LaTeX reads
 * them from the folder it runs in, and never read from outside the project.
 */

import { existsSync, realpathSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { slashed } from "@kinquiria/core/slashes";
import {
  definitionsOf,
  type Float,
  headingsOf,
  type KqUse,
  type LabelKind,
  LatexCounters,
  maskHidden,
  type OwnHeadings,
  ownHeadings,
  scanFloats,
  scanLabels,
  scanLatex,
  statementsOf,
  turnsOf,
} from "@kinquiria/formats";
import { packagesOf } from "./tex-lacks.js";

export interface CiteScan {
  /** The keys, each once, in order of appearance. `*` of `\nocite{*}` is not among them. */
  readonly keys: string[];
  readonly nociteAll: boolean;
}

const MAX_FILES = 200;
const MAX_BYTES = 8 * 1024 * 1024;

/** The package `import`: `\import{chapters/one/}{index}`, whose own files are named from that folder. */
const IMPORTED =
  /\\(import|subimport|inputfrom|includefrom|subinputfrom|subincludefrom)\*?\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g;

/** What the package `import` brings in, by its place in `visible`; `inside` is counted from the folder of the text itself. */
export const importedIn = (visible: string) =>
  [...visible.matchAll(IMPORTED)].map((match) => {
    const [whole, command = "", place = "", name = ""] = match;
    return {
      name: name.trim(),
      place: place.trim(),
      inside: command.startsWith("sub"),
      include: command.includes("include"),
      start: match.index,
      end: match.index + whole.length,
    };
  });

/** The files a text brings in, in order: `from` is the folder that those of the package `import` have for theirs. */
function broughtIn(
  text: string,
  found: ReturnType<typeof scanLatex>,
  folder: string,
  here: string,
) {
  const visible = maskHidden(text);
  const imported = importedIn(visible).map(({ name, place, inside: within, start }) => ({
    name,
    line: visible.slice(0, start).split("\n").length,
    from: resolve(within ? here : folder, place),
  }));
  return [
    ...found.inputs.map(({ name, line }) => ({ name, line, from: undefined })),
    ...imported,
  ].sort((a, b) => a.line - b.line);
}

export function scanCitations(text: string): CiteScan {
  const { keys, nociteAll } = scanLatex(text);
  return { keys: [...keys], nociteAll };
}

/** The file names given to `\input`, `\include` and `\subfile`, as written. */
export function scanInputs(text: string): string[] {
  return scanLatex(text).inputs.map((use) => use.name);
}

/** A `kq` macro and the project-relative file it was written in. */
export interface MacroUse extends KqUse {
  readonly file: string;
}

/** A citation key and the first place it is cited: the project-relative file and the 1-based line. */
export interface CitedAt {
  readonly key: string;
  readonly file: string;
  readonly line: number;
}

export interface Collected extends CiteScan {
  /** Each key of `keys` with the first place it is cited, in order of reading. */
  readonly places: CitedAt[];
  /** Every citation in order of reading: a key cited twice is there twice. */
  readonly cites: (CitedAt & { readonly command: string })[];
  /** In words: files that were not read and why. */
  readonly notes: string[];
  /** The `kq` macros of the manuscript and of the files it brings in, in order of reading (ADR-0068 decision 3). */
  readonly macros: MacroUse[];
  /** Macros written without a usable argument: macro name, file and line. */
  readonly malformed: { readonly macro: string; readonly file: string; readonly line: number }[];
  /** Every file named by `\input`, `\include` or `\subfile`, relative to the manuscript's folder, with `.tex` added. */
  readonly inputs: string[];
  /** Every `.bib` file named by `\bibliography`, `\addbibresource` and the like, as written (`refs` is `refs.bib`). */
  readonly bibliographies: string[];
  /** Every file that was read, project-relative: the manuscript and the ones it brings in. */
  readonly files: string[];
  readonly labels: {
    readonly name: string;
    readonly kind: LabelKind;
    readonly file: string;
    readonly line: number;
  }[];
  /** The sections of the manuscript as a reader finds them: a file that is brought in is read where it is brought in. */
  readonly outline: Section[];
  /** The figures and tables, in the same order, with the number LaTeX gives them. */
  readonly floats: (Float & { readonly file: string; readonly number?: string })[];
}

export interface Section {
  /** 0 `\part` to 4 `\subsubsection`. */
  readonly level: number;
  readonly title: string;
  readonly file: string;
  readonly line: number;
  /** As LaTeX numbers it by default: absent for a part, and for a section written with a star. */
  readonly number?: string;
}

/** The folder of the generated files (ADR-0068 decision 7): never read as the person's source. */
export const GENERATED_FOLDER = "kq-generated";

const inside = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/**
 * The keys cited by `entry` and the files it brings in, depth first, each file read once. A file that is missing,
 * outside the project (also through a symlink), not text, too large or already read is reported and skipped.
 */
export async function collectCitations(projectDir: string, entry: string): Promise<Collected> {
  const root = realpathSync(projectDir);
  // The project may be reached through a link; what is read is named by its real place.
  const named = relative(resolve(projectDir), resolve(entry));
  const main = inside(resolve(projectDir), resolve(entry)) ? join(root, named) : entry;
  const folder = dirname(main);
  const keys: string[] = [];
  const cites: Collected["cites"] = [];
  const places: CitedAt[] = [];
  const notes: string[] = [];
  const macros: MacroUse[] = [];
  const malformed: Collected["malformed"][number][] = [];
  const inputs: string[] = [];
  const bibliographies: string[] = [];
  const files: string[] = [];
  const labels: Collected["labels"][number][] = [];
  const outline: Section[] = [];
  const floats: Collected["floats"][number][] = [];
  const counters = new LatexCounters();
  /** The environments for theorems of the files read until now, and of the packages of the person. */
  const statements: string[] = [];
  let nociteAll = false;
  const read = new Set<string>();
  let own: OwnHeadings = new Map();
  /** The commands of the packages and the class of the person that a file loads: those that are beside the manuscript. */
  const definedBeside = async (text: string) =>
    (
      await Promise.all(
        packagesOf(text).map(async (name) => {
          const path = resolve(folder, name);
          if (!inside(root, path)) return [];
          const source = await readFile(path, "utf8").catch(() => "");
          if (source.length > MAX_BYTES) return [];
          counters.read(source);
          statements.push(...statementsOf(source));
          return definitionsOf(source);
        }),
      )
    ).flat();

  async function visit(path: string, written: string | undefined, here = folder): Promise<void> {
    const name = written ?? path;
    // Decided on the name first, so that whether a file outside the project exists is not told.
    if (!inside(root, resolve(path))) {
      notes.push(`${name}: outside the project, so it is not read`);
      return;
    }
    let real: string;
    try {
      real = realpathSync(path);
    } catch {
      notes.push(`${name}: not found, so its citations are not read`);
      return;
    }
    if (!inside(root, real)) {
      notes.push(`${name}: outside the project, so it is not read`);
      return;
    }
    if (read.has(real)) {
      notes.push(`${name}: already read (files bring each other in), so it is not read again`);
      return;
    }
    if (read.size >= MAX_FILES) {
      notes.push(`${name}: not read, more than ${MAX_FILES} files are brought in`);
      return;
    }
    read.add(real);
    let text: string;
    try {
      const info = await lstat(real);
      if (!info.isFile()) throw new Error("not a file");
      if (info.size > MAX_BYTES) {
        notes.push(`${name}: too large, so its citations are not read`);
        return;
      }
      text = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(real));
    } catch (error) {
      notes.push(
        error instanceof TypeError
          ? `${name}: not UTF-8 text, so its citations are not read`
          : `${name}: not found, so its citations are not read`,
      );
      return;
    }
    const found = scanLatex(text);
    const shown = slashed(relative(root, real));
    files.push(shown);
    for (const { keys: cited, command, line } of found.cites)
      for (const key of cited) if (key !== "*") cites.push({ key, command, file: shown, line });
    for (const key of found.keys) if (!keys.includes(key)) keys.push(key);
    for (const cite of found.cites)
      for (const key of cite.keys)
        if (key !== "*" && !places.some((place) => place.key === key))
          places.push({ key, file: shown, line: cite.line });
    if (found.nociteAll) nociteAll = true;
    for (const use of found.macros) macros.push({ ...use, file: shown });
    for (const use of found.malformed)
      malformed.push({ macro: use.macro, file: shown, line: use.line });
    for (const use of found.bibliographies)
      for (const file of use.files) if (!bibliographies.includes(file)) bibliographies.push(file);
    // What the person defined in this file, or in a package of theirs beside it, also makes titles in the files after it.
    own = ownHeadings([...definitionsOf(text), ...(await definedBeside(text))], own);
    statements.push(...statementsOf(text));
    for (const { name: label, kind, line } of scanLabels(text, statements).labels)
      labels.push({ name: label, kind, file: shown, line });
    const sections = headingsOf(text, own);
    // The document is read after its class and its packages, and has the last word.
    counters.read(text);
    const drawn = [...scanFloats(text)];
    const turns = turnsOf(text);
    /** What is written up to a line, in the order it is written: a figure belongs to the chapter before it. */
    const upTo = (line: number) => {
      for (;;) {
        const [turn, section, float] = [turns[0], sections[0], drawn[0]];
        const next = Math.min(
          turn?.line ?? Number.POSITIVE_INFINITY,
          section?.line ?? Number.POSITIVE_INFINITY,
          float?.line ?? Number.POSITIVE_INFINITY,
        );
        if (next > line || next === Number.POSITIVE_INFINITY) return;
        if (turn?.line === next) {
          turns.shift();
          counters.turn(turn.turn);
        } else if (section?.line === next) {
          sections.shift();
          const { level, title, numbered } = section;
          const number = numbered ? counters.heading(level) : undefined;
          outline.push({
            level,
            title,
            file: shown,
            line: next,
            ...(number === undefined ? {} : { number }),
          });
        } else if (float !== undefined) {
          drawn.shift();
          floats.push({
            ...float,
            file: shown,
            ...(float.numbered ? { number: counters.float(float.kind) } : {}),
          });
        }
      }
    };
    for (const { name: input, line: at, from } of broughtIn(text, found, folder, here)) {
      upTo(at);
      const file = extname(input) === "" ? `${input}.tex` : input;
      // LaTeX looks beside the main document, and in a folder that was imported before that.
      const base = from ?? (here !== folder && existsSync(resolve(here, file)) ? here : folder);
      const path = resolve(base, file);
      const named = base === folder ? file : slashed(relative(folder, path));
      if (!inputs.includes(named)) inputs.push(named);
      // Only TeX sources can cite; a figure or a package named by \input is not read.
      if (extname(file).toLowerCase() !== ".tex") continue;
      // What the build generated is not the person's text: its macro definitions are not uses.
      if (inside(resolve(folder, GENERATED_FOLDER), path)) continue;
      await visit(path, named, base);
    }
    upTo(Number.POSITIVE_INFINITY);
  }

  await visit(main, undefined);
  return {
    keys,
    cites,
    places,
    nociteAll,
    notes,
    macros,
    malformed,
    inputs,
    bibliographies,
    files,
    labels,
    outline,
    floats,
  };
}
