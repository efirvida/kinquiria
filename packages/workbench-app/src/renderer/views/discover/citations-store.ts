import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useSyncExternalStore } from "react";

export type CitationsView = Methods["discover.citations"]["result"];
export interface CitationsPublished {
  /** The Citations mode is the one on screen: the dock then shows its Result and stages. */
  readonly active: boolean;
  readonly view: CitationsView | undefined;
}

let state: CitationsPublished = { active: false, view: undefined };
const listeners = new Set<() => void>();
/** The Citations mode tells the sibling dock what it is showing; the dock does not ask the server twice. */
export function publishCitations(next: CitationsPublished): void {
  if (next.active === state.active && next.view === state.view) return;
  state = next;
  for (const listener of listeners) listener();
}
export const useCitationsPublished = (): CitationsPublished =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
