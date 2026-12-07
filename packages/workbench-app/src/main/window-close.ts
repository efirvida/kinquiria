/**
 * Closing the window with unsaved text asks first (ADR-0066 settlement 4). The page tells main how many files hold
 * unsaved text; a close with some is held, the page is asked, and the window closes only when the page says so.
 * With none, or after a reload or a crash of the page (`reset`), nothing is held: a window can never be stuck open.
 */
export function createCloseGate(window: { ask(): void; allow(): void }) {
  let unsaved = 0;
  let asking = false;
  return {
    /** The count the page reports; anything but a positive whole number is none. */
    setUnsaved(count: unknown): void {
      unsaved = typeof count === "number" && Number.isInteger(count) && count > 0 ? count : 0;
      if (unsaved === 0) asking = false;
    },
    /** The window's `close` event: held while text is unsaved, and the page asked once. */
    onClose(event: { preventDefault(): void }): void {
      if (unsaved === 0) return;
      event.preventDefault();
      if (asking) return;
      asking = true;
      window.ask();
    },
    /** The person saved or chose not to: close now, without asking again. */
    confirm(): void {
      unsaved = 0;
      asking = false;
      window.allow();
    },
    /** The person cancelled: the window stays, and the next close asks again. */
    cancel(): void {
      asking = false;
    },
    /** The page was reloaded or is gone: what it reported no longer exists. */
    reset(): void {
      unsaved = 0;
      asking = false;
    },
  };
}
