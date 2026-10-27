import { createContext, useContext } from "react";
import type { Found } from "./types";

export interface DiscoverSelection {
  selected: string | undefined;
  works: readonly Found[];
  /** The works an import, acceptance or skip is running for: the table and the dock both show it. */
  busy: ReadonlySet<string>;
  onSelect(key: string): void;
}
const Context = createContext<DiscoverSelection | null>(null);
export const DiscoverSelectionProvider = Context.Provider;

/** Shared by the main results and the sibling dock; neither duplicates the selected work. */
export function useDiscoverSelection(): DiscoverSelection {
  const value = useContext(Context);
  if (!value) throw new Error("Discover selection needs a DiscoverSelectionProvider.");
  return value;
}
