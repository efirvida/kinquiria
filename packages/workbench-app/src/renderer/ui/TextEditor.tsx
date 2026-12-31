import { t } from "@lingui/core/macro";
import * as monaco from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { LanguageDef, LanguageSyntax } from "../languages";
import { NAMED_LANGUAGES, type NamedPlace, namedPlaces } from "../languages/symbols";
// The editing features of the editor, each one its own module: what Files needs of a text editor and nothing of the
// language services (JSON, CSS, HTML, TypeScript), which would add workers this app does not load.
// The icon font of the editor (the folding arrows are glyphs of it); Vite emits the font file, which font-src 'self' allows.
import "../../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css";
import "monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching";
import "monaco-editor/editor/contrib/caretOperations/browser/transpose";
import "monaco-editor/editor/contrib/clipboard/browser/clipboard";
// The quick fix of Ctrl+. (the grammar findings'): Monaco's code-action controller, registered as codeActionContributions.js does, and
// Ctrl+. bound here to its manual trigger. That file also registers the refactor, source, organize-imports, auto-fix and fix-all actions
// and the quick-fix action, which this editor does not use and which take the chunk past the size the build allows (3,300 kB). Monaco is
// pinned to one version, so this list of internals is read again at each upgrade.
import { registerEditorContribution } from "monaco-editor/editor/browser/editorExtensions";
import { CodeActionController } from "monaco-editor/editor/contrib/codeAction/browser/codeActionController";
import "monaco-editor/editor/contrib/comment/browser/comment";
import "monaco-editor/editor/contrib/contextmenu/browser/contextmenu";
import "monaco-editor/editor/contrib/cursorUndo/browser/cursorUndo";
import "monaco-editor/editor/contrib/folding/browser/folding";
import "monaco-editor/editor/contrib/indentation/browser/indentation";
import "monaco-editor/editor/contrib/lineSelection/browser/lineSelection";
import "monaco-editor/editor/contrib/linesOperations/browser/linesOperations";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor";
import "monaco-editor/editor/contrib/readOnlyMessage/browser/contribution";
import { SnippetController2 } from "monaco-editor/editor/contrib/snippet/browser/snippetController2";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor";
import "monaco-editor/editor/contrib/suggest/browser/suggestController";
import "monaco-editor/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode";
import "monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter";
import "monaco-editor/editor/contrib/wordOperations/browser/wordOperations";
import "monaco-editor/editor/standalone/browser/quickAccess/standaloneCommandsQuickAccess";
import "monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoLineQuickAccess";
import "monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoSymbolQuickAccess";
import "monaco-editor/features/find/register";
import {
  activeScheme,
  changeAppearance,
  codeLine,
  getAppearance,
  onRestyled,
  subscribeAppearance,
} from "../appearance/appearance";
import { monacoTheme } from "../appearance/schemes";
import { offerCommands, openCommands } from "./editor-commands";
import { BesideNumber, BlockBetweenLines } from "./editor-places";
import { keepPast, takePast } from "./editorPast";
import { emacsKeys } from "./emacs-keys";
import { takeKeysFirst } from "./own-keys";

/**
 * The editor's workers are bundled by Vite and served from this origin (the CSP allows `worker-src 'self'`). Only the
 * editor's own worker (diff, word lookup) is wanted: no language service runs.
 */
const environment = globalThis as unknown as {
  MonacoEnvironment?: { getWorker(id: string, label: string): Worker };
};
environment.MonacoEnvironment ??= { getWorker: () => new EditorWorker() };

/** EditorContributionInstantiation.Eventually, as codeActionContributions.js passes it. The light bulb is off here (`lightbulb.enabled`), so its widget is not registered. */
registerEditorContribution(CodeActionController.ID, CodeActionController, 3);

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

const PLACE_KINDS: Record<NamedPlace["kind"], monaco.languages.SymbolKind> = {
  heading: monaco.languages.SymbolKind.String,
  function: monaco.languages.SymbolKind.Function,
  class: monaco.languages.SymbolKind.Class,
  entry: monaco.languages.SymbolKind.Key,
};
/** Go to a place by its name (Ctrl+Shift+O). A place goes on until the next one of its level. */
monaco.languages.registerDocumentSymbolProvider([...NAMED_LANGUAGES], {
  provideDocumentSymbols(model) {
    const places = namedPlaces(model.getLanguageId(), model.getValue());
    const top: monaco.languages.DocumentSymbol[] = [];
    const inside: { level: number; children: monaco.languages.DocumentSymbol[] }[] = [];
    for (const [at, { name, line, level, kind }] of places.entries()) {
      const next = places.slice(at + 1).find((place) => place.level <= level);
      const last = next === undefined ? model.getLineCount() : next.line - 1;
      const children: monaco.languages.DocumentSymbol[] = [];
      while ((inside.at(-1)?.level ?? -1) >= level) inside.pop();
      (inside.at(-1)?.children ?? top).push({
        name,
        detail: "",
        kind: PLACE_KINDS[kind],
        tags: [],
        range: new monaco.Range(line, 1, last, model.getLineMaxColumn(last)),
        selectionRange: new monaco.Range(line, 1, line, model.getLineMaxColumn(line)),
        children,
      });
      inside.push({ level, children });
    }
    return top;
  },
});

