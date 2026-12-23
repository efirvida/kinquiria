import type * as monaco from "monaco-editor/editor/editor.api";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Editor = monaco.editor.IStandaloneCodeEditor;

let widgets = 0;
/** An element over the text of the editor, which is not a part of the text. */
function useOverlay(editor: Editor): HTMLDivElement {
  const [dom] = useState(() => {
    const made = document.createElement("div");
    made.className = "ed-place";
    return made;
  });
  useEffect(() => {
    const id = `kinquiria.place.${widgets++}`;
    const widget = { getId: () => id, getDomNode: () => dom, getPosition: () => null };
    editor.addOverlayWidget(widget);
    return () => editor.removeOverlayWidget(widget);
  }, [editor, dom]);
  return dom;
}

/** Draws `children` after a line, in room made for them between it and the next: the lines keep their numbers. */
export function BlockBetweenLines({
  editor,
  after,
  children,
}: {
  editor: Editor;
  after: number;
  children: ReactNode;
}) {
  const dom = useOverlay(editor);
  const zone = useRef<{ id: string; zone: monaco.editor.IViewZone & { afterLineNumber: number } }>(
    undefined,
  );
  // The first line is read here; the effect under this one moves the room when it changes.
  const line = useRef(after);
  line.current = after;
  useEffect(() => {
    const room = {
      afterLineNumber: line.current,
      heightInPx: dom.offsetHeight,
      domNode: document.createElement("div"),
      onDomNodeTop: (top: number) => {
        dom.style.top = `${top}px`;
      },
    };
    editor.changeViewZones((zones) => {
      zone.current = { id: zones.addZone(room), zone: room };
    });
    const again = () => {
      dom.style.width = `${editor.getLayoutInfo().width}px`;
      if (room.heightInPx === dom.offsetHeight) return;
      room.heightInPx = dom.offsetHeight;
      editor.changeViewZones((zones) => zone.current && zones.layoutZone(zone.current.id));
    };
    again();
    const size = new ResizeObserver(again);
    size.observe(dom);
    const layout = editor.onDidLayoutChange(again);
    return () => {
      size.disconnect();
      layout.dispose();
      const held = zone.current;
      zone.current = undefined;
      if (held && editor.getModel()) editor.changeViewZones((zones) => zones.removeZone(held.id));
    };
  }, [editor, dom]);
  useEffect(() => {
    const held = zone.current;
    if (!held || held.zone.afterLineNumber === after) return;
    held.zone.afterLineNumber = after;
    editor.changeViewZones((zones) => zones.layoutZone(held.id));
  }, [editor, after]);
  return createPortal(children, dom);
}

/** Draws `children` just before the number of a line. */
export function BesideNumber({
  editor,
  line,
  children,
}: {
  editor: Editor;
  line: number;
  children: ReactNode;
}) {
  const dom = useOverlay(editor);
  useEffect(() => {
    const put = () => {
      const { lineNumbersLeft, lineNumbersWidth, height } = editor.getLayoutInfo();
      const top = editor.getTopForLineNumber(line) - editor.getScrollTop();
      dom.style.display = top < 0 || top > height ? "none" : "";
      dom.style.top = `${top}px`;
      dom.style.width = `calc(${lineNumbersLeft + lineNumbersWidth}px - ${String(line).length}ch)`;
    };
    put();
    const watched = [
      editor.onDidScrollChange(put),
      editor.onDidLayoutChange(put),
      editor.onDidContentSizeChange(put),
    ];
    return () => {
      for (const one of watched) one.dispose();
    };
  }, [editor, dom, line]);
  useEffect(() => {
    dom.classList.add("is-beside");
  }, [dom]);
  return createPortal(children, dom);
}
