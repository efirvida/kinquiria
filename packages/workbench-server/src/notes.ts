/**
 * The project's notes as the Maps and notes view lists, reads, edits and makes them (ADR-0067 d.4, ADR-0063): the
 * Markdown files directly in the notes folder, which the layout module names and the generic file methods refuse. A
 * note is read and written only through the methods here, by a path `notes.list` gave; nothing outside that one folder
 * is ever touched. A write is the document service's one `commit` (atomic, at the revision the person read), so a
 * note conflicts like any other file.
 */
import { open, readdir } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { layoutPath, layoutRelative, parseNote } from "@kinquiria/core";
import { workspacePath } from "@kinquiria/harness";
import { type DocumentService, revisionOf } from "./documents.js";
import { InvalidParams, MethodError } from "./errors.js";
import { describeNote, splitFrontMatter, wikilinkTargets } from "./map.js";
import type { Methods } from "./methods.js";
import { noteOrigin, writeNote } from "./notebook-notes.js";

/** The most a note is, read or written: a note is words, and a view holds all of it. */
export const MAX_NOTE_BYTES = 512 * 1024;
/** How much of each note is read to list and to find what links to it. */
const HEAD_BYTES = 64 * 1024;
const MAX_TITLE = 120;

type Entry = Methods["notes.list"]["result"]["notes"][number];
type Origin = Entry["origin"];
type Backlink = Methods["notes.read"]["result"]["backlinks"][number];

/** What a link `[[Target]]` is compared as: case, runs of spaces and the dashes of a file name do not matter. */
const keyOf = (text: string): string =>
  text
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-");

