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
/** The family of letters of the interface: one of the two that come with the application, or the computer's own. */
export const LETTERS = ["sans", "serif", "system"] as const;
export type Letters = (typeof LETTERS)[number];
/** The contrast of the interface: what the computer asks for, until the person chooses. */
export const CONTRASTS = ["system", "high", "normal"] as const;
export type Contrast = (typeof CONTRASTS)[number];
const MORE_CONTRAST = "(prefers-contrast: more)";

/** The letters of the editor: those that come with the application, or the computer's own of one width. */
export const CODE_FONTS = ["plex", "jetbrains", "fira", "system"] as const;
/** How high a line is, for the size of its letters. */
export const LINE_HEIGHTS = { compact: 1.3, normal: 1.5, wide: 1.8 } as const;
export const CARETS = ["line", "block", "underline"] as const;
export const TAB_MAX = 8;
export const KEY_STYLES = ["vscode", "vim", "emacs"] as const;

export interface AppearanceState {
  theme: ThemeMode;
  contrast: Contrast;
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
  /** The editor of every text (Settings › Manuscript and LaTeX › Editor). */
  codeFont: (typeof CODE_FONTS)[number];
  /** Signs such as != drawn as one, where the letters have it. */
  ligatures: boolean;
  lineHeight: keyof typeof LINE_HEIGHTS;
  /** Spaces of a tab in a file that has no indentation yet. */
  tabSize: number;
  /** Prose starts wrapped. */
  wrap: boolean;
  /** The small picture of the whole text at the right. */
  minimap: boolean;
  /** Dots and arrows for spaces and tabs. */
  blanks: boolean;
  caret: (typeof CARETS)[number];
  blinking: boolean;
  /** The last line can be at the top. */
  pastEnd: boolean;
  /** The program whose keys an editor has. */
  keyStyle: (typeof KEY_STYLES)[number];
  /** The keys the person gave to a command, by those it was made with (`ui/own-keys.ts`). */
  keys: Readonly<Record<string, string>>;
}

interface Field<Value> {
  /** Its setting on the server (`settings.set`, user scope). */
  readonly key: string;
  /** Where this browser keeps it for the first paint. */
  readonly mirror: string;
  readonly start: Value;
  /** The value that the server or this browser kept, which are not always of the same type; nothing when it is not one. */
  read(kept: unknown): Value | undefined;
  /** As the server keeps it; without it, as it is. */
  write?(value: Value): string;
}
const field = <Value>(
  key: string,
  mirror: string,
  start: Value,
  read: Field<Value>["read"],
  write?: Field<Value>["write"],
): Field<Value> => ({
  key: `appearance.${key}`,
  mirror: `gs-${mirror}`,
  start,
  read,
  ...(write === undefined ? {} : { write }),
});
const among =
  <Value extends string>(values: readonly Value[]) =>
  (kept: unknown): Value | undefined =>
    values.includes(kept as Value) ? (kept as Value) : undefined;
const yes = (kept: unknown): boolean | undefined =>
  kept === true || kept === "true" || kept === "on"
    ? true
    : kept === false || kept === "false" || kept === "off"
      ? false
      : undefined;
const whole = (least: number, most: number) => (kept: unknown) => {
  const value = typeof kept === "string" && kept !== "" ? Number(kept) : kept;
  return Number.isInteger(value) && (value as number) >= least && (value as number) <= most
    ? (value as number)
    : undefined;
};
const words = (kept: unknown): string | undefined =>
  typeof kept === "string" && kept !== "" ? kept : undefined;

