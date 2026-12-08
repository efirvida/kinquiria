import * as monaco from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { type RefObject, useEffect, useRef } from "react";
import type { LanguageDef, LanguageSyntax } from "../languages";
// The editing features of the editor, each one its own module: what Files needs of a text editor and nothing of the
// language services (JSON, CSS, HTML, TypeScript), which would add workers this app does not load.
// The icon font of the editor (the folding arrows are glyphs of it); Vite emits the font file, which font-src 'self' allows.
import "../../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css";
import "monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching";
import "monaco-editor/editor/contrib/caretOperations/browser/transpose";
import "monaco-editor/editor/contrib/clipboard/browser/clipboard";
import "monaco-editor/editor/contrib/comment/browser/comment";
import "monaco-editor/editor/contrib/contextmenu/browser/contextmenu";
import "monaco-editor/editor/contrib/cursorUndo/browser/cursorUndo";
import "monaco-editor/editor/contrib/folding/browser/folding";
import "monaco-editor/editor/contrib/indentation/browser/indentation";
import "monaco-editor/editor/contrib/lineSelection/browser/lineSelection";
import "monaco-editor/editor/contrib/linesOperations/browser/linesOperations";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor";
import "monaco-editor/editor/contrib/readOnlyMessage/browser/contribution";
import "monaco-editor/editor/contrib/snippet/browser/snippetController2";
import "monaco-editor/editor/contrib/suggest/browser/suggestController";
import "monaco-editor/editor/contrib/wordOperations/browser/wordOperations";
import "monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoLineQuickAccess";
import "monaco-editor/features/find/register";
import { activeScheme, getAppearance } from "../appearance/appearance";
import { monacoTheme } from "../appearance/schemes";

/**
 * The editor's workers are bundled by Vite and served from this origin (the CSP allows `worker-src 'self'`). Only the
 * editor's own worker (diff, word lookup) is wanted: no language service runs.
 */
const environment = globalThis as unknown as {
  MonacoEnvironment?: { getWorker(id: string, label: string): Worker };
};
environment.MonacoEnvironment ??= { getWorker: () => new EditorWorker() };

const registered = new Map<string, Promise<void>>();
/** Tells Monaco a language, once, with its Monarch tokenizer; plain text needs nothing. */
function register(language: LanguageDef): Promise<void> {
  const known = registered.get(language.id);
  if (known) return known;
  const load = language.load;
  const done = !load
    ? Promise.resolve()
    : load().then((syntax: LanguageSyntax) => {
        monaco.languages.register({ id: language.id, extensions: [...language.extensions] });
        if (syntax.conf) monaco.languages.setLanguageConfiguration(language.id, syntax.conf);
        monaco.languages.setMonarchTokensProvider(language.id, syntax.language);
      });
  registered.set(language.id, done);
  return done;
}

const THEME = "kinquiria";

/** A design token that is not a colour (a font, a size), as the stylesheet states it. */
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Colours the editor from the scheme the person chose (ADR-0065 decision 5), `default` being the mode's own. */
function applyTheme(): void {
  monaco.editor.defineTheme(THEME, monacoTheme(activeScheme()));
  monaco.editor.setTheme(THEME);
}

/** The editor font size of the appearance settings, and the line height that goes with it (size × 1.5). */
const fontOptions = () => ({
  fontSize: getAppearance().size,
  lineHeight: getAppearance().size * 1.5,
});

export interface TextEditorProps {
  /** The path: one model per path, so undo history and the view are not shared between tabs. */
  path: string;
  /** The text the editor shows; the editor reports what the person types and takes this back when it changes from outside. */
  value: string;
  language: LanguageDef;
  readOnly: boolean;
  /** Wraps long lines (the manuscript's source does, as files-manuscript.html draws it); a text file scrolls sideways. */
  wrap?: boolean;
  /** The accessible name of the editor (its textbox). */
  label: string;
  onChange(text: string): void;
  onSave(): void;
  /** 1-based; `undefined` when the editor is gone. */
  onCursor(position: { line: number; column: number } | undefined): void;
  /** For a viewer that has to move the caret or draw something at it (the manuscript's outline and citation list). */
  handle?: RefObject<TextEditorHandle | null>;
  /** A key pressed in the editor; answering `true` takes it, and the editor does not act on it. */
  onKey?(event: KeyboardEvent): boolean;
  /** The editor of a notebook cell (ADR-0060 Q1): it is as tall as its text, wraps, completes from `complete` and has no scrollbars of its own. */
  cell?: boolean;
  /** Line numbers (a cell's Shift+L switches them). */
  numbers?: boolean;
  /** Spaces of one indent level. */
  tabSize?: number;
  /** What can follow the caret, asked of the kernel; without it the editor completes nothing. */
  complete?(source: string, cursor: number): Promise<EditorCompletions | undefined>;
  /** The editor exists and `handle` is set. */
  onReady?(): void;
  /**
   * The editor draws no context menu of its own and asks for one instead: a right click, or Shift+F10 / the Menu key at the
   * caret. `x` and `y` are client pixels; `offset` is where the click (or the caret) is in the text.
   */
  onContextMenu?(request: { x: number; y: number; offset: number }): void;
}

