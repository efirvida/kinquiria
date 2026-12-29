/**
 * The project's notes as the Maps and notes view lists, reads, edits and makes them (ADR-0067 d.4, ADR-0063): the
 * Markdown files directly in the notes folder, which the layout module names and the generic file methods refuse. A
 * note is read and written only through the methods here, by a path `notes.list` gave; nothing outside that one folder
 * is ever touched, but the public notes of the project's libraries (`note-files.ts` of the harness). A write is the document service's one `commit` (atomic, at the revision the person read), so a
 * note conflicts like any other file.
 */

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, open, unlink, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import {
  FRAGMENT_SPEC,
  formatNote,
  layoutRelative,
  parseNote,
  type Reference,
  referenceIdentity,
  type Selector,
  validateReference,
} from "@kinquiria/core";
import {
  type NoteLibrary,
  noteFile,
  noteFiles,
  noteWords,
  projectIdOf,
  publicNoteFile,
  publicNotesOf,
  suggestedTags,
  workspacePath,
} from "@kinquiria/harness";
import {
  cleanTags,
  readTagsField,
  tagKey,
  tagLabel,
  tagsProblem,
  withoutEquations,
} from "@kinquiria/library";
import { type DocumentService, revisionOf } from "./documents.js";
import { InvalidParams, MethodError, type NoteUse, refusal } from "./errors.js";
import { inTurn } from "./in-turn.js";
import { describeNote, splitFrontMatter, wikilinkTargets } from "./map.js";
import type { Methods } from "./methods.js";
import { noteOrigin, writeNote, writeNoteFile } from "./notebook-notes.js";
import { confineToProject } from "./project-path.js";
import { type Discard, discardTo } from "./trash.js";

/** The most a note is, read or written: a note is words, and a view holds all of it. */
export const MAX_NOTE_BYTES = 512 * 1024;
/** How much of each note is read to list and to find what links to it. */
const HEAD_BYTES = 64 * 1024;
const MAX_TITLE = 120;
/** How much of a note's words the list carries for the search. */
const MAX_LISTED = 4000;
/** A note without a title is called by its first words, no longer than this. */
const MAX_CALLED = 60;

type Entry = Methods["notes.list"]["result"]["notes"][number];

/** How a manuscript has the note: by the passage, the picture or the table it is on, or by its words. */
function insertOf(reference: Reference | undefined): Pick<Entry, "insert"> {
  const { id } = reference ?? {};
  if (id === undefined) return {};
  switch (reference?.type) {
    case "figure":
    case "table":
      return { insert: { kind: reference.type, id } };
    case "note":
    case "answer":
      return { insert: { kind: "note", id } };
    case "source-passage":
      return reference.anchor.target.source === undefined
        ? {}
        : { insert: { kind: "passage", id } };
    default:
      return {};
  }
}
type Origin = Entry["origin"];
type Place = NonNullable<Entry["place"]>;
type About = NonNullable<Methods["notes.create"]["params"]["about"]>;

/** What a link `[[Target]]` is compared as: case, runs of spaces and the dashes of a file name do not matter. */
const keyOf = (text: string): string =>
  text
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-");

/** The `tags` of a note's front matter as they are written: free text, or bound to the vocabulary by an id. */
const writtenTags = (text: string): string[] =>
  readTagsField(splitFrontMatter(text).front.join("\n"));

/** Where a note lives, for the tree's icon: the type its front matter says (ADR-0063), else a free note. */
function originOf(front: readonly string[]): Origin {
  const type = front
    .map((line) => /^type\s*:\s*(.*?)\s*$/.exec(line)?.[1])
    .find((value) => value !== undefined);
  if (type === "source-passage") return "source";
  if (type === "cell" || type === "figure" || type === "table") return "cell";
  return "free";
}

interface Indexed {
  /** The id of its reference; a note a person typed as a plain file has none. */
  readonly id?: string;
  readonly path: string;
  readonly name: string;
  readonly title: string;
  readonly origin: Origin;
  readonly by: "person" | "agent";
  readonly tags: readonly string[];
  readonly text: string;
  readonly updated: string;
  readonly targets: readonly string[];
  readonly place?: Place;
  readonly quote?: string;
  /** The library that holds it, when it is public. */
  readonly libraryId?: string;
}

