import { type RefObject, useEffect, useRef } from "react";

/**
 * One figure over the whole page, in place: a class on the workbench hides the rest, Escape returns, and the scroll and
 * the focus go back to where they were. `className` says what is hidden; `back` is where the focus returns to.
 */
export function useExpanded(
  scroll: RefObject<HTMLElement | null>,
  expanded: boolean,
  className: string,
  collapse: () => void,
  toggle: RefObject<HTMLElement | null>,
  back = toggle,
): void {
  const previous = useRef(0);
  const latestCollapse = useRef(collapse);
  latestCollapse.current = collapse;
  useEffect(() => {
    if (!expanded) return;
    const host = scroll.current;
    const workbench = host?.closest(".workbench");
    previous.current = host?.scrollTop ?? 0;
    workbench?.classList.add(className);
    if (host) host.scrollTop = 0;
    toggle.current?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector(
          'dialog[open], [role="menu"]:not([hidden]), .menu:not([hidden]), .nc:not([hidden]), #tasks:not([hidden])',
        )
      )
        return;
      event.preventDefault();
      latestCollapse.current();
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      workbench?.classList.remove(className);
      document.removeEventListener("keydown", onEscape);
      if (host) host.scrollTop = previous.current;
      back.current?.focus();
    };
  }, [expanded, className, scroll, toggle, back]);
}
