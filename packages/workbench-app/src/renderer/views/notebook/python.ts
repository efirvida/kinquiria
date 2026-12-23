/** How a run key leaves the cell: Ctrl/⌘+Enter stays, Shift+Enter goes to the next, Alt+Enter adds a cell below. */
export type RunHow = "stay" | "advance" | "insert";

/** What the kernel offered at a cursor: where the replaced text begins, and the names. */
export interface Completions {
  from: number;
  completions: readonly { name: string; kind: string; detail: string }[];
}

/** The kinds the kernel names, as the editor's own (the sort of a completion). */
const KINDS: Record<string, string> = {
  module: "namespace",
  class: "class",
  function: "function",
  instance: "variable",
  statement: "variable",
  param: "variable",
  property: "property",
  keyword: "keyword",
  path: "text",
};

/** The kernel's answer as the editor's completions; nothing when the kernel is busy or has nothing. */
export function editorCompletions(answer: Completions | undefined):
  | {
      from: number;
      items: { label: string; kind: string; detail?: string }[];
    }
  | undefined {
  if (answer === undefined || answer.completions.length === 0) return undefined;
  return {
    from: answer.from,
    items: answer.completions.map((item) => ({
      label: item.name,
      kind: KINDS[item.kind] ?? "variable",
      ...(item.detail === "" ? {} : { detail: item.detail }),
    })),
  };
}

/** What the kernel says of the name at a cursor; nothing found, or its text as it writes it. */
export interface HelpAnswer {
  found: boolean;
  text?: string;
}