/** Code is written with the words of its file at hand, and shows where the name at the caret is used; prose is left alone. */
const forLanguage = (
  language: LanguageDef,
  completes: boolean,
  /** It is completed by its place, besides the words of the file, and in its remarks. */
  helped: boolean,
): monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions => ({
  // Code of a session asks its kernel as the person types a name or a dot, and is not offered the words of the file.
  quickSuggestions:
    completes || language.code ? { other: true, comments: helped, strings: false } : false,
  wordBasedSuggestions: language.code && (!completes || helped) ? "currentDocument" : "off",
  occurrencesHighlight: language.code ? "singleFile" : "off",
});
/** What the person chose for every editor. A cell has no picture of its text and ends where its text does. */
const lookOptions = (cell: boolean): monaco.editor.IEditorOptions => {
  const { size, ligatures, minimap, blanks, caret, blinking, pastEnd, keyStyle } = getAppearance();
  return {
    fontSize: size,
    lineHeight: codeLine(),
    fontFamily: token("--code-font") || token("--font-mono"),
    fontLigatures: ligatures,
    // Vim says with it whether the text is being written.
    ...(keyStyle === "vim" && !cell
      ? {}
      : { cursorStyle: caret, cursorBlinking: blinking ? "blink" : "solid" }),
    scrollBeyondLastLine: pastEnd && !cell,
    minimap: { enabled: minimap && !cell, renderCharacters: false },
    renderWhitespace: blanks ? "all" : "none",
  };
};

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

export interface Place {
  readonly line: number;
  readonly column: number;
}
/** Where the caret is and, when something is selected, its two ends. */
export interface Caret extends Place {
  readonly from?: Place;
  readonly to?: Place;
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
  /** 1-based, with the two ends of what is selected; `undefined` when the editor is gone. */
  /** `pressed`: the pointer put it there. */
  onCursor(position: Caret | undefined, pressed?: boolean): void;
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
  /** One indent level is a tab character, not spaces. */
  tabs?: boolean;
  /** What can follow the caret, asked of the kernel, as the person types and with Tab; without it the editor completes nothing. */
  complete?(source: string, cursor: number): Promise<EditorCompletions | undefined>;
  /** What it completes is also in the remarks of the text, and is asked after these characters too. */
  completeAfter?: string;
  /** Lines drawn apart by these classes (the blocks of a script), from the first to the last, 1-based. */
  lines?: readonly EditorLines[];
  /** The editor exists and `handle` is set. */
  onReady?(): void;
  /**
   * The editor draws no context menu of its own and asks for one instead: a right click, or Shift+F10 / the Menu key at the
   * caret. `x` and `y` are client pixels; `offset` is where the click (or the caret) is in the text.
   */
  onContextMenu?(request: { x: number; y: number; offset: number }): void;
  /**
   * Findings drawn as markers with the squiggle of the grammar finding, and quick fixes (Ctrl+.). Given from the first render,
   * the editor has the quick-fix provider; without it it has none. What a finding says on hover is the owner's (`onHover`).
   */
  diagnostics?: EditorDiagnostics;
  /**
   * The text under the pointer, as an offset, or `undefined` when the pointer left the text, the text scrolled or the person
   * typed: for a tooltip the owner draws (the grammar finding's).
   */
  onHover?(offset: number | undefined): void;
  /** A left press on the text that selected nothing, as an offset: for a mark that opens what it stands for. */
  onPress?(offset: number): void;
  /** Words drawn in a way of their own. */
  marks?: readonly EditorMark[];
  /** What is drawn between two lines without being a line of the text. */
  blocks?: readonly EditorPlace[];
  /** What is drawn before the number of a line. */
  beside?: readonly EditorPlace[];
  /** The margin has room for what is drawn beside the numbers (manuscript-comment.css). */
  marksMargin?: boolean;
}

/** What is written in another place of the text with an edit, over `length` characters. */
interface EditElsewhere {
  readonly offset: number;
  readonly length?: number;
  readonly text: string;
}

/** A range of the text drawn in a way of its own; offsets into the text the editor shows. */
export interface EditorMark {
  readonly from: number;
  readonly to: number;
  readonly className: string;
  /** Written before the range, or after it, though it is not in the text. */
  readonly before?: { readonly text: string; readonly className: string };
  readonly after?: { readonly text: string; readonly className: string };
  /** While the caret is in this range the text is shown as it is written, without this mark. */
  readonly unless?: { readonly from: number; readonly to: number };
}

/** Something drawn at a 1-based line: after it (a block) or before its number. */
export interface EditorPlace {
  readonly id: string;
  readonly line: number;
  readonly node: ReactNode;
}

/** Whole lines with a class of the stylesheet. */
export interface EditorLines {
  readonly from: number;
  readonly to: number;
  readonly className: string;
}

