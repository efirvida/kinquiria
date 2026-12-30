/**
 * A manuscript as one `.tex` that builds without this application (ADR-0068, "Journals that want one flat file"): the files it
 * brings in are written where they are brought in, each macro of the project's references becomes the TeX it stands for, and
 * the figures, the bibliographies and the styles kept beside it go in the same folder under plain names.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, posix } from "node:path";
import { bodyOf, maskHidden, scanLatex, withoutComments } from "@kinquiria/formats";
import { workspacePath } from "@kinquiria/harness";
import { GENERATED_MARK } from "./bibliography.js";
import { GENERATED_FOLDER, importedIn } from "./citations-scan.js";
import { refusal } from "./errors.js";
import { DEFINITIONS_FILE, type PreprocessOutcome, useKey } from "./kq-preprocess.js";

/** Files brought in by files brought in: deeper than this they bring each other in. */
const MAX_DEPTH = 20;
const PICTURES = [".pdf", ".png", ".jpg", ".jpeg", ".eps", ".svg"];
/** The commands that name one file to print. */
const PRINTED =
  /\\(includegraphics|includepdf|includesvg|lstinputlisting|verbatiminput|VerbatimInput)\*?\s*(?:<[^>]*>\s*)?(?:\[[^\]]*\]\s*){0,2}\{([^{}]*)\}/g;
const STYLES =
  /\\(documentclass|LoadClass|usepackage|RequirePackage|bibliographystyle)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g;
const STYLE_ENDINGS: Readonly<Record<string, string>> = {
  documentclass: ".cls",
  LoadClass: ".cls",
  bibliographystyle: ".bst",
};

interface Edit {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}
const edited = (text: string, edits: readonly Edit[]): string => {
  let out = "";
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
    out += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }
  return out + text.slice(at);
};

export interface FlatManuscript {
  readonly tex: string;
  readonly files: readonly { readonly name: string; readonly bytes: Buffer | string }[];
  /** What the text names and the project does not have, as it is written. */
  readonly missing: readonly string[];
}

