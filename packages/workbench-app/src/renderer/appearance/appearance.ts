import { isLanguage, type Language } from "../i18n/language";
import { setTheme, storedTheme, THEME_MODES, type ThemeMode } from "../theme";
import { chosenScheme, ownSchemesOf, type Scheme, schemeProperties } from "./schemes";

/**
 * The person's appearance (ADR-0065): theme, interface size, editor font size, editor colour scheme and the classic schemes
 * installed. One store, read by the Appearance page, the title bar's theme menu and the editors. The server's settings are
 * the truth; `localStorage` mirrors them so the first paint needs no call (decision 1).
 */
export const SCALES = [85, 100, 115, 130, 150] as const;
export type Scale = (typeof SCALES)[number];
export const FONT_MIN = 10;
export const FONT_MAX = 32;

export type PdfPages = "theme" | "original";
const isPdfPages = (value: unknown): value is PdfPages => value === "theme" || value === "original";

/** The family of letters of the interface: one of the two that come with the application, or the computer's own. */
export const LETTERS = ["sans", "serif", "system"] as const;
export type Letters = (typeof LETTERS)[number];
const isLetters = (value: unknown): value is Letters => LETTERS.includes(value as Letters);

export interface AppearanceState {
  theme: ThemeMode;
  scale: Scale;
  letters: Letters;
  size: number;
  /** A scheme id, or `default` (the mode's own). */
  scheme: string;
  /** The classic schemes the person installed. */
  installed: string[];
  /** The schemes the person brought from a file. */
  own: Scheme[];
  /** The language of the interface (ADR-0076). */
  language: Language;
  /** Names under the side bar's icons (ADR-0075). */
  sideNames: boolean;
  /** What a PDF page is drawn with in a dark theme: the theme's colours, or the document's own (ADR-0071 decision 12). */
  pdfPages: PdfPages;
}
export const DEFAULTS: AppearanceState = {
  theme: "system",
  scale: 100,
  letters: "sans",
  size: 14,
  scheme: "default",
  installed: [],
  own: [],
  language: "system",
  sideNames: false,
  pdfPages: "theme",
};
/** The settings keys of the four values and the installed list (`settings.set`, user scope). */
export const KEYS = {
  theme: "appearance.theme",
  scale: "appearance.interfaceScale",
  letters: "appearance.interfaceLetters",
  size: "appearance.editorFontSize",
  scheme: "appearance.editorScheme",
  installed: "appearance.installedSchemes",
  own: "appearance.ownSchemes",
  language: "appearance.language",
  sideNames: "appearance.sideNames",
  pdfPages: "appearance.pdfPages",
} as const;
const MIRROR = {
  theme: "gs-theme",
  scale: "gs-interface-scale",
  letters: "gs-interface-letters",
  size: "gs-editor-font-size",
  scheme: "gs-editor-scheme",
  installed: "gs-installed-schemes",
  own: "gs-own-schemes",
  language: "gs-language",
  sideNames: "gs-rail-names",
  pdfPages: "gs-pdf-pages",
} as const;

export const isScale = (value: unknown): value is Scale => SCALES.includes(value as Scale);
export const clampSize = (value: number): number =>
  Math.max(FONT_MIN, Math.min(FONT_MAX, Math.round(value)));

function mirrored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function mirror(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignored: the setting then lasts for this load, and the server still holds it.
  }
}
function mirrorAll(value: AppearanceState): void {
  mirror(MIRROR.theme, value.theme);
  mirror(MIRROR.scale, String(value.scale));
  mirror(MIRROR.letters, value.letters);
  mirror(MIRROR.size, String(value.size));
  mirror(MIRROR.scheme, value.scheme);
  mirror(MIRROR.installed, value.installed.join(","));
  mirror(MIRROR.own, JSON.stringify(value.own));
  mirror(MIRROR.language, value.language);
  mirror(MIRROR.sideNames, value.sideNames ? "on" : "off");
  mirror(MIRROR.pdfPages, value.pdfPages);
}

