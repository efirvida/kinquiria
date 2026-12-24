/**
 * The project's references by id (ADR-0063; ADR-0068 decision 1), from the notes that `note-files.ts` of the harness lists:
 * the project's own, private or public, and the public ones other projects shared in its libraries.
 */
import type { Reference } from "@kinquiria/core";
import { listNotes, type NoteLibrary, referenceNotes } from "@kinquiria/harness";

export interface ReferenceIndex {
  (id: string): Reference | undefined;
  /** The words of the note the reference is, as Markdown. */
  words?(id: string): string | undefined;
}

export const listReferences = (
  projectDir: string,
  libraries: readonly NoteLibrary[] = [],
): Reference[] => listNotes(projectDir, libraries).map(({ reference }) => reference);

export function readReferences(
  projectDir: string,
  libraries: readonly NoteLibrary[] = [],
): ReferenceIndex {
  const find = referenceNotes(projectDir, libraries);
  return Object.assign((id: string) => find(id)?.reference, {
    words: (id: string) => find(id)?.body,
  });
}
