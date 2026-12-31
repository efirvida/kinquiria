/**
 * BibTeX adapter — ADR-0005.
 *
 * Literal by design: it keeps each entry's exact raw text plus the declared
 * field values, and resolves nothing. A citekey travels as `key` because it is
 * an import-scoped alias, never an identity. What the parser cannot read
 * becomes a recorded problem: no throw, no silently dropped entry.
 */

import { latexLetters } from "@kinquiria/formats";
import {
  ADAPTER_VERSION,
  compactFields,
  entryProblems,
  hashText,
  type IngestedEntry,
  type IngestResult,
  splitKeywords,
} from "./ingest.js";

interface MacroTable {
  readonly values: Map<string, string>;
}

function skipSpace(text: string, from: number): number {
  let index = from;
  while (index < text.length && /\s/.test(text[index] as string)) index += 1;
  return index;
}

/** Read a `{...}` value; nested braces are kept, the outer pair is not. */
function readBraced(text: string, from: number): { value: string; next: number } | undefined {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index];
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return { value: text.slice(from + 1, index), next: index + 1 };
    }
  }
  return undefined;
}

/** Read a `"..."` value; a backslash escapes the next character. */
function readQuoted(text: string, from: number): { value: string; next: number } | undefined {
  let value = "";
  let depth = 0;
  for (let index = from + 1; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === "\\" && index + 1 < text.length) {
      value += character + text[index + 1];
      index += 1;
      continue;
    }
    if (character === "{") depth += 1;
    else if (character === "}") depth -= 1;
    if (character === '"' && depth === 0) return { value, next: index + 1 };
    value += character;
  }
  return undefined;
}

/** A value is one or more parts joined by `#`: braced, quoted, a macro or a bare token. */
function readValue(
  text: string,
  from: number,
  macros: MacroTable,
): { value: string; next: number } | undefined {
  const parts: string[] = [];
  let index = from;
  for (;;) {
    index = skipSpace(text, index);
    const character = text[index];
    if (character === "{") {
      const braced = readBraced(text, index);
      if (braced === undefined) return undefined;
      parts.push(braced.value);
      index = braced.next;
    } else if (character === '"') {
      const quoted = readQuoted(text, index);
      if (quoted === undefined) return undefined;
      parts.push(quoted.value);
      index = quoted.next;
    } else {
      const token = /^[A-Za-z0-9_.:+-]+/.exec(text.slice(index))?.[0];
      if (token === undefined) return undefined;
      parts.push(macros.values.get(token.toLowerCase()) ?? token);
      index += token.length;
    }
    index = skipSpace(text, index);
    if (text[index] !== "#") break;
    index += 1;
  }
  return { value: parts.join(""), next: index };
}

/** Split the entry body into its citation key and the remaining field list. */
function splitKey(body: string): { key: string | undefined; rest: string } {
  let depth = 0;
  let quoted = false;
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (quoted) {
      if (character === "\\") index += 1;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === "{") depth += 1;
    else if (character === "}") depth -= 1;
    else if (character === "," && depth === 0) {
      const key = body.slice(0, index).trim().replace(/^"|"$/g, "");
      return { key: key.length > 0 ? key : undefined, rest: body.slice(index + 1) };
    }
  }
  const key = body.trim().replace(/^"|"$/g, "");
  return { key: key.length > 0 ? key : undefined, rest: "" };
}

/** Parse `name = value` pairs. A repeated field keeps its first value and is reported. */
function parseFields(
  text: string,
  macros: MacroTable,
): { fields: Map<string, string>; problems: string[] } {
  const fields = new Map<string, string>();
  const problems: string[] = [];
  let index = 0;
  while (index < text.length) {
    index = skipSpace(text, index);
    if (text[index] === ",") {
      index += 1;
      continue;
    }
    const name = /^[A-Za-z0-9_:.+-]+/.exec(text.slice(index))?.[0];
    if (name === undefined) {
      index += 1;
      continue;
    }
    index = skipSpace(text, index + name.length);
    if (text[index] !== "=") continue;
    const value = readValue(text, index + 1, macros);
    if (value === undefined) {
      problems.push(`unreadable value for field ${name.toLowerCase()}`);
      break;
    }
    const field = name.toLowerCase();
    if (fields.has(field)) problems.push(`duplicate field: ${field}`);
    else fields.set(field, value.value);
    index = value.next;
  }
  return { fields, problems };
}

/** Find the entry's closing delimiter, honoring braces and quoted values. */
function findEntryEnd(text: string, from: number, open: "{" | "("): number {
  const close = open === "{" ? "}" : ")";
  let depth = 1;
  let braces = 0;
  let quoted = false;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (quoted) {
      if (character === '"') quoted = false;
      continue;
    }
    if (character === '"' && braces === 0) {
      quoted = true;
      continue;
    }
    if (character === "{") braces += 1;
    else if (character === "}") {
      if (open === "{" && braces === 0) return index;
      braces -= 1;
      if (braces < 0) return -1;
    } else if (open === "(" && braces === 0 && character === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function declared(fields: ReadonlyMap<string, string>, name: string): string | undefined {
  const value = fields.get(name);
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** BibTeX's `and` separator is active only outside brace-protected names. */
function bibtexAuthors(raw: string): readonly string[] {
  const authors: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] === "\\") {
      index += 1;
      continue;
    }
    if (raw[index] === "{") depth += 1;
    else if (raw[index] === "}") depth -= 1;
    if (depth !== 0) continue;
    const separator = /^\s+and\s+/i.exec(raw.slice(index));
    if (separator === null) continue;
    authors.push(raw.slice(start, index).trim());
    index += separator[0].length - 1;
    start = index + 1;
  }
  authors.push(raw.slice(start).trim());
  return authors.filter((name) => name.length > 0 && name !== "others").map(latexLetters);
}

