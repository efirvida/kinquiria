import { useEffect, useSyncExternalStore } from "react";

/**
 * Width and visibility of the side panel and the dock. docs/design/identity.md fixes the ranges
 * (side panel 240-320 px, dock 340-800 px). The state lives in client storage, like the theme, and
 * reaches the layout through the two grid custom properties on :root, written to an adopted
 * stylesheet (the CSP forbids inline style attributes).
 */
export type PanelId = "side" | "dock";

export const LIMITS: Record<PanelId, { min: number; max: number; fallback: number }> = {
  side: { min: 240, max: 320, fallback: 264 },
  dock: { min: 340, max: 800, fallback: 480 },
};
const VARIABLE: Record<PanelId, string> = { side: "--sidepanel-w", dock: "--dock-w" };
/** The width a panel has when it shows. A hidden panel keeps it, so that its contents do not reflow and lose their scroll. */
const OPEN: Record<PanelId, string> = { side: "--sidepanel-open-w", dock: "--dock-open-w" };
const KEY = "gs-panels";
/** A hidden dock keeps this much of its column for the strip that shows it again. */
const STRIP = 44;

interface PanelState {
  width: number;
  hidden: boolean;
}
type State = Record<PanelId, PanelState>;

const clamp = (panel: PanelId, width: number) =>
  Math.min(LIMITS[panel].max, Math.max(LIMITS[panel].min, Math.round(width)));

function read(): State {
  const state: State = {
    side: { width: LIMITS.side.fallback, hidden: false },
    dock: { width: LIMITS.dock.fallback, hidden: false },
  };
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<
      Record<PanelId, Partial<PanelState>>
    >;
    for (const panel of ["side", "dock"] as const) {
      const width = stored[panel]?.width;
      if (typeof width === "number") state[panel].width = clamp(panel, width);
      state[panel].hidden = stored[panel]?.hidden === true;
    }
  } catch {
    // Storage blocked or damaged: the defaults.
  }
  return state;
}

/** Whether the person ever dragged the dock: only then does their width win over a view's own default. */
let dockChosen = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { dock?: { width?: unknown } };
    return typeof stored.dock?.width === "number";
  } catch {
    return false;
  }
})();
/** The dock width the open view draws when the person has not chosen one (the Files mockups draw 380 px). */
let viewDock: number | undefined;

let state = read();
const listeners = new Set<() => void>();
let sheet: CSSStyleSheet | undefined;

function paint() {
  if (typeof CSSStyleSheet === "undefined") return;
  sheet ??= new CSSStyleSheet();
  const open = (panel: PanelId): string => {
    if (panel === "side") return `${state.side.width}px`;
    const dock = !dockChosen && viewDock !== undefined ? viewDock : state.dock.width;
    // In a narrow window, or with a large interface, the dock gives way before the page does.
    return `max(300px, min(${dock}px, 100vw - 640px))`;
  };
  const width = (panel: PanelId): string =>
    !state[panel].hidden ? open(panel) : panel === "dock" ? `${STRIP}px` : "0px";
  const rule = (panel: PanelId) =>
    `${VARIABLE[panel]}: ${width(panel)}; ${OPEN[panel]}: ${open(panel)};`;
  sheet.replaceSync(`:root { ${rule("side")} ${rule("dock")} }`);
  if (!document.adoptedStyleSheets.includes(sheet))
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

function commit(next: State) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Ignored: the choice then lasts for this load only.
  }
  paint();
  for (const listener of listeners) listener();
}

export const resizePanel = (panel: PanelId, width: number) => {
  if (panel === "dock") dockChosen = true;
  commit({ ...state, [panel]: { width: clamp(panel, width), hidden: false } });
};
export const resetPanel = (panel: PanelId) => resizePanel(panel, LIMITS[panel].fallback);
export const togglePanel = (panel: PanelId, hidden?: boolean) =>
  commit({
    ...state,
    [panel]: { ...state[panel], hidden: hidden ?? !state[panel].hidden },
  });

/** While the calling view is mounted, its dock opens at `width` unless the person has set one. */
export function useDockDefault(width: number): void {
  useEffect(() => {
    viewDock = width;
    paint();
    return () => {
      viewDock = undefined;
      paint();
    };
  }, [width]);
}

export const usePanels = (): State =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );

export const startPanels = paint;
