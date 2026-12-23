import type { MenuItem } from "../../ui/ContextMenu";

/**
 * What the right click landed on (context-menus.html: "LaTeX editor — on a selection", "— on a grammar finding", "— on a
 * \kqvalue value"). A grammar finding is one LTeX+ reported (`grammar.ts`): its `rule` is what the card's note says (the
 * checker's own message, the mockup's "Subject–verb agreement"), `suggestions` are the replacements the card lists first, and
 * `word` is what "Add to dictionary" would add (absent when the finding covers more than one word).
 */
export type EditorTarget =
  | { kind: "selection" }
  | { kind: "value" }
  | { kind: "finding"; rule: string; suggestions: readonly string[]; word?: string };

/** What the menu can do; a missing action is drawn disabled, with the reason. */
export interface EditorActions {
  clipboard(command: "cut" | "copy" | "paste" | "selectAll" | "toggleComment"): void;
  wrap(before: string, after: string): void;
  insert(kind: "value" | "figure" | "table"): void;
  /** A grammar finding's menu: write a suggestion where the finding is, add its word to the project's dictionary, ignore its rule. */
  replace(text: string): void;
  addWord(): void;
  ignoreRule(): void;
}

const NO_CLAIMS = "claims are not built (ADR-0033)";
const NO_AGENT = "the manuscript has no agent session yet";

/** The `\kqvalue{…}` that holds `offset`, if one does: where its braces begin and end. */
export function valueAt(text: string, offset: number): { from: number; to: number } | undefined {
  for (const found of text.matchAll(/\\kqvalue\{[^}\n]*\}/g)) {
    const from = found.index ?? 0;
    const to = from + found[0].length;
    if (offset >= from && offset <= to) return { from, to };
  }
  return undefined;
}

/** The rows of the editor's context menu for a target, in the order of the mockup. */
export function editorRows(target: EditorTarget, act: EditorActions): MenuItem[] {
  const clipboard: MenuItem[] = [
    { label: "Cut", hint: "Ctrl+X", run: () => act.clipboard("cut") },
    { label: "Copy", hint: "Ctrl+C", run: () => act.clipboard("copy") },
    { label: "Paste", hint: "Ctrl+V", run: () => act.clipboard("paste") },
    { label: "Paste as plain text", hint: "Ctrl+Shift+V", run: () => act.clipboard("paste") },
    { label: "Select all", hint: "Ctrl+A", run: () => act.clipboard("selectAll") },
  ];
  const comment: MenuItem = {
    label: "Toggle comment",
    hint: "Ctrl+/",
    before: true,
    run: () => act.clipboard("toggleComment"),
  };
  const insert: MenuItem = {
    label: "Insert",
    up: target.kind === "value",
    children: [
      {
        label: "Citation from the library…",
        hint: "Ctrl+Alt+C",
        reason: "the citation picker is not built",
      },
      { label: "Reference to a label…", reason: "the label picker is not built" },
      { label: "Value from the ledger…", run: () => act.insert("value") },
      { label: "Figure from an artifact…", run: () => act.insert("figure") },
      { label: "Table from a run…", run: () => act.insert("table") },
    ],
  };
  if (target.kind === "finding")
    return [
      { label: target.rule, note: true },
      ...target.suggestions.map((word) => ({
        label: word,
        lead: true,
        run: () => act.replace(word),
      })),
      target.word === undefined
        ? {
            label: "Add to dictionary",
            before: true,
            reason: "the finding covers more than one word, and the dictionary takes words",
          }
        : { label: "Add to dictionary", before: true, run: () => act.addWord() },
      { label: "Ignore this rule", run: () => act.ignoreRule() },
      ...clipboard.map((row, at) => (at === 0 ? { ...row, before: true } : row)),
      comment,
      insert,
    ];
  if (target.kind === "value")
    return [
      { label: "Show claim", reason: NO_CLAIMS },
      { label: "Where this value comes from", reason: "the ledger's provenance view is not built" },
      {
        label: "Refresh from the ledger",
        reason: "the ledger's values are not read into the source yet",
      },
      ...clipboard.map((row, at) => (at === 0 ? { ...row, before: true } : row)),
      comment,
      insert,
    ];
  return [
    ...clipboard,
    comment,
    insert,
    {
      label: "Format",
      before: false,
      children: [
        {
          label: "Bold",
          code: "\\textbf{…}",
          hint: "Ctrl+B",
          run: () => act.wrap("\\textbf{", "}"),
        },
        {
          label: "Emphasis",
          code: "\\emph{…}",
          hint: "Ctrl+I",
          run: () => act.wrap("\\emph{", "}"),
        },
        { label: "Monospace", code: "\\texttt{…}", run: () => act.wrap("\\texttt{", "}") },
        { label: "Inline math", code: "$…$", before: true, run: () => act.wrap("$", "$") },
        { label: "Display math", code: "\\[ … \\]", run: () => act.wrap("\\[ ", " \\]") },
      ],
    },
    { label: "Link to claim…", before: true, reason: NO_CLAIMS },
    { label: "Find evidence in library", reason: "the evidence search is not built" },
    {
      label: "Show in PDF",
      hint: "Ctrl+Alt+J",
      reason: "the PDF preview has no source-to-page lookup yet",
    },
    {
      label: "Comment",
      hint: "Ctrl+Alt+M",
      before: true,
      reason: "comments on the source are not built",
    },
    { label: "Note", reason: "notes on the source are not built" },
    { label: "Suggest edit", reason: "Suggesting mode is not built" },
    {
      label: "Ask the agent",
      icon: "sparkle",
      before: true,
      up: true,
      children: [
        { label: "Rewrite more clearly", reason: NO_AGENT },
        { label: "Check against sources", reason: NO_AGENT },
        { label: "Explain", reason: NO_AGENT },
        { label: "Other…", reason: NO_AGENT },
      ],
    },
  ];
}
