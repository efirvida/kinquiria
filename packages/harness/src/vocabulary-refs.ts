/**
 * Citing a keyword, preferred term, theme or taxonomy from the project (ADR-0038 decision 5).
 *
 * ONE syntax, wikilinks with a prefix, so no reference can be mistaken for the other wikilinks in use
 * (`[[C-nnn]]` claims, `[[ref:<library>:<source>]]` sources):
 *   `[[kw:<library>/<keyword>]]`, `[[term:<library>/<id>]]`, `[[theme:<library>/<id>]]`, `[[taxonomy:<library>]]`,
 * each with an optional `|label`. ONE parser reads them in notes, canvases (text nodes) and manuscripts
 * (LaTeX, `%` comments left out), and in what a saved search says its words were chosen from; the scanners below only differ in how they get the text. A reference
 * that names no library, or a term or theme the library does not have, cites nothing and is reported by
 * `findBrokenCitations`: it is never dropped silently.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { listConcepts } from "./vocabulary.js";
import type { Citation, CitationPlace, CitationScanner, CitedKind } from "./vocabulary-index.js";
import { currentThemes } from "./vocabulary-taxonomy.js";

export interface VocabularyRef {
  readonly kind: CitedKind;
  readonly libraryId: string;
  /** A keyword's normal form; the id of a term or theme; `taxonomy` for a taxonomy. */
  readonly id: string;
  readonly raw: string;
}
export interface ParsedRefs {
  readonly refs: VocabularyRef[];
  /** References with the prefix but no usable library or id. */
  readonly malformed: string[];
}

const PREFIXES: Readonly<Record<string, CitedKind>> = {
  kw: "keyword",
  term: "term",
  theme: "theme",
  taxonomy: "taxonomy",
};
// A keyword is its own words, and "C#" or "#hashtag" is one: only an id ends at a `#`.
const REF =
  /\[\[(?:(kw):([^\]|]*)(?:\|[^\]]*)?|(term|theme|taxonomy):([^\]|#]*)(?:[|#][^\]]*)?)\]\]/g;

export function parseVocabularyRefs(text: string): ParsedRefs {
  const refs: VocabularyRef[] = [];
  const malformed: string[] = [];
  for (const match of text.matchAll(REF)) {
    const raw = match[0];
    const kind = PREFIXES[match[1] ?? match[3] ?? ""];
    const body = (match[2] ?? match[4] ?? "").trim();
    if (kind === undefined) continue;
    if (kind === "taxonomy") {
      if (body === "" || body.includes("/")) malformed.push(raw);
      else refs.push({ kind, libraryId: body, id: "taxonomy", raw });
      continue;
    }
    const slash = body.indexOf("/");
    const libraryId = slash < 0 ? "" : body.slice(0, slash).trim();
    const rawId = slash < 0 ? "" : body.slice(slash + 1).trim();
    const id = kind === "keyword" ? normalizeKeyword(rawId) : rawId;
    if (libraryId === "" || id === "") malformed.push(raw);
    else refs.push({ kind, libraryId, id, raw });
  }
  return { refs, malformed };
}

interface Library {
  readonly id: string;
  readonly root: string;
}
export type BrokenReason = "unknown_library" | "unknown_id" | "malformed";
export interface BrokenCitation {
  readonly raw: string;
  readonly reason: BrokenReason;
  readonly place: CitationPlace;
}

/** What one place holds: the text the references are read from. */
interface PlaceKind {
  readonly kind: CitationPlace["kind"];
  readonly extensions: readonly string[];
  text(source: string): string;
  /** The one folder where these are, relative to the project; without one they are anywhere in it. */
  folder?(): string;
  /** What a person calls it; without it, the name of the file. */
  name?(source: string): string | undefined;
}

const canvasText = (source: string): string => {
  try {
    const nodes = (JSON.parse(source) as { nodes?: { type?: string; text?: unknown }[] }).nodes;
    return (nodes ?? [])
      .filter((node) => node.type === "text" && typeof node.text === "string")
      .map((node) => node.text as string)
      .join("\n");
  } catch {
    return "";
  }
};
const latexText = (source: string): string =>
  source
    .split(/\r?\n/)
    .map((line) => line.replace(/(?<!\\)%.*$/, ""))
    .join("\n");

const savedSearchOf = (source: string): { name?: string; cites?: string[]; removed?: boolean } => {
  try {
    return JSON.parse(source) as object;
  } catch {
    return {};
  }
};

const PLACES: readonly PlaceKind[] = [
  { kind: "note", extensions: [".md", ".markdown"], text: (source) => source },
  { kind: "map", extensions: [".canvas"], text: canvasText },
  { kind: "manuscript", extensions: [".tex"], text: latexText },
  {
    kind: "saved-search",
    extensions: [".json"],
    folder: () => `${layoutRelative("discover")}/saved`,
    // A search that was removed stays as a mark of its number, and names nothing.
    text: (source) => {
      const { cites = [], removed } = savedSearchOf(source);
      return removed === true ? "" : cites.map((ref) => `[[${ref}]]`).join("\n");
    },
    name: (source) => savedSearchOf(source).name,
  },
];

const MAX_FILES = 20_000;
const MAX_BYTES = 8 * 1024 * 1024;
const skipped = (name: string) => name.startsWith(".") || name === "node_modules";

/** The project files of one kind of place, relative to the workspace, in a stable order. Symlinks are not followed. */
function filesOf(workspace: string, place: PlaceKind): string[] {
  const found: string[] = [];
  const walk = (relative: string) => {
    let names: import("node:fs").Dirent[];
    try {
      names = readdirSync(join(workspace, relative), { withFileTypes: true });
    } catch {
      return;
    }
    // Of a library, only its notes are read by people: its records and its ledger are thousands of files and name nothing.
    const library = names.some(({ name }) => name === "library.json");
    for (const entry of names.sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= MAX_FILES || skipped(entry.name)) continue;
      if (library && (entry.name === "library" || entry.name === "ledger")) continue;
      const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && place.extensions.includes(extname(entry.name).toLowerCase()))
        found.push(path);
    }
  };
  walk(place.folder?.() ?? "");
  // The notes are in the application's hidden folder, which the walk above skips: they are walked by name.
  if (place.kind === "note") walk(layoutRelative("notes"));
  return found;
}