/** What a completion source offered at a caret: where the replaced text begins (an offset) and the names. */
export interface EditorCompletions {
  from: number;
  items: readonly { label: string; kind: string; detail?: string }[];
}

const KINDS: Record<string, monaco.languages.CompletionItemKind> = {
  namespace: monaco.languages.CompletionItemKind.Module,
  class: monaco.languages.CompletionItemKind.Class,
  function: monaco.languages.CompletionItemKind.Function,
  variable: monaco.languages.CompletionItemKind.Variable,
  property: monaco.languages.CompletionItemKind.Property,
  keyword: monaco.languages.CompletionItemKind.Keyword,
  text: monaco.languages.CompletionItemKind.Text,
};

/** What a viewer may do to the editor without seeing Monaco. */
export interface TextEditorHandle {
  focus(): void;
  /** Puts the caret at the start of a 1-based line and scrolls it into view. */
  goToLine(line: number): void;
  /** The caret: its line text before it, and where its line ends on screen (pixels from the editor's top left). */
  caret(): { line: number; column: number; before: string; left: number; top: number } | undefined;
  /** Replaces what the caret's line holds from `fromColumn` (1-based) up to the caret. */
  replaceBeforeCaret(fromColumn: number, text: string): void;
  /**
   * Writes `text` at the caret (over the selection) as ONE undoable edit, together with `also`, edits elsewhere whose offsets are
   * in the text as it was before. A `block` starts and ends on its own lines and keeps the indentation of the line it is written on.
   */
  insert(
    text: string,
    options?: { block?: boolean; also?: readonly { offset: number; text: string }[] },
  ): void;
  /** The caret as an offset in the text. */
  offset(): number | undefined;
  /** Selects a 1-based line (the caret at its start), scrolls to it and focuses; false when there is no such line. */
  selectLine(line: number): boolean;
  /** What the editor's own actions do, for a menu that is not Monaco's: the clipboard, select all, comment the line. */
  run(command: "cut" | "copy" | "paste" | "selectAll" | "toggleComment"): void;
  /**
   * Puts `before` and `after` around the selection as ONE undoable edit, the selected text staying selected; with nothing selected
   * the caret goes between them.
   */
  wrap(before: string, after: string): void;
}

/**
 * The only place Monaco is used (ADR-0060 §6). A viewer asks for an editor with text and a language and gets edits back;
 * Monaco's types do not leave this file. It is a lazy chunk of its own (vite.config.ts) because viewers are lazy.
 */
