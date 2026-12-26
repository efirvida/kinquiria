/**
 * The project's references by id (ADR-0063; ADR-0068 decision 1), from the notes that `note-files.ts` of the harness lists:
 * the project's own, private or public, and the public ones other projects shared in its libraries. A figure or a table that
 * was kept is one too, with or without a note about it.
 */
import { layoutRelative, type Reference } from "@kinquiria/core";
import { listNotes, type NoteLibrary, referenceNotes } from "@kinquiria/harness";
import { keptReference, listArtifacts } from "./notebook-notes.js";

export interface ReferenceIndex {
  (id: string): Reference | undefined;
  /** The words of the note the reference is, as Markdown. */
  words?(id: string): string | undefined;
}

/** The figures and tables kept with no note about them: each is a reference all the same (`keptReference`). */
function keptAlone(projectDir: string, noted: readonly Reference[]): Reference[] {
  const files = new Set(
    noted.flatMap((one) =>
      one.type === "figure" || one.type === "table" ? [one.anchor.artifact] : [],
    ),
  );
  return listArtifacts(projectDir).flatMap((record) => {
    if (files.has(layoutRelative("keptOutputs", record.file))) return [];
    const reference = keptReference(projectDir, record);
    return reference === undefined ? [] : [reference];
  });
}

export function listReferences(
  projectDir: string,
  libraries: readonly NoteLibrary[] = [],
): Reference[] {
  const noted = listNotes(projectDir, libraries).map(({ reference }) => reference);
  return [...noted, ...keptAlone(projectDir, noted)];
}

export function readReferences(
  projectDir: string,
  libraries: readonly NoteLibrary[] = [],
): ReferenceIndex {
  const find = referenceNotes(projectDir, libraries);
  let kept: readonly Reference[] | undefined;
  return Object.assign(
    (id: string) => {
      const noted = find(id)?.reference;
      if (noted !== undefined) return noted;
      kept ??= listReferences(projectDir, libraries);
      return kept.find((one) => one.id === id);
    },
    { words: (id: string) => find(id)?.body },
  );
}
