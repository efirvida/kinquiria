import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from "react";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * An in-app dialog. Focus moves in and is trapped, Escape cancels, and focus goes back to
 * whatever opened it. Use `alert` for a confirmation that changes existing data.
 */
export function Modal({
  title,
  alert,
  onCancel,
  children,
  header,
  className,
}: {
  title: string;
  alert?: boolean;
  onCancel(): void;
  children: ReactNode;
  /** A mockup-shaped header and placement, retaining the shared focus and Escape behavior. */
  header?: { icon: ReactNode; note: string };
  /** A mockup's own dialog class, beside `dialog is-modal` (for example `fta`). */
  className?: string;
}) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first =
      box.current?.querySelector<HTMLElement>("[data-autofocus]") ??
      box.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    return () => opener?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onCancelRef.current();
      return;
    }
    if (event.key !== "Tab") return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const firstItem = items[0];
    const lastItem = items.at(-1);
    if (!firstItem || !lastItem) return;
    if (event.shiftKey && document.activeElement === firstItem) {
      event.preventDefault();
      lastItem.focus();
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault();
      firstItem.focus();
    }
  };

  return (
    <div className={header ? "scrim af-scrim" : "scrim"}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a dialog traps focus and closes on Escape */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is alertdialog or dialog, both support aria-modal */}
      <div
        className={`${header ? "dialog is-modal" : "dialog modal"}${className ? ` ${className}` : ""}`}
        role={alert ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        ref={box}
        onKeyDown={onKeyDown}
      >
        {header ? (
          <div className="dialog-head">
            {header.icon}
            <div>
              <h2 className="dialog-title" id={titleId}>
                {title}
              </h2>
              <p className="dialog-note">{header.note}</p>
            </div>
          </div>
        ) : (
          <h2 className="dialog-title" id={titleId}>
            {title}
          </h2>
        )}
        {children}
      </div>
    </div>
  );
}
