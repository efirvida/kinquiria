import { type DocIO, OpenDoc } from "./document.ts";

/** The open notebooks in tab order, and which one is shown. A new object whenever any of it changes. */
export interface DocsSnapshot {
  readonly tabs: readonly string[];
  readonly active: string | undefined;
  readonly version: number;
}

/**
 * The notebooks the person has open, one document each (so another tab being shown loses nothing of
 * this one), in the order of their tabs. Opening a path already open selects it; closing the shown
 * tab shows its neighbour. Kept in memory only.
 */
export class Docs {
  private readonly docs = new Map<string, OpenDoc>();
  private order: string[] = [];
  private shown: string | undefined;
  private version = 0;
  private listeners = new Set<() => void>();
  private current: DocsSnapshot = { tabs: [], active: undefined, version: 0 };

  private readonly io: DocIO;

  constructor(io: DocIO) {
    this.io = io;
  }

  /** For `useSyncExternalStore`. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly snapshot = (): DocsSnapshot => this.current;

  private changed = (): void => {
    this.current = { tabs: [...this.order], active: this.shown, version: ++this.version };
    for (const listener of this.listeners) listener();
  };

  get(path: string): OpenDoc | undefined {
    return this.docs.get(path);
  }

  get active(): OpenDoc | undefined {
    return this.shown === undefined ? undefined : this.docs.get(this.shown);
  }

  /** A tab for this notebook, shown: the one already open, or a new one read from the file. */
  open(path: string): OpenDoc {
    let doc = this.docs.get(path);
    if (!doc) {
      doc = new OpenDoc(path, this.io, this.changed);
      this.docs.set(path, doc);
      this.order.push(path);
      void doc.load();
    }
    this.shown = path;
    this.changed();
    return doc;
  }

  /** Every open notebook reads what its kernel is now. */
  refreshKernels(): void {
    for (const doc of this.docs.values()) void doc.refreshKernel();
  }

  /** Shows an open tab; nothing for one that is not open. */
  select(path: string): void {
    if (!this.docs.has(path) || this.shown === path) return;
    this.shown = path;
    this.changed();
  }

  /**
   * Closes a tab and drops its document with whatever was unsaved in it. When it was the shown one,
   * the tab that followed it is shown, else the one before it; the last tab closed leaves none shown.
   */
  close(path: string): void {
    const at = this.order.indexOf(path);
    if (at < 0) return;
    this.docs.get(path)?.dispose();
    this.docs.delete(path);
    this.order.splice(at, 1);
    if (this.shown === path) this.shown = this.order[at] ?? this.order[at - 1];
    this.changed();
  }

  /** Files have other names now: each open notebook keeps its tab. */
  moved(after: (path: string) => string): void {
    for (const [path, doc] of [...this.docs]) {
      const now = after(path);
      if (now === path) continue;
      this.docs.delete(path);
      this.docs.set(now, doc);
      this.order = this.order.map((one) => (one === path ? now : one));
      if (this.shown === path) this.shown = now;
      doc.moved(now);
    }
    this.changed();
  }

  /** The server announced that a file changed. */
  fileChanged(path: string, revision: string): void {
    this.docs.get(path)?.changed(revision);
  }
}
