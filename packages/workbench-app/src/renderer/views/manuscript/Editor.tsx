import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { type RefObject, useEffect, useRef } from "react";
import { latexExtensions, lineBreakOf } from "./latex";
import { baseName, type Loaded } from "./types";

export interface EditorHandle {
  focus(): void;
  /** Move the cursor to the start of a 1-based line and scroll it into view. */
  goToLine(line: number): void;
}

/**
 * The LaTeX source in CodeMirror 6. The document is exactly the file's text; whenever `source`
 * changes (a file opened, or reloaded from the server) the editor starts over from it. The editor
 * never applies a proposal: the only text it takes is the one the server read.
 */
export function Editor({
  source,
  onChange,
  onSave,
  handle,
}: {
  source: Loaded | undefined;
  onChange(text: string): void;
  onSave(): void;
  handle: RefObject<EditorHandle | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const changed = useRef(onChange);
  const saved = useRef(onSave);
  useEffect(() => {
    changed.current = onChange;
    saved.current = onSave;
  });

  useEffect(() => {
    if (!host.current) return;
    // CodeMirror writes its styles into a <style> element, which the page's CSP (style-src 'self')
    // refuses. Inside a shadow root it adopts a constructable stylesheet instead, which the CSP
    // allows. Custom properties inherit through the boundary, so the theme still reads our tokens.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: "open" });
    const created = new EditorView({ root, parent: root });
    view.current = created;
    handle.current = {
      focus: () => created.focus(),
      goToLine(line) {
        const doc = created.state.doc;
        const at = doc.line(Math.max(1, Math.min(line, doc.lines)));
        created.dispatch({
          selection: { anchor: at.from },
          effects: EditorView.scrollIntoView(at.from, { y: "start", yMargin: 24 }),
        });
        created.focus();
      },
    };
    return () => {
      handle.current = null;
      created.destroy();
      view.current = null;
    };
  }, [handle]);

  useEffect(() => {
    const current = view.current;
    if (!current || !source) return;
    current.setState(
      EditorState.create({
        doc: source.text,
        extensions: latexExtensions({
          label: `LaTeX source of ${baseName(source.path)}`,
          lineBreak: lineBreakOf(source.text),
          onChange: (text) => changed.current(text),
          onSave: () => saved.current(),
        }),
      }),
    );
  }, [source]);

  return <div className="editor-host" ref={host} />;
}