const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
const cut = (text: string, most: number): string =>
  text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`;
const quoteIn = (selectors: readonly Selector[] = []): { quote?: string } => {
  const quote = selectors.find((one) => one.type === "TextQuoteSelector");
  const words = quote?.type === "TextQuoteSelector" ? flat(quote.exact) : "";
  return words === "" ? {} : { quote: words };
};
const pageIn = (value: string): number | undefined => {
  const page = /(?:^|&)page=([1-9]\d*)(?:&|$)/.exec(value)?.[1];
  return page === undefined ? undefined : Number(page);
};

/** The title of the front matter and the first heading, replaced; a note with neither gets the heading. */
function retitled(text: string, title: string): string {
  const parsed = parseNote(text);
  const heading = (body: string): string => {
    const lines = body.split("\n");
    const at = lines.findIndex((line) => /^#{1,6}\s+\S/.test(line));
    if (at < 0) return body;
    lines[at] = (lines[at] ?? "").replace(
      /^(#{1,6})\s+.*$/,
      (_, marks: string) => `${marks} ${title}`,
    );
    return lines.join("\n");
  };
  if ("note" in parsed)
    return formatNote({
      reference: { ...parsed.note.reference, title } as Reference,
      body: heading(parsed.note.body),
    });
  const { body } = splitFrontMatter(text);
  const next = heading(body);
  if (next === body && !/^#{1,6}\s+\S/m.test(body))
    return `${text.slice(0, text.length - body.length)}# ${title}\n\n${body}`;
  return `${text.slice(0, text.length - body.length)}${next}`;
}

/** The note's text with these tags in its front matter, which a plain Markdown file gets when it has none. */
function retagged(text: string, tags: readonly string[], now: string): string {
  const parsed = parseNote(text);
  if ("note" in parsed) {
    const { tags: _, ...reference } = parsed.note.reference;
    return formatNote({
      reference: {
        ...reference,
        updated: now,
        ...(tags.length === 0 ? {} : { tags: [...tags] }),
      } as Reference,
      body: parsed.note.body,
    });
  }
  const { front, body } = splitFrontMatter(text);
  const kept: string[] = [];
  let inTags = false;
  for (const line of front) {
    if (/^tags\s*:/.test(line)) inTags = true;
    else if (!inTags || !/^\s+-\s/.test(line)) {
      inTags = false;
      kept.push(line);
    }
  }
  if (tags.length > 0) kept.push(`tags: ${JSON.stringify(tags)}`);
  return kept.length === 0
    ? body.replace(/^\n+/, "")
    : `---\n${kept.join("\n")}\n---\n${front.length === 0 ? "\n" : ""}${body}`;
}

