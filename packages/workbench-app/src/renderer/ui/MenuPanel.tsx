import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useDismiss } from "./useDismiss";

/** The left edge of what cuts this element off: the nearest part of the page that scrolls or hides. */
function leftEdge(element: HTMLElement): number {
  let at = element.parentElement;
  while (at !== null && getComputedStyle(at).overflowX === "visible") at = at.parentElement;
  return at?.getBoundingClientRect().left ?? 0;
}

/**
 * A menu that holds more than rows: checkboxes, a small form, the suggestions of a field (`.menu` inside `.menu-anchor`).
 * It opens under what it belongs to, the arrows go through its buttons, and Escape or a click outside closes it.
 */
export function MenuPanel({
  label,
  anchor,
  className = "",
  id,
  takesFocus = true,
  onClose,
  children,
}: {
  label: string;
  /** The `.menu-anchor` around the button or the field and this menu. */
  anchor: RefObject<HTMLElement | null>;
  className?: string;
  id?: string;
  /** False for suggestions: the caret stays in the field. */
  takesFocus?: boolean;
  /** `back`: the focus returns to what opened the menu. */
  onClose(back: boolean): void;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  // It opens to the left of what it belongs to; near the left edge of the page that would hide half of it.
  const [toRight, setToRight] = useState(false);
  useLayoutEffect(() => {
    const element = menu.current;
    if (element !== null && element.getBoundingClientRect().left < leftEdge(element))
      setToRight(true);
  }, []);
  const close = useRef(onClose);
  close.current = onClose;
  const away = useRef(() => close.current(false));
  useDismiss(true, anchor, away.current);
  useEffect(() => {
    if (takesFocus) menu.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [takesFocus]);
  // The keys of the field that opens the suggestions reach the menu too, so they are listened to on the anchor.
  useEffect(() => {
    const host = anchor.current;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close.current(true);
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = [
        ...(menu.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? []),
      ];
      if (items.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = event.key === "ArrowDown" ? at + 1 : at < 0 ? items.length - 1 : at - 1;
      items[(next + items.length) % items.length]?.focus();
    };
    host?.addEventListener("keydown", onKey);
    return () => host?.removeEventListener("keydown", onKey);
  }, [anchor]);
  return (
    <div
      className={`menu ${className}`.trim()}
      role="menu"
      aria-label={label}
      id={id}
      ref={menu}
      tabIndex={-1}
      style={toRight ? { left: 0, right: "auto" } : undefined}
    >
      {children}
    </div>
  );
}

/** One row of such a menu, with a word at its end. */
export function PanelItem({
  children,
  end,
  disabled,
  onChoose,
}: {
  children: ReactNode;
  end?: ReactNode;
  disabled?: boolean;
  onChoose(): void;
}) {
  return (
    <button
      className="menu-item"
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onChoose}
      // A press must not take the caret out of the field whose suggestions these are.
      onMouseDown={(event) => event.preventDefault()}
    >
      <span className="grow">{children}</span>
      <span className="meta">{end}</span>
    </button>
  );
}
