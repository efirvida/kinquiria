/**
 * The derived SQLite index of the vocabulary and of the project's keywords (ADR-0039).
 *
 * ONE database per project, `<workspace>/.workbench/project-index.sqlite`, in the project's derived-data
 * area beside the retrieval indexes, never inside a library (a library may be read-only and shared; each
 * project that reads it indexes it again). Tables, every one keyed by library id where it concerns a library:
 *   - `term`, `term_form`, `theme`, `theme_form`, `theme_term`: the preferred terms and themes of each library
 *     on the path with the keyword normal forms each contains (a theme's Includes only, a term expanded to
 *     all its variants), from the library's `vocabulary/concepts.jsonl` and `vocabulary/taxonomy.jsonl`;
 *   - `selection`: the project's selection, from its log;
 *   - `cited`: every keyword, term and theme that something in the project refers to, directly or through a
 *     term, theme or taxonomy that contains it (ADR-0038 decision 5), from the citation scanners.
 * Counts are queries over these tables.
 *
 * The files are the truth; this is never written by hand and is safe to delete. `state` records the
 * fingerprint each part was built from: a part whose fingerprint changed is rebuilt, a schema change or a
 * file that cannot be read replaces the whole database.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { layoutRelative } from "@kinquiria/core";
import { workspacePath } from "./pdf.js";
import { listSelection, type SelectionKind, type SelectionRef } from "./project-selection.js";
import { listConcepts } from "./vocabulary.js";
import { VOCABULARY_SCANNERS } from "./vocabulary-refs.js";
import { currentThemes } from "./vocabulary-taxonomy.js";

const SCHEMA = "1";
const MAX_WATCHED = 50_000;

/** What a citation can name. `taxonomy` is the whole taxonomy of a library; its id is `taxonomy`. */
export type CitedKind = "keyword" | "term" | "theme" | "taxonomy";
export interface CitationPlace {
  readonly kind: "note" | "map" | "manuscript" | "discover-query" | "saved-search";
  readonly label: string;
  /** Relative to the project. */
  readonly path: string;
}
export interface Citation {
  readonly libraryId: string;
  readonly kind: CitedKind;
  readonly id: string;
  readonly place: CitationPlace;
}
/**
 * Finds the references one kind of place holds. `watch` are the project paths whose change makes the index
 * stale, or the way to list them when the files are not known in advance.
 */
export interface CitationScanner {
  readonly watch: readonly string[] | ((workspace: string) => readonly string[]);
  scan(workspace: string, libraries: readonly { id: string; root: string }[]): Citation[];
}
/**
 * The places that hold a reference to a keyword, term, theme or taxonomy: notes, canvases and manuscripts,
 * by the wikilinks of `vocabulary-refs.ts`. A Discover query or saved search keeps no reference (the
 * Discover store holds query text only), so those places stay in the gaps until one does.
 */
export const CITATION_SCANNERS: readonly CitationScanner[] = VOCABULARY_SCANNERS;
export const CITATION_GAPS = [
  {
    place: "discover-query",
    reason: "a query is plain text and keeps no reference to a keyword or term",
  },
  { place: "saved-search", reason: "a saved search stores its query text only" },
  { place: "keyword-map", reason: "saved keyword maps are not stored by the project" },
] as const;

export interface InProject {
  readonly selected: boolean;
  readonly cited: readonly CitationPlace[];
}
export interface MembershipCounts {
  readonly selected: number;
  /** Cited and not selected. */
  readonly cited: number;
  readonly inProject: number;
}
export interface ProjectMembership {
  keyword(libraryId: string, form: string): InProject;
  term(libraryId: string, id: string): InProject;
  theme(libraryId: string, id: string): InProject;
  /** Everything cited, with where. */
  citedItems(): { libraryId: string; kind: SelectionKind; id: string; cited: CitationPlace[] }[];
  counts(libraryId?: string): Record<SelectionKind, MembershipCounts>;
  close(): void;
}

