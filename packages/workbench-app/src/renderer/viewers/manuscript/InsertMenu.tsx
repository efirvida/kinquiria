import { useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { useDismiss } from "../../ui/useDismiss";
import type { HostApi } from "../types";
import { ReferencePicker } from "./ReferencePicker";
import type { PickerKind } from "./references";

const ITEMS: readonly { label: string; hint?: string; kind?: PickerKind }[] = [
  { label: "Citation from the library…", hint: "Ctrl+Alt+C" },
  { label: "Reference to a label…" },
  { label: "Value from the ledger…", kind: "value" },
  { label: "Figure from an artifact…", kind: "figure" },
  { label: "Table from a run…", kind: "table" },
  { label: "Passage from a source…", kind: "passage" },
];

/**
 * The Insert control of the source pane's head and what opens under it (files-manuscript-references.html #insert and the
 * four pickers): the menu, then the picker of the type chosen. Citation and label have no picker in the draft, so their items
 * are drawn and say they are not available yet.
 */
export function InsertMenu({
  host,
  onInsert,
}: {
  host: HostApi;
  /** Writes the text at the caret; `block` for an environment that takes its own lines. */
  onInsert(text: string, block: boolean): void;
}) {
  const [open, setOpen] = useState<"menu" | PickerKind>();
  const anchor = useRef<HTMLDivElement>(null);
  const close = () => setOpen(undefined);
  useDismiss(open !== undefined, anchor, close);
  return (
    <div className="menu-anchor" ref={anchor}>
      <button
        className="btn btn-sm"
        id="insert-btn"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open !== undefined}
        aria-controls="insert-menu"
        title="Insert a citation, a reference, a value, a figure, a table or a passage"
        onClick={() => setOpen(open === undefined ? "menu" : undefined)}
      >
        <Icon name="plus" />
        Insert
        <Icon name="chevron-down" size="sm" />
      </button>
      {open === "menu" && (
        <div className="menu ref-menu" id="insert-menu" role="menu" aria-label="Insert">
          {ITEMS.map((item) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the menu's keys are the browser's focus order; the mockup draws divs
            <div
              className="menu-item"
              role="menuitem"
              tabIndex={-1}
              key={item.label}
              {...(item.kind === undefined ? unavailable(item.label.replace("…", "")) : {})}
              onClick={(click) => {
                // The menu is replaced by the picker: the click must not reach the document as one outside the anchor.
                click.stopPropagation();
                if (item.kind !== undefined) setOpen(item.kind);
              }}
            >
              {item.label}
              {item.hint !== undefined && <span className="hint">{item.hint}</span>}
            </div>
          ))}
        </div>
      )}
      {open !== undefined && open !== "menu" && (
        <ReferencePicker
          host={host}
          kind={open}
          onInsert={(text, block) => {
            close();
            onInsert(text, block);
          }}
          onClose={close}
        />
      )}
    </div>
  );
}
