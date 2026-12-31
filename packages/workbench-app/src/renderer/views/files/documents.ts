import { encodeText, type TextEncoding } from "@kinquiria/formats";
import type { MethodName, Methods } from "@kinquiria/workbench-server/protocol";
import { messageOf, refusalOf } from "../../bridge/refusal.ts";
import type { DocumentHandle, DocumentRead, NotSaved } from "../../viewers/types.ts";

/** The part of the bridge the buffer uses. */
export interface Port {
  request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
}

/**
 * What the host asks `files.read2` to hold as content, and so the edit limit (ADR-0060 §11): a text above it is not
 * offered whole, it opens read-only, and the viewer shows its beginning through the old `files.read` until the byte
 * stream (S3) exists.
 */
export const OFFERED_BYTES = 2 * 1024 * 1024;

/** A changed path names an open file when it is the file itself or a dir above it. */
const names = (changed: string, path: string): boolean =>
  changed === path || path.startsWith(`${changed}/`);

interface Entry {
  read: DocumentRead;
  /** The text as the disk had it when the buffer was based on it. */
  base: string | undefined;
  /** The person's text. */
  text: string | undefined;
  /** How the next save writes it; the file has `read.encoding`. */
  encoding: TextEncoding;
  /** Read with `as: "text"`, so its facts are those of a text and not of what it is. */
  asText: boolean;
  conflict: { revision: string } | undefined;
  saving: boolean;
  failure: string | undefined;
  handle: DocumentHandle;
}

/** Read as text whatever it is: a notebook, a map or an SVG a person opens as text, or a rule of the project says so. */
const wantsText = (read: DocumentRead, viewer: string | undefined): boolean =>
  viewer === "text" && textOf(read) === undefined && read.limit === undefined;

const encodingOf = (read: DocumentRead): TextEncoding => read.encoding ?? "utf-8";

/** One path's state: its handle once read, or why it could not be. */
export interface DocumentState {
  readonly document: DocumentHandle | undefined;
  readonly error: string | undefined;
}

/** Who has files open: the tabs it has now, and what it does when a file is renamed. */
export interface DocumentPlace {
  paths(): readonly string[];
  moved?(from: string, to: string): void;
}

const textOf = (read: DocumentRead): string | undefined =>
  read.content !== undefined && "text" in read.content ? read.content.text : undefined;

/**
 * The host's document buffers (ADR-0060 §5): one per open tab, kept while the tab is open whichever tab is shown.
 * An outside change reloads a clean buffer and never replaces a dirty one: it marks a conflict, and the person chooses.
 * Pure of React: the shell subscribes and renders from `state`.
 */
export class DocumentStore {
  private readonly entries = new Map<string, Entry>();
  private readonly errors = new Map<string, string>();
  private readonly pending = new Set<string>();
  /** The viewer the person chose for a tab ("Open as"); it goes with the tab. */
  private readonly chosen = new Map<string, string>();
  private readonly places = new Set<DocumentPlace>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  private readonly port: Port;

  constructor(port: Port) {
    this.port = port;
  }

  /** Changes on every update, for `useSyncExternalStore`. */
  snapshot = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  state(path: string): DocumentState {
    return { document: this.entries.get(path)?.handle, error: this.errors.get(path) };
  }

  /**
   * A place of the application that opens these files in tabs of its own (Files; Analysis, its scripts). A path has one buffer
   * whichever places have it open, so what is written in one is there in the other, and it lives until the last of them closes it.
   */
  place(place: DocumentPlace): () => void {
    this.places.add(place);
    return () => this.places.delete(place);
  }

  /** Every path open in some place, once. */
  openPaths(): string[] {
    return [...new Set([...this.places].flatMap((place) => [...place.paths()]))];
  }

  /** Another place than this one has the path open: closing it here loses nothing. */
  openElsewhere(path: string, place: DocumentPlace): boolean {
    return [...this.places].some((other) => other !== place && other.paths().includes(path));
  }

  /** Reads a path once: a path already open keeps its buffer. */
  async open(path: string): Promise<void> {
    if (this.entries.has(path) || this.pending.has(path)) return;
    await this.load(path);
  }

  /**
   * Opens a path with this viewer from now on, while its tab is open. A buffer that already holds the text stays as it is;
   * a file read as something else is read again as the text it is, or the other way round.
   */
  async openAs(path: string, viewer: string): Promise<void> {
    this.chosen.set(path, viewer);
    const entry = this.entries.get(path);
    if (entry === undefined) return;
    const text = entry.text !== undefined;
    const asText = entry.asText;
    if ((viewer === "text" && !text) || (viewer !== "text" && asText)) await this.load(path);
    else {
      this.rebuild(path, entry);
      this.emit();
    }
  }