/** A finding drawn in the text (a squiggle and a hover): offsets into the text the editor shows. */
export interface EditorMarker {
  readonly from: number;
  readonly to: number;
  readonly message: string;
  /** Who found it and by which rule, as the tooltip says it under the message (`LTeX+ · SUBJECT_VERB_AGREEMENT`). */
  readonly source: string;
  /** What is written there is wrong, and not only a warning. */
  readonly error?: boolean;
}

/** One way to mend a finding: write `replace`, or call `run` (Quick fix, Ctrl+.). */
export interface EditorFix {
  readonly title: string;
  readonly replace?: { readonly from: number; readonly to: number; readonly text: string };
  readonly run?: () => void;
}

/** Findings the editor draws as markers, and the quick fixes it offers where the caret or a click is on one. */
export interface EditorDiagnostics {
  readonly markers: readonly EditorMarker[];
  /** The fixes for what is selected or under the caret, as offsets; the first is the preferred one. */
  fixes(range: { from: number; to: number }): readonly EditorFix[];
}

/** What a completion source offered at a caret: where the replaced text begins (an offset) and the names. */
export interface EditorCompletions {
  from: number;
  items: readonly {
    label: string;
    kind: string;
    detail?: string;
    /** Something has to follow it: that is offered at once. */
    more?: boolean;
  }[];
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

/** The editor's actions by what a menu calls them. */
const ACTIONS = {
  cut: "editor.action.clipboardCutAction",
  copy: "editor.action.clipboardCopyAction",
  selectAll: "editor.action.selectAll",
  toggleComment: "editor.action.commentLine",
  findReplace: "editor.action.startFindReplaceAction",
  find: "actions.find",
  changeAll: "editor.action.changeAll",
  goToLine: "editor.action.gotoLine",
  tabLeaves: "editor.action.toggleTabFocusMode",
} as const;

/** What a viewer may do to the editor without seeing Monaco. */
export interface TextEditorHandle {
  focus(): void;
  /** Puts the caret on a 1-based line, at its start or at a 1-based column, and scrolls it into view. */
  goToLine(line: number, column?: number): void;
  /** The caret: its line text before it, and where its line ends on screen (pixels from the editor's top left). */
  /** `before` and `after` are what the line holds on each side of the caret. */
  caret():
    | {
        line: number;
        column: number;
        before: string;
        after: string;
        left: number;
        top: number;
      }
    | undefined;
  /** Replaces what the caret's line holds from `fromColumn` (1-based) up to the caret. */
  replaceBeforeCaret(fromColumn: number, text: string): void;
  /**
   * Writes `text` at the caret (over the selection) as ONE undoable edit, together with `also`, edits elsewhere whose offsets are
   * in the text as it was before. `over` takes the place of that many characters before the caret. A `block` starts and ends on its own lines and keeps the indentation of the line it is written on.
   */
  insert(
    text: string,
    options?: {
      block?: boolean;
      over?: number;
      also?: readonly EditElsewhere[];
      /** The words of `text` that are selected after, for the person to write over. */
      toWrite?: string | undefined;
    },
  ): void;
  /**
   * Writes a snippet (Monaco's: its places are gone through with Tab) over `over` characters before the caret and `after`
   * after it, together with `also`, as one undoable edit.
   */
  insertSnippet(
    snippet: string,
    options: {
      over: number;
      after: number;
      also?: readonly EditElsewhere[];
    },
  ): void;
  /** The whole text as it is now, with the last key. */
  text(): string;
  /** Another number after each change of the text. */
  version(): number;
  /** The caret as an offset in the text. */
  offset(): number | undefined;
  /** The selection as offsets in the text; the two are the caret when nothing is selected. */
  range(): { from: number; to: number } | undefined;
  /** The selection, 1-based; its two ends are the caret when nothing is selected. */
  selection():
    | {
        from: { line: number; column: number };
        to: { line: number; column: number };
      }
    | undefined;
  /** Selects a 1-based line (the caret at its start), scrolls to it and focuses; false when there is no such line. */
  selectLine(line: number): boolean;
  /** What the editor's own actions do, for a menu that is not Monaco's. */
  run(command: "paste" | "commands" | keyof typeof ACTIONS): void;
  /** The selected text; "" when nothing is selected. */
  selected(): string;
  /** Tab goes to the next control instead of writing in the text. It is so in every editor at once. */
  tabLeaves(): boolean;
  /** Writes `text` at the start of every selected line, as ONE undoable edit. */
  prefixLines(text: string): void;
  /** Ends every line with this from now on, as ONE undoable edit. */
  setEol(eol: "LF" | "CRLF"): void;
  /**
   * Puts `before` and `after` around the selection as ONE undoable edit, the selected text staying selected; with nothing selected
   * the caret goes between them.
   */
  wrap(before: string, after: string): void;
  /** Writes `text` over `from`..`to` (offsets) as ONE undoable edit, the caret after it. */
  replaceRange(from: number, to: number, text: string): void;
  /** Where the character at `offset` is on the screen (client pixels), or `undefined` when it is scrolled out of view. */
  rectOf(offset: number): { left: number; top: number; bottom: number } | undefined;
  /** What the pointer is told of what is under it, as the `title` of an element does. */
  setTitle(title: string | undefined): void;
}

/** The one command of the quick fixes that are not a text edit: Monaco calls it with the function to run. */
const RUN_FIX = "kinquiria.editor.runFix";
let fixCommandRegistered = false;
function ensureFixCommand(): void {
  if (fixCommandRegistered) return;
  fixCommandRegistered = true;
  monaco.editor.registerCommand(RUN_FIX, (_accessor, run: () => void) => run());
}
const MARKERS = "grammar";

/**
 * Puts a text that changed outside in the editor as one edit of what differs: Ctrl+Z takes it back (a change of the agent's,
 * the other version of a conflict), and the caret and the scroll stay where they were.
 */
function replaceText(
  editor: monaco.editor.IStandaloneCodeEditor,
  model: monaco.editor.ITextModel,
  text: string,
): void {
  const now = model.getValue();
  if (now === text) return;
  const eol = /\r\n/.test(text) ? "\r\n" : "\n";
  // The line endings are the model's own, not part of an edit: a text that ends its lines another way starts again.
  if (model.getEOL() !== eol) {
    model.setValue(text);
    return;
  }
  const shortest = Math.min(now.length, text.length);
  let start = 0;
  while (start < shortest && now[start] === text[start]) start++;
  let end = 0;
  while (end < shortest - start && now[now.length - 1 - end] === text[text.length - 1 - end]) end++;
  const from = model.getPositionAt(start);
  const to = model.getPositionAt(now.length - end);
  editor.pushUndoStop();
  model.pushEditOperations(
    [],
    [
      {
        range: {
          startLineNumber: from.lineNumber,
          startColumn: from.column,
          endLineNumber: to.lineNumber,
          endColumn: to.column,
        },
        text: text.slice(start, text.length - end),
      },
    ],
    () => null,
  );
  editor.pushUndoStop();
}

/** A file can be in two editors at once, each with its own model: the text they share is the owner's. */
let editors = 0;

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
  // The editor exists: what is drawn at its lines has a place.
  const [made, setMade] = useState<monaco.editor.IStandaloneCodeEditor>();

