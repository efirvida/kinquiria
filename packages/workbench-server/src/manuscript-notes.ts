/**
 * The person's own notes on the text of a manuscript (ADR-0063, amendment of 2026-12-26): notes of the project, of type
 * `file`, on some words of a `.tex`. They are listed beside the comments and are in no copy that is sent, because they are not
 * comments. The words are found in the text by the anchor a comment uses, and the anchor goes with the text as it changes.
 */

import { randomBytes } from "node:crypto";
import { readFileSync, statSync, utimesSync } from "node:fs";
import {
  FRAGMENT_SPEC,
  formatNote,
  layoutRelative,
  type Note,
  parseNote,
  type Reference,
  type Selector,
} from "@kinquiria/core";
import { writeWhole } from "@kinquiria/core/write-file";
import { anchorOf, placesIn, type TextAnchor } from "@kinquiria/formats";
import { noteFiles } from "@kinquiria/harness";
import { revisionOf } from "./documents.js";
import { refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import { noteOrigin, writeNoteFile } from "./notebook-notes.js";
import type { Signer } from "./person.js";

type Row = Methods["manuscript.comments"]["result"]["comments"][number];
type FileReference = Extract<Reference, { type: "file" }>;
interface Held {
  /** The name of the note's file. */
  readonly name: string;
  readonly file: string;
  readonly reference: FileReference;
  readonly body: string;
}

const selectorsOf = ({ exact, prefix, suffix, start }: TextAnchor): readonly Selector[] => [
  {
    type: "FragmentSelector",
    conformsTo: FRAGMENT_SPEC.text,
    value: `char=${start},${start + exact.length}`,
  },
  { type: "TextQuoteSelector", exact, prefix, suffix },
];

/** The words a note is on; nothing for a note on the whole file or on some lines of it. */
function wordsOf({ anchor }: FileReference): TextAnchor | undefined {
  let start: number | undefined;
  let quote: Extract<Selector, { type: "TextQuoteSelector" }> | undefined;
  for (const one of anchor.selectors ?? [])
    if (one.type === "TextQuoteSelector") quote = one;
    else if (one.type === "FragmentSelector") {
      const from = /^char=(\d+),/.exec(one.value)?.[1];
      if (from !== undefined) start = Number(from);
    }
  return quote === undefined || start === undefined
    ? undefined
    : { exact: quote.exact, prefix: quote.prefix ?? "", suffix: quote.suffix ?? "", start };
}

export function createManuscriptNotes(options: {
  readonly projectDir: string;
  readonly signer: Signer;
  readonly now: () => Date;
  /** The names that the notes of the project that are in a library have. */
  readonly taken: () => ReadonlySet<string>;
  readonly textOf: (path: string) => string | undefined;
  /** The note at `path` was written. */
  readonly wrote: (path: string, revision: string) => void;
  /** What is listed on the manuscript at `path` changed. */
  readonly changed: (path: string) => void;
}) {
  const { projectDir, signer } = options;

  /** The notes about a file, whole or some of its words. */
  const all = (): Held[] =>
    noteFiles(projectDir, []).flatMap(({ name, file }): Held[] => {
      try {
        const parsed = parseNote(readFileSync(file, "utf8"));
        if (!("note" in parsed) || parsed.note.reference.type !== "file") return [];
        return [{ name, file, reference: parsed.note.reference, body: parsed.note.body }];
      } catch {
        return []; // Gone since the listing, or not a note.
      }
    });

  /** The anchor changes and the words do not: the note keeps the date it was written on. */
  function rewrite({ name, file, reference, body }: Held, anchor: FileReference["anchor"]): void {
    const { atime, mtime } = statSync(file);
    const text = formatNote({ reference: { ...reference, anchor }, body } satisfies Note);
    writeWhole(file, text);
    utimesSync(file, atime, mtime);
    options.wrote(layoutRelative("notes", name), revisionOf(Buffer.from(text, "utf8")));
  }

  return {
    /** As the review lists them, beside the comments. */
    list: (path: string): Row[] =>
      all().flatMap(({ name, reference, body }): Row[] => {
        const anchor = reference.anchor.path === path ? wordsOf(reference) : undefined;
        if (anchor === undefined) return [];
        return [
          {
            id: reference.id,
            path,
            kind: "comment",
            by: signer.nameOf(signer.person()),
            byYou: true,
            at: reference.created,
            text: body.trim(),
            words: anchor.exact,
            anchor,
            answers: [],
            note: layoutRelative("notes", name),
          },
        ];
      }),

    async add({
      path,
      anchor,
      text,
    }: {
      readonly path: string;
      readonly anchor: TextAnchor;
      readonly text: string;
    }): Promise<{ id: string; path: string }> {
      const id = `R-${randomBytes(4).toString("hex")}`;
      const words = text.trim();
      const note = formatNote({
        reference: {
          id,
          type: "file",
          created: options.now().toISOString(),
          origin: { by: "person", ...noteOrigin(projectDir), from: "manuscript" },
          anchor: { path, selectors: selectorsOf(anchor) },
        },
        body: `${words}\n`,
      });
      const at = await writeNoteFile(
        projectDir,
        words.split(/\s+/).slice(0, 8).join(" "),
        note,
        options.taken(),
      );
      options.wrote(at, revisionOf(Buffer.from(note, "utf8")));
      options.changed(path);
      return { id, path: at };
    },

    /** Other words for a note that lost its own. */
    place(id: string, anchor: TextAnchor): void {
      const note = all().find(({ reference }) => reference.id === id);
      if (note === undefined) throw refusal("not_found", "This note is not there any more.");
      const { path } = note.reference.anchor;
      rewrite(note, { path, selectors: selectorsOf(anchor) });
      options.changed(path);
    },

    /** These manuscripts changed: an anchor is made again when what is around its words is not what it was. */
    follow(paths: readonly string[]): void {
      const notes = all().filter(({ reference }) => paths.includes(reference.anchor.path));
      for (const path of new Set(notes.map(({ reference }) => reference.anchor.path))) {
        const text = options.textOf(path);
        if (text === undefined) continue;
        const find = placesIn(text);
        for (const note of notes) {
          const before = note.reference.anchor.path === path ? wordsOf(note.reference) : undefined;
          const place = before && find(before);
          if (before === undefined || place === undefined) continue;
          const anchor = anchorOf(text, place.from, place.to);
          if (
            anchor.exact !== before.exact ||
            anchor.prefix !== before.prefix ||
            anchor.suffix !== before.suffix
          )
            rewrite(note, { path, selectors: selectorsOf(anchor) });
        }
      }
    },

    /** A file or a folder got another path in the application: every note about a file goes with it. */
    moved(newPath: (path: string) => string): void {
      for (const note of all()) {
        const { anchor } = note.reference;
        const path = newPath(anchor.path);
        if (path !== anchor.path) rewrite(note, { ...anchor, path });
      }
    },
  };
}