/** LaTeX logos a title may spell as a macro; each one reads as its plain name. */
const LATEX_LOGOS: Readonly<Record<string, string>> = {
  TeX: "TeX",
  LaTeX: "LaTeX",
  LaTeXe: "LaTeX2e",
  BibTeX: "BibTeX",
};

/**
 * Remove the protective braces BibTeX uses to keep capitals (`{DNA}`) and turn the logo macros into
 * their names (`{\TeX}` → `TeX`). An escaped brace (`\{`) stays as written, and any other command keeps
 * its argument with the braces, so an unknown `\unknown{token}` is shown exactly as declared.
 */
function unprotect(raw: string): string {
  let out = "";
  for (let index = 0; index < raw.length; index += 1) {
    const character = raw[index] as string;
    if (character === "\\") {
      const name = /^[A-Za-z]+/.exec(raw.slice(index + 1))?.[0];
      if (name === undefined) {
        out += character + (raw[index + 1] ?? "");
        index += 1;
        continue;
      }
      index += name.length;
      const logo = LATEX_LOGOS[name];
      if (logo !== undefined) {
        out += logo;
        continue;
      }
      out += `\\${name}`;
      const argument = raw[index + 1] === "{" ? readBraced(raw, index + 1) : undefined;
      if (argument !== undefined) {
        out += `{${argument.value}}`;
        index = argument.next - 1;
      }
      continue;
    }
    if (character === "{" || character === "}") continue;
    out += character;
  }
  return out;
}

/** A text field as a person reads it: accents decoded, protective braces and logo macros removed. */
function textField(fields: ReadonlyMap<string, string>, name: string): string | undefined {
  const value = declared(fields, name);
  return value === undefined ? undefined : printed(unprotect(latexLetters(value)));
}

/** The quotes, the dashes and the spaces that TeX writes with other signs, as they are printed. */
const printed = (text: string): string =>
  text
    // An address is as it is written.
    .split(/(\\(?:url|href)\{[^}]*\}|https?:\/\/[^\s{}]+)/)
    .map((part, at) => (at % 2 === 1 ? part : inPrint(part)))
    .join("");
const inPrint = (text: string): string =>
  text
    .replace(/``/g, "“")
    .replace(/''/g, "”")
    .replace(/(?<!\\)`([^`]*?)'(?![\p{L}\p{N}])/gu, "‘$1’")
    .replace(/---/g, "—")
    .replace(/(?<!-)--(?!-)/g, "–")
    .replace(/(?<!\\)~/g, " ");

function mapFields(
  type: string,
  fields: ReadonlyMap<string, string>,
): ReturnType<typeof compactFields> {
  const author = declared(fields, "author");
  const keywords = declared(fields, "keywords");
  const eprint = declared(fields, "eprint");
  const isArxiv = declared(fields, "archiveprefix")?.toLowerCase() === "arxiv";
  return compactFields({
    title: textField(fields, "title"),
    authors: author === undefined ? undefined : bibtexAuthors(author),
    year: declared(fields, "year"),
    container: textField(fields, "journal") ?? textField(fields, "booktitle"),
    doi: declared(fields, "doi"),
    arxiv: declared(fields, "arxiv") ?? (isArxiv ? eprint : undefined),
    isbn: declared(fields, "isbn"),
    url: declared(fields, "url"),
    keywords: keywords === undefined ? undefined : splitKeywords(keywords),
    abstract: declared(fields, "abstract"),
    volume: declared(fields, "volume"),
    pages: declared(fields, "pages"),
    publisher: textField(fields, "publisher"),
    issn: declared(fields, "issn"),
    language: declared(fields, "language"),
    comments: textField(fields, "note"),
    entryType: type,
  });
}

/** Ingest a BibTeX payload. Records problems; never throws. */
export function ingestBibtex(
  text: string,
  options: { readonly inputName?: string } = {},
): IngestResult {
  const macros: MacroTable = { values: new Map() };
  const entries: IngestedEntry[] = [];
  const problems: string[] = [];
  let index = 0;

  while (index < text.length) {
    const at = text.indexOf("@", index);
    if (at < 0) break;
    const header = /^@\s*([A-Za-z]+)\s*([{(])/.exec(text.slice(at));
    if (header === null) {
      index = at + 1;
      continue;
    }
    const type = (header[1] as string).toLowerCase();
    const open = header[2] as "{" | "(";
    const bodyStart = at + (header[0] as string).length;
    const end = findEntryEnd(text, bodyStart, open);
    if (end < 0) {
      problems.push(`unterminated entry at offset ${at} (${type})`);
      break;
    }
    const body = text.slice(bodyStart, end);
    const raw = text.slice(at, end + 1);
    index = end + 1;

    if (type === "comment" || type === "preamble") continue;
    if (type === "string") {
      const parsed = parseFields(body, macros);
      for (const [name, value] of parsed.fields) macros.values.set(name, value);
      continue;
    }

    const { key, rest } = splitKey(body);
    const parsed = parseFields(rest, macros);
    const fields = mapFields(type, parsed.fields);
    const title = fields.title as string | undefined;
    entries.push({
      position: entries.length,
      ...(key === undefined ? {} : { key }),
      raw,
      rawHash: hashText(raw),
      fields,
      problems: [...entryProblems(key, title), ...parsed.problems],
    });
  }

  return {
    format: "bibtex",
    adapterVersion: ADAPTER_VERSION.bibtex,
    ...(options.inputName === undefined ? {} : { inputName: options.inputName }),
    payloadHash: hashText(text),
    entries,
    problems,
  };
}
