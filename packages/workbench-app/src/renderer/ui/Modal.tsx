import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { Icon } from "./Icon";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * An in-app dialog. Focus moves in and is trapped, a corner Close button cancels (Escape does not, identity.md Modals), and focus goes back to
 * whatever opened it, unless what was done took it elsewhere. Use `alert` for a confirmation that changes existing data.
 */
export function Modal({
  title,
  alert,
  labelledBy,
  describedBy,
  onCancel,
  onEnter,
  children,
  header,
  className,
  closeId,
  id,
}: {
  /** The dialog's name. Rendered as the heading unless `labelledBy` names the caller's own heading. */
  title: string;
  alert?: boolean;
  /** The id of a heading in `children`; the dialog is named by it and Modal renders no heading of its own. */
  labelledBy?: string;
  /** The id of the paragraph in `children` that says what is asked, when the mockup names it (`aria-describedby`). */
  describedBy?: string;
  onCancel(): void;
  /** Enter was pressed in it. */
  onEnter?(event: KeyboardEvent<HTMLDivElement>): void;
  children: ReactNode;
  /** A mockup-shaped header and placement, retaining the shared focus behavior. */
  header?: { icon: ReactNode; note: ReactNode };
  /** A mockup's own dialog class (with `is-modal` of its own, as `is-modal set-dialog`, or beside `dialog is-modal` (for example `fta`). */
  className?: string;
  /** The id the mockup gives its corner Close button, when a script or test names it. */
  closeId?: string;
  /** The id the mockup gives the dialog itself. */
  id?: string;
}) {
  const { t } = useLingui();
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
    return () => {
      // What was done in it may have taken the focus to its place already: it stays there.
      if (document.activeElement === null || document.activeElement === document.body)
        opener?.focus();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter") onEnter?.(event);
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
    <div className="scrim">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a dialog traps focus */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is alertdialog or dialog, both support aria-modal */}
      <div
        className={`${header ? "dialog is-modal" : className?.includes("is-modal") ? "dialog" : "dialog modal"}${className ? ` ${className}` : ""}`}
        role={alert ? "alertdialog" : "dialog"}
        aria-modal="true"
        id={id}
        aria-labelledby={labelledBy ?? titleId}
        aria-describedby={describedBy}
        ref={box}
        onKeyDown={onKeyDown}
      >
        <button
          className="btn btn-ghost btn-icon btn-sm dialog-close"
          id={closeId}
          type="button"
          aria-label={t`Close`}
          title={t`Close`}
          onClick={() => onCancelRef.current()}
        >
          <Icon name="x" />
        </button>
        {header ? (
          <div className="dialog-head">
            {header.icon}
            <div>
              <h2 className="dialog-title" id={titleId}>
                {title}
              </h2>
              {header.note !== undefined && <p className="dialog-note">{header.note}</p>}
            </div>
          </div>
        ) : labelledBy === undefined ? (
          <h2 className="dialog-title" id={titleId}>
            {title}
          </h2>
        ) : null}
        {children}
      </div>
    </div>
  );
}
