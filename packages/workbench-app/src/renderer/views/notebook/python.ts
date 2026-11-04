import {
  acceptCompletion,
  autocompletion,
  type CompletionContext,
  type CompletionResult,
  completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { ensureSyntaxTree, StreamLanguage, syntaxTree } from "@codemirror/language";
import { python } from "@codemirror/legacy-modes/mode/python";
import { EditorState, type Extension, Prec, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  keymap,
  lineNumbers,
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
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "21px", overflow: "auto" },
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

/** One code cell's editor. Tab is left to the page, so that the keyboard can always leave a cell. */
export function pythonExtensions(options: {
  /** The accessible name, in a compartment of the caller's so that it can change when the cell moves. */
  label: Extension;
  onChange(text: string): void;
  /** Ctrl/⌘+Enter runs the cell; Shift+Enter runs it and goes to the next. */
  onRun?(advance: boolean): void;
  /** What can follow the cursor, asked of the kernel; without it the editor completes nothing. */
  complete?(source: string, cursor: number): Promise<Completions | undefined>;
}): Extension {
  const run = options.onRun;
  return [
    StreamLanguage.define(python),
    highlighting,
    theme,
    lineNumbers(),
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    ...(options.complete === undefined
      ? []
      : [
          autocompletion({
            override: [kernelSource(options.complete)],
            icons: false,
            // Tab accepts a completion while one is open; with none it is left to the page (a way out of the cell).
            defaultKeymap: false,
          }),
          Prec.high(keymap.of([{ key: "Tab", run: acceptCompletion }, ...completionKeymap])),
        ]),
    ...(run === undefined
      ? []
      : [
          Prec.highest(
            keymap.of([
              {
                key: "Mod-Enter",
                run: () => {
                  run(false);
                  return true;
                },
              },
              {
                key: "Shift-Enter",
                run: () => {
                  run(true);
                  return true;
                },
              },
            ]),
          ),
        ]),
    keymap.of([...defaultKeymap, ...historyKeymap]),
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