export function readMirror(): AppearanceState {
  const scale = Number(mirrored(MIRROR.scale));
  const letters = mirrored(MIRROR.letters);
  const size = Number(mirrored(MIRROR.size));
  const language = mirrored(MIRROR.language);
  const pdfPages = mirrored(MIRROR.pdfPages);
  return {
    theme: storedTheme(),
    scale: isScale(scale) ? scale : DEFAULTS.scale,
    letters: isLetters(letters) ? letters : DEFAULTS.letters,
    size: Number.isInteger(size) && size >= FONT_MIN && size <= FONT_MAX ? size : DEFAULTS.size,
    scheme: mirrored(MIRROR.scheme) || DEFAULTS.scheme,
    installed: (mirrored(MIRROR.installed) ?? "").split(",").filter(Boolean),
    own: ownSchemesOf(mirrored(MIRROR.own)),
    language: isLanguage(language) ? language : DEFAULTS.language,
    sideNames: mirrored(MIRROR.sideNames) === "on",
    pdfPages: isPdfPages(pdfPages) ? pdfPages : DEFAULTS.pdfPages,
  };
}

let state: AppearanceState = readMirror();
const listeners = new Set<() => void>();
type Persist = (key: string, value: string | number | boolean) => void;
let persist: Persist | undefined;
/** What the person changed since the server was last asked: an answer that was on its way does not undo it. */
const changedSince = new Set<string>();

export const getAppearance = (): AppearanceState => state;
export function subscribeAppearance(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
/** Whoever holds the bridge registers how a change reaches the server's settings. */
export function setPersister(next: Persist | undefined): void {
  persist = next;
  changedSince.clear();
}

/** The mode on screen: the page's own `data-theme` when it has one, else the theme chosen, else the operating system's. */
export function resolvedMode(theme: ThemeMode = state.theme): "light" | "dark" {
  const shown = document.documentElement.getAttribute("data-theme");
  if (shown === "light" || shown === "dark") return shown;
  if (theme === "light" || theme === "dark") return theme;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

/** The scheme that is on screen now: the stored one, or the default of the mode. */
export function activeScheme(current: AppearanceState = state) {
  return chosenScheme(current.scheme, resolvedMode(current.theme), current.own);
}

interface Zoomer {
  request(method: string, params: object): Promise<unknown>;
}
/**
 * The zoom factor of the shell (decision 2). In Electron main sets the window's zoom factor (one narrow bridge request,
 * validated there); in the browser the page's own CSS `zoom` does the same.
 */
export function applyScale(percent: Scale): void {
  const shell = (globalThis as { workbench?: Zoomer }).workbench;
  if (shell) {
    void shell.request("appearance.setZoom", { percent }).catch(() => undefined);
    return;
  }
  document.documentElement.style.zoom = percent === 100 ? "" : String(percent / 100);
}

/** What `--font-sans` is, the family every part of the interface is written in; tokens.css has the default. */
export function applyLetters(letters: Letters): void {
  const root = document.documentElement.style;
  if (letters === "sans") root.removeProperty("--font-sans");
  else
    root.setProperty(
      "--font-sans",
      letters === "serif"
        ? "var(--font-serif)"
        : 'system-ui, -apple-system, "Segoe UI", sans-serif',
    );
}

/** What `--code-size` and the editors read; the line is the size times 1.5 (decision 3). */
export function applySize(size: number): void {
  const root = document.documentElement.style;
  root.setProperty("--code-size", `${size}px`);
  root.setProperty("--code-line", `${size * 1.5}px`);
}

const OWN = [
  "--syn-cmd",
  "--syn-math",
  "--syn-brace",
  "--syn-comment",
  "--code-bg",
  "--code-fg",
  "--ansi-red",
  "--ansi-white",
];
/**
 * The scheme's colours for code outside Monaco. A scheme made for the other mode would put dark ink on a dark panel
 * (the agent's code blocks sit on the theme's own surface), so those properties follow the scheme only when it is made
 * for the mode on screen and is not today's own scheme of that mode; Monaco and the Preview always draw the scheme whole.
 */
export function applySchemeProperties(current: AppearanceState = state): void {
  const root = document.documentElement;
  const scheme = activeScheme(current);
  const mode = resolvedMode(current.theme);
  const own = scheme.mode === mode && scheme.id !== mode;
  for (const name of OWN) root.style.removeProperty(name);
  if (own)
    for (const [name, value] of Object.entries(schemeProperties(scheme)))
      root.style.setProperty(name, value);
  root.setAttribute("data-editor-scheme", scheme.id);
  window.dispatchEvent(new Event("gs-appearance"));
}

/** What is drawn by itself, outside of the style sheets, hears here that the theme, the scheme or the size changed. */
export function onRestyled(listener: () => void): () => void {
  window.addEventListener("gs-appearance", listener);
  const theme = new MutationObserver(listener);
  theme.observe(document.documentElement, { attributeFilter: ["data-theme", "class"] });
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  system.addEventListener("change", listener);
  return () => {
    window.removeEventListener("gs-appearance", listener);
    theme.disconnect();
    system.removeEventListener("change", listener);
  };
}

/** Puts the state on the page: used at first paint, after the server answers and on every change. */
export function paint(current: AppearanceState = state): void {
  setTheme(current.theme);
  applyScale(current.scale);
  applyLetters(current.letters);
  applySize(current.size);
  document.documentElement.dataset.pages = current.pdfPages;
  applySchemeProperties(current);
}

/** First paint: the mirror, no server call (decision 1). */
export function applyStoredAppearance(): void {
  state = readMirror();
  paint(state);
  // `system` follows the operating system: the default scheme and the editor follow it too.
  if (typeof matchMedia === "function")
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (state.theme === "system") applySchemeProperties(state);
    });
}