interface LibraryHandle {
  readonly id: string;
  readonly root: string;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** The project's one derived database. */
export function projectIndexPath(workspace: string): string {
  return workspacePath(workspace, layoutRelative("projectIndex"));
}

const stamp = (path: string): string => {
  try {
    const stat = statSync(path, { bigint: true });
    return `${stat.size}:${stat.mtimeNs}`;
  } catch {
    return "-";
  }
};
const libraryFingerprint = (library: LibraryHandle): string =>
  [
    library.root,
    ...["vocabulary/concepts.jsonl", "vocabulary/taxonomy.jsonl"].map((file) =>
      stamp(join(library.root, file)),
    ),
  ].join("|");

const TABLES = `
  CREATE TABLE state (part TEXT PRIMARY KEY, fingerprint TEXT NOT NULL);
  CREATE TABLE term (library_id TEXT NOT NULL, id TEXT NOT NULL, label TEXT NOT NULL);
  CREATE TABLE term_form (library_id TEXT NOT NULL, term_id TEXT NOT NULL, form TEXT NOT NULL);
  CREATE TABLE theme (library_id TEXT NOT NULL, id TEXT NOT NULL, label TEXT NOT NULL);
  CREATE TABLE theme_form (library_id TEXT NOT NULL, theme_id TEXT NOT NULL, form TEXT NOT NULL);
  CREATE TABLE theme_term (library_id TEXT NOT NULL, theme_id TEXT NOT NULL, term_id TEXT NOT NULL);
  CREATE TABLE selection (library_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL);
  CREATE TABLE cited (
    library_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
    place_kind TEXT NOT NULL, place_label TEXT NOT NULL, place_path TEXT NOT NULL
  );
  CREATE INDEX term_form_by_term ON term_form (library_id, term_id);
  CREATE INDEX theme_form_by_theme ON theme_form (library_id, theme_id);
  CREATE INDEX theme_term_by_theme ON theme_term (library_id, theme_id);
  CREATE INDEX selection_by_item ON selection (library_id, kind, id);
  CREATE INDEX cited_by_item ON cited (library_id, kind, id);
`;

/** Open the project's database, or replace it when it is from another schema or cannot be read. */
function openDatabase(path: string): DatabaseSync {
  mkdirSync(join(path, ".."), { recursive: true });
  if (existsSync(path)) {
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(path);
      const row = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as
        | { value: string }
        | undefined;
      if (row?.value === SCHEMA) return db;
    } catch {
      /* unreadable or not ours: replaced below */
    }
    try {
      db?.close();
    } catch {
      /* already unusable */
    }
    for (const suffix of ["", "-wal", "-shm", "-journal"])
      rmSync(`${path}${suffix}`, { force: true });
  }
  const db = new DatabaseSync(path);
  db.exec("BEGIN");
  try {
    db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    db.exec(TABLES);
    db.prepare("INSERT INTO meta (key, value) VALUES ('schema', ?)").run(SCHEMA);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    rmSync(path, { force: true });
    throw error;
  }
  return db;
}

/** One library's terms and themes, with the keyword forms each contains. */
function indexLibrary(db: DatabaseSync, library: LibraryHandle): void {
  for (const table of ["term", "term_form", "theme", "theme_form", "theme_term"])
    db.prepare(`DELETE FROM ${table} WHERE library_id = ?`).run(library.id);
  const concepts = listConcepts(library.root);
  const addTerm = db.prepare("INSERT INTO term (library_id, id, label) VALUES (?, ?, ?)");
  const addTermForm = db.prepare(
    "INSERT INTO term_form (library_id, term_id, form) VALUES (?, ?, ?)",
  );
  for (const concept of concepts) {
    addTerm.run(library.id, concept.id, concept.preferredLabel);
    for (const form of concept.forms) addTermForm.run(library.id, concept.id, form);
  }
  const addTheme = db.prepare("INSERT INTO theme (library_id, id, label) VALUES (?, ?, ?)");
  const addThemeForm = db.prepare(
    "INSERT INTO theme_form (library_id, theme_id, form) VALUES (?, ?, ?)",
  );
  const addThemeTerm = db.prepare(
    "INSERT INTO theme_term (library_id, theme_id, term_id) VALUES (?, ?, ?)",
  );
  for (const theme of currentThemes(library.root)) {
    addTheme.run(library.id, theme.id, theme.label);
    const forms = new Set<string>();
    const terms = new Set<string>();
    // Includes only: Excludes keep sources out and bring nothing in (ADR-0038 decision 5).
    for (const entry of theme.includes) {
      const concept =
        concepts.find((c) => c.id === entry) ?? concepts.find((c) => c.forms.includes(entry));
      if (concept === undefined) forms.add(entry);
      else {
        terms.add(concept.id);
        for (const form of concept.forms) forms.add(form);
      }
    }
    for (const form of forms) addThemeForm.run(library.id, theme.id, form);
    for (const term of terms) addThemeTerm.run(library.id, theme.id, term);
  }
}

const column = (db: DatabaseSync, sql: string, ...params: string[]): string[] =>
  (db.prepare(sql).all(...params) as Record<string, string>[]).map(
    (row) => Object.values(row)[0] as string,
  );

