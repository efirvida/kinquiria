import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../ui/Icon";
import { useDismiss } from "../../ui/useDismiss";

/** One labelled field of the panel. */
export const FilterField = ({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) => (
  <div className="lb-field">
    <label htmlFor={htmlFor}>{label}</label>
    {children}
  </div>
);

/** A button and the panel of fields it opens under itself (`.menu.lb-filters`): what is set there applies as it is set. */
export function FilterPanel({
  id,
  icon,
  text,
  label,
  onOpen,
  slot,
  panelClass,
  children,
}: {
  /** The button's; the panel's is `<id>-panel`. */
  id: string;
  icon: IconName;
  /** The words of the button. */
  text: string;
  /** The panel's name. */
  label: string;
  onOpen?(): void;
  /** Where the panel is drawn: beside the toolbar, not inside it, as the Library mockups have it. Without it, under the button. */
  slot?: HTMLElement | null;
  /** The panel's own look, when it is placed by its styles. */
  panelClass?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLFormElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchor, close, panel);
  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) return;
    if (slot !== undefined) {
      const at = button.current.getBoundingClientRect();
      panel.current.style.left = `${at.left}px`;
      panel.current.style.top = `${at.bottom + 4}px`;
    }
    panel.current.querySelector<HTMLElement>("input, select:not(:disabled)")?.focus();
  }, [open, slot]);
  const form = (
    <form
      ref={panel}
      className={panelClass ?? "menu lb-filters"}
      id={`${id}-panel`}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup's panel is a form with role dialog
      role="dialog"
      aria-label={label}
      hidden={!open}
      onSubmit={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape") button.current?.focus();
      }}
    >
      {children}
    </form>
  );
  return (
    <div className="menu-anchor" ref={anchor}>
      <button
        ref={button}
        className="btn btn-sm"
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => {
          onOpen?.();
          setOpen(!open);
        }}
      >
        <Icon name={icon} />
        <span>{text}</span>
      </button>
      {slot === undefined ? form : slot !== null && createPortal(form, slot)}
    </div>
  );
}
