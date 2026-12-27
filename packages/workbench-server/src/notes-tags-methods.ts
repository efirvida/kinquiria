/** The note protocol schemas: tag suggestions (ADR-0030) and the list of notes (ADR-0067 d.4). Browser-safe: no Node or harness import. */
import {
  array,
  bool,
  int,
  lit,
  nonEmpty,
  nullable,
  object,
  oneOf,
  record,
  str,
  variants,
} from "./schema.js";

const counted = object({ label: nonEmpty(), count: int() });

/** Where a note belongs: the passage, the cell, the file or the page it is anchored on; absent for a free note. */
const notePlace = object(
  { label: nonEmpty() },
  {
    /** The library reference it is on, and the page when it is on a passage. */
    ref: nonEmpty(),
    page: int(),
    /** The project file (a PDF, a notebook, a script's figure, a text) it is on. */
    file: nonEmpty(),
    cell: nonEmpty(),
    url: nonEmpty(),
  },
);
/** A tag the agent suggests for a note and a person has not decided (ADR-0030 decision 3). */
const suggestedTag = object({ id: nonEmpty(), label: nonEmpty() }, { reason: nonEmpty() });
const tagDecision = object({
  id: nonEmpty(),
  libraryId: nonEmpty(),
  decision: oneOf(["accept", "reject"]),
});
/** The library a note can be public in: the one its source is of. In a `read_only` one it cannot. */
const noteSharing = object({
  library: nonEmpty(),
  state: oneOf(["private", "public", "read_only"]),
});
const noteAuthor = oneOf(["person", "agent"]);
/** What puts a note to use: a map that has it on its canvas, another note that links to it, or a claim (`path` is its id) it is evidence of. */
/** `path`: of the file; of a claim and of a conversation, its id. */
const noteUse = object({
  kind: oneOf(["map", "note", "manuscript", "claim", "conversation"]),
  path: nonEmpty(),
  title: nonEmpty(),
});