function emit(): void {
  for (const listener of [...listeners]) listener();
}

/** A change the person made: applied, mirrored, announced and sent to the server. */
export function changeAppearance(patch: Partial<AppearanceState>): void {
  const next = { ...state, ...patch };
  if (!THEME_MODES.includes(next.theme)) return;
  const before = state;
  state = next;
  mirrorAll(next);
  paint(next);
  emit();
  for (const key of Object.keys(patch) as (keyof AppearanceState)[]) {
    if (JSON.stringify(before[key]) === JSON.stringify(next[key])) continue;
    const value = next[key];
    changedSince.add(KEYS[key]);
    persist?.(
      KEYS[key],
      key === "own"
        ? JSON.stringify(value)
        : Array.isArray(value)
          ? value.join(",")
          : (value as string | number | boolean),
    );
  }
}

/** The colours of the pages of a PDF: the theme's, or the document's own. */
export const togglePages = (): void =>
  changeAppearance({ pdfPages: state.pdfPages === "original" ? "theme" : "original" });

/** The server's values arrived: they are the truth, so differences are applied and mirrored and nothing is sent back. */
export function reconcileAppearance(values: Record<string, { value: unknown } | undefined>): void {
  const get = (key: string) => (changedSince.has(key) ? undefined : values[key]?.value);
  const theme = get(KEYS.theme);
  const scale = get(KEYS.scale);
  const letters = get(KEYS.letters);
  const size = get(KEYS.size);
  const scheme = get(KEYS.scheme);
  const installed = get(KEYS.installed);
  const own = get(KEYS.own);
  const language = get(KEYS.language);
  const sideNames = get(KEYS.sideNames);
  const pdfPages = get(KEYS.pdfPages);
  // `?theme=` overrides the stored choice for this load only (theme.ts), so the server's does not replace it. A server
  // that still holds the default (`system`) while this browser holds a choice (made before the setting existed) keeps the
  // choice and learns it.
  const asked = /[?&]theme=(system|light|dark)\b/.test(location.search);
  const keepTheme = asked || (theme === "system" && state.theme !== "system");
  if (theme === "system" && state.theme !== "system" && !asked) persist?.(KEYS.theme, state.theme);
  const next: AppearanceState = {
    theme: keepTheme
      ? state.theme
      : THEME_MODES.includes(theme as ThemeMode)
        ? (theme as ThemeMode)
        : state.theme,
    scale: isScale(scale) ? scale : state.scale,
    letters: isLetters(letters) ? letters : state.letters,
    size: typeof size === "number" ? clampSize(size) : state.size,
    scheme: typeof scheme === "string" ? scheme : state.scheme,
    installed:
      typeof installed === "string" ? installed.split(",").filter(Boolean) : state.installed,
    own: typeof own === "string" ? ownSchemesOf(own) : state.own,
    language: isLanguage(language) ? language : state.language,
    sideNames: typeof sideNames === "boolean" ? sideNames : state.sideNames,
    pdfPages: isPdfPages(pdfPages) ? pdfPages : state.pdfPages,
  };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  mirrorAll(next);
  paint(next);
  emit();
}