const FIELDS: { readonly [K in keyof AppearanceState]: Field<AppearanceState[K]> } = {
  theme: field("theme", "theme", "system", among(THEME_MODES)),
  contrast: field("contrast", "contrast", "system", among(CONTRASTS)),
  scale: field("interfaceScale", "interface-scale", 100, (kept) => {
    const value = Number(kept);
    return isScale(value) ? value : undefined;
  }),
  letters: field("interfaceLetters", "interface-letters", "sans", among(LETTERS)),
  size: field("editorFontSize", "editor-font-size", 14, whole(FONT_MIN, FONT_MAX)),
  scheme: field("editorScheme", "editor-scheme", "default", words),
  installed: field<string[]>(
    "installedSchemes",
    "installed-schemes",
    [],
    (kept) => (typeof kept === "string" ? kept.split(",").filter(Boolean) : undefined),
    (value) => value.join(","),
  ),
  own: field<Scheme[]>(
    "ownSchemes",
    "own-schemes",
    [],
    (kept) => (typeof kept === "string" ? ownSchemesOf(kept) : undefined),
    (value) => JSON.stringify(value),
  ),
  language: field<Language>("language", "language", "system", (kept) =>
    isLanguage(kept) ? kept : undefined,
  ),
  sideNames: field("sideNames", "rail-names", false, yes),
  pdfPages: field<PdfPages>("pdfPages", "pdf-pages", "theme", among(["theme", "original"])),
  codeFont: field("editorFont", "editor-font", "plex", among(CODE_FONTS)),
  ligatures: field("editorLigatures", "editor-ligatures", false, yes),
  lineHeight: field<keyof typeof LINE_HEIGHTS>(
    "editorLineHeight",
    "editor-line-height",
    "normal",
    among(["compact", "normal", "wide"]),
  ),
  tabSize: field("editorTabSize", "editor-tab-size", 2, whole(1, TAB_MAX)),
  wrap: field("editorWrap", "editor-wrap", true, yes),
  minimap: field("editorMinimap", "editor-minimap", false, yes),
  blanks: field("editorBlanks", "editor-blanks", false, yes),
  caret: field("editorCaret", "editor-caret", "line", among(CARETS)),
  blinking: field("editorBlinking", "editor-blinking", true, yes),
  pastEnd: field("editorPastEnd", "editor-past-end", true, yes),
  keyStyle: field("editorKeys", "editor-keys", "vscode", among(KEY_STYLES)),
  keys: field<Readonly<Record<string, string>>>(
    "keys",
    "keys",
    {},
    (kept) => {
      if (typeof kept !== "string" || kept === "") return undefined;
      try {
        const read: unknown = JSON.parse(kept);
        return typeof read === "object" && read !== null && !Array.isArray(read)
          ? (read as Record<string, string>)
          : undefined;
      } catch {
        return undefined;
      }
    },
    (value) => JSON.stringify(value),
  ),
};
const NAMES = Object.keys(FIELDS) as (keyof AppearanceState)[];
/** A state with each of its values asked for; what gives nothing takes the value of `otherwise`. */
const stateOf = (
  ask: <K extends keyof AppearanceState>(name: K) => AppearanceState[K] | undefined,
  otherwise: Readonly<AppearanceState>,
): AppearanceState =>
  Object.fromEntries(
    NAMES.map((name) => [name, ask(name) ?? otherwise[name]]),
  ) as unknown as AppearanceState;
const wireOf = <K extends keyof AppearanceState>(name: K, value: AppearanceState[K]) =>
  FIELDS[name].write?.(value) ?? (value as string | number | boolean);

export const DEFAULTS: Readonly<AppearanceState> = Object.fromEntries(
  NAMES.map((name) => [name, FIELDS[name].start]),
) as unknown as AppearanceState;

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
function mirrorAll(value: AppearanceState): void {
  try {
    for (const name of NAMES)
      localStorage.setItem(FIELDS[name].mirror, String(wireOf(name, value[name])));
  } catch {
    // Ignored: the settings then last for this load, and the server still holds them.
  }
}

