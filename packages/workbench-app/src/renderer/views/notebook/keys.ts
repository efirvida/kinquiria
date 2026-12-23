/** What a key does in command mode (JupyterLab 4's defaults, ADR-0064 decision 1). */
export type Command =
  | "up"
  | "down"
  | "extendUp"
  | "extendDown"
  | "extendTop"
  | "extendBottom"
  | "selectAll"
  | "insertAbove"
  | "insertBelow"
  | "headingAbove"
  | "headingBelow"
  | "delete"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "pasteBelow"
  | "pasteAbove"
  | "toMarkdown"
  | "toCode"
  | "toRaw"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"
  | "merge"
  | "mergeAbove"
  | "mergeBelow"
  | "moveUp"
  | "moveDown"
  | "lineNumbers"
  | "interrupt"
  | "restart"
  | "toggleOutputs"
  | "headingLeft"
  | "headingRight"
  | "collapseAll"
  | "expandAll"
  | "sideBySide"
  | "scrollOutputs";

export interface Stroke {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** The first key of a two-key command (D D, I I), and when it was pressed. */
export interface Pending {
  key: string;
  at: number;
}

/** Jupyter waits a second for the second key. */
export const CHORD_MS = 1000;

const PLAIN: Record<string, Command> = {
  arrowup: "up",
  k: "up",
  arrowdown: "down",
  j: "down",
  a: "insertAbove",
  b: "insertBelow",
  x: "cut",
  c: "copy",
  v: "pasteBelow",
  z: "undo",
  m: "toMarkdown",
  y: "toCode",
  r: "toRaw",
  o: "toggleOutputs",
  arrowleft: "headingLeft",
  arrowright: "headingRight",
  "1": "heading1",
  "2": "heading2",
  "3": "heading3",
  "4": "heading4",
  "5": "heading5",
  "6": "heading6",
};

const SHIFTED: Record<string, Command> = {
  arrowup: "extendUp",
  k: "extendUp",
  arrowdown: "extendDown",
  j: "extendDown",
  home: "extendTop",
  end: "extendBottom",
  a: "headingAbove",
  b: "headingBelow",
  v: "pasteAbove",
  z: "redo",
  m: "merge",
  l: "lineNumbers",
  r: "sideBySide",
  o: "scrollOutputs",
};

const CHORDS: Record<string, Command> = { d: "delete", i: "interrupt", "0": "restart" };

export interface Mapped {
  command?: Command;
  pending?: Pending;
  /** The key was taken: the page must not also act on it. */
  taken: boolean;
}

/**
 * The command a key stroke is in command mode, given the first key of a chord still waiting. Keys with
 * Ctrl, ⌘ or Alt are the page's (copy, paste, find…) except the few Jupyter binds with them. Pure.
 */
export function commandFor(stroke: Stroke, pending: Pending | undefined, now: number): Mapped {
  const key = stroke.key.toLowerCase();
  const mod = stroke.ctrlKey || stroke.metaKey;
  if (mod && !stroke.altKey) {
    if (!stroke.shiftKey && key === "a") return { command: "selectAll", taken: true };
    if (!stroke.shiftKey && key === "backspace") return { command: "mergeAbove", taken: true };
    if (stroke.shiftKey && key === "m") return { command: "mergeBelow", taken: true };
    if (stroke.shiftKey && key === "arrowup") return { command: "moveUp", taken: true };
    if (stroke.shiftKey && key === "arrowdown") return { command: "moveDown", taken: true };
    if (stroke.shiftKey && key === "arrowleft") return { command: "collapseAll", taken: true };
    if (stroke.shiftKey && key === "arrowright") return { command: "expandAll", taken: true };
    return { taken: false };
  }
  if (mod || stroke.altKey) return { taken: false };
  if (stroke.shiftKey) {
    const command = SHIFTED[key];
    return command === undefined ? { taken: false } : { command, taken: true };
  }
  const chord = CHORDS[key];
  if (chord !== undefined) {
    if (pending !== undefined && pending.key === key && now - pending.at <= CHORD_MS)
      return { command: chord, taken: true };
    return { pending: { key, at: now }, taken: true };
  }
  const command = PLAIN[key];
  return command === undefined ? { taken: false } : { command, taken: true };
}