  viewerOf(path: string): string | undefined {
    return this.chosen.get(path) ?? this.entries.get(path)?.read.viewer;
  }

  /**
   * Puts the text of a path on disk, for what reads it there (a run of a script), and answers whether what is there is the person's
   * text. A conflict or a save that failed is theirs to settle, and answers no.
   */
  async saved(path: string): Promise<boolean> {
    for (;;) {
      const entry = this.entries.get(path);
      if (entry === undefined || entry.conflict !== undefined) return false;
      if (entry.saving) await this.next();
      else if (!this.isDirty(entry)) return true;
      else {
        await this.save(path);
        if (entry.failure !== undefined) return false;
      }
    }
  }
  /** The next change of any buffer. */
  private next(): Promise<void> {
    return new Promise((resolve) => {
      const stop = this.subscribe(() => {
        stop();
        resolve();
      });
    });
  }

  /** Of `paths`, those whose buffer holds text not saved, in the order given: what closing them would lose. */
  dirtyPaths(paths: readonly string[]): string[] {
    return paths.filter((path) => this.entries.get(path)?.handle.dirty === true);
  }

  /**
   * `from` (a file, or a folder and every open file in it) was renamed to `to`: the buffers go with it, their unsaved text too.
   * The server announces the old name gone; that is not a change of the person's file, so a conflict it caused is dropped.
   */
  moved(from: string, to: string): void {
    for (const path of [...this.entries.keys()]) {
      const next =
        path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : undefined;
      const entry = this.entries.get(path);
      if (next === undefined || entry === undefined) continue;
      this.entries.delete(path);
      this.errors.delete(path);
      if (entry.conflict?.revision === "absent") entry.conflict = undefined;
      this.entries.set(next, entry);
      const viewer = this.chosen.get(path);
      this.chosen.delete(path);
      if (viewer !== undefined) this.chosen.set(next, viewer);
      this.rebuild(next, entry);
    }
    for (const place of this.places) place.moved?.(from, to);
    this.emit();
  }

  /** Lets the buffer of a path go; the place that asks has seen that no other has it open (`openElsewhere`). */
  close(path: string): void {
    this.entries.delete(path);
    this.chosen.delete(path);
    this.errors.delete(path);
    this.emit();
  }

  /** Asks the server, for work that goes on when no file is on screen. */
  request: Port["request"] = (method, params) => this.port.request(method, params);

  /** Saves every one of `paths` whose buffer holds text not saved; the first that was refused or waits for a choice ends it. */
  async saveAll(paths: readonly string[]): Promise<NotSaved | undefined> {
    for (const path of paths) {
      while (this.entries.get(path)?.saving) await this.next();
      if (this.entries.get(path)?.conflict === undefined) await this.save(path);
      const entry = this.entries.get(path);
      if (entry?.conflict !== undefined) return { path, conflict: true, reason: "" };
      if (entry?.failure !== undefined && this.isDirty(entry))
        return { path, conflict: false, reason: entry.failure };
    }
    return undefined;
  }

  /** The announcements of `files.changed`; `revisions` is what the server knows of each path it changed itself. */
  async changed(
    paths: readonly string[],
    revisions?: Readonly<Record<string, string>>,
  ): Promise<void> {
    const open = [...this.entries.keys()].filter((path) => paths.some((c) => names(c, path)));
    await Promise.all(open.map((path) => this.outside(path, revisions?.[path])));
  }

  private async outside(path: string, announced: string | undefined): Promise<void> {
    const entry = this.entries.get(path);
    if (entry === undefined || entry.saving) return;
    const known = entry.read.revision;
    let revision = announced;
    // An announcement can be of a save before the last one: what is on the disk is asked before anything is said of it.
    if (revision !== entry.read.revision) {
      try {
        revision = (await this.port.request("files.read2", { path, maxBytes: 1 })).revision;
      } catch {
        revision = "absent";
      }
    }
    const now = this.entries.get(path);
    // It was saved while the revision was asked for: the answer may be of the file as it was before.
    if (now === undefined || now.saving || now.read.revision !== known || revision === known)
      return;
    if (this.isDirty(now)) {
      now.conflict = { revision };
      this.rebuild(path, now);
      this.emit();
    } else await this.load(path, true);
  }

