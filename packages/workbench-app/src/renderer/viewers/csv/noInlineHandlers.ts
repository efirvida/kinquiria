/**
 * Jspreadsheet CE writes `onselectstart="return false"` onto the grid's corner handle with `setAttribute`. The
 * renderer's CSP (`script-src 'self'`, no `unsafe-inline`) refuses an inline handler, and Chromium reports the
 * refusal as a console error when the attribute is set. So the grid is built with `on*` attributes dropped, and
 * what the handler did (stop a text selection starting on the corner) is done by our own listener.
 */

const INLINE_HANDLER = /^on/i;

/** Run `build` (synchronously) with `Element.setAttribute` ignoring event-handler attributes; always restores it. */
export function withoutInlineHandlers<T>(build: () => T): T {
  const original = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function setAttribute(
    this: Element,
    name: string,
    value: string,
  ) {
    if (INLINE_HANDLER.test(name)) return;
    original.call(this, name, value);
  };
  try {
    return build();
  } finally {
    Element.prototype.setAttribute = original;
  }
}

/** What the library's `onselectstart="return false"` did, without the attribute. */
export function keepCornerUnselectable(host: HTMLElement): void {
  host
    .querySelector(".jss_corner")
    ?.addEventListener("selectstart", (event) => event.preventDefault());
}