const citedKey = (libraryId: string, kind: SelectionKind, id: string) =>
  `${libraryId}\u0000${kind}\u0000${id}`;
const placeKey = (place: CitationPlace) => `${place.kind}\u0000${place.path}\u0000${place.label}`;

function watchedStamps(workspace: string, scanners: readonly CitationScanner[]): string {
  const parts: string[] = [];
  let count = 0;
  const walk = (relative: string) => {
    const full = workspacePath(workspace, relative);
    if (!existsSync(full) || ++count > MAX_WATCHED) return;
    parts.push(`${relative}=${stamp(full)}`);
    if (statSync(full).isDirectory())
      for (const name of readdirSync(full).sort()) walk(join(relative, name));
  };
  scanners.forEach((scanner, index) => {
    parts.push(`scanner${index}`);
    for (const path of typeof scanner.watch === "function"
      ? scanner.watch(workspace)
      : scanner.watch)
      walk(path);
  });
  return hash(parts.join("\n"));
}

/** Bring every part of the database up to the files it is built from; a part that is current is not touched. */
function sync(
  db: DatabaseSync,
  workspace: string,
  libraries: readonly LibraryHandle[],
  scanners: readonly CitationScanner[],
): void {
  const states = new Map(
    (
      db.prepare("SELECT part, fingerprint FROM state").all() as {
        part: string;
        fingerprint: string;
      }[]
    ).map((row) => [row.part, row.fingerprint]),
  );
  const put = db.prepare("INSERT OR REPLACE INTO state (part, fingerprint) VALUES (?, ?)");
  db.exec("BEGIN");
  try {
    let vocabularyChanged = false;
    const onPath = new Set(libraries.map((library) => `library:${library.id}`));
    for (const part of states.keys())
      if (part.startsWith("library:") && !onPath.has(part)) {
        const id = part.slice("library:".length);
        for (const table of ["term", "term_form", "theme", "theme_form", "theme_term"])
          db.prepare(`DELETE FROM ${table} WHERE library_id = ?`).run(id);
        db.prepare("DELETE FROM state WHERE part = ?").run(part);
        vocabularyChanged = true;
      }
    for (const library of libraries) {
      const part = `library:${library.id}`;
      const fingerprint = libraryFingerprint(library);
      if (states.get(part) === fingerprint) continue;
      indexLibrary(db, library);
      put.run(part, fingerprint);
      vocabularyChanged = true;
    }

    const selectionStamp = stamp(
      workspacePath(workspace, layoutRelative("selection", "selection.jsonl")),
    );
    if (states.get("selection") !== selectionStamp) {
      db.exec("DELETE FROM selection");
      const add = db.prepare("INSERT INTO selection (library_id, kind, id) VALUES (?, ?, ?)");
      for (const item of listSelection(workspace)) add.run(item.libraryId, item.kind, item.id);
      put.run("selection", selectionStamp);
    }

    // What is cited depends on the places and on the vocabulary it is expanded through.
    const citedFingerprint = hash(
      [
        ...libraries.map((l) => `${l.id}=${libraryFingerprint(l)}`),
        watchedStamps(workspace, scanners),
      ].join("\n"),
    );
    if (vocabularyChanged || states.get("cited") !== citedFingerprint) {
      db.exec("DELETE FROM cited");
      const add = db.prepare(
        "INSERT INTO cited (library_id, kind, id, place_kind, place_label, place_path) VALUES (?, ?, ?, ?, ?, ?)",
      );
      const seen = new Set<string>();
      const cite = (libraryId: string, kind: SelectionKind, id: string, place: CitationPlace) => {
        const key = `${citedKey(libraryId, kind, id)}\u0000${placeKey(place)}`;
        if (seen.has(key)) return;
        seen.add(key);
        add.run(libraryId, kind, id, place.kind, place.label, place.path);
      };
      for (const scanner of scanners)
        for (const { libraryId, kind, id, place } of scanner.scan(workspace, libraries)) {
          const known = libraries.some((library) => library.id === libraryId);
          if (kind === "keyword") cite(libraryId, "keyword", id, place);
          else if (kind === "term") {
            cite(libraryId, "term", id, place);
            if (known)
              for (const form of column(
                db,
                "SELECT form FROM term_form WHERE library_id = ? AND term_id = ?",
                libraryId,
                id,
              ))
                cite(libraryId, "keyword", form, place);
          } else if (kind === "theme") {
            cite(libraryId, "theme", id, place);
            if (known) {
              for (const form of column(
                db,
                "SELECT form FROM theme_form WHERE library_id = ? AND theme_id = ?",
                libraryId,
                id,
              ))
                cite(libraryId, "keyword", form, place);
              for (const term of column(
                db,
                "SELECT term_id FROM theme_term WHERE library_id = ? AND theme_id = ?",
                libraryId,
                id,
              ))
                cite(libraryId, "term", term, place);
            }
          } else if (known) {
            for (const theme of column(db, "SELECT id FROM theme WHERE library_id = ?", libraryId))
              cite(libraryId, "theme", theme, place);
            for (const form of column(
              db,
              "SELECT DISTINCT form FROM theme_form WHERE library_id = ?",
              libraryId,
            ))
              cite(libraryId, "keyword", form, place);
            for (const term of column(
              db,
              "SELECT DISTINCT term_id FROM theme_term WHERE library_id = ?",
              libraryId,
            ))
              cite(libraryId, "term", term, place);
          }
        }
      put.run("cited", citedFingerprint);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function openProjectMembership(options: {
  workspace: string;
  libraries: readonly LibraryHandle[];
  scanners?: readonly CitationScanner[];
  /** Selected through another store (the older project keywords), counted with the selection. */
  extraSelected?: readonly SelectionRef[];
}): ProjectMembership {
  const { workspace, libraries } = options;
  const path = projectIndexPath(workspace);
  const scanners = options.scanners ?? CITATION_SCANNERS;
  let project = openDatabase(path);
  try {
    sync(project, workspace, libraries, scanners);
  } catch {
    // A half-built or locked database is replaced, not repaired.
    project.close();
    for (const suffix of ["", "-wal", "-shm", "-journal"])
      rmSync(`${path}${suffix}`, { force: true });
    project = openDatabase(path);
    sync(project, workspace, libraries, scanners);
  }

  const selected = new Set([
    ...(
      project.prepare("SELECT library_id, kind, id FROM selection").all() as {
        library_id: string;
        kind: SelectionKind;
        id: string;
      }[]
    ).map((row) => citedKey(row.library_id, row.kind, row.id)),
    ...(options.extraSelected ?? []).map((ref) => citedKey(ref.libraryId, ref.kind, ref.id)),
  ]);
  const lookup = project.prepare(
    "SELECT DISTINCT place_kind, place_label, place_path FROM cited WHERE library_id = ? AND kind = ? AND id = ? ORDER BY place_path, place_label",
  );
  const placesOf = (libraryId: string, kind: SelectionKind, id: string): CitationPlace[] =>
    (
      lookup.all(libraryId, kind, id) as {
        place_kind: CitationPlace["kind"];
        place_label: string;
        place_path: string;
      }[]
    ).map((row) => ({ kind: row.place_kind, label: row.place_label, path: row.place_path }));
  const view =
    (kind: SelectionKind) =>
    (libraryId: string, id: string): InProject => ({
      selected: selected.has(citedKey(libraryId, kind, id)),
      cited: placesOf(libraryId, kind, id),
    });
  const itemsCited = (): { libraryId: string; kind: SelectionKind; id: string }[] =>
    (
      project
        .prepare("SELECT DISTINCT library_id, kind, id FROM cited ORDER BY library_id, kind, id")
        .all() as { library_id: string; kind: SelectionKind; id: string }[]
    ).map((row) => ({ libraryId: row.library_id, kind: row.kind, id: row.id }));

  return {
    keyword: view("keyword"),
    term: view("term"),
    theme: view("theme"),
    citedItems: () =>
      itemsCited().map((item) => ({
        ...item,
        cited: placesOf(item.libraryId, item.kind, item.id),
      })),
    counts(libraryId) {
      const inScope = (id: string) => libraryId === undefined || id === libraryId;
      const out = {} as Record<SelectionKind, MembershipCounts>;
      const cited = itemsCited();
      for (const kind of ["keyword", "term", "theme"] as const) {
        const chosen = new Set<string>();
        for (const key of selected) {
          const [lib, k, id] = key.split("\u0000");
          if (k === kind && inScope(lib ?? "")) chosen.add(`${lib}\u0000${id}`);
        }
        const only = cited.filter(
          (item) =>
            item.kind === kind &&
            inScope(item.libraryId) &&
            !chosen.has(`${item.libraryId}\u0000${item.id}`),
        ).length;
        out[kind] = { selected: chosen.size, cited: only, inProject: chosen.size + only };
      }
      return out;
    },
    close() {
      project.close();
    },
  };
}
