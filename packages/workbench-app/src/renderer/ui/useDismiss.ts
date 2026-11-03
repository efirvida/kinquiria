import { type RefObject, useEffect } from "react";

/**
 * A popover that closes on a click outside it and on Escape. One behaviour for every menu button of the
 * workbench (the Library "+" menu, the Keywords filter menu), so none of them carries its own copy.
 */
export function useDismiss(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  close: () => void,
): void {
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !anchor.current?.contains(event.target)) close();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("click", away);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("click", away);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open, anchor, close]);
}
