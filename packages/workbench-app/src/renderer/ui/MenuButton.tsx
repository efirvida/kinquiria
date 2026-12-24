import { type ReactNode, type RefObject, useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { Icon } from "./Icon";

/**
 * A button that opens a menu under it: every "…" of the application (library-ui.js `menu`). The rows are read when it
 * opens, so the menu says only what applies then. The same rows serve a right-click through `ContextMenu`.
 */
export function MenuButton({
  label,
  menuLabel = label,
  items,
  id,
  className = "btn btn-ghost btn-icon btn-sm",
  title,
  children,
  onOpen,
  inline = false,
  plain = false,
  labelled = true,
  buttonRef,
  disabled,
}: {
  /** Why the whole menu cannot be used now, in words: the button is disabled, with this as its title. */
  disabled?: string | undefined;
  /** For who sends the focus back to the button. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** The button's accessible name; without `children` it is the "…" button. */
  label: string;
  /** The menu's own name, when the mockup gives it another one. */
  menuLabel?: string;
  items: readonly MenuItem[] | (() => readonly MenuItem[]);
  id?: string;
  className?: string;
  title?: string;
  children?: ReactNode;
  /** Called as the menu opens (a row selects itself first). */
  onOpen?(): void;
  /** The menu is part of the region of its button (the side panel's "+"); the others belong to the page. */
  inline?: boolean;
  /** The menu of mockup.css as it is, without the icon column of the context menus. */
  plain?: boolean;
  /** False when the button's own words are its name (`children`), and `label` names only the menu. */
  labelled?: boolean;
}) {
  const own = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? own;
  const [open, setOpen] = useState(false);
  // The press that closes the menu is also a press on the button: that click must not open it again.
  const wasOpen = useRef(false);
  const close = useCallback(
    (restoreFocus: boolean) => {
      setOpen(false);
      if (restoreFocus) button.current?.focus();
    },
    [button],
  );
  const menu = open ? (
    <ContextMenu
      label={menuLabel}
      look={plain ? "plain" : "context"}
      x={0}
      y={0}
      anchor={button.current}
      items={typeof items === "function" ? items() : items}
      onClose={close}
    />
  ) : null;
  return (
    <>
      <button
        ref={button}
        className={className}
        type="button"
        id={id}
        aria-label={labelled ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled !== undefined}
        title={disabled ?? title ?? (children === undefined ? label : undefined)}
        onPointerDownCapture={() => {
          wasOpen.current = open;
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (wasOpen.current) {
            wasOpen.current = false;
            setOpen(false);
            return;
          }
          onOpen?.();
          setOpen(true);
        }}
      >
        {children ?? <Icon name="more" />}
      </button>
      {menu !== null && (inline ? menu : createPortal(menu, document.body))}
    </>
  );
}
