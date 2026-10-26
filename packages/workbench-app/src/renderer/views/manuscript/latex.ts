import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { ensureSyntaxTree, StreamLanguage, syntaxTree } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { EditorState, type Extension, RangeSetBuilder } from "@codemirror/state";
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
 * The names the MIT `stex` legacy mode gives its tokens, and the class each takes. The colours live
 * in the theme below as `--syn-*` tokens; the grammar is never Overleaf's (ADR-0013 decision 5).
 */
const MARKS: Record<string, Decoration> = {
  tagName: Decoration.mark({ class: "cm-tex-cmd" }),
  bracket: Decoration.mark({ class: "cm-tex-brace" }),
  comment: Decoration.mark({ class: "cm-tex-comment" }),
  keyword: Decoration.mark({ class: "cm-tex-math" }),
  number: Decoration.mark({ class: "cm-tex-math" }),
  "variableName.special": Decoration.mark({ class: "cm-tex-math" }),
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
    flex: "1 1 auto",
    minHeight: "0",
    height: "100%",
    color: "var(--ink)",
    backgroundColor: "var(--surface)",
    fontSize: "var(--code-size)",
  },
  "&.cm-focused": { outline: "none", boxShadow: "inset 0 0 0 2px var(--primary)" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "21px", overflow: "auto" },
  ".cm-content": { padding: "var(--s-2) 0", caretColor: "var(--ink)" },
  ".cm-line": { padding: "0 var(--s-3) 0 var(--s-2)" },
  ".cm-cursor": { borderLeftColor: "var(--ink)", borderLeftWidth: "1.5px" },
  ".cm-selectionBackground": {
    backgroundColor: "color-mix(in srgb, var(--primary) 16%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "color-mix(in srgb, var(--primary) 28%, transparent)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--surface)",
    color: "var(--ink-muted)",
    border: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "48px",
    padding: "0 var(--s-3) 0 0",
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
  },
  ".cm-tex-cmd": { color: "var(--syn-cmd)", fontWeight: "500" },
  ".cm-tex-brace": { color: "var(--syn-brace)" },
  ".cm-tex-comment": { color: "var(--syn-comment)", fontStyle: "italic" },
  ".cm-tex-math": { color: "var(--syn-math)" },
});

/**
 * The line break the file uses, so that the text goes back to disk as it came. CodeMirror would
 * otherwise split on any of CR, LF and CRLF and save with LF. With "\n" a stray CR stays in the line.
 */
export const lineBreakOf = (text: string): "\r\n" | "\n" =>
  text.includes("\r\n") && !/(^|[^\r])\n/.test(text) ? "\r\n" : "\n";

/** The editor's behaviour, apart from what the caller decides: save, change and the accessible name. */
export function latexExtensions(options: {
  label: string;
  lineBreak: "\r\n" | "\n";
  onChange(text: string): void;
  onSave(): void;
}): Extension {
  return [
    EditorState.lineSeparator.of(options.lineBreak),
    StreamLanguage.define(stex),
    highlighting,
    theme,
    lineNumbers(),
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    keymap.of([
      {
        key: "Mod-s",
        preventDefault: true,
        run: () => {
          options.onSave();
          return true;
        },
      },
      ...defaultKeymap,
      ...historyKeymap,
    ]),
    EditorView.contentAttributes.of({ "aria-label": options.label }),
    EditorView.updateListener.of((update) => {
      // `toString()` always joins with "\n"; the file's own line break is the state's.
      if (update.docChanged)
        options.onChange(
          update.state.doc.sliceString(0, update.state.doc.length, update.state.lineBreak),
        );
    }),
  ];
}
