/**
 * Which keys a manuscript cites (M2 of Phase M): the citation commands of natbib and biblatex in the `.tex` file
 * and in every file it brings in with `\input`, `\include` and `\subfile`. Comments, verbatim environments and
 * `\verb` are not LaTeX and are skipped. Files are named relative to the manuscript's own folder, as LaTeX reads
 * them from the folder it runs in, and never read from outside the project.
 */
import { realpathSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, relative, resolve } from "node:path";

export interface CiteScan {
  /** The keys, each once, in order of appearance. `*` of `\nocite{*}` is not among them. */
  readonly keys: string[];
  readonly nociteAll: boolean;
}

const VERBATIM_ENVIRONMENTS = new Set([
  "verbatim",
  "verbatim*",
  "Verbatim",
  "Verbatim*",
  "lstlisting",
  "minted",
  "comment",
  "alltt",
]);
const MAX_FILES = 200;
const MAX_BYTES = 8 * 1024 * 1024;

/** The text with comments, verbatim environments and `\verb`-like commands taken out; line breaks stay. */
function visibleText(text: string): string {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i] as string;
    if (c === "%") {
      while (i < n && text[i] !== "\n") i++;
      continue;
    }
    if (c !== "\\") {
      out += c;
      i++;
      continue;
    }
    // `\verb|…|`, `\verb*|…|`, `\lstinline|…|` and `\lstinline{…}`, `\mintinline{lang}|…|`.
    const inline = /^\\(?:verb\*?|lstinline(?:\[[^\]]*\])?|mintinline\{[^}]*\})(?![A-Za-z])/.exec(
      text.slice(i, i + 80),
    );
    if (inline) {
      const at = i + inline[0].length;
      const open = text[at];
      if (open !== undefined && open !== "\n" && open !== " ") {
        const close = open === "{" ? "}" : open;
        const end = text.indexOf(close, at + 1);
        const lineEnd = text.indexOf("\n", at + 1);
        if (end !== -1 && (lineEnd === -1 || end < lineEnd)) {
          i = end + 1;
          out += " ";
          continue;
        }
      }
    }
    const begin = /^\\begin\s*\{([^}]*)\}/.exec(text.slice(i, i + 80));
    if (begin && VERBATIM_ENVIRONMENTS.has(begin[1] as string)) {
      const end = text.indexOf(`\\end{${begin[1]}}`, i + begin[0].length);
      i = end === -1 ? n : end + `\\end{${begin[1]}}`.length;
      out += " ";
      continue;
    }
    // Any other control sequence: the backslash and the character after it (so `\%` is not a comment).
    out += text.slice(i, i + 2);
    i += 2;
  }
  return out;
}

const NAME =
  "(?:[Cc]ite(?:[pt]|alp|alt|author|year|yearpar|num|title|url|date)?|[Pp]arencite|[Tt]extcite|[Aa]utocite|[Ff]ootcite|[Ff]ootcitetext|[Ss]martcite|[Ss]upercite|[Ff]ullcite|nocite)";
const CITE = new RegExp(`\\\\(${NAME})\\*?(?:\\s*\\[[^\\]]*\\]){0,2}\\s*\\{([^{}]*)\\}`, "g");
const INPUT = /\\(?:input|include|subfile)\s*\{([^{}]*)\}/g;

export function scanCitations(text: string): CiteScan {
  const keys: string[] = [];
  let nociteAll = false;
  for (const match of visibleText(text).matchAll(CITE)) {
    for (const raw of (match[2] as string).split(",")) {
      const key = raw.trim();
      if (key === "") continue;
      if (key === "*") {
        if (match[1] === "nocite") nociteAll = true;
        continue;
      }
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return { keys, nociteAll };
}

/** The file names given to `\input`, `\include` and `\subfile`, as written. */
export function scanInputs(text: string): string[] {
  return [...visibleText(text).matchAll(INPUT)]
    .map((match) => (match[1] as string).trim())
    .filter((name) => name !== "");
}

export interface Collected extends CiteScan {
  /** In words: files that were not read and why. */
  readonly notes: string[];
}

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
  const folder = dirname(entry);
  const keys: string[] = [];
  const notes: string[] = [];
  let nociteAll = false;
  const read = new Set<string>();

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
    const found = scanCitations(text);
    for (const key of found.keys) if (!keys.includes(key)) keys.push(key);
    if (found.nociteAll) nociteAll = true;
    for (const input of scanInputs(text)) {
      const file = extname(input) === "" ? `${input}.tex` : input;
      // Only TeX sources can cite; a figure or a package named by \input is not read.
      if (extname(file).toLowerCase() !== ".tex") continue;
      await visit(resolve(folder, file), file);
    }
  }

  await visit(entry, undefined);
  return { keys, nociteAll, notes };
}
