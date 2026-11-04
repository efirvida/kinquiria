import { type ReactNode, useCallback, useId, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { useDismiss } from "../../ui/useDismiss";
import "./popover.css";

/** The chip of the session header and its popover (agent.html `.pop-anchor`): opens on click, closes on Escape or a click away. */
export function SessionPopover({
  chip,
  label,
  children,
}: {
  /** The chip's content: an icon, words, and the chevron is added here. */
  chip: ReactNode;
  /** The popover's accessible name. */
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchor, close);
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        className="chip pop-chip"
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        {chip}
        <Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <div className="pop" id={id} role="dialog" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}
