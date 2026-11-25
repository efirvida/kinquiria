import {
  acceptCompletion,
  autocompletion,
  type CompletionContext,
  type CompletionResult,
  completionKeymap,
  completionStatus,
  startCompletion,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
} from "@codemirror/commands";
import { ensureSyntaxTree, indentUnit, StreamLanguage, syntaxTree } from "@codemirror/language";
import { python } from "@codemirror/legacy-modes/mode/python";
import {
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  RangeSetBuilder,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

/**
 * The names the MIT Python legacy mode gives its tokens, and the class each takes. The colours
 * are the `--syn-*` tokens of the theme below, as in the Manuscript editor; none is hard-coded.
 */
const MARKS: Record<string, Decoration> = {
  keyword: Decoration.mark({ class: "cm-py-kw" }),
  string: Decoration.mark({ class: "cm-py-str" }),
  number: Decoration.mark({ class: "cm-py-num" }),
  comment: Decoration.mark({ class: "cm-py-note" }),
  "variableName.definition": Decoration.mark({ class: "cm-py-fn" }),
  "variableName.standard": Decoration.mark({ class: "cm-py-fn" }),
  meta: Decoration.mark({ class: "cm-py-fn" }),
};

function marked(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { from, to } = view.viewport;
  const tree = ensureSyntaxTree(view.state, to, 50) ?? syntaxTree(view.state);
  tree.iterate({
    from,
    to,
    enter(node) {
      const mark = MARKS[node.name];
      if (mark && node.to > node.from) builder.add(node.from, node.to, mark);
    },
  });
  return builder.finish();
}

const highlighting = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = marked(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = marked(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Our tokens only, so both themes work without a reload. */
const theme = EditorView.theme({
  "&": {
    color: "var(--ink)",
    backgroundColor: "var(--src-bg, var(--sunken))",
    fontSize: "var(--code-size)",
  },
  "&.cm-focused": { outline: "none", boxShadow: "inset 0 0 0 2px var(--primary)" },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "var(--code-line, 21px)",
    overflow: "auto",
  },
  ".cm-content": { padding: "10px 0", caretColor: "var(--ink)" },
  ".cm-line": { padding: "0 var(--s-3)" },
  ".cm-cursor": { borderLeftColor: "var(--ink)", borderLeftWidth: "1.5px" },
  ".cm-selectionBackground": {
    backgroundColor: "color-mix(in srgb, var(--primary) 16%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "color-mix(in srgb, var(--primary) 28%, transparent)",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--ink-faint)",
    border: "none",
    borderRight: "1px solid var(--border)",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "3.4ch",
    padding: "0 var(--s-2) 0 0",
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
  },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--primary) 7%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
  ".cm-tooltip": {
    backgroundColor: "var(--surface)",
    color: "var(--ink)",
    border: "1px solid var(--border-strong)",
    borderRadius: "var(--radius-card)",
    boxShadow: "var(--shadow-float)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "var(--font-mono)",
    fontSize: "var(--code-size)",
    maxHeight: "12em",
  },
  ".cm-tooltip-autocomplete ul li": { padding: "0 var(--s-2)", lineHeight: "24px" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    backgroundColor: "var(--primary-soft)",
    color: "var(--ink)",
  },
  ".cm-completionMatchedText": {
    fontWeight: "600",
    color: "var(--primary)",
    textDecoration: "none",
  },
  ".cm-completionDetail": {
    color: "var(--ink-muted)",
    fontStyle: "normal",
    marginLeft: "var(--s-3)",
  },
  ".cm-py-kw": { color: "var(--syn-kw)", fontWeight: "500" },
  ".cm-py-fn": { color: "var(--syn-fn)" },
  ".cm-py-str": { color: "var(--syn-str)" },
  ".cm-py-num": { color: "var(--syn-num)" },
  ".cm-py-note": { color: "var(--syn-note)", fontStyle: "italic" },
});

/** How a run key leaves the cell: Ctrl/⌘+Enter stays, Shift+Enter goes to the next, Alt+Enter adds a cell below. */
export type RunHow = "stay" | "advance" | "insert";

/** Tab without a completion: a selection is indented, else the cursor moves to the next stop of four spaces. */
function indent(view: EditorView): boolean {
  if (view.state.selection.ranges.some((range) => !range.empty)) return indentMore(view);
  view.dispatch(
    view.state.changeByRange((range) => {
      const column = range.head - view.state.doc.lineAt(range.head).from;
      const spaces = " ".repeat(4 - (column % 4));
      return {
        changes: { from: range.head, insert: spaces },
        range: EditorSelection.cursor(range.head + spaces.length),
      };
    }),
    { scrollIntoView: true, userEvent: "input" },
  );
  return true;
}

/** Whether the cursor follows a name or a dot: there is something to complete. */
const afterName = (view: EditorView): boolean => {
  const { head } = view.state.selection.main;
  return head > 0 && /[\w.]/.test(view.state.doc.sliceString(head - 1, head));
};

/**
 * One code cell's editor. Tab is Jupyter's (ADR-0064 decision 2): it accepts a completion that is open, asks the
 * kernel after a name and shows what it offers, and indents when there is nothing to complete. The keyboard leaves
 * the cell with Escape (or Ctrl+M), never with Tab.
 */
export function pythonExtensions(options: {
  /** The accessible name, in a compartment of the caller's so that it can change when the cell moves. */
  label: Extension;
  /** The line numbers, in a compartment of the caller's so that Shift+L can switch them. */
  numbers: Extension;
  onChange(text: string): void;
  /** Ctrl/⌘+Enter runs the cell; Shift+Enter runs it and goes to the next; Alt+Enter runs it and adds one below. */
  onRun?(how: RunHow): void;
  /** Ctrl+Shift+-: the cell ends at the cursor (an offset in the text) and the rest becomes a new cell. */
  onSplit?(offset: number): void;
  /** What can follow the cursor, asked of the kernel; without it the editor completes nothing. */
  complete?(source: string, cursor: number): Promise<Completions | undefined>;
}): Extension {
  const run = options.onRun;
  const split = options.onSplit;
  const ask = options.complete;
  // What Tab asked of the kernel is used by the list it opens, so that the kernel is asked once.
  let asked: { source: string; cursor: number; answer: Completions | undefined } | undefined;
  const cached = ask
    ? async (source: string, cursor: number) => {
        if (asked?.source === source && asked.cursor === cursor) {
          const { answer } = asked;
          asked = undefined;
          return answer;
        }
        return ask(source, cursor);
      }
    : undefined;
  const tab = (view: EditorView): boolean => {
    const status = completionStatus(view.state);
    // A Tab in the first instants of a list (CodeMirror's interaction delay) waits; it never leaves the cell.
    if (status === "active") {
      acceptCompletion(view);
      return true;
    }
    const { head, empty } = view.state.selection.main;
    if (ask === undefined || !empty || !afterName(view)) return indent(view);
    const source = view.state.doc.toString();
    ask(source, head).then(
      (answer) => {
        // The person kept typing: the answer is for a place they have left.
        if (view.state.doc.toString() !== source || view.state.selection.main.head !== head) return;
        if (answer === undefined || answer.completions.length === 0) {
          indent(view);
          return;
        }
        asked = { source, cursor: head, answer };
        startCompletion(view);
      },
      () => indent(view),
    );
    return true;
  };
  return [
    StreamLanguage.define(python),
    highlighting,
    theme,
    options.numbers,
    indentUnit.of("    "),
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    ...(cached === undefined
      ? []
      : [
          autocompletion({
            override: [kernelSource(cached)],
            icons: false,
            // Tab is ours (above): it accepts, asks or indents.
            defaultKeymap: false,
          }),
          Prec.high(keymap.of(completionKeymap)),
        ]),
    Prec.high(
      keymap.of([
        { key: "Tab", run: tab },
        { key: "Shift-Tab", run: indentLess },
      ]),
    ),
    ...(run === undefined
      ? []
      : [
          Prec.highest(
            keymap.of([
              {
                key: "Mod-Enter",
                run: () => {
                  run("stay");
                  return true;
                },
              },
              {
                key: "Shift-Enter",
                run: () => {
                  run("advance");
                  return true;
                },
              },
              {
                key: "Alt-Enter",
                run: () => {
                  run("insert");
                  return true;
                },
              },
            ]),
          ),
        ]),
    ...(split === undefined
      ? []
      : [
          Prec.highest(
            keymap.of(
              ["Ctrl-Shift--", "Ctrl-_"].map((key) => ({
                key,
                run: (view: EditorView) => {
                  split(view.state.selection.main.head);
                  return true;
                },
              })),
            ),
          ),
        ]),
    // Escape is the way out of the editor (the cell's handler): CodeMirror's own Escape (it simplifies a selection) must not take it.
    keymap.of([...defaultKeymap.filter((binding) => binding.key !== "Escape"), ...historyKeymap]),
    options.label,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) options.onChange(update.state.doc.toString());
    }),
  ];
}

