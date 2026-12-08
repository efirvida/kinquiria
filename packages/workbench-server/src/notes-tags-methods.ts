/** The note protocol schemas: tag suggestions (ADR-0030) and the list of notes (ADR-0067 d.4). Browser-safe: no Node or harness import. */
import { array, int, nonEmpty, object, str } from "./schema.js";

const counted = object({ label: nonEmpty(), count: int() });

export const NOTES_TAG_METHODS = {
  /**
   * The Markdown files of the project's notes folder, one level, by name. The notes are in the application's
   * hidden folder (ADR-0067 d.4), so the Files tree does not list them; this is how a view lists them. `path` is
   * project-relative, as every method takes it (`files.read`).
   */
  "notes.list": {
    params: object({}),
    result: object({ notes: array(object({ path: nonEmpty(), name: nonEmpty() })) }),
  },
  /**
   * One note's Markdown, by a `path` that `notes.list` gave. The notes are in the application's hidden folder, which
   * the generic file methods refuse (ADR-0067 d.7), so a view reads a note here. Only the Markdown files of the notes
   * folder are read; the first 512 KiB of one larger than that.
   */
  "notes.read": {
    params: object({ path: nonEmpty() }),
    result: object({ text: str() }),
  },
  /**
   * What a person can tag a note with, for the tag field's completion. `used`: tags already on any
   * note or annotation of the project (count = notes), most used first. `keywords`: the project's
   * selected keywords and preferred terms (count = notes that already carry that label). `themes`: every
   * theme of the taxonomy of the project's libraries (not only the selected ones), one per label. Each list holds at most 200. Reads the project's files only.
   */
  "notes.tagSuggestions": {
    params: object({}),
    result: object({
      used: array(counted),
      keywords: array(counted),
      themes: array(object({ id: nonEmpty(), label: nonEmpty() })),
    }),
  },
} as const;