/** The `tags` of a note's front matter, in either of YAML's list forms (or the JSON the app writes). */
function tagsOf(front: readonly string[]): string[] {
  const at = front.findIndex((line) => /^tags\s*:/.test(line));
  if (at < 0) return [];
  const inline = /^tags\s*:\s*\[(.*)\]\s*$/.exec(front[at] ?? "")?.[1];
  const listed: string[] = [];
  for (const line of front.slice(at + 1)) {
    if (!/^\s+-\s/.test(line)) break;
    listed.push(line.replace(/^\s*-\s*/, ""));
  }
  const raw = inline !== undefined ? inline.split(",") : listed;
  return raw.map((tag) => tag.trim().replace(/^["']|["']$/g, "")).filter((tag) => tag !== "");
}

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
  readonly path: string;
  readonly name: string;
  readonly title: string;
  readonly origin: Origin;
  readonly tags: readonly string[];
  readonly targets: readonly string[];
}

export function createNotesService(options: {
  projectDir: string;
  now: () => Date;
  documents: DocumentService;
  /** The files the project's maps put on a canvas, by path: the maps that name each. */
  mapFiles(): Promise<ReadonlyMap<string, readonly string[]>>;
}) {
  const folder = () => workspacePath(options.projectDir, layoutRelative("notes"));

  /** A note by a path `list` gave: one Markdown file directly in the notes folder, confined and never a symlink. */
  function confine(path: string): { target: string; rel: string } {
    const target = workspacePath(options.projectDir, path);
    if (dirname(target) !== folder() || !/\.md$/i.test(basename(target)))
      throw new MethodError("rejected", "not a note");
    return { target, rel: layoutRelative("notes", basename(target)) };
  }

  /** A note's bytes, whole: a regular file no larger than a note may be. */
  async function bytesOf(target: string): Promise<{ bytes: Buffer; mtime: Date }> {
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(target, "r");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw new MethodError("not_found", "not found");
      throw error;
    }
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new MethodError("rejected", "not a note");
      if (info.size > MAX_NOTE_BYTES)
        throw new MethodError("rejected", "note too large to open (512 KiB at most)");
      return { bytes: await handle.readFile(), mtime: info.mtime };
    } finally {
      await handle.close();
    }
  }

  async function head(target: string): Promise<string> {
    const handle = await open(target, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
      return buffer.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  /** Every note with what the list and the links need, read once; by file name. */
  async function index(): Promise<Indexed[]> {
    let names: string[];
    try {
      const entries = await readdir(layoutPath(options.projectDir, "notes"), {
        withFileTypes: true,
      });
      names = entries
        .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name))
        .map((entry) => entry.name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const found = await Promise.all(
      names.map(async (file): Promise<Indexed | undefined> => {
        const path = layoutRelative("notes", file);
        const name = file.replace(/\.md$/i, "");
        let text: string;
        try {
          text = await head(layoutPath(options.projectDir, "notes", file));
        } catch {
          return undefined; // Gone since the listing, or a link: not a note.
        }
        const { front, body } = splitFrontMatter(text);
        const described = describeNote(path, text);
        return {
          path,
          name,
          title: described.kind === "note" ? described.title : name,
          origin: originOf(front),
          tags: tagsOf(front),
          targets: wikilinkTargets(body),
        };
      }),
    );
    return found.filter((note): note is Indexed => note !== undefined);
  }

  /** The note a `[[Target]]` names: by file name or by title. */
  const resolve = (notes: readonly Indexed[], target: string): Indexed | undefined => {
    const wanted = keyOf(target);
    return notes.find((note) => keyOf(note.name) === wanted || keyOf(note.title) === wanted);
  };

  const mapTitle = (path: string): string => basename(path).replace(/\.canvas$/i, "");

  /** What puts a note to use: the maps that have it on a canvas, and the other notes that link to it. */
  async function backlinksOf(notes: readonly Indexed[]): Promise<Map<string, Backlink[]>> {
    const used = new Map<string, Backlink[]>();
    const add = (path: string, link: Backlink) => used.set(path, [...(used.get(path) ?? []), link]);
    for (const [file, maps] of await options.mapFiles())
      for (const map of maps) add(file, { kind: "map", path: map, title: mapTitle(map) });
    for (const note of notes) {
      const linked = new Set<string>();
      for (const target of note.targets) {
        const found = resolve(notes, target);
        if (found !== undefined && found.path !== note.path) linked.add(found.path);
      }
      for (const path of linked) add(path, { kind: "note", path: note.path, title: note.title });
    }
    return used;
  }

  return {
    async list(): Promise<Methods["notes.list"]["result"]> {
      const notes = await index();
      const used = await backlinksOf(notes);
      return {
        notes: notes.map(({ path, name, origin, tags }) => ({
          path,
          name,
          origin,
          tags: [...tags],
          uses: used.get(path)?.length ?? 0,
        })),
      };
    },

    async read(path: string): Promise<Methods["notes.read"]["result"]> {
      const { target, rel } = confine(path);
      const { bytes, mtime } = await bytesOf(target);
      const notes = await index();
      const self = notes.find((note) => note.path === rel);
      const { front } = splitFrontMatter(bytes.toString("utf8"));
      const links: Record<string, string | null> = {};
      for (const link of self?.targets ?? []) links[link] = resolve(notes, link)?.path ?? null;
      return {
        text: bytes.toString("utf8"),
        revision: revisionOf(bytes),
        tags: tagsOf(front),
        updated: mtime.toISOString(),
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
      if (bytes.length > MAX_NOTE_BYTES) throw new MethodError("rejected", "content too large");
      const current = await bytesOf(target);
      // A stale revision is the conflict's to report; only a write that would land is judged by what it keeps.
      if (revisionOf(current.bytes) === params.baseRevision) {
        const before = parseNote(current.bytes.toString("utf8"));
        if ("note" in before) {
          const after = parseNote(params.text);
          if (!("note" in after) || after.note.reference.id !== before.note.reference.id)
            throw new MethodError(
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
        tooLarge: "content too large",
      });
    },

    /** A new free note with the title as its first line, under a file name made of the title; never over another note. */
    async create(
      params: Methods["notes.create"]["params"],
    ): Promise<Methods["notes.create"]["result"]> {
      const title = params.title.trim();
      if (title === "") throw new InvalidParams("params.title: give the note a title");
      if (title.length > MAX_TITLE)
        throw new InvalidParams(`params.title: at most ${MAX_TITLE} characters`);
      // The title is a line of the front matter and of the file name's slug: one line, no control characters.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what is being refused
      if (/[\u0000-\u001f\u007f]/.test(title))
        throw new InvalidParams("params.title: one line, with no control characters");
      const path = await writeNote(options.projectDir, {
        title,
        text: "",
        tags: [],
        now: options.now(),
        origin: noteOrigin(options.projectDir),
        from: "notes",
      });
      const { bytes } = await bytesOf(workspacePath(options.projectDir, path));
      const revision = revisionOf(bytes);
      options.documents.announce(path, revision);
      return { path, revision };
    },
  };
}
