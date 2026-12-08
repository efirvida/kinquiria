import { useEffect, useRef, useState } from "react";
import type { InsertItem } from "../../ui/TextEditor";
import { useDismiss } from "../../ui/useDismiss";
import type { HostApi } from "../types";
import { ReferencePicker } from "./ReferencePicker";
import type { PickerKind } from "./references";

/**
 * The items of the editor's context menu "Insert" submenu, in the order of context-menus.html. Citation and label have no
 * picker yet: they are drawn disabled. The passage picker has no item there; completion of `\kqcite` opens it.
 */
export function insertItems(open: (kind: PickerKind) => void): readonly InsertItem[] {
  return [
    { id: "citation", label: "Citation from the library…" },
    { id: "label", label: "Reference to a label…" },
    { id: "value", label: "Value from the ledger…", run: () => open("value") },
    { id: "figure", label: "Figure from an artifact…", run: () => open("figure") },
    { id: "table", label: "Table from a run…", run: () => open("table") },
  ];
}

/** The picker of the type chosen in the submenu (files-manuscript-references.html #picker-*), anchored in the pane head. */
export function InsertPicker({
  host,
  kind,
  onInsert,
  onClose,
}: {
  host: HostApi;
  kind: PickerKind;
  /** Writes the text at the caret (a `block` for an environment that takes its own lines). */
  onInsert(text: string, block: boolean): void;
  onClose(): void;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  // The picker opens from a click on the context menu: armed on the next turn, so that click is not taken as one outside it.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), 0);
    return () => clearTimeout(timer);
  }, []);
  useDismiss(armed, anchor, onClose);
  return (
    <div className="menu-anchor" ref={anchor}>
      <ReferencePicker
        host={host}
        kind={kind}
        onInsert={(text, block) => {
          onClose();
          onInsert(text, block);
        }}
        onClose={onClose}
      />
    </div>
  );
}