  const drawn = useRef<monaco.editor.IEditorDecorationsCollection | undefined>(undefined);
  /** Draws the marks the owner gave, but for those the caret is in. */
  const showMarks = useRef(() => {});
  showMarks.current = () => {
    const model = editor.current?.getModel();
    const position = editor.current?.getPosition();
    if (!model || !position) return;
    const length = model.getValueLength();
    const caret = editor.current?.hasTextFocus() ? model.getOffsetAt(position) : -1;
    drawn.current?.set(
      (latest.current.marks ?? [])
        .filter(
          ({ unless, to }) =>
            to <= length && !(unless && caret >= unless.from && caret <= unless.to),
        )
        .map(({ from, to, className, before, after }) => ({
          range: monaco.Range.fromPositions(model.getPositionAt(from), model.getPositionAt(to)),
          options: {
            inlineClassName: className,
            inlineClassNameAffectsLetterSpacing: true,
            stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            // A place with no words of its own still draws what is written at it.
            showIfCollapsed: true,
            ...(before === undefined
              ? {}
              : { before: { content: before.text, inlineClassName: before.className } }),
            ...(after === undefined
              ? {}
              : { after: { content: after.text, inlineClassName: after.className } }),
          },
        })),
    );
  };

  const lit = useRef<monaco.editor.IEditorDecorationsCollection | undefined>(undefined);
  /** Draws the line of the caret as one block between two rules, over all the rows it takes when it wraps. */
  const showLine = useRef(() => {});
  showLine.current = () => {
    const line = editor.current?.getPosition()?.lineNumber;
    const { cell, readOnly } = latest.current;
    lit.current?.set(
      line === undefined || cell || readOnly
        ? []
        : [
            {
              range: new monaco.Range(line, 1, line, 1),
              options: { isWholeLine: true, blockClassName: "ed-line" },
            },
          ],
    );
  };

  /** Draws the findings the owner gave as markers on the editor's model (and none when there are none). */
  const showMarkers = useRef(() => {});
  showMarkers.current = () => {
    const model = editor.current?.getModel();
    if (!model) return;
    const length = model.getValueLength();
    monaco.editor.setModelMarkers(
      model,
      MARKERS,
      (latest.current.diagnostics?.markers ?? []).map((marker) => {
        const start = model.getPositionAt(Math.min(marker.from, length));
        const end = model.getPositionAt(Math.min(Math.max(marker.to, marker.from), length));
        return {
          severity: marker.error ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
          message: marker.message,
          source: marker.source,
          startLineNumber: start.lineNumber,
          startColumn: start.column,
          endLineNumber: end.lineNumber,
          endColumn: end.column,
        };
      }),
    );
  };