export function readMirror(): AppearanceState {
  return {
    ...stateOf((name) => FIELDS[name].read(mirrored(FIELDS[name].mirror)), DEFAULTS),
    theme: storedTheme(),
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

/** Whether the interface is drawn with high contrast. */
export const highContrast = (contrast: Contrast = state.contrast): boolean =>
  contrast === "high" ||
  (contrast === "system" && typeof matchMedia === "function" && matchMedia(MORE_CONTRAST).matches);

/** What `:root[data-contrast="high"]` of tokens.css reads. */
function applyContrast(contrast: Contrast): void {
  const root = document.documentElement;
  if (highContrast(contrast)) root.setAttribute("data-contrast", "high");
  else root.removeAttribute("data-contrast");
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

const CODE_FAMILY: Record<AppearanceState["codeFont"], string> = {
  plex: "",
  jetbrains: '"JetBrains Mono", "IBM Plex Mono", monospace',
  fira: '"Fira Code", "IBM Plex Mono", monospace',
  system: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};
/** The height of a line of the editor, in pixels (decision 3). */
export const codeLine = ({ size, lineHeight }: AppearanceState = state): number =>
  Math.round(size * LINE_HEIGHTS[lineHeight]);
/** What `--code-size`, `--code-font` and the editors read. */
function applyCode(current: AppearanceState): void {
  const root = document.documentElement.style;
  root.setProperty("--code-size", `${current.size}px`);
  root.setProperty("--code-line", `${codeLine(current)}px`);
  const family = CODE_FAMILY[current.codeFont];
  if (family === "") root.removeProperty("--code-font");
  else root.setProperty("--code-font", family);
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
  theme.observe(document.documentElement, {
    attributeFilter: ["data-theme", "data-contrast", "class"],
  });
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
  applyContrast(current.contrast);
  applyScale(current.scale);
  applyLetters(current.letters);
  applyCode(current);
  document.documentElement.dataset.pages = current.pdfPages;
  applySchemeProperties(current);
}

/** First paint: the mirror, no server call (decision 1). */
export function applyStoredAppearance(): void {
  state = readMirror();
  paint(state);
  // `system` follows the operating system: the default scheme and the editor follow it too.
  if (typeof matchMedia !== "function") return;
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (state.theme === "system") applySchemeProperties(state);
  });
  matchMedia(MORE_CONTRAST).addEventListener("change", () => {
    applyContrast(state.contrast);
    // What reads the state sees that it is drawn in another way.
    state = { ...state };
    emit();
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
  for (const name of Object.keys(patch) as (keyof AppearanceState)[]) {
    if (JSON.stringify(before[name]) === JSON.stringify(next[name])) continue;
    changedSince.add(FIELDS[name].key);
    persist?.(FIELDS[name].key, wireOf(name, next[name]));
  }
}

/** The colours of the pages of a PDF: the theme's, or the document's own. */
export const togglePages = (): void =>
  changeAppearance({ pdfPages: state.pdfPages === "original" ? "theme" : "original" });

/** The server's values arrived: they are the truth, so differences are applied and mirrored and nothing is sent back. */
export function reconcileAppearance(values: Record<string, { value: unknown } | undefined>): void {
  const told = stateOf(
    (name) =>
      changedSince.has(FIELDS[name].key)
        ? undefined
        : FIELDS[name].read(values[FIELDS[name].key]?.value),
    state,
  );
  const theme = changedSince.has(FIELDS.theme.key) ? undefined : values[FIELDS.theme.key]?.value;
  // `?theme=` overrides the stored choice for this load only (theme.ts), so the server's does not replace it. A server
  // that still holds the default (`system`) while this browser holds a choice (made before the setting existed) keeps the
  // choice and learns it.
  const asked = /[?&]theme=(system|light|dark)\b/.test(location.search);
  const keepTheme = asked || (theme === "system" && state.theme !== "system");
  if (theme === "system" && state.theme !== "system" && !asked)
    persist?.(FIELDS.theme.key, state.theme);
  const next: AppearanceState = { ...told, theme: keepTheme ? state.theme : told.theme };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  mirrorAll(next);
  paint(next);
  emit();
}
