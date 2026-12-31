import { useEffect } from "react";

const MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

type Press = Pick<
  KeyboardEvent,
  "key" | "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "defaultPrevented"
>;

/** Where a press goes in the history of the window: Alt+← and Alt+→ as in every browser, ⌘[ and ⌘] on a Mac (ADR-0109). */
export function historyStep(press: Press, mac: boolean): -1 | 1 | undefined {
  // Whoever has the keyboard may use them: a terminal goes a word back with Alt+←.
  if (press.defaultPrevented || press.ctrlKey || press.shiftKey) return undefined;
  if (mac) {
    if (!press.metaKey || press.altKey) return undefined;
    return press.code === "BracketLeft" ? -1 : press.code === "BracketRight" ? 1 : undefined;
  }
  if (!press.altKey || press.metaKey) return undefined;
  return press.key === "ArrowLeft" ? -1 : press.key === "ArrowRight" ? 1 : undefined;
}

/** The window of the application has no buttons of a browser, so it hears these keys itself. */
export function useHistoryKeys(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = historyStep(event, MAC);
      if (step === undefined) return;
      event.preventDefault();
      // What is behind a dialog does not change while it is open.
      if (document.querySelector("dialog[open], [aria-modal='true']") === null)
        window.history.go(step);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
