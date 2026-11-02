import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { ensureSyntaxTree, StreamLanguage, syntaxTree } from "@codemirror/language";
import { python } from "@codemirror/legacy-modes/mode/python";
import { EditorState, type Extension, RangeSetBuilder } from "@codemirror/state";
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
}): Extension {
  return [
    StreamLanguage.define(python),
    highlighting,
    theme,
    history(),
    drawSelection(),
    EditorView.lineWrapping,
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
