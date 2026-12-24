/** The open notebooks and the shown one, kept so that a reload gives them back. */
export interface SavedTabs {
  tabs: string[];
  active?: string;
}

export const TABS_KEY = "kinquiria.notebook.tabs";

/** What storage holds, read defensively: anything but a list of paths is nothing. */
export function readTabs(raw: string | null): SavedTabs {
  try {
    const value: unknown = raw === null ? undefined : JSON.parse(raw);
    if (typeof value !== "object" || value === null) return { tabs: [] };
    const { tabs, active } = value as { tabs?: unknown; active?: unknown };
    const list = Array.isArray(tabs)
      ? tabs.filter((path): path is string => typeof path === "string")
      : [];
    return { tabs: list, ...(typeof active === "string" ? { active } : {}) };
  } catch {
    return { tabs: [] };
  }
}

/** The saved tabs that still exist, in their order, with the shown one last so that it ends shown. */
export function restorable(saved: SavedTabs, existing: readonly string[]): string[] {
  const here = new Set(existing);
  const tabs = [...new Set(saved.tabs)].filter((path) => here.has(path));
  if (saved.active === undefined || !tabs.includes(saved.active)) return tabs;
  return [...tabs.filter((path) => path !== saved.active), saved.active];
}

/** The open documents in the order they were opened; one that is not in the order yet comes last. Pure, as all of this. */
export function inOrder(order: readonly string[], open: readonly string[]): string[] {
  const here = new Set(open);
  const known = order.filter((path) => here.has(path));
  const seen = new Set(known);
  return [...known, ...open.filter((path) => !seen.has(path))];
}

/** The tab shown when this one closes: the one after it, else the one before. */
export function neighbour(tabs: readonly string[], closed: string): string | undefined {
  const at = tabs.indexOf(closed);
  return tabs[at + 1] ?? tabs[at - 1];
}
