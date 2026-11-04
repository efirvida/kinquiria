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