  /** Draws the lines the owner set apart, in the place of those drawn before. */
  const apart = useRef<monaco.editor.IEditorDecorationsCollection | undefined>(undefined);
  const showLines = useRef(() => {});
  showLines.current = () => {
    apart.current?.set(
      (latest.current.lines ?? []).map((mark) => ({
        range: {
          startLineNumber: mark.from,
          startColumn: 1,
          endLineNumber: mark.to,
          endColumn: 1,
        },
        options: {
          isWholeLine: true,
          className: mark.className,
          marginClassName: mark.className,
        },
      })),
    );
  };

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let disposed = false;
    const disposables: monaco.IDisposable[] = [];
    let own: monaco.editor.ITextModel | undefined;
    applyTheme();
    const unstyle = onRestyled(() => {
      applyTheme();
      editor.current?.updateOptions(lookOptions(latest.current.cell === true));
    });
    const { path, language } = latest.current;
    void register(language).then(() => {
      if (disposed) return;
      const { value, readOnly, label } = latest.current;
      const uri = monaco.Uri.from({ scheme: "project", path: `/${path}`, query: `${++editors}` });
      // Back to a file read before: its text can still be undone, and the caret is where it was.
      const past = latest.current.cell
        ? undefined
        : takePast<monaco.editor.ITextModel, monaco.editor.ICodeEditorViewState>(path);
      const model = past?.model ?? monaco.editor.createModel(value, language.id, uri);
      // Changed meanwhile somewhere else: what could be undone was of another text.
      if (model.getValue() !== value) model.setValue(value);
      if (model.getLanguageId() !== language.id) monaco.editor.setModelLanguage(model, language.id);
      own = model;
      agreed.current = value;
      const cell = latest.current.cell === true;
      const completes = cell || latest.current.complete !== undefined;
      if (cell) node.style.height = `${Math.max(1, model.getLineCount()) * codeLine() + 20}px`;
      const made = monaco.editor.create(node, {
        model,
        theme: THEME,
        readOnly,
        ariaLabel: label,
        automaticLayout: true,
        lineNumbers: latest.current.numbers === false ? "off" : "on",
        // The empty last line of a file that ends in a newline is a line like the others (the dimmed number fails the contrast rule).
        renderFinalNewline: "on",
        lineNumbersMinChars: cell ? 3 : latest.current.marksMargin ? 8 : 6,
        lineDecorationsWidth: cell ? 4 : latest.current.marksMargin ? 2 : 8,
        // A macro, a path and a value are not cut in two at the end of a row: only words are.
        ...(cell
          ? {}
          : { wordWrapBreakBeforeCharacters: "\\", wordWrapBreakAfterCharacters: " \t]" }),
        glyphMargin: false,
        folding: true,
        foldingStrategy: "auto",
        showFoldingControls: "mouseover",
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        overviewRulerBorder: false,
        renderLineHighlight: cell && !readOnly ? "line" : "none",
        // ADR-0065 decision 4: pairs are coloured with the scheme's six colours (one colour repeated in a scheme that has one).
        // Not in Markdown: its grammar reads the first "]" of a [[link]] as the end of it, and the second would be drawn as an error.
        bracketPairColorization: { enabled: language.id !== "markdown" },
        guides: { indentation: false, highlightActiveIndentation: false, bracketPairs: false },
        wordWrap: latest.current.wrap || cell ? "on" : "off",
        tabSize: latest.current.tabSize ?? 2,
        insertSpaces: latest.current.tabs !== true,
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
        ...forLanguage(language, completes, latest.current.completeAfter !== undefined),
        ...lookOptions(cell),
        suggestOnTriggerCharacters: completes,
        acceptSuggestionOnCommitCharacter: false,
        snippetSuggestions: "none",
        suggest: { showIcons: false, showStatusBar: false, preview: false },
        fixedOverflowWidgets:
          completes || language.code === true || latest.current.diagnostics !== undefined,
        selectionHighlight: false,
        links: false,
        hover: { enabled: "off" },
        lightbulb: { enabled: monaco.editor.ShowLightbulbIconMode.Off },
        unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
        accessibilitySupport: "auto",
      });
      editor.current = made;
      drawn.current = made.createDecorationsCollection();
      showMarks.current();
      apart.current = made.createDecorationsCollection();
      showLines.current();
      lit.current = made.createDecorationsCollection();
      let pressed = false;
      showLine.current();
      setMade(made);
      if (latest.current.diagnostics !== undefined) {
        ensureFixCommand();
        disposables.push(
          monaco.languages.registerCodeActionProvider(
            language.id,
            {
              provideCodeActions(on, range) {
                const fixes =
                  on === model
                    ? (latest.current.diagnostics?.fixes({
                        from: on.getOffsetAt(range.getStartPosition()),
                        to: on.getOffsetAt(range.getEndPosition()),
                      }) ?? [])
                    : [];
                return {
                  actions: fixes.map((fix, order) => {
                    const edit = fix.replace;
                    const at = edit && {
                      start: on.getPositionAt(edit.from),
                      end: on.getPositionAt(edit.to),
                    };
                    return {
                      title: fix.title,
                      kind: "quickfix",
                      isPreferred: order === 0,
                      ...(edit && at
                        ? {
                            edit: {
                              edits: [
                                {
                                  resource: on.uri,
                                  versionId: on.getVersionId(),
                                  textEdit: {
                                    range: {
                                      startLineNumber: at.start.lineNumber,
                                      startColumn: at.start.column,
                                      endLineNumber: at.end.lineNumber,
                                      endColumn: at.end.column,
                                    },
                                    text: edit.text,
                                  },
                                },
                              ],
                            },
                          }
                        : fix.run
                          ? { command: { id: RUN_FIX, title: fix.title, arguments: [fix.run] } }
                          : {}),
                    };
                  }),
                  dispose() {},
                };
              },
            },
            { providedCodeActionKinds: ["quickfix"] },
          ),
        );
      }
      // Ctrl+. at the caret or on the selection, as Monaco's quick-fix action does ("quick fix action" is its trigger source).
      // Ctrl and a key, in this editor: a command of Monaco belongs to the last editor made, whichever has the focus.
      const onChord = (key: monaco.KeyCode, run: () => void) =>
        disposables.push(
          made.onKeyDown((event) => {
            const { ctrlKey, metaKey, shiftKey, altKey, keyCode } = event;
            if (keyCode !== key || !(ctrlKey || metaKey) || shiftKey || altKey) return;
            event.preventDefault();
            event.stopPropagation();
            run();
          }),
        );
      if (latest.current.diagnostics !== undefined)
        onChord(monaco.KeyCode.Period, () =>
          (
            made.getContribution(CodeActionController.ID) as unknown as {
              manualTriggerAtCurrentPosition(message: string, source: string): void;
            } | null
          )?.manualTriggerAtCurrentPosition("No quick fixes here", "quick fix action"),
        );
      showMarkers.current();
      showMarks.current();
      const { _standaloneKeybindingService: bound } = made as unknown as {
        _standaloneKeybindingService?: {
          lookupKeybinding(id: string): { getLabel(): string | null } | undefined;
        };
      };
      const withdraw = offerCommands({
        focused: () => made.hasWidgetFocus(),
        commands: () =>
          made
            .getSupportedActions()
            // Its own list of commands: the application has one, and these are in it.
            .filter(({ id, label }) => id !== "editor.action.quickCommand" && label !== "")
            .map((action) => {
              const keys = bound?.lookupKeybinding(action.id)?.getLabel();
              return {
                id: action.id,
                name: action.label,
                ...(keys && { keys }),
                run: () => void action.run(),
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name)),
      });
      disposables.push(
        { dispose: withdraw },
        made.onDidChangeCursorPosition(() => {
          showMarks.current();
          showLine.current();
        }),
        made.onDidFocusEditorText(() => showMarks.current()),
        made.onDidBlurEditorText(() => showMarks.current()),
        // Where the caret is after the press, not where the pointer is: a mark the caret enters is drawn as it is written, and the
        // text under the pointer moves.
        made.onMouseDown(({ event, target }) => {
          pressed = event.leftButton && target.type === monaco.editor.MouseTargetType.CONTENT_TEXT;
        }),
        made.onMouseUp(() => {
          const at = made.getSelection();
          if (pressed && at?.isEmpty())
            latest.current.onPress?.(model.getOffsetAt(at.getPosition()));
          pressed = false;
        }),
      );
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
        made.onDidChangeCursorSelection(({ selection, source }) => {
          if (latest.current.readOnly) return;
          const caret = { line: selection.positionLineNumber, column: selection.positionColumn };
          const ends = {
            from: { line: selection.startLineNumber, column: selection.startColumn },
            to: { line: selection.endLineNumber, column: selection.endColumn },
          };
          latest.current.onCursor(
            selection.isEmpty() ? caret : { ...caret, ...ends },
            source === "mouse",
          );
        }),
      );
      // A cell does not take Ctrl+S: it is the notebook's, and reaches it.
      if (!cell)
        for (const [name, label] of [
          ["minimap", t`Show or hide the small picture of the text`],
          ["blanks", t`Show or hide spaces and tabs`],
        ] as const)
          made.addAction({
            id: `look.${name}`,
            label,
            run: () => changeAppearance({ [name]: !getAppearance()[name] }),
          });
      if (!cell) onChord(monaco.KeyCode.KeyS, () => latest.current.onSave());
      if (latest.current.onContextMenu)
        disposables.push(
          made.onContextMenu((event) => {
            event.event.preventDefault();
            const selection = made.getSelection();
            const target = event.target.position;
            // As the editor's own menu does: a click outside the selection puts the caret where it was made.
            if (target && !selection?.containsPosition(target)) made.setPosition(target, "mouse");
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
          // The keyboard is in use: a tooltip the pointer opened goes (the quick fix of Ctrl+. is the keyboard's).
          latest.current.onHover?.(undefined);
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
      if (latest.current.onHover)
        disposables.push(
          made.onMouseMove((event) => {
            const on =
              event.target.type === monaco.editor.MouseTargetType.CONTENT_TEXT
                ? event.target.position
                : null;
            latest.current.onHover?.(on ? model.getOffsetAt(on) : undefined);
          }),
          made.onMouseLeave(() => latest.current.onHover?.(undefined)),
          made.onDidScrollChange(() => latest.current.onHover?.(undefined)),
          made.onDidChangeModelContent(() => latest.current.onHover?.(undefined)),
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
      if (latest.current.complete) {
        disposables.push(
          monaco.languages.registerCompletionItemProvider(language.id, {
            triggerCharacters: [".", ...(latest.current.completeAfter ?? "")],
            async provideCompletionItems(on, at) {
              if (on !== model) return null;
              const answer = await ask(on.getValue(), on.getOffsetAt(at));
              // The cell can be deleted, or its tab closed, before the kernel answers.
              if (on.isDisposed() || !answer || answer.items.length === 0) return null;
              const start = on.getPositionAt(answer.from);
              return {
                suggestions: answer.items.map((item, order) => ({
                  label: item.detail
                    ? { label: item.label, detail: ` ${item.detail}` }
                    : item.label,
                  kind: KINDS[item.kind] ?? monaco.languages.CompletionItemKind.Variable,
                  insertText: item.label,
                  filterText: item.label,
                  // What it begins goes on: its values are offered at once.
                  ...(item.more
                    ? { command: { id: "editor.action.triggerSuggest", title: "" } }
                    : {}),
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
                if (disposed) return;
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
              () => {
                if (!disposed) indent();
              },
            );
          },
          "editorTextFocus && !editorReadonly && !suggestWidgetVisible",
        );
      }
      /** An edit elsewhere, in the text as it is before the one at the caret. */
      const beside = ({ offset, length = 0, text }: EditElsewhere) => {
        return {
          range: monaco.Range.fromPositions(
            model.getPositionAt(offset),
            model.getPositionAt(offset + length),
          ),
          text,
          forceMoveMarkers: true,
        };
      };
      const handle = latest.current.handle;
      if (handle)
        handle.current = {
          focus: () => made.focus(),
          goToLine(line, column = 1) {
            const at = Math.max(1, Math.min(line, model.getLineCount()));
            made.setPosition({ lineNumber: at, column });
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
              after: model.getLineContent(position.lineNumber).slice(position.column - 1),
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
            if (command === "commands") return openCommands();
            const action = made.getAction(ACTIONS[command]);
            // A command that belongs to every editor at once is not an action of this one.
            if (action === null) made.trigger("menu", ACTIONS[command], null);
            else void action.run();
          },
          range() {
            const selection = made.getSelection();
            return selection
              ? {
                  from: model.getOffsetAt(selection.getStartPosition()),
                  to: model.getOffsetAt(selection.getEndPosition()),
                }
              : undefined;
          },
          selection() {
            const selection = made.getSelection();
            if (!selection) return undefined;
            return {
              from: { line: selection.startLineNumber, column: selection.startColumn },
              to: { line: selection.endLineNumber, column: selection.endColumn },
            };
          },
          tabLeaves: () => made.getOption(monaco.editor.EditorOption.tabFocusMode),
          selected() {
            const selection = made.getSelection();
            return selection ? model.getValueInRange(selection) : "";
          },
          prefixLines(text) {
            const selection = made.getSelection();
            if (!selection) return;
            made.pushUndoStop();
            made.executeEdits(
              "format",
              Array.from(
                { length: selection.endLineNumber - selection.startLineNumber + 1 },
                (_, at) => {
                  const line = selection.startLineNumber + at;
                  return {
                    range: {
                      startLineNumber: line,
                      startColumn: 1,
                      endLineNumber: line,
                      endColumn: 1,
                    },
                    text,
                    forceMoveMarkers: true,
                  };
                },
              ),
            );
            made.pushUndoStop();
            made.focus();
          },
          setEol(eol) {
            model.pushEOL(
              eol === "CRLF"
                ? monaco.editor.EndOfLineSequence.CRLF
                : monaco.editor.EndOfLineSequence.LF,
            );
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
          rectOf(offset) {
            const at = model.getPositionAt(offset);
            const shown = made.getScrolledVisiblePosition(at);
            const box = made.getDomNode()?.getBoundingClientRect();
            if (!shown || !box) return undefined;
            if (shown.top < 0 || shown.top > box.height) return undefined;
            return {
              left: box.left + shown.left,
              top: box.top + shown.top,
              bottom: box.top + shown.top + shown.height,
            };
          },
          setTitle(title) {
            if (title === undefined) node.removeAttribute("title");
            else node.title = title;
          },
          replaceRange(from, to, text) {
            const start = model.getPositionAt(from);
            const end = model.getPositionAt(to);
            made.pushUndoStop();
            made.executeEdits("fix", [
              {
                range: {
                  startLineNumber: start.lineNumber,
                  startColumn: start.column,
                  endLineNumber: end.lineNumber,
                  endColumn: end.column,
                },
                text,
                forceMoveMarkers: true,
              },
            ]);
            made.pushUndoStop();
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
          text: () => made.getValue(),
          version: () => made.getModel()?.getVersionId() ?? 1,
          insertSnippet(snippet, { over, after, also = [] }) {
            made.focus();
            made.pushUndoStop();
            made.executeEdits("insert", also.map(beside));
            SnippetController2.get(made)?.insert(snippet, {
              overwriteBefore: over,
              overwriteAfter: after,
              undoStopBefore: false,
              undoStopAfter: true,
            });
          },
          insert(text, options) {
            const model = made.getModel();
            const selected = made.getSelection();
            if (!model || !selected) return;
            const selection = selected.setStartPosition(
              selected.startLineNumber,
              Math.max(1, selected.startColumn - (options?.over ?? 0)),
            );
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
              ...(options?.also ?? []).map(beside),
              { range: selection, text: written, forceMoveMarkers: true },
            ]);
            made.pushUndoStop();
            const caret = made.getPosition();
            const words = options?.toWrite;
            if (caret && words !== undefined && written.includes(words)) {
              const found = model.findPreviousMatch(words, caret, false, true, null, false);
              if (found) made.setSelection(found.range);
            }
            made.focus();
          },
        };
      if (past?.place) made.restoreViewState(past.place);
      const at = made.getPosition();
      if (at && !latest.current.readOnly)
        latest.current.onCursor({ line: at.lineNumber, column: at.column });
      latest.current.onReady?.();
    });
    return () => {
      disposed = true;
      unstyle();
      const place = editor.current?.saveViewState() ?? null;
      for (const disposable of disposables) disposable.dispose();
      editor.current = undefined;
      drawn.current = undefined;
      apart.current = undefined;
      lit.current = undefined;
      setMade(undefined);
      if (latest.current.handle) latest.current.handle.current = null;
      if (own !== undefined && !latest.current.cell) keepPast(path, { model: own, place });
      else own?.dispose();
      latest.current.onCursor(undefined);
    };
  }, []);

  // A text that changed under the editor (a reload, a change from outside) replaces the model's; typing never reaches here.
  useLayoutEffect(() => {
    const made = editor.current;
    const model = made?.getModel();
    if (!made || !model || props.value === agreed.current) return;
    agreed.current = props.value;
    replaceText(made, model, props.value);
  }, [props.value]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the marks are what is being watched
  useEffect(() => {
    showMarks.current();
  }, [props.marks]);

  // The findings changed (a new check answered): the markers are drawn again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the markers array is what is being watched.
  useEffect(() => {
    showMarkers.current();
  }, [props.diagnostics?.markers]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the marks are what is being watched.
  useEffect(() => {
    showLines.current();
  }, [props.lines]);

  useEffect(() => {
    editor.current?.updateOptions({ lineNumbers: props.numbers === false ? "off" : "on" });
  }, [props.numbers]);

  useEffect(() => {
    editor.current?.updateOptions({
      readOnly: props.readOnly,
      ariaLabel: props.label,
      renderLineHighlight: props.cell && !props.readOnly ? "line" : "none",
    });
    showLine.current();
  }, [props.readOnly, props.label, props.cell]);

  // The way the text is shown can change while it is open: wrapping, the indentation and the language.
  const wrapped = props.wrap || props.cell;
  useEffect(() => {
    editor.current?.updateOptions({ wordWrap: wrapped ? "on" : "off" });
  }, [wrapped]);
  useEffect(() => {
    editor.current
      ?.getModel()
      ?.updateOptions({ tabSize: props.tabSize ?? 2, insertSpaces: props.tabs !== true });
  }, [props.tabSize, props.tabs]);
  useEffect(() => {
    void register(props.language).then(() => {
      const model = editor.current?.getModel();
      if (!model || model.getLanguageId() === props.language.id) return;
      monaco.editor.setModelLanguage(model, props.language.id);
      const { cell, complete, language } = latest.current;
      editor.current?.updateOptions(
        forLanguage(
          language,
          cell === true || complete !== undefined,
          latest.current.completeAfter !== undefined,
        ),
      );
    });
  }, [props.language]);

  // The keys of another program. The cells of a notebook have Jupyter's, and a text that is only read has none of its own.
  const { keyStyle } = useSyncExternalStore(subscribeAppearance, getAppearance);
  const foreign = made !== undefined && !props.cell && !props.readOnly ? keyStyle : "vscode";
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = host.current;
    if (!made || !node || foreign === "vscode") return;
    let gone = false;
    let leave = () => {};
    const save = () => latest.current.onSave();
    if (foreign === "emacs") {
      leave = takeKeysFirst(node, emacsKeys(made, { save, commands: openCommands }));
    } else
      void import("./vim-keys").then(({ vimKeys }) => {
        if (gone || !line.current) return;
        const vim = vimKeys(made, line.current, save);
        const untake = takeKeysFirst(node, vim.take);
        leave = () => {
          untake();
          vim.dispose();
          made.updateOptions(lookOptions(false));
        };
      });
    return () => {
      gone = true;
      leave();
    };
  }, [made, foreign]);

  return (
    <>
      <div
        className={
          props.cell ? "ed-monaco is-cell" : foreign === "vim" ? "ed-monaco has-line" : "ed-monaco"
        }
        ref={host}
        data-own-ctrl-k={foreign === "emacs" || props.language.id === "markdown" || undefined}
      />
      {foreign === "vim" && <div className="ed-line-of-vim mono" ref={line} />}
      {made &&
        props.blocks?.map(({ id, line, node }) => (
          <BlockBetweenLines key={id} editor={made} after={line}>
            {node}
          </BlockBetweenLines>
        ))}
      {made &&
        props.beside?.map(({ id, line, node }) => (
          <BesideNumber key={id} editor={made} line={line}>
            {node}
          </BesideNumber>
        ))}
    </>
  );
}
