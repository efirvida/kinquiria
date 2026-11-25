import * as monaco from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { useEffect, useRef } from "react";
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

/** A design token as the editor needs it: `#rrggbb` from the stylesheet, so the editor follows the theme. */
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Colours the editor from the design tokens of the theme on screen (light or dark), never from values of its own. */
function applyTheme(): void {
  const hex = token("--surface").replace("#", "");
  const [r = 255, g = 255, b = 255] = [0, 2, 4].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16),
  );
  const dark = (r * 299 + g * 587 + b * 114) / 1000 < 128;
  const bare = (name: string) => token(name).replace("#", "");
  monaco.editor.defineTheme(THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: bare("--ink") },
      { token: "comment", foreground: bare("--ink-faint"), fontStyle: "italic" },
      { token: "keyword", foreground: bare("--primary") },
      { token: "keyword.control", foreground: bare("--primary"), fontStyle: "bold" },
      { token: "keyword.math", foreground: bare("--agent") },
      { token: "type.identifier", foreground: bare("--inconclusive") },
      { token: "type.property", foreground: bare("--primary") },
      { token: "string", foreground: bare("--supported") },
      { token: "string.math", foreground: bare("--agent") },
      { token: "number", foreground: bare("--inconclusive") },
      { token: "delimiter", foreground: bare("--ink-muted") },
      { token: "delimiter.bracket", foreground: bare("--ink-muted") },
    ],
    colors: {
      "editor.background": token("--surface"),
      "editor.foreground": token("--ink"),
      "editorLineNumber.foreground": token("--ink-faint"),
      "editorLineNumber.activeForeground": token("--ink"),
      // files-text.css: the current line is the ink at 4%, between two borders (the side borders are dropped in files.css).
      "editor.lineHighlightBackground": `${token("--ink")}0a`,
      "editor.lineHighlightBorder": token("--border"),
      "editorCursor.foreground": token("--primary"),
      "editor.selectionBackground": token("--primary-soft"),
      "editor.inactiveSelectionBackground": token("--primary-soft"),
      "editorWidget.background": token("--surface"),
      "editorWidget.border": token("--border-strong"),
      "editorSuggestWidget.background": token("--surface"),
      "editorHoverWidget.background": token("--surface"),
      "input.background": token("--surface"),
      "input.foreground": token("--ink"),
      "input.border": token("--border-strong"),
      focusBorder: token("--primary"),
      "scrollbarSlider.background": token("--border"),
      "scrollbarSlider.hoverBackground": token("--border-strong"),
      "editorIndentGuide.background1": token("--border"),
      "editorBracketMatch.border": token("--primary"),
      "editorBracketMatch.background": token("--primary-soft"),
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
  /** The accessible name of the editor (its textbox). */
  label: string;
  onChange(text: string): void;
  onSave(): void;
  /** 1-based; `undefined` when the editor is gone. */
  onCursor(position: { line: number; column: number } | undefined): void;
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
        guides: { indentation: false, highlightActiveIndentation: false, bracketPairs: false },
        renderWhitespace: "none",
        wordWrap: "off",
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
