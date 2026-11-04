import { Compartment } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { type RefObject, useEffect, useRef } from "react";
import { type Completions, labelled, pythonExtensions, stateOf } from "./python";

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
  complete,
  handle,
}: {
  text: string;
  label: string;
  onChange(text: string): void;
  /** Ctrl/⌘+Enter (and Shift+Enter, with `advance`) ran the cell from the editor. */
  onRun?(advance: boolean): void;
  complete?(source: string, cursor: number): Promise<Completions | undefined>;
  handle: RefObject<FocusHandle | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const changed = useRef(onChange);
  const ran = useRef(onRun);
  const asked = useRef(complete);
  const initial = useRef({ text, label });
  const name = useRef(new Compartment());
  const view = useRef<EditorView>(null);
  useEffect(() => {
    changed.current = onChange;
    ran.current = onRun;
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
          onChange: (value) => changed.current(value),
          // The editor is made once: these ask the latest callbacks, which change with the cell.
          onRun: (advance) => ran.current?.(advance),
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

  return <div className="src-host" ref={host} />;
}
