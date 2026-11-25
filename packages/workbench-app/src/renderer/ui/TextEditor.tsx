import * as monaco from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { type RefObject, useEffect, useRef } from "react";
import type { LanguageDef, LanguageSyntax } from "../languages";
// The editing features of the editor, each one its own module: what Files needs of a text editor and nothing of the
// language services (JSON, CSS, HTML, TypeScript), which would add workers this app does not load.
import "monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching";
import "monaco-editor/editor/contrib/caretOperations/browser/transpose";
import "monaco-editor/editor/contrib/clipboard/browser/clipboard";
import "monaco-editor/editor/contrib/comment/browser/comment";
import "monaco-editor/editor/contrib/contextmenu/browser/contextmenu";
import "monaco-editor/editor/contrib/cursorUndo/browser/cursorUndo";
import "monaco-editor/editor/contrib/indentation/browser/indentation";
import "monaco-editor/editor/contrib/lineSelection/browser/lineSelection";
import "monaco-editor/editor/contrib/linesOperations/browser/linesOperations";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor";
import "monaco-editor/editor/contrib/readOnlyMessage/browser/contribution";
import "monaco-editor/editor/contrib/wordOperations/browser/wordOperations";
import "monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoLineQuickAccess";
import "monaco-editor/features/find/register";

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

let canvas: CanvasRenderingContext2D | null | undefined;
/**
 * A colour token as `#rrggbb` (`#rrggbbaa` when it is translucent), resolved by the browser. Monaco reads hex only, and
 * a token such as `--syn-cmd` is a `color-mix()` of other tokens, so it is asked of the page and not parsed here.
 */
function colour(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.documentElement.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  canvas ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  if (!canvas) return `#${hex(0)}${hex(0)}${hex(0)}`;
  canvas.clearRect(0, 0, 1, 1);
  canvas.fillStyle = resolved;
  canvas.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 255] = canvas.getImageData(0, 0, 1, 1).data;
  return `#${hex(r)}${hex(g)}${hex(b)}${a === 255 ? "" : hex(a)}`;
}

/** Colours the editor from the design tokens of the theme on screen (light or dark), never from values of its own. */
function applyTheme(): void {
  const surface = colour("--surface").replace("#", "");
  const [r = 255, g = 255, b = 255] = [0, 2, 4].map((at) =>
    Number.parseInt(surface.slice(at, at + 2), 16),
  );
  const dark = (r * 299 + g * 587 + b * 114) / 1000 < 128;
  const bare = (name: string) => colour(name).replace("#", "");
  monaco.editor.defineTheme(THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    // The syntax tokens of the design (`--syn-*`, as the mockups' `.tk-*` classes use them): commands, braces and maths; a
    // comment is the muted ink in italics and an environment's name the ink in bold.
    rules: [
      { token: "", foreground: bare("--ink") },
      { token: "comment", foreground: bare("--ink-muted"), fontStyle: "italic" },
      { token: "keyword", foreground: bare("--syn-cmd") },
      { token: "keyword.control", foreground: bare("--syn-cmd") },
      { token: "keyword.math", foreground: bare("--syn-math") },
      { token: "type.identifier", foreground: bare("--syn-cmd") },
      { token: "type.env", foreground: bare("--ink"), fontStyle: "bold" },
      { token: "type.property", foreground: bare("--primary") },
      { token: "string", foreground: bare("--supported") },
      { token: "string.math", foreground: bare("--syn-math") },
      { token: "number", foreground: bare("--inconclusive") },
      { token: "delimiter", foreground: bare("--syn-brace") },
      { token: "delimiter.bracket", foreground: bare("--syn-brace") },
    ],
    colors: {
      "editor.background": colour("--surface"),
      "editor.foreground": colour("--ink"),
      // mockup.css: in the dark theme a line number is the muted ink, not the faint one.
      "editorLineNumber.foreground": colour(dark ? "--ink-muted" : "--ink-faint"),
      "editorLineNumber.activeForeground": colour("--ink"),
      // files-text.css: the current line is the ink at 4%, between two borders (the side borders are dropped in files.css).
      "editor.lineHighlightBackground": `${colour("--ink")}0a`,
      "editor.lineHighlightBorder": colour("--border"),
      "editorCursor.foreground": colour("--primary"),
      "editor.selectionBackground": colour("--primary-soft"),
      "editor.inactiveSelectionBackground": colour("--primary-soft"),
      "editorWidget.background": colour("--surface"),
      "editorWidget.border": colour("--border-strong"),
      "editorSuggestWidget.background": colour("--surface"),
      "editorHoverWidget.background": colour("--surface"),
      "input.background": colour("--surface"),
      "input.foreground": colour("--ink"),
      "input.border": colour("--border-strong"),
      focusBorder: colour("--primary"),
      "scrollbarSlider.background": colour("--border"),
      "scrollbarSlider.hoverBackground": colour("--border-strong"),
      "editorIndentGuide.background1": colour("--border"),
      // Braces take the token colour of the language (the mockups' `.tk-br`), not Monaco's rotating pair colours.
      "editorBracketHighlight.foreground1": colour("--syn-brace"),
      "editorBracketHighlight.foreground2": colour("--syn-brace"),
      "editorBracketHighlight.foreground3": colour("--syn-brace"),
      "editorBracketHighlight.foreground4": colour("--syn-brace"),
      "editorBracketHighlight.foreground5": colour("--syn-brace"),
      "editorBracketHighlight.foreground6": colour("--syn-brace"),
      "editorBracketMatch.border": colour("--primary"),
      "editorBracketMatch.background": colour("--primary-soft"),
    },
  });
  monaco.editor.setTheme(THEME);
}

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
}