  private isDirty = (entry: Entry): boolean =>
    entry.text !== undefined &&
    (entry.text !== entry.base || entry.encoding !== encodingOf(entry.read));

  /** Reads the file and replaces the buffer with it; with `keep`, not what the person typed while it was being read. */
  private async load(path: string, keep = false): Promise<void> {
    this.pending.add(path);
    try {
      const ask = (as: { as?: "text" }) =>
        this.port.request("files.read2", { path, maxBytes: OFFERED_BYTES, ...as });
      let read = await ask({});
      const asText = wantsText(read, this.chosen.get(path) ?? read.viewer);
      if (asText) read = { ...(await ask({ as: "text" })), viewer: "text" } as DocumentRead;
      const text = textOf(read);
      const now = this.entries.get(path);
      if (keep && now !== undefined && this.isDirty(now)) {
        now.conflict = { revision: read.revision };
        this.rebuild(path, now);
        return;
      }
      const next: Entry = {
        read,
        base: text,
        text,
        encoding: encodingOf(read),
        asText,
        conflict: undefined,
        saving: false,
        failure: undefined,
        handle: undefined as unknown as DocumentHandle,
      };
      this.entries.set(path, next);
      this.errors.delete(path);
      this.rebuild(path, next);
    } catch (failure) {
      this.errors.set(path, messageOf(failure));
    } finally {
      this.pending.delete(path);
      this.emit();
    }
  }

  private edit(path: string, text: string): void {
    const entry = this.entries.get(path);
    if (entry === undefined || entry.read.content === undefined || !("text" in entry.read.content))
      return;
    entry.text = text;
    this.rebuild(path, entry);
    this.emit();
  }

  private encode(path: string, encoding: TextEncoding): void {
    const entry = this.entries.get(path);
    if (entry?.text === undefined) return;
    entry.encoding = encoding;
    this.rebuild(path, entry);
    this.emit();
  }

  private async save(path: string, overwrite?: string): Promise<void> {
    const entry = this.entries.get(path);
    if (entry === undefined || entry.text === undefined || entry.saving) return;
    // Nothing to write for a clean buffer, unless the person chose to keep it over a file that changed.
    if (overwrite === undefined && !this.isDirty(entry) && entry.conflict === undefined) return;
    const { text: sent, encoding } = entry;
    entry.saving = true;
    this.rebuild(path, entry);
    this.emit();
    try {
      const revision = await this.write(path, sent, {
        baseRevision: overwrite ?? entry.read.revision,
        ...(encoding === encodingOf(entry.read) ? {} : { encoding }),
      });
      entry.read = {
        ...entry.read,
        revision,
        encoding,
        bytes: encodeText(sent, encoding).length,
        modified: new Date().toISOString(),
      } as DocumentRead;
      entry.base = sent;
      entry.conflict = undefined;
      entry.failure = undefined;
    } catch (failure) {
      const refusal = refusalOf(failure);
      if (refusal.code === "conflict" && refusal.revision !== undefined)
        entry.conflict = { revision: refusal.revision };
      else entry.failure = messageOf(failure);
    } finally {
      entry.saving = false;
      this.rebuild(path, entry);
      this.emit();
    }
  }

  /** Writes the file, and makes it again when it is no longer there: the text on screen is the only one left. */
  private async write(
    path: string,
    text: string,
    how: { baseRevision: string; encoding?: TextEncoding },
  ): Promise<string> {
    try {
      return (await this.port.request("files.write", { path, text, ...how })).revision;
    } catch (failure) {
      if (refusalOf(failure).code !== "not_found") throw failure;
      const { revision } = await this.port.request("files.create", { path, text });
      if (how.encoding === undefined) return revision;
      const again = { path, text, encoding: how.encoding, baseRevision: revision };
      return (await this.port.request("files.write", again)).revision;
    }
  }

  /** A new handle per change, so a component that holds it renders again. */
  private rebuild(path: string, entry: Entry): void {
    entry.handle = {
      path,
      format: entry.read.format,
      read: entry.read,
      revision: entry.read.revision,
      text: entry.text,
      viewer: this.chosen.get(path) ?? entry.read.viewer,
      encoding: entry.encoding,
      dirty: this.isDirty(entry),
      conflict: entry.conflict,
      saving: entry.saving,
      failure: entry.failure,
      setText: (text) => this.edit(path, text),
      setEncoding: (encoding) => this.encode(path, encoding),
      save: (overwrite) => this.save(path, overwrite),
      reload: () => this.load(path),
    };
  }

  private emit(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
