/**
 * The one guard for documents with unsaved edits (ADR-0066 settlement 4). Every view that holds documents (Files, Notebooks,
 * Maps and notes) registers a source that lists its dirty ones; switching project and closing the window ask once about all of them, with
 * one dialog, and the total is what the Electron main process is told so that it can hold a window close.
 */

export type Kind = "file" | "notebook" | "map" | "note";

/** One document with unsaved edits, as the dialog needs it: what it is called, and how to save it or let it go. */
export interface UnsavedDocument {
  readonly kind: Kind;
  /** The project path; the dialog lists it, and a failure names it. */
  readonly path: string;
  /** Still holds edits that are not saved (a save that happened, or an edit put back, makes it clean). */
  dirty(): boolean;
  /** Writes it by its own save: nothing when it was written, otherwise the reason it was not (the edits stay). */
  save(): Promise<string | undefined>;
  /** Drops the edits: the document is as the disk has it. */
  discard(): void;
}

/** What a view lets the rest of the app know while it is mounted. */
export interface UnsavedSource {
  /** The documents with unsaved edits, in the order the view shows them. */
  documents(): readonly UnsavedDocument[];
  /** A question about one of this view's own tabs is open: another one must not stack on it. */
  asking?(): boolean;
}

const ORDER: Record<Kind, number> = { file: 0, notebook: 1, map: 2, note: 3 };

/** A guard over its own sources; `report` is told the total, with the jobs that run, each time it changes. */
export function createGuard(report: (count: number) => void) {
  const sources = new Set<UnsavedSource>();
  let leaving = false;
  let last = -1;
  const all = (): UnsavedDocument[] =>
    [...sources]
      .flatMap((source) => [...source.documents()])
      .map((doc, at) => ({ doc, at }))
      // Text files, then notebooks, then maps, then notes; inside a kind, as its view lists them.
      .sort((a, b) => ORDER[a.doc.kind] - ORDER[b.doc.kind] || a.at - b.at)
      .map(({ doc }) => doc);
  let jobs: readonly string[] = [];
  const changed = (): void => {
    const count = all().length + jobs.length;
    if (count === last) return;
    last = count;
    report(count);
  };
  return {
    /** A view starts listing its documents; the function it returns stops that. */
    register(source: UnsavedSource): () => void {
      sources.add(source);
      changed();
      return () => {
        sources.delete(source);
        changed();
      };
    },
    /** The jobs that run, by their names: leaving stops them, so they hold a close too (ADR-0053). */
    setJobs(names: readonly string[]): void {
      jobs = names;
      changed();
    },
    jobs: (): readonly string[] => jobs,
    /** What is unsaved now, across every view. */
    documents: all,
    /** A view's documents changed (an edit, a save, a tab opened or closed): the total is told again if it differs. */
    changed,
    /** A question about a view's own tab is open. */
    asking: (): boolean => [...sources].some((source) => source.asking?.() === true),
    /** The app-level question (project switch, window close) is open: the views ask nothing meanwhile. */
    setLeaving(open: boolean): void {
      leaving = open;
    },
    isLeaving: (): boolean => leaving,
  };
}

interface Shell {
  request(method: string, params: object): Promise<unknown>;
}

/** Tells the Electron main process how much would be lost (unsaved documents and jobs that run), so a window close can be held. The browser has no such shell. */
function reportToMain(count: number): void {
  const shell = (globalThis as { workbench?: Shell }).workbench;
  void shell?.request("window.unsaved", { count }).catch(() => undefined);
}

/** The workbench's guard: one per page. */
export const unsavedGuard = createGuard(reportToMain);