/** What a viewer may do to the editor without seeing Monaco. */
export interface TextEditorHandle {
  focus(): void;
  /** Puts the caret at the start of a 1-based line and scrolls it into view. */
  goToLine(line: number): void;
  /** The caret: its line text before it, and where its line ends on screen (pixels from the editor's top left). */
  caret(): { line: number; column: number; before: string; left: number; top: number } | undefined;
  /** Replaces what the caret's line holds from `fromColumn` (1-based) up to the caret. */
  replaceBeforeCaret(fromColumn: number, text: string): void;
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
    const { path, language } = latest.current;
    void register(language).then(() => {
      if (disposed) return;
      const { value, readOnly, label } = latest.current;
      const uri = monaco.Uri.from({ scheme: "project", path: `/${path}` });
      const model =
        monaco.editor.getModel(uri) ?? monaco.editor.createModel(value, language.id, uri);
      if (model.getValue() !== value) model.setValue(value);
      agreed.current = value;
      const made = monaco.editor.create(node, {
        model,
        theme: THEME,
        readOnly,
        ariaLabel: label,
        automaticLayout: true,
        fontFamily: token("--font-mono"),
        fontSize: Number.parseFloat(token("--code-size")) || 13.5,
        lineHeight: 21,
        lineNumbers: "on",
        // The empty last line of a file that ends in a newline is a line like the others (the dimmed number fails the contrast rule).
        renderFinalNewline: "on",
        lineNumbersMinChars: 6,
        lineDecorationsWidth: 24,
        glyphMargin: false,
        folding: false,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        overviewRulerBorder: false,
        renderLineHighlight: readOnly ? "none" : "line",
        bracketPairColorization: { enabled: false },
        guides: { indentation: false, highlightActiveIndentation: false, bracketPairs: false },
        renderWhitespace: "none",
        wordWrap: latest.current.wrap ? "on" : "off",
        tabSize: 2,
        padding: { top: 8, bottom: 8 },
        scrollbar: { alwaysConsumeMouseWheel: false },
        contextmenu: true,
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        occurrencesHighlight: "off",
        selectionHighlight: false,
        links: false,
        hover: { enabled: "off" },
        unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
        accessibilitySupport: "auto",
      });
      editor.current = made;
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
      made.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => latest.current.onSave());
      disposables.push(
        made.onKeyDown((event) => {
          if (latest.current.onKey?.(event.browserEvent)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }),
      );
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
        };
      const at = made.getPosition();
      if (at && !latest.current.readOnly)
        latest.current.onCursor({ line: at.lineNumber, column: at.column });
    });
    return () => {
      disposed = true;
      rethemed.disconnect();
      scheme.removeEventListener("change", applyTheme);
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
    editor.current?.updateOptions({
      readOnly: props.readOnly,
      ariaLabel: props.label,
      renderLineHighlight: props.readOnly ? "none" : "line",
    });
  }, [props.readOnly, props.label]);

  return <div className="ed-monaco" ref={host} />;
}
