/**
 * Light and dark follow prefers-color-scheme through tokens.css. `?theme=light|dark`
 * overrides it for this load, the way docs/design/mockups/theme.js does.
 */
export function applyTheme(search: string = location.search): void {
  const requested = /[?&]theme=(light|dark)\b/.exec(search)?.[1];
  if (requested) document.documentElement.setAttribute("data-theme", requested);
  else document.documentElement.removeAttribute("data-theme");
}
