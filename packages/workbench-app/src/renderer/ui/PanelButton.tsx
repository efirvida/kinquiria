import { type ReactNode, useCallback, useRef, useState } from "react";
import { useDismiss } from "./useDismiss";

/**
 * A button and the panel of choices it opens under itself (shared-ui.js `popover`): what is set there applies as it is set,
 * and it closes with Escape, which gives the focus back, or with a press outside it.
 */
export function PanelButton({
  id,
  button,
  label,
  className,
  children,
}: {
  /** The button's; the panel's is `<id>-panel`. */
  id: string;
  button: ReactNode;
  /** The panel's name. */
  label: string;
  /** The panel's own class, beside `menu`. */
  className: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchor, close);
  return (
    <div className="menu-anchor" ref={anchor}>
      <button
        ref={opener}
        className="btn btn-sm"
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the panel is a dialog; Escape gives the focus back to its button */}
      <section
        className={`menu ${className}`}
        id={`${id}-panel`}
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup's panel is a section with role dialog
        role="dialog"
        aria-label={label}
        hidden={!open}
        onKeyDown={(event) => {
          if (event.key === "Escape") opener.current?.focus();
        }}
      >
        {children}
      </section>
    </div>
  );
}