export function TextEditor(props: TextEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | undefined>(undefined);
  // The callbacks and the last text the editor and the owner agreed on live in refs, so one editor serves every render.
  const latest = useRef(props);
  latest.current = props;
  const agreed = useRef(props.value);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let disposed = false;
    const disposables: monaco.IDisposable[] = [];
    applyTheme();
    const rethemed = new MutationObserver(applyTheme);
    rethemed.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", applyTheme);
    // The person changed the scheme, the size or the theme (appearance.ts fires this after each change).
    const restyled = () => {
      applyTheme();
      editor.current?.updateOptions(fontOptions());
    };
    window.addEventListener("gs-appearance", restyled);
    const { path, language } = latest.current;
    void register(language).then(() => {
      if (disposed) return;
      const { value, readOnly, label } = latest.current;
      const uri = monaco.Uri.from({ scheme: "project", path: `/${path}` });
      const model =
        monaco.editor.getModel(uri) ?? monaco.editor.createModel(value, language.id, uri);
      if (model.getValue() !== value) model.setValue(value);
      agreed.current = value;
      const cell = latest.current.cell === true;
      if (cell)
        node.style.height = `${Math.max(1, model.getLineCount()) * fontOptions().lineHeight + 20}px`;
      const made = monaco.editor.create(node, {
        model,
        theme: THEME,
        readOnly,
        ariaLabel: label,
        automaticLayout: true,
        fontFamily: token("--font-mono"),
        ...fontOptions(),
        lineNumbers: latest.current.numbers === false ? "off" : "on",
        // The empty last line of a file that ends in a newline is a line like the others (the dimmed number fails the contrast rule).
        renderFinalNewline: "on",
        lineNumbersMinChars: cell ? 3 : 6,
        lineDecorationsWidth: cell ? 12 : 24,
        glyphMargin: false,
        folding: true,
        foldingStrategy: "auto",
        showFoldingControls: "always",
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        overviewRulerBorder: false,
        renderLineHighlight: readOnly ? "none" : "line",
        // ADR-0065 decision 4: pairs are coloured with the scheme's six colours (one colour repeated in a scheme that has one).
        bracketPairColorization: { enabled: true },
        guides: { indentation: false, highlightActiveIndentation: false, bracketPairs: false },
        renderWhitespace: "none",
        wordWrap: latest.current.wrap || cell ? "on" : "off",
        tabSize: latest.current.tabSize ?? 2,
        insertSpaces: true,
        detectIndentation: false,
        padding: cell ? { top: 10, bottom: 10 } : { top: 8, bottom: 8 },
        scrollbar: cell
          ? {
              vertical: "hidden",
              horizontal: "hidden",
              handleMouseWheel: false,
              alwaysConsumeMouseWheel: false,
            }
          : { alwaysConsumeMouseWheel: false },
        contextmenu: latest.current.onContextMenu === undefined,
        // A cell asks the kernel as the person types a name or a dot; the editor's own words are never offered.
        quickSuggestions: cell ? { other: true, comments: false, strings: false } : false,
        suggestOnTriggerCharacters: cell,
        wordBasedSuggestions: "off",
        acceptSuggestionOnCommitCharacter: false,
        snippetSuggestions: "none",
        suggest: { showIcons: false, showStatusBar: false, preview: false },
        fixedOverflowWidgets: cell,
        occurrencesHighlight: "off",
        selectionHighlight: false,
        links: false,
        hover: { enabled: "off" },
        unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
        accessibilitySupport: "auto",
      });
      editor.current = made;
      if (cell)
        disposables.push(
          made.onDidContentSizeChange(({ contentHeight }) => {
            node.style.height = `${contentHeight}px`;
            made.layout();
          }),
        );
      disposables.push(
        made,
        made.onDidChangeModelContent(() => {
          const text = made.getValue();
          if (text === agreed.current) return;
          agreed.current = text;
          latest.current.onChange(text);
        }),
        // files-text.html draws no caret position, and no current line, for a text it only shows.
        made.onDidChangeCursorPosition(({ position }) => {
          if (!latest.current.readOnly)
            latest.current.onCursor({ line: position.lineNumber, column: position.column });
        }),
      );
      // A cell does not take Ctrl+S: it is the notebook's, and reaches it.
      if (!cell)
        made.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => latest.current.onSave());
      if (latest.current.onContextMenu)
        disposables.push(
          made.onContextMenu((event) => {
            event.event.preventDefault();
            const selection = made.getSelection();
            const target = event.target.position;
            // As the editor's own menu does: a click outside the selection puts the caret where it was made.
            if (target && !selection?.containsPosition(target)) made.setPosition(target);
            const at = target ?? made.getPosition();
            if (!at) return;
            made.focus();
            latest.current.onContextMenu?.({
              x: event.event.browserEvent.clientX,
              y: event.event.browserEvent.clientY,
              offset: model.getOffsetAt(at),
            });
          }),
        );
      disposables.push(
        made.onKeyDown((event) => {
          const key = event.browserEvent;
          if (
            latest.current.onContextMenu &&
            (key.key === "ContextMenu" || (key.key === "F10" && key.shiftKey))
          ) {
            const position = made.getPosition();
            const shown = position && made.getScrolledVisiblePosition(position);
            if (position && shown) {
              const box = made.getDomNode()?.getBoundingClientRect();
              event.preventDefault();
              event.stopPropagation();
              latest.current.onContextMenu({
                x: (box?.left ?? 0) + shown.left,
                y: (box?.top ?? 0) + shown.top + shown.height,
                offset: model.getOffsetAt(position),
              });
              return;
            }
          }
          if (latest.current.onKey?.(event.browserEvent)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }),
      );
      // What the kernel offered for the Tab that asked, so that the list it opens does not ask again.
      let asked:
        | { source: string; cursor: number; answer: EditorCompletions | undefined }
        | undefined;
      const ask = (source: string, cursor: number): Promise<EditorCompletions | undefined> => {
        if (asked?.source === source && asked.cursor === cursor) {
          const { answer } = asked;
          asked = undefined;
          return Promise.resolve(answer);
        }
        return latest.current.complete?.(source, cursor) ?? Promise.resolve(undefined);
      };
      if (cell && latest.current.complete) {
        disposables.push(
          monaco.languages.registerCompletionItemProvider(language.id, {
            triggerCharacters: ["."],
            async provideCompletionItems(on, at) {
              if (on !== model) return null;
              const answer = await ask(on.getValue(), on.getOffsetAt(at));
              if (!answer || answer.items.length === 0) return null;
              const start = on.getPositionAt(answer.from);
              return {
                suggestions: answer.items.map((item, order) => ({
                  label: item.detail
                    ? { label: item.label, detail: ` ${item.detail}` }
                    : item.label,
                  kind: KINDS[item.kind] ?? monaco.languages.CompletionItemKind.Variable,
                  insertText: item.label,
                  filterText: item.label,
                  sortText: String(order).padStart(6, "0"),
                  range: {
                    startLineNumber: start.lineNumber,
                    startColumn: start.column,
                    endLineNumber: at.lineNumber,
                    endColumn: at.column,
                  },
                })),
              };
            },
          }),
        );
        // Tab is Jupyter's (ADR-0064 decision 2): with the list open it accepts (Monaco's own); after a name it asks the
        // kernel and shows what it offers; with nothing to complete it indents.
        const indent = () => made.trigger("tab", "tab", null);
        made.addCommand(
          monaco.KeyCode.Tab,
          () => {
            const at = made.getPosition();
            const selection = made.getSelection();
            const before = at
              ? model.getValueInRange({
                  startLineNumber: at.lineNumber,
                  startColumn: Math.max(1, at.column - 1),
                  endLineNumber: at.lineNumber,
                  endColumn: at.column,
                })
              : "";
            if (!at || !selection?.isEmpty() || !/[\w.]/.test(before)) return indent();
            const source = model.getValue();
            const cursor = model.getOffsetAt(at);
            latest.current.complete?.(source, cursor).then(
              (answer) => {
                const now = made.getPosition();
                if (
                  model.getValue() !== source ||
                  now?.lineNumber !== at.lineNumber ||
                  now.column !== at.column
                )
                  return;
                if (!answer || answer.items.length === 0) return indent();
                asked = { source, cursor, answer };
                made.trigger("tab", "editor.action.triggerSuggest", {});
              },
              () => indent(),
            );
          },
          "editorTextFocus && !editorReadonly && !suggestWidgetVisible",
        );
      }
      const handle = latest.current.handle;
      if (handle)
        handle.current = {
          focus: () => made.focus(),
          goToLine(line) {
            const at = Math.max(1, Math.min(line, model.getLineCount()));
            made.setPosition({ lineNumber: at, column: 1 });
            made.revealLineNearTop(at);
            made.focus();
          },
          caret() {
            const position = made.getPosition();
            const shown = position && made.getScrolledVisiblePosition(position);
            if (!position || !shown) return undefined;
            return {
              line: position.lineNumber,
              column: position.column,
              before: model.getValueInRange({
                startLineNumber: position.lineNumber,
                startColumn: 1,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
              }),
              left: shown.left,
              top: shown.top + shown.height,
            };
          },
          offset() {
            const position = made.getPosition();
            return position ? model.getOffsetAt(position) : undefined;
          },
          selectLine(line) {
            if (!Number.isInteger(line) || line < 1 || line > model.getLineCount()) return false;
            // The caret is at the start of the line and the line is selected.
            made.setSelection({
              selectionStartLineNumber: line,
              selectionStartColumn: model.getLineMaxColumn(line),
              positionLineNumber: line,
              positionColumn: 1,
            });
            made.revealLineInCenter(line);
            made.focus();
            return true;
          },
          run(command) {
            made.focus();
            if (command === "paste") {
              // The clipboard holds text the editor takes as it is: "Paste as plain text" is the same act here.
              void navigator.clipboard
                ?.readText()
                .then((text) => made.trigger("menu", "paste", { text }))
                .catch(() => undefined);
              return;
            }
            const action = {
              cut: "editor.action.clipboardCutAction",
              copy: "editor.action.clipboardCopyAction",
              selectAll: "editor.action.selectAll",
              toggleComment: "editor.action.commentLine",
            }[command];
            void made.getAction(action)?.run();
          },
          wrap(before, after) {
            const selection = made.getSelection();
            if (!selection) return;
            const inner = model.getValueInRange(selection);
            made.pushUndoStop();
            made.executeEdits("format", [
              { range: selection, text: `${before}${inner}${after}`, forceMoveMarkers: true },
            ]);
            made.pushUndoStop();
            // The selection is what was inside, whether it was typed text or nothing.
            const start = model.getPositionAt(
              model.getOffsetAt(selection.getStartPosition()) + before.length,
            );
            const end = model.getPositionAt(model.getOffsetAt(start) + inner.length);
            made.setSelection({
              selectionStartLineNumber: start.lineNumber,
              selectionStartColumn: start.column,
              positionLineNumber: end.lineNumber,
              positionColumn: end.column,
            });
            made.focus();
          },
          replaceBeforeCaret(fromColumn, text) {
            const position = made.getPosition();
            if (!position) return;
            made.executeEdits("complete", [
              {
                range: {
                  startLineNumber: position.lineNumber,
                  startColumn: fromColumn,
                  endLineNumber: position.lineNumber,
                  endColumn: position.column,
                },
                text,
                forceMoveMarkers: true,
              },
            ]);
            made.focus();
          },
          insert(text, options) {
            const model = made.getModel();
            const selection = made.getSelection();
            if (!model || !selection) return;
            const first = model.getLineContent(selection.startLineNumber);
            const last = model.getLineContent(selection.endLineNumber);
            const before = first.slice(0, selection.startColumn - 1);
            const after = last.slice(selection.endColumn - 1);
            let written = text;
            if (options?.block) {
              const indent = /^[ \t]*/.exec(first)?.[0] ?? "";
              written = text
                .split("\n")
                .map((line, at) => (at === 0 ? line : `${indent}${line}`))
                .join("\n");
              if (before.trim() !== "") written = `\n${indent}${written}`;
              if (after.trim() !== "") written = `${written}\n${indent}`;
            }
            made.pushUndoStop();
            made.executeEdits("insert", [
              ...(options?.also ?? []).map((edit) => {
                const at = model.getPositionAt(edit.offset);
                return {
                  range: {
                    startLineNumber: at.lineNumber,
                    startColumn: at.column,
                    endLineNumber: at.lineNumber,
                    endColumn: at.column,
                  },
                  text: edit.text,
                  forceMoveMarkers: true,
                };
              }),
              { range: selection, text: written, forceMoveMarkers: true },
            ]);
            made.pushUndoStop();
            made.focus();
          },
        };
      const at = made.getPosition();
      if (at && !latest.current.readOnly)
        latest.current.onCursor({ line: at.lineNumber, column: at.column });
      latest.current.onReady?.();
    });
    return () => {
      disposed = true;
      rethemed.disconnect();
      scheme.removeEventListener("change", applyTheme);
      window.removeEventListener("gs-appearance", restyled);
      for (const disposable of disposables) disposable.dispose();
      editor.current = undefined;
      if (latest.current.handle) latest.current.handle.current = null;
      monaco.editor.getModel(monaco.Uri.from({ scheme: "project", path: `/${path}` }))?.dispose();
      latest.current.onCursor(undefined);
    };
  }, []);

  // A text that changed under the editor (a reload, a change from outside) replaces the model's; typing never reaches here.
  useEffect(() => {
    const made = editor.current;
    const model = made?.getModel();
    if (!made || !model || props.value === agreed.current) return;
    agreed.current = props.value;
    if (model.getValue() !== props.value) model.setValue(props.value);
  }, [props.value]);

  useEffect(() => {
    editor.current?.updateOptions({ lineNumbers: props.numbers === false ? "off" : "on" });
  }, [props.numbers]);

  useEffect(() => {
    editor.current?.updateOptions({
      readOnly: props.readOnly,
      ariaLabel: props.label,
      renderLineHighlight: props.readOnly ? "none" : "line",
    });
  }, [props.readOnly, props.label]);

  return <div className={props.cell ? "ed-monaco is-cell" : "ed-monaco"} ref={host} />;
}
