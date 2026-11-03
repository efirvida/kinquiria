/** The note-tag protocol schemas (ADR-0030). Browser-safe: no Node or harness import. */
import { array, int, nonEmpty, object } from "./schema.js";

const counted = object({ label: nonEmpty(), count: int() });

export const NOTES_TAG_METHODS = {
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
