import { lazy, type RefObject, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { LANGUAGES } from "../../languages";
import type { TextEditorHandle } from "../../ui/TextEditor";
import { FnHelp } from "./FnHelp";
import { type HelpText, helpText } from "./helptext";
import { type Completions, editorCompletions, type HelpAnswer, type RunHow } from "./python";

// Monaco is a chunk of its own, fetched when the notebook has been idle a moment, so that Enter on a cell finds it ready.
const loadEditor = () => import("../../ui/TextEditor").then((m) => ({ default: m.TextEditor }));
const TextEditor = lazy(loadEditor);
setTimeout(() => void loadEditor(), 1500);

export interface FocusHandle {
  focus(): void;
  /** Focuses the editor with line `line` (1-based) selected and in view; false when the cell has no such line. */
  goTo?(line: number): boolean;
  /** Where the caret is in the text. */
  offset?(): number | undefined;
}

const PYTHON = LANGUAGES.find((language) => language.id === "python") ?? (LANGUAGES[0] as never);
let made = 0;

/**
 * One Python cell in the shared text editor (ADR-0060 Q1). It exists only while the cell is edited, so a notebook
 * holds one Monaco, not one per cell; the others show their source as text. The editor starts from `text` and owns it
 * from then on; a reload of the notebook mounts new editors, so the text never has to be pushed back in.
 */
export function CodeEditor({
  text,
  label,
  onChange,
  onRun,
  onSplit,
  complete,
  help,
  handle,
}: {
  text: string;
  label: string;
  onChange(text: string): void;
  /** Ctrl/⌘+Enter, Shift+Enter or Alt+Enter ran the cell from the editor. */
  onRun?(how: RunHow): void;
  /** Ctrl+Shift+- at this offset of the text. */
  onSplit?(offset: number): void;
  complete?(source: string, cursor: number): Promise<Completions | undefined>;
  /** What the name at the caret is, for Shift+Tab. */
  help?(source: string, cursor: number): Promise<HelpAnswer | undefined>;
  handle: RefObject<FocusHandle | null>;
}) {
  const path = useRef(`notebook-cell-${++made}.py`);
  const inner = useRef<TextEditorHandle | null>(null);
  const lines = useRef(text.split("\n").length);
  lines.current = text.split("\n").length;
  // The focus and the line are asked for the moment the cell is edited, before Monaco has loaded: they wait for it.
  const pending = useRef<{ line?: number } | undefined>(undefined);
  const ran = useRef(onRun);
  const splitting = useRef(onSplit);
  const asked = useRef(complete);
  const explain = useRef(help);
  const latest = useRef(text);
  latest.current = text;
  // The help that is open: its text, and whether all of it is shown.
  const [helping, setHelping] = useState<{ help: HelpText; all: boolean }>();
  const helpingRef = useRef(helping);
  helpingRef.current = helping;
  ran.current = onRun;
  splitting.current = onSplit;
  asked.current = complete;
  explain.current = help;

  const arrive = useCallback(() => {
    const want = pending.current;
    const editor = inner.current;
    if (!want || !editor) return;
    pending.current = undefined;
    if (want.line !== undefined) editor.selectLine(want.line);
    else editor.focus();
  }, []);

  useEffect(() => {
    handle.current = {
      focus() {
        if (inner.current) inner.current.focus();
        else pending.current = {};
      },
      goTo(line) {
        if (!Number.isInteger(line) || line < 1 || line > lines.current) return false;
        if (inner.current) return inner.current.selectLine(line);
        pending.current = { line };
        return true;
      },
      offset: () => inner.current?.offset(),
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);

  const onKey = useCallback((event: KeyboardEvent) => {
    // Shift+Tab after some text on the line asks what the name is; at the start of the line it takes an indent away.
    if (event.key === "Tab" && event.shiftKey && !event.ctrlKey && !event.altKey) {
      const caret = inner.current?.caret();
      const offset = inner.current?.offset();
      const ask = explain.current;
      if (caret === undefined || offset === undefined || ask === undefined) return false;
      if (caret.before.trim() === "") return false;
      const open = helpingRef.current;
      if (open !== undefined) setHelping({ help: open.help, all: true });
      else
        void ask(latest.current, offset).then((answer) => {
          if (answer?.found === true && answer.text !== undefined)
            setHelping({ help: helpText(answer.text), all: false });
        });
      return true;
    }
    if (helpingRef.current !== undefined && event.key !== "Shift") {
      setHelping(undefined);
      // Escape closes the help and stays in the cell.
      if (event.key === "Escape") return true;
    }
    if (
      event.key === "Enter" &&
      (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    ) {
      ran.current?.(event.altKey ? "insert" : event.shiftKey ? "advance" : "stay");
      return ran.current !== undefined;
    }
    // Ctrl+Shift+-: the cell ends at the caret and the rest becomes a new cell.
    if (
      event.ctrlKey &&
      (event.code === "Minus" || event.key === "_" || event.key === "-") &&
      (event.shiftKey || event.key === "_")
    ) {
      const offset = inner.current?.offset();
      if (offset === undefined || splitting.current === undefined) return false;
      splitting.current(offset);
      return true;
    }
    return false;
  }, []);

  const kernel = useCallback(
    async (source: string, cursor: number) =>
      editorCompletions(await asked.current?.(source, cursor)),
    [],
  );

  return (
    <Suspense fallback={<div className="src-host is-loading" />}>
      <div className="src-wrap">
        <div className="src-host">
          <TextEditor
            path={path.current}
            value={text}
            language={PYTHON}
            readOnly={false}
            label={label}
            cell
            numbers
            tabSize={4}
            handle={inner}
            onReady={arrive}
            onChange={onChange}
            onSave={() => undefined}
            onCursor={() => undefined}
            onKey={onKey}
            {...(complete === undefined ? {} : { complete: kernel })}
          />
        </div>
        {helping !== undefined && <FnHelp help={helping.help} all={helping.all} />}
      </div>
    </Suspense>
  );
}
