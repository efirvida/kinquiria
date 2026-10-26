/**
 * System, light or dark, chosen from the title bar and remembered (identity.md). "System" removes
 * data-theme so prefers-color-scheme in tokens.css applies. `?theme=light|dark` overrides both for
 * this load, the way docs/design/mockups/theme.js does.
 */
export type ThemeMode = "system" | "light" | "dark";
export const THEME_MODES: readonly ThemeMode[] = ["system", "light", "dark"];
const KEY = "gs-theme";

const valid = (value: unknown): value is ThemeMode => THEME_MODES.includes(value as ThemeMode);

function queryTheme(search: string): ThemeMode | undefined {
  const requested = /[?&]theme=(system|light|dark)\b/.exec(search)?.[1];
  return valid(requested) ? requested : undefined;
}

export function storedTheme(search: string = location.search): ThemeMode {
  const requested = queryTheme(search);
  if (requested) return requested;
  try {
    const stored = localStorage.getItem(KEY);
    if (valid(stored)) return stored;
  } catch {
    // Storage blocked: fall back to the system theme.
  }
  return "system";
}

export function setTheme(mode: ThemeMode): void {
  if (mode === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", mode);
}

export function rememberTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // Ignored: the choice then lasts for this load only.
  }
  setTheme(mode);
}

export function applyTheme(search: string = location.search): void {
  setTheme(storedTheme(search));
}