function readPlace(workspace: string, path: string): string | undefined {
  try {
    const full = join(workspace, path);
    return statSync(full).size > MAX_BYTES ? undefined : readFileSync(full, "utf8");
  } catch {
    return undefined;
  }
}

/** Every reference in the project, read once, each with where it is and whether it names something that exists. */
function references(
  workspace: string,
  libraries: readonly Library[],
  place: PlaceKind,
): { citation: Citation | undefined; broken: BrokenCitation | undefined }[] {
  const terms = new Map<string, Set<string>>();
  const themes = new Map<string, Set<string>>();
  const idsOf = (library: Library) => {
    if (!terms.has(library.id)) {
      terms.set(library.id, new Set(listConcepts(library.root).map((c) => c.id)));
      themes.set(library.id, new Set(currentThemes(library.root).map((t) => t.id)));
    }
  };
  const out: { citation: Citation | undefined; broken: BrokenCitation | undefined }[] = [];
  for (const path of filesOf(workspace, place)) {
    const source = readPlace(workspace, path);
    if (source === undefined) continue;
    const where: CitationPlace = {
      kind: place.kind,
      label: place.name?.(source) ?? path.slice(path.lastIndexOf("/") + 1),
      path,
    };
    const { refs, malformed } = parseVocabularyRefs(place.text(source));
    for (const raw of malformed)
      out.push({ citation: undefined, broken: { raw, reason: "malformed", place: where } });
    for (const ref of refs) {
      const library = libraries.find((l) => l.id === ref.libraryId);
      if (library === undefined) {
        out.push({
          citation: undefined,
          broken: { raw: ref.raw, reason: "unknown_library", place: where },
        });
        continue;
      }
      idsOf(library);
      const known =
        ref.kind === "term"
          ? terms.get(library.id)?.has(ref.id)
          : ref.kind === "theme"
            ? themes.get(library.id)?.has(ref.id)
            : true;
      out.push(
        known
          ? {
              citation: { libraryId: ref.libraryId, kind: ref.kind, id: ref.id, place: where },
              broken: undefined,
            }
          : {
              citation: undefined,
              broken: { raw: ref.raw, reason: "unknown_id", place: where },
            },
      );
    }
  }
  return out;
}

const scannerOf = (place: PlaceKind): CitationScanner => ({
  watch: (workspace) => filesOf(workspace, place),
  scan: (workspace, libraries) =>
    references(workspace, libraries, place).flatMap((r) =>
      r.citation === undefined ? [] : [r.citation],
    ),
});

/** The scanners of the places that hold a reference today: notes, maps (canvases), manuscripts and saved searches. */
export const VOCABULARY_SCANNERS: readonly CitationScanner[] = PLACES.map(scannerOf);

/** The references that cite nothing, with where they are, so the person can mend them. */
export function findBrokenCitations(
  workspace: string,
  libraries: readonly Library[],
): BrokenCitation[] {
  return PLACES.flatMap((place) => references(workspace, libraries, place)).flatMap((r) =>
    r.broken === undefined ? [] : [r.broken],
  );
}
