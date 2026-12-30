/**
 * Which keys a manuscript cites (M2 of Phase M): the citation commands of natbib and biblatex in the `.tex` file
 * and in every file it brings in with `\input`, `\include` and `\subfile`. Comments, verbatim environments and
 * `\verb` are not LaTeX and are skipped. Files are named relative to the manuscript's own folder, as LaTeX reads
 * them from the folder it runs in, and never read from outside the project.
 */

import { realpathSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { slashed } from "@kinquiria/core/slashes";
import {
  definitionsOf,
  type Float,
  headingsOf,
  type KqUse,
  type LabelKind,
  type OwnHeadings,
  ownHeadings,
  scanFloats,
  scanLabels,
  scanLatex,
} from "@kinquiria/formats";
import { packagesOf } from "./tex-lacks.js";

export interface CiteScan {
  /** The keys, each once, in order of appearance. `*` of `\nocite{*}` is not among them. */
  readonly keys: string[];
  readonly nociteAll: boolean;
}

const MAX_FILES = 200;
const MAX_BYTES = 8 * 1024 * 1024;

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
  readonly cites: CitedAt[];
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
  readonly floats: (Float & { readonly file: string; readonly number?: number })[];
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

/** Numbers sections in order: `2.1`, and `A.1` after `\appendix`. */
function numbering(): (level: number) => string | undefined {
  const counts: number[] = [];
  let top: number | undefined;
  let letters = false;
  const next = (level: number): string | undefined => {
    if (level === APPENDIX) {
      letters = true;
      counts.length = 0;
      return undefined;
    }
    if (level === 0) return undefined;
    // A chapter is over the sections of its document; a document without chapters starts at its sections.
    top = top === undefined ? level : Math.min(top, level);
    const at = level - top;
    counts.length = at + 1;
    for (let index = 0; index < at; index++) counts[index] ??= 0;
    counts[at] = (counts[at] ?? 0) + 1;
    return counts
      .map((count, index) =>
        letters && index === 0 ? String.fromCharCode(64 + Math.min(count, 26)) : String(count),
      )
      .join(".");
  };
  return next;
}
const APPENDIX = -1;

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
  const cites: CitedAt[] = [];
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
  const counted = { figure: 0, table: 0 };
  const numberOf = numbering();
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
          return source.length > MAX_BYTES ? [] : definitionsOf(source);
        }),
      )
    ).flat();

  async function visit(path: string, written: string | undefined): Promise<void> {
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
    for (const { name: label, kind, line } of scanLabels(text).labels)
      labels.push({ name: label, kind, file: shown, line });
    for (const { keys: cited, line } of found.cites)
      for (const key of cited) if (key !== "*") cites.push({ key, file: shown, line });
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
    const lines = text.split("\n");
    const appendix = lines.findIndex((line) => /^\s*\\appendix(?![A-Za-z])/.test(line)) + 1;
    // What the person defined in this file, or in a package of theirs beside it, also makes titles in the files after it.
    own = ownHeadings([...definitionsOf(text), ...(await definedBeside(text))], own);
    const sections = headingsOf(text, own);
    const drawn = [...scanFloats(text)];
    if (appendix > 0) {
      const after = sections.findIndex(({ line }) => line > appendix);
      sections.splice(after < 0 ? sections.length : after, 0, {
        level: APPENDIX,
        title: "",
        line: appendix,
        numbered: false,
      });
    }
    const upTo = (line: number) => {
      while (drawn[0] !== undefined && drawn[0].line <= line) {
        const float = drawn.shift() as (typeof drawn)[number];
        floats.push({
          ...float,
          file: shown,
          ...(float.numbered ? { number: ++counted[float.kind] } : {}),
        });
      }
      while (sections[0] !== undefined && sections[0].line <= line) {
        const { level, title, line: at, numbered } = sections.shift() as (typeof sections)[number];
        const number = numbered || level === APPENDIX ? numberOf(level) : undefined;
        if (level !== APPENDIX)
          outline.push({
            level,
            title,
            file: shown,
            line: at,
            ...(number === undefined ? {} : { number }),
          });
      }
    };
    for (const { name: input, line: at } of found.inputs) {
      upTo(at);
      const file = extname(input) === "" ? `${input}.tex` : input;
      if (!inputs.includes(file)) inputs.push(file);
      // Only TeX sources can cite; a figure or a package named by \input is not read.
      if (extname(file).toLowerCase() !== ".tex") continue;
      // What the build generated is not the person's text: its macro definitions are not uses.
      if (inside(resolve(folder, GENERATED_FOLDER), resolve(folder, file))) continue;
      await visit(resolve(folder, file), file);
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
