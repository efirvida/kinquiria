import { Compartment } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { type RefObject, useEffect, useRef } from "react";
import { type Completions, labelled, pythonExtensions, type RunHow, stateOf } from "./python";

export interface FocusHandle {
  focus(): void;
  /** Focuses the editor with line `line` (1-based) selected and in view; false when the cell has no such line. */
  goTo?(line: number): boolean;
}

/**
 * One Python cell in CodeMirror 6. The editor starts from `text` and owns it from then on; a
 * reload of the notebook mounts new editors, so the text never has to be pushed back in.
 */
export function CodeEditor({
  text,
  label,
  onChange,
  onRun,
  onSplit,
  numbers = true,
  complete,
  handle,
}: {
  text: string;
  label: string;
  onChange(text: string): void;
  /** Ctrl/⌘+Enter, Shift+Enter or Alt+Enter ran the cell from the editor. */
  onRun?(how: RunHow): void;
  /** Ctrl+Shift+- at this offset of the text. */
  onSplit?(offset: number): void;
  /** Line numbers are shown (Shift+L switches them for the notebook). */
  numbers?: boolean;
  complete?(source: string, cursor: number): Promise<Completions | undefined>;
  handle: RefObject<FocusHandle | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const changed = useRef(onChange);
  const ran = useRef(onRun);
  const splitting = useRef(onSplit);
  const gutter = useRef(new Compartment());
  const asked = useRef(complete);
  const initial = useRef({ text, label, numbers });
  const name = useRef(new Compartment());
  const view = useRef<EditorView>(null);
  useEffect(() => {
    changed.current = onChange;
    ran.current = onRun;
    splitting.current = onSplit;
    asked.current = complete;
  });

  useEffect(() => {
    if (!host.current) return;
    // CodeMirror writes its styles into a <style> element, which the page's CSP (style-src 'self')
    // refuses. Inside a shadow root it adopts a constructable stylesheet instead, which the CSP
    // allows. Custom properties inherit through the boundary, so the theme still reads our tokens.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: "open" });
    const created = new EditorView({
      root,
      parent: root,
      state: stateOf(
        initial.current.text,
        pythonExtensions({
          label: name.current.of(labelled(initial.current.label)),
          numbers: gutter.current.of(initial.current.numbers ? lineNumbers() : []),
          onChange: (value) => changed.current(value),
          // The editor is made once: these ask the latest callbacks, which change with the cell.
          onRun: (how) => ran.current?.(how),
          onSplit: (offset) => splitting.current?.(offset),
          complete: (source, cursor) =>
            asked.current?.(source, cursor) ?? Promise.resolve(undefined),
        }),
      ),
    });
    view.current = created;
    handle.current = {
      focus: () => created.focus(),
      goTo: (line) => {
        const { doc } = created.state;
        if (!Number.isInteger(line) || line < 1 || line > doc.lines) return false;
        const at = doc.line(line);
        // The head is at the start of the line, so the cursor sits there and the line is selected.
        created.dispatch({
          selection: { anchor: at.to, head: at.from },
          effects: EditorView.scrollIntoView(at.from, { y: "center" }),
        });
        created.focus();
        return true;
      },
    };
    return () => {
      handle.current = null;
      view.current = null;
      created.destroy();
    };
  }, [handle]);

  // The cell's position is part of its name and changes when cells are added or moved.
  useEffect(() => {
    view.current?.dispatch({ effects: name.current.reconfigure(labelled(label)) });
  }, [label]);

  useEffect(() => {
    view.current?.dispatch({ effects: gutter.current.reconfigure(numbers ? lineNumbers() : []) });
  }, [numbers]);

  return <div className="src-host" ref={host} />;
}
