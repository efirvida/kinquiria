import type { DocumentStore } from "./documents";

/**
 * What the Files view lets the rest of the app know while it is open: which of its tabs hold unsaved text, and the buffers to
 * save them. Switching project and closing the window ask about these before they drop them (ADR-0066 settlement 4).
 */
export interface UnsavedSource {
  /** The open files with unsaved text, in the order of the tabs. */
  dirty(): string[];
  readonly store: Pick<DocumentStore, "state" | "dirtyPaths">;
  /** A question about one of this view's tabs is open: another one must not stack on it. */
  asking(): boolean;
}

let source: UnsavedSource | undefined;
let leaving = false;

export function registerUnsaved(next: UnsavedSource): () => void {
  source = next;
  return () => {
    if (source === next) source = undefined;
  };
}
export const unsavedSource = (): UnsavedSource | undefined => source;

/** The app-level question (project switch, window close) is open: the Files view asks nothing meanwhile. */
export const setLeaving = (open: boolean): void => {
  leaving = open;
};
export const isLeaving = (): boolean => leaving;

interface Shell {
  request(method: string, params: object): Promise<unknown>;
}

/** Tells the Electron main process how many files hold unsaved text, so a window close can be held. The browser has no such shell. */
export function reportUnsaved(count: number): void {
  const shell = (globalThis as { workbench?: Shell }).workbench;
  void shell?.request("window.unsaved", { count }).catch(() => undefined);
}