export function createNotesService(options: {
  projectDir: string;
  now: () => Date;
  documents: DocumentService;
  /** Where a note that is deleted goes. Default: it is deleted for good. */
  readonly discard?: Discard;
  /** The files the project's maps put on a canvas, by path: the maps that name each. */
  mapFiles(): Promise<ReadonlyMap<string, readonly string[]>>;
  /** The manuscripts that name each note, by the id of the note. */
  manuscripts?: () => Promise<ReadonlyMap<string, readonly string[]>>;
  /** The claims that have evidence made from each note, by the id of the note (ADR-0056, amendment 1). */
  claims?: () => Promise<ReadonlyMap<string, readonly { id: string; text: string }[]>>;
  /** The conversations in which the agent read each note, by the name of its file without the extension. */
  conversations?: () => ReadonlyMap<string, readonly { id: string; title: string }[]>;
  /** What a person calls a library source ("Okonkwo 2019"); undefined when it has no record. */
  sourceName?: (qualifiedRef: string) => string | undefined;
  /** The libraries of the project: each can hold public notes (ADR-0063). */
  libraries?: () => readonly (NoteLibrary & {
    readonly name: string;
    readonly readOnly: boolean;
  })[];
  /** The tags a person gave, each as a note writes it: by the id of the vocabulary it is exactly (`notes-tags.ts`). */
  bind?: (labels: readonly string[], held?: readonly string[]) => string[];
}) {
  const bind = (labels: readonly string[], held: readonly string[] = []): string[] =>
    cleanTags(options.bind?.(cleanTags(labels), held) ?? labels);
  const folder = () => workspacePath(options.projectDir, layoutRelative("notes"));
  const libraries = () => options.libraries?.() ?? [];

  /**
   * A note by a path `list` gave: one Markdown file directly in the notes folder, confined and never a symlink, or the
   * file of a library that the note was moved to when it was shared.
   */
  function confine(path: string): { target: string; rel: string } {
    const { target } = confineToProject(options.projectDir, path, "application");
    if (dirname(target) !== folder() || !/\.md$/i.test(basename(target)))
      throw refusal("rejected", "not a note");
    return {
      target: noteFile(options.projectDir, libraries(), basename(target))?.file ?? target,
      rel: layoutRelative("notes", basename(target)),
    };
  }

  /** A note's bytes, whole: a regular file no larger than a note may be. */
  async function bytesOf(target: string): Promise<{ bytes: Buffer; mtime: Date }> {
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(target, "r");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw refusal("not_found", "not found");
      throw error;
    }
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw refusal("rejected", "not a note");
      if (info.size > MAX_NOTE_BYTES)
        throw refusal("rejected", "note too large to open (512 KiB at most)");
      return { bytes: await handle.readFile(), mtime: info.mtime };
    } finally {
      await handle.close();
    }
  }

  /** Where the reference of a note points, in the words a person reads; nothing for a free note. */
  function placeOf(reference: Reference): { place?: Place; quote?: string } {
    switch (reference.type) {
      case "source-passage": {
        const { target, locator, rects } = reference.anchor;
        const fragment = locator.selectors.find((s) => s.type === "FragmentSelector");
        // A passage has its rectangles; without any the note is on the source as a whole.
        const page =
          (rects ?? []).length > 0 && fragment?.type === "FragmentSelector"
            ? pageIn(fragment.value)
            : undefined;
        const name =
          target.source === undefined
            ? basename(target.file ?? "")
            : (options.sourceName?.(target.source) ?? target.source);
        return {
          place: {
            label: page === undefined ? name : `${name} · p. ${page}`,
            ...(target.source === undefined ? {} : { ref: target.source }),
            ...(target.file === undefined ? {} : { file: target.file }),
            ...(page === undefined ? {} : { page }),
          },
          ...quoteIn(locator.selectors),
        };
      }
      case "cell":
        return {
          place: {
            label: `${basename(reference.anchor.notebook).replace(/\.ipynb$/i, "")}`,
            file: reference.anchor.notebook,
            cell: reference.anchor.cell,
          },
        };
      case "figure":
      case "table": {
        const { notebook, script, artifact, cell } = reference.anchor;
        const file = notebook ?? script ?? artifact;
        return {
          place: { label: basename(file), file, ...(cell === undefined ? {} : { cell }) },
        };
      }
      case "file": {
        const part = reference.anchor.selectors?.find((s) => s.type === "FragmentSelector");
        const lines = part?.type === "FragmentSelector" ? partOf(part.conformsTo, part.value) : "";
        return {
          place: {
            label: `${reference.anchor.path}${lines === "" ? "" : `, ${lines}`}`,
            file: reference.anchor.path,
          },
          ...quoteIn(reference.anchor.selectors),
        };
      }
      case "link":
        return { place: { label: reference.anchor.url, url: reference.anchor.url } };
      default:
        return {};
    }
  }

  async function head(target: string): Promise<{ text: string; updated: string }> {
    const handle = await open(target, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
      const { mtime } = await handle.stat();
      return { text: buffer.toString("utf8", 0, bytesRead), updated: mtime.toISOString() };
    } finally {
      await handle.close();
    }
  }

  function described(path: string, name: string, text: string, updated: string): Indexed {
    const { front, body } = splitFrontMatter(text);
    const parsed = parseNote(text);
    const reference = "note" in parsed ? parsed.note.reference : undefined;
    const { place, quote } = reference === undefined ? {} : placeOf(reference);
    const described = describeNote(path, text);
    const heading = described.kind === "note" ? described.title : name;
    const words = flat(body);
    // A note made on a page has no heading: it is called by its first words, or by the passage it marks.
    const called =
      reference?.title ??
      (heading !== name || reference === undefined
        ? heading
        : cut(flat(withoutEquations(body)) || quote || name, MAX_CALLED));
    return {
      path,
      name,
      title: called,
      origin: originOf(front),
      by: reference?.origin.by ?? "person",
      tags: writtenTags(text).map(tagLabel),
      text: words.slice(0, MAX_LISTED),
      updated,
      targets: wikilinkTargets(body),
      ...(reference === undefined ? {} : { id: reference.id }),
      ...insertOf(reference),
      ...(place === undefined ? {} : { place }),
      ...(quote === undefined ? {} : { quote }),
    };
  }

  /** Every note with what the list and the links need, read once; by file name. */
  async function index(): Promise<Indexed[]> {
    const found = await Promise.all(
      noteFiles(options.projectDir, libraries()).map(async (held): Promise<Indexed | undefined> => {
        const path = layoutRelative("notes", held.name);
        const name = held.name.replace(/\.md$/i, "");
        let read: { text: string; updated: string };
        try {
          read = await head(held.file);
        } catch {
          return undefined; // Gone since the listing, or a link: not a note.
        }
        return {
          ...described(path, name, read.text, read.updated),
          ...(held.libraryId === undefined ? {} : { libraryId: held.libraryId }),
        };
      }),
    );
    return found.filter((note): note is Indexed => note !== undefined);
  }

  /** The tags the agent suggested and nobody decided, by the note's file name; dropped when the note's words changed. */
  async function suggestions(): Promise<Map<string, NonNullable<Entry["suggested"]>>> {
    const waiting = new Map<string, NonNullable<Entry["suggested"]>>();
    const texts = new Map<string, string | undefined>();
    for (const one of suggestedTags(options.projectDir).list()) {
      if (one.state !== "pending") continue;
      if (!texts.has(one.note))
        texts.set(
          one.note,
          await bytesOf(confine(layoutRelative("notes", one.note)).target).then(
            ({ bytes }) => bytes.toString("utf8"),
            () => undefined,
          ),
        );
      const text = texts.get(one.note);
      if (text === undefined || noteWords(text) !== one.words) continue;
      if (writtenTags(text).some((tag) => tagKey(tagLabel(tag)) === tagKey(one.label))) continue;
      waiting.set(one.note, [
        ...(waiting.get(one.note) ?? []),
        {
          id: one.id,
          label: one.label,
          ...(one.reason === undefined ? {} : { reason: one.reason }),
        },
      ]);
    }
    return waiting;
  }

  /** The note a `[[Target]]` names: by file name or by title. */
  const resolve = (notes: readonly Indexed[], target: string): Indexed | undefined => {
    const wanted = keyOf(target);
    return notes.find((note) => keyOf(note.name) === wanted || keyOf(note.title) === wanted);
  };

  /** The other notes a note links to, each once. */
  const linkedFrom = (notes: readonly Indexed[], note: Indexed): string[] => [
    ...new Set(
      note.targets
        .map((target) => resolve(notes, target)?.path)
        .filter((path): path is string => path !== undefined && path !== note.path),
    ),
  ];

  /** The library a note can be public in, the one its source is of, and whether it is; nothing for a note on anything else. */
  function sharingOf(note: Indexed): Entry["sharing"] {
    if (note.origin !== "source" || note.id === undefined) return undefined;
    const library = libraries().find(({ id }) => note.place?.ref?.startsWith(`${id}:`));
    return library === undefined
      ? undefined
      : {
          library: library.name,
          state:
            note.libraryId !== undefined ? "public" : library.readOnly ? "read_only" : "private",
        };
  }
  /** The names that are taken by the notes of the project that are public. */
  const takenNames = () =>
    new Set(publicNotesOf(options.projectDir, libraries(), "this project").map(({ name }) => name));

  const mapTitle = (path: string): string => basename(path).replace(/\.canvas$/i, "");

  /** What puts a note to use: the maps that have it on a canvas, the notes that link to it, the manuscripts that name it, the claims it is evidence of and the conversations in which the agent read it. */
  async function backlinksOf(notes: readonly Indexed[]): Promise<Map<string, NoteUse[]>> {
    const used = new Map<string, NoteUse[]>();
    const add = (path: string, link: NoteUse) => used.set(path, [...(used.get(path) ?? []), link]);
    for (const [file, maps] of await options.mapFiles())
      for (const map of maps) add(file, { kind: "map", path: map, title: mapTitle(map) });
    for (const note of notes)
      for (const path of linkedFrom(notes, note))
        add(path, { kind: "note", path: note.path, title: note.title });
    const manuscripts = await options.manuscripts?.();
    if (manuscripts !== undefined && manuscripts.size > 0)
      for (const { path, id } of notes)
        for (const file of (id === undefined ? undefined : manuscripts.get(id)) ?? [])
          add(path, { kind: "manuscript", path: file, title: basename(file) });
    const claims = await options.claims?.();
    if (claims !== undefined && claims.size > 0)
      for (const { path, id } of notes)
        for (const claim of (id === undefined ? undefined : claims.get(id)) ?? [])
          add(path, { kind: "claim", path: claim.id, title: claim.text });
    const conversations = options.conversations?.();
    if (conversations !== undefined && conversations.size > 0)
      for (const { path } of notes)
        for (const { id, title } of conversations.get(basename(path).replace(/\.md$/i, "")) ?? [])
          add(path, { kind: "conversation", path: id, title });
    return used;
  }

  /**
   * Refuses with what still uses the note, so that nothing is left pointing at a file that is gone. A conversation is what
   * was said on a day: it does not rest on the note, and nobody has to delete one to be able to delete the note.
   */
  async function assertUnused(path: string): Promise<void> {
    const uses = ((await backlinksOf(await index())).get(path) ?? []).filter(
      ({ kind }) => kind !== "conversation",
    );
    if (uses.length > 0)
      throw refusal("rejected", "This note is in use. Remove it there first.", undefined, { uses });
  }

  // Two changes asked one after the other are not a conflict of the person with themselves: the second is of what the first left.
  const serial = inTurn();
  /** Writes the note's next text at the revision just read; a change of another program meanwhile is a conflict, never overwritten. */
  const rewrite = (path: string, next: (text: string) => string): Promise<string> =>
    serial(() => rewriteNow(path, next));
  async function rewriteNow(path: string, next: (text: string) => string): Promise<string> {
    const { target, rel } = confine(path);
    const { bytes } = await bytesOf(target);
    const { revision } = await options.documents.commit({
      rel,
      target,
      bytes: Buffer.from(next(bytes.toString("utf8")), "utf8"),
      baseRevision: revisionOf(bytes),
      limit: MAX_NOTE_BYTES,
      tooLarge: () => refusal("rejected", "content too large"),
    });
    return revision;
  }

  /** The title as one line, or why it is refused. */
  function titled(raw: string): string {
    const title = raw.trim();
    if (title === "") throw new InvalidParams("params.title: give the note a title");
    if (title.length > MAX_TITLE)
      throw new InvalidParams(`params.title: at most ${MAX_TITLE} characters`);
    // The title is a line of the front matter and of the file name's slug: one line, no control characters.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what is being refused
    if (/[\u0000-\u001f\u007f]/.test(title))
      throw new InvalidParams("params.title: one line, with no control characters");
    return title;
  }

  /**
   * Moves a note to the library its source is of, or back to the project (ADR-0063: visibility is where the note lives).
   * Written whole at the new place before the old one goes; its address in this project stays.
   */
  async function share(
    params: Methods["notes.share"]["params"],
  ): Promise<Methods["notes.share"]["result"]> {
    const { rel } = confine(params.path);
    const name = basename(rel);
    const held = noteFile(options.projectDir, libraries(), name);
    if (held === undefined) throw refusal("not_found", "not found");
    if ((held.libraryId !== undefined) === params.public) return {};
    let { bytes } = await bytesOf(held.file);
    let next = workspacePath(options.projectDir, rel);
    if (params.public) {
      const parsed = parseNote(bytes.toString("utf8"));
      const reference = "note" in parsed ? parsed.note.reference : undefined;
      const source =
        reference?.type === "source-passage" ? reference.anchor.target.source : undefined;
      const library = libraries().find(({ id }) => source?.startsWith(`${id}:`));
      if (reference === undefined || library === undefined)
        throw refusal("rejected", "Only a note on a source of a library can be shared.");
      if (library.readOnly)
        throw refusal("read_only_library", "library {id} is read-only", { id: library.id });
      next = publicNoteFile(library.root, reference.id, name);
      // The project that shares it answers for it, and is the one that finds it there again.
      const project = projectIdOf(options.projectDir);
      if (reference.origin.project !== project && "note" in parsed)
        bytes = Buffer.from(
          formatNote({
            reference: { ...reference, origin: { ...reference.origin, project } },
            body: parsed.note.body,
          }),
          "utf8",
        );
    } else if (libraries().find(({ id }) => id === held.libraryId)?.readOnly)
      throw refusal("read_only_library", "library {id} is read-only", {
        id: String(held.libraryId),
      });
    await mkdir(dirname(next), { recursive: true });
    await writeFile(next, bytes, { flag: "wx" });
    await unlink(held.file);
    options.documents.announce(rel, revisionOf(bytes));
    return {};
  }

  /** The notes the other projects of the libraries shared about one source, by page. */
  function shared(params: Methods["notes.shared"]["params"]): Methods["notes.shared"]["result"] {
    const mine = new Set(
      noteFiles(options.projectDir, libraries()).flatMap(({ file }) => {
        try {
          const parsed = parseNote(readFileSync(file, "utf8"));
          return "note" in parsed
            ? [`${referenceIdentity(parsed.note.reference)}\n${flat(parsed.note.body)}`]
            : [];
        } catch {
          return [];
        }
      }),
    );
    return {
      notes: publicNotesOf(options.projectDir, libraries(), "others")
        .filter(
          ({ reference }) =>
            reference.type === "source-passage" &&
            reference.anchor.target.source === params.qualifiedRef,
        )
        .map(({ libraryId, reference, body }) => {
          const { place, quote } = placeOf(reference);
          return {
            id: reference.id,
            libraryId,
            text: flat(body) || quote || reference.title || reference.id,
            author: reference.origin.actor.id.replace(/^[a-z]+:/, ""),
            project: reference.origin.project,
            copied: mine.has(`${referenceIdentity(reference)}\n${flat(body)}`),
            ...(place?.page === undefined ? {} : { page: place.page }),
          };
        })
        .sort((a, b) => (a.page ?? 0) - (b.page ?? 0)),
    };
  }

  /** A public note of another project as a note of this one, to change it: the same anchor and words, its own id and owner. */
  async function copy(
    params: Methods["notes.copy"]["params"],
  ): Promise<Methods["notes.copy"]["result"]> {
    const found = publicNotesOf(options.projectDir, libraries(), "others").find(
      (note) => note.reference.id === params.id && note.libraryId === params.libraryId,
    );
    if (found === undefined) throw refusal("not_found", "This note is no longer shared.");
    const [, stem = "note"] = /^(.*)\.md$/i.exec(found.name) ?? [];
    const now = options.now().toISOString();
    const { updated: _, ...reference } = found.reference;
    const text = formatNote({
      reference: {
        ...reference,
        id: `R-${randomBytes(4).toString("hex")}`,
        created: now,
        origin: { by: "person", from: "notes", ...noteOrigin(options.projectDir) },
      } as Reference,
      body: found.body,
    });
    const path = await writeNoteFile(options.projectDir, stem, text, takenNames());
    options.documents.announce(path, revisionOf(Buffer.from(text, "utf8")));
    return { path };
  }

  return {
    assertUnused,
    share,
    shared,
    copy,
    takenNames,

    async list(): Promise<Methods["notes.list"]["result"]> {
      const notes = await index();
      const used = await backlinksOf(notes);
      const waiting = await suggestions();
      return {
        notes: notes.map((indexed) => {
          const suggested = waiting.get(basename(indexed.path));
          const { targets: _, quote: __, id: ___, libraryId: ____, ...note } = indexed;
          const sharing = sharingOf(indexed);
          const uses = used.get(note.path) ?? [];
          const map = uses.find((use) => use.kind === "map")?.path;
          return {
            ...note,
            uses: uses.length,
            links: linkedFrom(notes, indexed),
            ...(map === undefined ? {} : { map }),
            ...(suggested === undefined ? {} : { suggested }),
            ...(sharing === undefined ? {} : { sharing }),
          };
        }),
      };
    },

    async read(path: string): Promise<Methods["notes.read"]["result"]> {
      const { target, rel } = confine(path);
      const { bytes, mtime } = await bytesOf(target);
      const notes = await index();
      const text = bytes.toString("utf8");
      const self = described(rel, basename(rel).replace(/\.md$/i, ""), text, mtime.toISOString());
      const links: Record<string, string | null> = {};
      for (const link of self.targets) links[link] = resolve(notes, link)?.path ?? null;
      return {
        title: self.title,
        origin: self.origin,
        by: self.by,
        text,
        revision: revisionOf(bytes),
        tags: self.tags,
        updated: self.updated,
        ...(self.place === undefined ? {} : { place: self.place }),
        ...(self.quote === undefined ? {} : { quote: self.quote }),
        links,
        backlinks: (await backlinksOf(notes)).get(rel) ?? [],
      };
    },

    /** Replaces a note at the revision the person read. A note that is a reference (ADR-0063) stays one with the same id. */
    async write(
      params: Methods["notes.write"]["params"],
    ): Promise<Methods["notes.write"]["result"]> {
      const { target, rel } = confine(params.path);
      const bytes = Buffer.from(params.text, "utf8");
      if (bytes.length > MAX_NOTE_BYTES) throw refusal("rejected", "content too large");
      const current = await bytesOf(target);
      // A stale revision is the conflict's to report; only a write that would land is judged by what it keeps.
      if (revisionOf(current.bytes) === params.baseRevision) {
        const before = parseNote(current.bytes.toString("utf8"));
        if ("note" in before) {
          const after = parseNote(params.text);
          if (!("note" in after) || after.note.reference.id !== before.note.reference.id)
            throw refusal(
              "rejected",
              "The front matter of this note is its reference: it has to stay valid and keep its id.",
            );
        }
      }
      return options.documents.commit({
        rel,
        target,
        bytes,
        baseRevision: params.baseRevision,
        limit: MAX_NOTE_BYTES,
        tooLarge: () => refusal("rejected", "content too large"),
      });
    },

    /** A new note with the title as its first line, under a file name made of the title; never over another note. */
    async create(
      params: Methods["notes.create"]["params"],
    ): Promise<Methods["notes.create"]["result"]> {
      const title = titled(params.title);
      const problem = tagsProblem(params.tags ?? []);
      if (problem !== undefined) throw new InvalidParams(`params.tags: ${problem}`);
      const now = options.now();
      const origin = noteOrigin(options.projectDir);
      const about = params.about === undefined ? undefined : aboutOf(params.about);
      if (about !== undefined) {
        const [refused] = validateReference({
          id: "R-00000000",
          created: now.toISOString(),
          origin: { by: "person", from: "notes", ...origin },
          ...about,
        });
        if (refused !== undefined)
          throw new InvalidParams(`params.about: ${refused.path} ${refused.message}`);
      }
      const path = await writeNote(
        options.projectDir,
        {
          title,
          text: params.text ?? "",
          tags: bind(params.tags ?? []),
          now,
          origin,
          from: "notes",
          ...(about === undefined ? {} : { about }),
        },
        takenNames(),
      );
      const { bytes } = await bytesOf(workspacePath(options.projectDir, path));
      const revision = revisionOf(bytes);
      options.documents.announce(path, revision);
      return { path, revision };
    },

    async rename(
      params: Methods["notes.rename"]["params"],
    ): Promise<Methods["notes.rename"]["result"]> {
      const title = titled(params.title);
      const { rel } = confine(params.path);
      const notes = await index();
      const self = notes.find((note) => note.path === rel);
      const revision = await rewrite(rel, (text) => retitled(text, title));
      let links = 0;
      for (const note of notes) {
        // A link that names the file by its own name stays; every other one says the title.
        const broken = note.targets.filter(
          (target) => self !== undefined && resolve(notes, target) === self && target !== self.name,
        );
        if (broken.length === 0) continue;
        links += 1;
        await rewrite(note.path, (text) =>
          text.replace(/\[\[([^[\]\n|#]*)/g, (whole, target: string) =>
            broken.includes(target.trim()) ? `[[${title}` : whole,
          ),
        );
      }
      return { revision, links };
    },

    async tag(params: Methods["notes.tag"]["params"]): Promise<Methods["notes.tag"]["result"]> {
      const problem = tagsProblem(params.tags);
      if (problem !== undefined) throw new InvalidParams(`params.tags: ${problem}`);
      const now = options.now().toISOString();
      let tags: string[] = [];
      const revision = await rewrite(params.path, (text) => {
        tags = bind(params.tags, writtenTags(text));
        return retagged(text, tags, now);
      });
      return { revision, tags: tags.map(tagLabel) };
    },

    /** Gives every note whose tags change the ones `next` returns, as they are written. */
    async retag(next: (tags: readonly string[]) => readonly string[]): Promise<void> {
      const now = options.now().toISOString();
      for (const { path } of await index()) {
        const { bytes } = await bytesOf(confine(path).target);
        const held = writtenTags(bytes.toString("utf8"));
        if (held.length === 0 || next(held).every((tag, at) => tag === held[at])) continue;
        await rewrite(path, (text) => retagged(text, next(writtenTags(text)), now));
      }
    },

    /** A tag the agent suggested: accepted, it joins the note's; rejected, it is not suggested for it again. */
    async decideSuggestion(
      params: Methods["notes.suggestion.decide"]["params"],
    ): Promise<Methods["notes.suggestion.decide"]["result"]> {
      const { rel } = confine(params.path);
      const waits = (await suggestions())
        .get(basename(rel))
        ?.find((suggested) => suggested.id === params.id);
      if (waits === undefined) throw refusal("not_found", "This suggestion is gone.");
      const now = options.now().toISOString();
      if (params.decision === "accept")
        await rewrite(rel, (text) => {
          const held = writtenTags(text);
          const labels = [...held.map(tagLabel), waits.label];
          const problem = tagsProblem(labels);
          if (problem !== undefined) throw new MethodError("rejected", problem);
          return retagged(text, bind(labels, held), now);
        });
      suggestedTags(options.projectDir).decide(
        params.id,
        params.decision === "accept" ? "accepted" : "rejected",
        noteOrigin(options.projectDir).actor.id,
        now,
      );
      options.documents.announce(rel, revisionOf((await bytesOf(confine(rel).target)).bytes));
      return {};
    },

    async delete({
      path,
      forGood,
    }: Methods["notes.delete"]["params"]): Promise<Methods["notes.delete"]["result"]> {
      const { target, rel } = confine(path);
      await bytesOf(target);
      await assertUnused(rel);
      await (options.discard ?? discardTo(undefined))(target, forGood);
      options.documents.announce(rel, "absent");
      return {};
    },
  };
}

/** The lines or rows a fragment names, in words. */
function partOf(conformsTo: string, value: string): string {
  const range = /^(?:line|row)=(\d+)[,-](\d+)$/.exec(value);
  if (range === null) return "";
  const from = Number(range[1]) + (conformsTo === FRAGMENT_SPEC.text ? 1 : 0);
  const to = Number(range[2]);
  const what = conformsTo === FRAGMENT_SPEC.csv ? "row" : "line";
  return from === to ? `${what} ${from}` : `${what}s ${from} to ${to}`;
}

/** What a new note is about, as the reference it becomes (ADR-0063): a file, whole or some of its lines, or a page. */
function aboutOf(
  about: About,
): Pick<Extract<Reference, { type: "file" | "link" }>, "type" | "anchor"> {
  if (about.kind === "link") return { type: "link", anchor: { url: about.url } };
  const { path, from, to = from } = about;
  if (from === undefined || to === undefined) return { type: "file", anchor: { path } };
  if (from < 1 || to < from)
    throw new InvalidParams("params.about: the first line comes before the last");
  const csv = /\.(?:csv|tsv)$/i.test(path);
  return {
    type: "file",
    anchor: {
      path,
      selectors: [
        {
          type: "FragmentSelector",
          conformsTo: csv ? FRAGMENT_SPEC.csv : FRAGMENT_SPEC.text,
          // RFC 7111 counts rows from 1; RFC 5147 counts the places between lines from 0.
          value: csv ? `row=${from}-${to}` : `line=${from - 1},${to}`,
        },
      ],
    },
  };
}
