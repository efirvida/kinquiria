/**
 * Where the notes of a project are (ADR-0063, amendment on private and public notes). A private note is a file of the
 * project's notes folder. A public one is a file of `<library root>/notes/`, moved there when it was shared, and named
 * `<reference id>.<the name it had>`: the project that shared it still finds it at the address it always had, so nothing
 * that points at it changes. The other projects of the library read it, cite it by its id and copy it.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { layoutPath, parseNote, type Reference } from "@kinquiria/core";
import { readProject } from "./project.js";

export interface NoteLibrary {
  readonly id: string;
  readonly root: string;
}
export interface NoteFile {
  /** The file name the note has in its project, which is its address there. */
  readonly name: string;
  /** Where it is on disk. */
  readonly file: string;
  /** The library that holds it, when it is public. */
  readonly libraryId?: string;
}
export interface PublicNote extends NoteFile {
  readonly libraryId: string;
  readonly reference: Reference;
  readonly body: string;
}

const PUBLIC_NAME = /^(R-[0-9a-f]{8})\.(.+\.md)$/i;

export const publicNotesDir = (libraryRoot: string): string => join(libraryRoot, "notes");
/** The file of a public note: its id tells apart two notes that two projects gave one name. */
export const publicNoteFile = (libraryRoot: string, id: string, name: string): string =>
  join(publicNotesDir(libraryRoot), `${id}.${name}`);

/** The id a note says it was made in: the project's, or its folder's name when it has none. */
export function projectIdOf(projectDir: string): string {
  try {
    const id: unknown = readProject(projectDir)?.project.id;
    if (typeof id === "string" && id.trim() !== "") return id;
  } catch {
    /* a broken descriptor is for others to report */
  }
  return basename(projectDir);
}

/** The Markdown files directly in a folder, by name; a link is not a note. */
function markdownIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

/** Every public note of these libraries. A file that is not a note, or whose name says another id, is not one. */
export function publicNotes(libraries: readonly NoteLibrary[]): PublicNote[] {
  return libraries.flatMap(({ id: libraryId, root }) =>
    markdownIn(publicNotesDir(root)).flatMap((entry): PublicNote[] => {
      const [, id, name] = PUBLIC_NAME.exec(entry) ?? [];
      if (id === undefined || name === undefined) return [];
      const file = join(publicNotesDir(root), entry);
      try {
        const parsed = parseNote(readFileSync(file, "utf8"));
        if (!("note" in parsed) || parsed.note.reference.id !== id) return [];
        return [{ libraryId, name, file, ...parsed.note }];
      } catch {
        return [];
      }
    }),
  );
}

/** The public notes this project shared, or the ones the others did. */
export const publicNotesOf = (
  projectDir: string,
  libraries: readonly NoteLibrary[],
  whose: "this project" | "others",
): PublicNote[] => {
  const project = projectIdOf(projectDir);
  return publicNotes(libraries).filter(
    ({ reference }) => (reference.origin.project === project) === (whose === "this project"),
  );
};

/** Every note of the project, private and shared, by its file name. The project's folder wins over a shared one of its name. */
export function noteFiles(projectDir: string, libraries: readonly NoteLibrary[]): NoteFile[] {
  const dir = layoutPath(projectDir, "notes");
  const own: NoteFile[] = markdownIn(dir).map((name) => ({ name, file: join(dir, name) }));
  const held = new Set(own.map(({ name }) => name));
  const shared = publicNotesOf(projectDir, libraries, "this project")
    .filter(({ name }) => !held.has(name))
    .map(({ name, file, libraryId }) => ({ name, file, libraryId }));
  return [...own, ...shared].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The file of one note of the project, wherever it is; undefined when it has no such note. */
export function noteFile(
  projectDir: string,
  libraries: readonly NoteLibrary[],
  name: string,
): NoteFile | undefined {
  return noteFiles(projectDir, libraries).find((note) => note.name === name);
}

export interface HeldNote {
  readonly reference: Reference;
  readonly body: string;
  /** The name of its file, when it is a note of this project. */
  readonly name?: string;
}

/**
 * Every reference the project can use with its note's words, in file-name order: its own notes, then the public ones other
 * projects shared, which it may cite. The first of two files with one id is the reference; a file that is not a note is none.
 */
export function listNotes(projectDir: string, libraries: readonly NoteLibrary[] = []): HeldNote[] {
  const held = new Map<string, HeldNote>();
  const add = (note: HeldNote) => {
    if (!held.has(note.reference.id)) held.set(note.reference.id, note);
  };
  for (const { name, file } of noteFiles(projectDir, libraries)) {
    try {
      const parsed = parseNote(readFileSync(file, "utf8"));
      if ("note" in parsed) add({ ...parsed.note, name });
    } catch {
      /* unreadable: not a reference */
    }
  }
  for (const { reference, body } of publicNotesOf(projectDir, libraries, "others"))
    add({ reference, body });
  return [...held.values()];
}

export function referenceNotes(
  projectDir: string,
  libraries: readonly NoteLibrary[] = [],
): (id: string) => HeldNote | undefined {
  const held = new Map(listNotes(projectDir, libraries).map((note) => [note.reference.id, note]));
  return (id) => held.get(id);
}