export const labelled = (label: string): Extension =>
  EditorView.contentAttributes.of({ "aria-label": label });

export const stateOf = (doc: string, extensions: Extension) =>
  EditorState.create({ doc, extensions });

/** What the kernel offered at a cursor: where the replaced text begins, and the names. */
export interface Completions {
  from: number;
  completions: readonly { name: string; kind: string; detail: string }[];
}

/** The kinds the kernel names, as the editor's own (the icon and the sort of a completion). */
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

/** A completion source that asks the kernel, and says nothing while the kernel is busy or has nothing. */
export function kernelSource(
  ask: (source: string, cursor: number) => Promise<Completions | undefined>,
): (context: CompletionContext) => Promise<CompletionResult | null> {
  return async (context) => {
    const word = context.matchBefore(/[\w.]*/);
    // Typing a name or a dot asks; the person's Ctrl+Space asks anywhere.
    if (!context.explicit && (word === null || word.from === word.to)) return null;
    const answer = await ask(context.state.doc.toString(), context.pos);
    if (context.aborted || answer === undefined || answer.completions.length === 0) return null;
    return {
      from: answer.from,
      options: answer.completions.map((item) => ({
        label: item.name,
        type: KINDS[item.kind] ?? "variable",
        ...(item.detail === "" ? {} : { detail: item.detail }),
      })),
      validFor: /^\w*$/,
    };
  };
}