export async function flatten(options: {
  readonly projectDir: string;
  /** The main `.tex`, relative to the project. */
  readonly main: string;
  readonly plain: PreprocessOutcome["plain"];
  /** Whether the `%` comments, and what is after the end of the document, stay. */
  readonly comments: boolean;
}): Promise<FlatManuscript> {
  const { main } = options;
  const folder = posix.dirname(main);
  const at = (name: string) => posix.normalize(posix.join(folder, name));
  const absolute = (path: string) => workspacePath(options.projectDir, path);
  const isThere = async (path: string): Promise<boolean> => {
    try {
      return (await stat(absolute(path))).isFile();
    } catch {
      return false; // Not there, or outside the project.
    }
  };
  const missing = new Set<string>();
  const stem = basename(main).replace(/\.tex$/i, "");
  const taken = new Set([`${stem}.tex`.toLowerCase(), `${stem}.pdf`.toLowerCase()]);
  /** The name in the folder of each file that goes, by its place in the project. */
  const names = new Map<string, string>();
  const nameOf = (path: string): string => {
    const known = names.get(path);
    if (known !== undefined) return known;
    const end = extname(path);
    const plain = basename(path, end).replace(/[^A-Za-z0-9_-]+/g, "-") || "file";
    let name = `${plain}${end}`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${plain}-${n}${end}`;
    taken.add(name.toLowerCase());
    names.set(path, name);
    return name;
  };
  let folders = [""];
  let only: ReadonlySet<string> | undefined;

  /** `here` is the folder of what the package `import` brought in: its files are looked for there first. */
  const find = async (
    name: string,
    endings: readonly string[],
    here: string,
  ): Promise<string | undefined> => {
    if (name === "" || /[\\#]/.test(name)) return undefined;
    for (const before of here === "" ? folders : [here, ...folders])
      for (const end of ["", ...endings]) {
        const path = at(posix.join(before, name) + end);
        if ((end !== "" || extname(name) !== "") && (await isThere(path))) return path;
      }
    return undefined;
  };

  async function flat(path: string, chain: readonly string[], here = ""): Promise<string> {
    if (chain.includes(path) || chain.length > MAX_DEPTH)
      throw refusal("rejected", "“{path}” brings itself in", { path });
    const ours = path.startsWith(`${at(GENERATED_FOLDER)}/`);
    let text = (await readFile(absolute(path), "utf8")).replace(/^\uFEFF/, "");
    if (!options.comments || ours) text = withoutComments(text);
    const ended = /\\endinput(?![A-Za-z])/.exec(maskHidden(text));
    if (ended !== null) text = text.slice(0, ended.index);
    // The macros first: a table stands for a file that is then brought in.
    text = edited(
      text,
      scanLatex(text).macros.flatMap((use) => {
        const words = options.plain.get(useKey(use));
        return words === undefined
          ? []
          : [{ from: use.start, to: use.end, text: words(use.optional) }];
      }),
    );
    let visible = maskHidden(text);
    if (chain.length === 0) {
      const places = /\\graphicspath\s*\{((?:\s*\{[^{}]*\})*)\s*\}/.exec(visible)?.[1] ?? "";
      folders = ["", ...[...places.matchAll(/\{([^{}]*)\}/g)].map((one) => (one[1] ?? "").trim())];
      const listed = /\\includeonly\s*\{([^{}]*)\}/.exec(visible)?.[1];
      if (listed !== undefined) only = new Set(listed.split(",").map((one) => one.trim()));
      const end = /\\end\s*\{document\}/.exec(visible);
      if (!options.comments && end !== null) {
        text = `${text.slice(0, end.index + end[0].length)}\n`;
        visible = visible.slice(0, text.length);
      }
    }
    const edits: Edit[] = [];
    const found = scanLatex(text);
    const imported = importedIn(visible).map(({ place, inside, include, ...one }) => ({
      ...one,
      command: include ? "include" : "input",
      from: posix.join(inside ? here : "", place),
    }));
    for (const { command, name, start, end, from } of [
      ...found.inputs.map((one) => ({ ...one, from: here })),
      ...imported,
    ]) {
      const file = await find(name, [".tex"], from);
      const lineEnd = /^[ \t]*(?:\n|$)/.exec(text.slice(end));
      if (`${name.replace(/^\.\//, "").replace(/\.tex$/, "")}.tex` === DEFINITIONS_FILE) {
        const line = text.lastIndexOf("\n", start - 1) + 1;
        const alone = lineEnd !== null && text.slice(line, start).trim() === "";
        edits.push({
          from: alone ? line : start,
          to: alone ? end + lineEnd[0].length : end,
          text: "",
        });
        continue;
      }
      if (command === "include" && only !== undefined && !only.has(name)) {
        edits.push({ from: start, to: end, text: "\\clearpage" });
        continue;
      }
      if (file === undefined) {
        missing.add(name);
        continue;
      }
      let brought = await flat(file, [...chain, path], from);
      if (command === "subfile" && /\\begin\s*\{document\}/.test(maskHidden(brought))) {
        const body = bodyOf(maskHidden(brought));
        brought = brought.slice(body.from, body.to);
      }
      // A file ends with its line: the rest of the line that brought it in starts another.
      brought = brought.replace(/\r?\n$/, "") + (lineEnd === null ? "\n" : "");
      if (command === "include") brought = `\\clearpage\n${brought}\n\\clearpage`;
      edits.push({ from: start, to: end, text: brought });
    }
    for (const { start, end, files } of found.bibliographies) {
      const written: string[] = [];
      for (const file of files) {
        const bib = (await isThere(at(file))) ? at(file) : undefined;
        if (bib === undefined) missing.add(file);
        written.push(bib === undefined ? file : nameOf(bib));
      }
      const command = text.slice(start, end);
      const list = command.startsWith("\\bibliography")
        ? written.map((name) => name.replace(/\.bib$/i, ""))
        : written;
      edits.push({
        from: start,
        to: end,
        text: command.replace(/\{[^{}]*\}$/, () => `{${list.join(",")}}`),
      });
    }
    for (const match of visible.matchAll(PRINTED)) {
      const [whole, , raw = ""] = match;
      const file = await find(raw.trim(), PICTURES, here);
      if (file === undefined) {
        missing.add(raw.trim());
        continue;
      }
      const end = match.index + whole.length - 1;
      edits.push({ from: end - raw.length, to: end, text: nameOf(file) });
    }
    for (const match of visible.matchAll(STYLES)) {
      const [whole, command = "", raw = ""] = match;
      const written: string[] = [];
      let moved = false;
      for (const name of raw.split(",").map((one) => one.trim())) {
        await style(command, name);
        moved ||= name.includes("/") && styles.has(name);
        written.push(styles.has(name) ? posix.basename(name) : name);
      }
      const end = match.index + whole.length - 1;
      if (moved) edits.push({ from: end - raw.length, to: end, text: written.join(",") });
    }
    return edited(text, edits);
  }

  /** The styles beside the manuscript, as they are named in it; those of the TeX distribution are not ours to send. */
  const styles = new Set<string>();
  async function style(command: string, name: string): Promise<void> {
    if (name === "" || /[\\#]/.test(name) || styles.has(name)) return;
    const path = at(`${name}${STYLE_ENDINGS[command] ?? ".sty"}`);
    if (!(await isThere(path))) return;
    styles.add(name);
    // A style is found by its name, so it keeps it.
    names.set(path, basename(path));
    taken.add(basename(path).toLowerCase());
    if (path.endsWith(".bst")) return;
    const text = maskHidden(await readFile(absolute(path), "utf8"));
    for (const [, inner = "", raw = ""] of text.matchAll(STYLES))
      for (const other of raw.split(",")) await style(inner, other.trim());
  }

  const tex = await flat(main, []);
  const files = await Promise.all(
    [...names].map(async ([path, name]) => {
      const bytes = await readFile(absolute(path));
      if (!name.endsWith(".bib")) return { name, bytes };
      const text = bytes.toString("utf8");
      return {
        name,
        bytes: text.startsWith(GENERATED_MARK)
          ? text.slice(GENERATED_MARK.length).trimStart()
          : bytes,
      };
    }),
  );
  return { tex, files, missing: [...missing] };
}

/** Writes the files in a new folder of `parent`, whole or not at all: it gets its name at the end. The name it got. */
export async function writeFolder(
  parent: string,
  wanted: string,
  files: readonly { readonly name: string; readonly bytes: Buffer | string }[],
): Promise<string> {
  const draft = join(parent, `.${wanted}.${randomUUID().slice(0, 8)}`);
  try {
    await mkdir(draft);
    for (const { name, bytes } of files) await writeFile(join(draft, name), bytes, { flag: "wx" });
    for (let n = 1; ; n++) {
      const path = join(parent, n === 1 ? wanted : `${wanted}-${n}`);
      if (
        await stat(path).then(
          () => true,
          () => false,
        )
      )
        continue;
      await rename(draft, path);
      return basename(path);
    }
  } catch (error) {
    await rm(draft, { recursive: true, force: true });
    throw error;
  }
}

export const folderNameOf = (main: string): string =>
  `${basename(main).replace(/\.tex$/i, "")}-journal`;
export const pdfBeside = (main: string): string =>
  join(dirname(main), basename(main).replace(/\.tex$/i, ".pdf"));
