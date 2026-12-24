import { type RefObject, useEffect } from "react";

/**
 * A popover that closes on a click outside it and on Escape. One behaviour for every menu button of the
 * workbench (the Library "+" menu, the Keywords filter menu), so none of them carries its own copy.
 */
export function useDismiss(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  close: () => void,
  /** The popover, when it is not inside the anchor. */
  popover?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      const inside = (part: RefObject<HTMLElement | null> | undefined) =>
        event.target instanceof Node && part?.current?.contains(event.target) === true;
      if (!inside(anchor) && !inside(popover)) close();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The button that opened it takes the focus back, unless the person is somewhere else.
      const { activeElement } = document;
      const inside = [anchor, popover].some((part) => part?.current?.contains(activeElement));
      if (inside || activeElement === document.body)
        anchor.current?.querySelector("button")?.focus();
      close();
    };
    document.addEventListener("click", away);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("click", away);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open, anchor, close, popover]);
}
