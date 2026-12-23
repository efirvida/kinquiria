/** The note protocol schemas: tag suggestions (ADR-0030) and the list of notes (ADR-0067 d.4). Browser-safe: no Node or harness import. */
import { array, int, nonEmpty, nullable, object, oneOf, record, str } from "./schema.js";

const counted = object({ label: nonEmpty(), count: int() });

export const NOTES_TAG_METHODS = {
  /**
   * The Markdown files of the project's notes folder, one level, by name. The notes are in the application's
   * hidden folder (ADR-0067 d.4), so the Files tree does not list them; this is how a view lists them. `path` is
   * project-relative, as every method takes it (`files.read`). `origin` says where the note lives, from the `type` of
   * its reference (ADR-0063): a passage of a source, a notebook's cell, figure or table, or free. `uses`: how many
   * maps have it on a canvas and other notes link to it. `tags`: the tags of its front matter, as written.
   */
  "notes.list": {
    params: object({}),
    result: object({
      notes: array(
        object({
          path: nonEmpty(),
          name: nonEmpty(),
          origin: oneOf(["free", "source", "cell"]),
          uses: int(),
          tags: array(str()),
        }),
      ),
    }),
  },
  /**
   * One note, whole, by a `path` that `notes.list` gave: its text with its front matter, the `revision` to write it back
   * at, its tags, when the file last changed, where each `[[Target]]` of its text goes (the path of the note, or `null`
   * when none has that file name or title), and what puts it to use. The notes are in the application's hidden folder,
   * which the generic file methods refuse (ADR-0067 d.7). A note larger than 512 KiB is refused.
   */
  "notes.read": {
    params: object({ path: nonEmpty() }),
    result: object({
      text: str(),
      revision: nonEmpty(),
      tags: array(str()),
      updated: nonEmpty(),
      links: record(nullable(nonEmpty())),
      backlinks: array(
        object({ kind: oneOf(["map", "note"]), path: nonEmpty(), title: nonEmpty() }),
      ),
    }),
  },
  /**
   * Replaces a note at the `baseRevision` it was read at (`conflict` with the file's revision when it changed since, like
   * `files.write`). Only a note of the notes folder; at most 512 KiB. A note whose front matter is a reference
   * (ADR-0063) stays one, with the same id.
   */
  "notes.write": {
    params: object({ path: nonEmpty(), text: str(), baseRevision: nonEmpty() }),
    result: object({ revision: nonEmpty() }),
  },
  /**
   * A new free note (a reference of type `note`, made by the person) whose first line is its title, in a file named
   * from the title; a name that is taken gets `-2`, `-3`. The title is one line of at most 120 characters.
   */
  "notes.create": {
    params: object({ title: nonEmpty() }),
    result: object({ path: nonEmpty(), revision: nonEmpty() }),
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