export const NOTES_TAG_METHODS = {
  /**
   * The Markdown files of the project's notes folder, one level, by name. The notes are in the application's
   * hidden folder (ADR-0067 d.4), so the Files tree does not list them; this is how a view lists them. `path` is
   * project-relative, as every method takes it (`files.read`). `origin` says where the note lives, from the `type` of
   * its reference (ADR-0063): a passage of a source, a notebook's cell, figure or table, or free. `uses`: how many
   * maps have it on a canvas, other notes link to it and claims rest on it; `map`: the first of those maps. `links`: the paths of the notes its
   * own `[[Target]]`s go to, each once (the graph of notes, ADR-0030 decision 6). `text`: the words of the note, for the search, at most
   * 4000 characters. `updated`: when the file last changed.
   */
  "notes.list": {
    params: object({}),
    result: object({
      notes: array(
        object(
          {
            path: nonEmpty(),
            name: nonEmpty(),
            title: nonEmpty(),
            origin: oneOf(["free", "source", "cell"]),
            by: noteAuthor,
            tags: array(str()),
            text: str(),
            updated: nonEmpty(),
            uses: int(),
            links: array(nonEmpty()),
          },
          {
            place: notePlace,
            map: nonEmpty(),
            // What a manuscript names to have it (`manuscript.references`); absent for a note on what a manuscript cannot show.
            insert: object({
              kind: oneOf(["passage", "figure", "table", "note"]),
              id: nonEmpty(),
            }),
            suggested: array(suggestedTag),
            sharing: noteSharing,
          },
        ),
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
    result: object(
      {
        title: nonEmpty(),
        origin: oneOf(["free", "source", "cell"]),
        by: noteAuthor,
        text: str(),
        revision: nonEmpty(),
        tags: array(str()),
        updated: nonEmpty(),
        links: record(nullable(nonEmpty())),
        backlinks: array(noteUse),
      },
      { place: notePlace, quote: nonEmpty() },
    ),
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
   * from the title; a name that is taken gets `-2`, `-3`. The title is one line of at most 120 characters. `about` makes
   * it a reference to a project file (whole, or the lines or rows `from` to `to`, 1-based) or to a web page (ADR-0063).
   */
  "notes.create": {
    params: object(
      { title: nonEmpty() },
      {
        text: str(),
        tags: array(str()),
        about: variants("kind", {
          file: object({ path: nonEmpty() }, { from: int(), to: int() }),
          link: object({ url: nonEmpty() }),
        }),
      },
    ),
    result: object({ path: nonEmpty(), revision: nonEmpty() }),
  },
  /** Gives a note another title. Its file keeps its name, so maps still find it; links that named the title follow it. */
  "notes.rename": {
    params: object({ path: nonEmpty(), title: nonEmpty() }),
    result: object({ revision: nonEmpty(), links: int() }),
  },
  /** Replaces a note's tags (ADR-0030), at most 20 of 60 characters. */
  "notes.tag": {
    params: object({ path: nonEmpty(), tags: array(str()) }),
    result: object({ revision: nonEmpty(), tags: array(str()) }),
  },
  /**
   * Makes a note public for every project that uses the library its source is of, or private again (ADR-0063). The file
   * moves; the note keeps its `path` in this project. Refused for a note that is not on a source of a library
   * (`rejected`) and for a read-only library (`read_only_library`).
   */
  "notes.share": {
    params: object({ path: nonEmpty(), public: bool() }),
    result: object({}),
  },
  /** The public notes other projects have on one library source, by page; `copied`: this project has the same note. */
  "notes.shared": {
    params: object({ qualifiedRef: nonEmpty() }),
    result: object({
      notes: array(
        object(
          {
            id: nonEmpty(),
            libraryId: nonEmpty(),
            text: nonEmpty(),
            author: nonEmpty(),
            project: nonEmpty(),
            copied: bool(),
          },
          { page: int() },
        ),
      ),
    }),
  },
  /** Copies a public note of another project into this one: its own id and owner, the same passage and words. */
  "notes.copy": {
    params: object({ libraryId: nonEmpty(), id: nonEmpty() }),
    result: object({ path: nonEmpty() }),
  },
  /** Decides a tag the agent suggested for a note: accepting adds it to the note's tags. A rejected one is not suggested again. */
  "notes.suggestion.decide": {
    params: object({ path: nonEmpty(), id: nonEmpty(), decision: oneOf(["accept", "reject"]) }),
    result: object({}),
  },
  /**
   * Offers a free tag as a keyword (ADR-0030 decision 4): `waiting` in the review queue of the library that takes the
   * project's keywords, or `added` at once when a library of the project has that keyword or term already.
   */
  "notes.tags.offer": {
    params: object({ label: nonEmpty() }),
    result: object({ state: oneOf(["waiting", "added"]) }),
  },
  /** The tags offered as keywords, of every library of the project; `notes`: how many notes of the project have the tag. */
  "notes.tags.list": {
    params: object({}),
    result: object({
      proposals: array(
        object(
          {
            id: nonEmpty(),
            libraryId: nonEmpty(),
            label: nonEmpty(),
            normalForm: nonEmpty(),
            notes: int(),
            ts: nonEmpty(),
            state: oneOf(["pending", "accepted", "rejected"]),
          },
          { decidedBy: nonEmpty(), decidedTs: nonEmpty() },
        ),
      ),
    }),
  },
  /**
   * Accepting writes the keyword in the library, adds it to the project's keywords and binds the notes that have the tag to
   * it; what the notes say does not change. Rejecting leaves the tag free.
   */
  "notes.tags.decide": { params: tagDecision, result: object({}) },
  /** Undoes the decision: the tag waits again, and a keyword that accepting wrote is withdrawn. */
  "notes.tags.reopen": {
    params: object({ id: nonEmpty(), libraryId: nonEmpty() }),
    result: object({}),
  },
  /**
   * Deletes a note nothing uses. A note that a map or another note uses is refused (ADR-0056 amendment 1, ADR-0063):
   * `rejected`, with `uses` in the error's data.
   */
  "notes.delete": {
    params: object({ path: nonEmpty() }, { forGood: lit(true) }),
    result: object({}),
  },
  /**
   * What a person can tag a note with, for the tag field's completion. `used`: tags already on any
   * note or annotation of the project (count = notes), most used first. `keywords`: the project's
   * selected keywords and preferred terms (count = notes that already carry that label). `themes`: every
   * theme of the taxonomy of the project's libraries (not only the selected ones), one per label, with
   * the keywords it includes in words, so that notes can be grouped by theme. A keyword is a tag in any of its
   * spellings; a term (`exact`) or a theme only as it is written. `bound`: the tags the notes hold by the id of an item of
   * the vocabulary: `kept`, `renamed` (its words are `now` others) or `gone` from it. Each list holds at most 200. Reads the project's files only.
   */
  "notes.tagSuggestions": {
    params: object({}),
    result: object({
      used: array(counted),
      keywords: array(object({ label: nonEmpty(), count: int(), exact: bool() })),
      themes: array(object({ id: nonEmpty(), label: nonEmpty(), includes: array(str()) })),
      bound: array(
        object(
          { label: nonEmpty(), state: oneOf(["kept", "renamed", "gone"]) },
          { now: nonEmpty() },
        ),
      ),
    }),
  },
} as const;
