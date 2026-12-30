/**
 * The editor colour schemes of ADR-0065 decision 4, as data: one table, the palettes of the ADR's appendix, and the
 * functions that turn a scheme into a Monaco theme and into the `--syn-*` / `--code-*` custom properties. Nothing here
 * touches the page, so a test can recompute every contrast ratio from this table.
 */
export interface Scheme {
  id: string;
  name: string;
  /** The background it is made for: `dark` uses Monaco's `vs-dark` base, `light` uses `vs`. */
  mode: "light" | "dark";
  /** Meets 7:1 for every colour on its background (the two high-contrast schemes). */
  hc: boolean;
  /** Ships in the app; the others are classics a person installs. */
  builtIn: boolean;
  bg: string;
  text: string;
  comment: string;
  command: string;
  math: string;
  string: string;
  number: string;
  function: string;
  type: string;
  brace: string;
  lineNumber: string;
  /** Monaco's bracket-pair colours, 1 to 6. */
  brackets: string[];
  /** What a high-contrast scheme states; the others derive it (see `resolve`). */
  selection?: string;
  lineNumberActive?: string;
  added?: string;
  modified?: string;
  deleted?: string;
  error?: string;
  warning?: string;
  cursor?: string;
  focus?: string;
  /** Colours of Monaco that this scheme states itself, over the ones `monacoTheme` derives. */
  monaco?: Record<string, string>;
  /** The red and the white of a terminal, for the coloured text of a cell's output, when the scheme states its own. */
  terminal?: { red: string; white: string };
}

/** The token roles of ADR decision 5 that a scheme colours, in the order of the ADR's table 1. */
export const TOKEN_ROLES = [
  "text",
  "comment",
  "command",
  "math",
  "string",
  "number",
  "function",
  "type",
  "brace",
] as const;
export type TokenRole = (typeof TOKEN_ROLES)[number];

type Palette = Omit<Scheme, "id" | "name" | "mode" | "hc" | "builtIn">;
const make = (
  id: string,
  name: string,
  mode: "light" | "dark",
  hc: boolean,
  builtIn: boolean,
  palette: Palette,
): Scheme => ({ id, name, mode, hc, builtIn, ...palette });

export const SCHEMES: readonly Scheme[] = [
  // Today's two schemes: the values of tokens.css (`--surface`, `--ink`, `--supported`, ... and the `--syn-*` mixes).
  make("light", "Light", "light", false, true, {
    bg: "#ffffff",
    text: "#1c2024",
    comment: "#5b626a",
    command: "#613d2c",
    math: "#3b4956",
    string: "#2a7046",
    number: "#875800",
    function: "#0d6e69",
    type: "#613d2c",
    brace: "#5b626a",
    lineNumber: "#6b7178",
    brackets: ["#5b626a"],
    selection: "#e2f0ee",
  }),
  make("dark", "Dark", "dark", false, true, {
    bg: "#1b1f22",
    text: "#e5e7e9",
    comment: "#9aa1a8",
    command: "#deb49f",
    math: "#b4c2ce",
    string: "#5cb980",
    number: "#d9a441",
    function: "#3db5ac",
    type: "#deb49f",
    brace: "#9aa1a8",
    lineNumber: "#9aa1a8",
    brackets: ["#9aa1a8"],
    selection: "#16302e",
  }),
  // The owner's own theme: Dark 2026 of VS Code 1.150 (MIT), and over it the owner's colours: black background, change
  // marks, minimap and scroll bar. Value for value.
  make("black", "Black", "dark", false, true, {
    bg: "#000000",
    text: "#bbbebf",
    comment: "#8b949e",
    command: "#ff7b72",
    math: "#79c0ff",
    string: "#a5d6ff",
    number: "#b5cea8",
    function: "#d2a8ff",
    type: "#4ec9b0",
    brace: "#bbbebf",
    lineNumber: "#858889",
    lineNumberActive: "#bbbebf",
    brackets: ["#ffd700", "#da70d6", "#179fff"],
    // #276782dd over the black background.
    selection: "#225971",
    added: "#ff0088",
    modified: "#0000ff",
    deleted: "#00ff00",
    error: "#ff9a9a",
    cursor: "#bbbebf",
    focus: "#3994bc",
    monaco: {
      "minimap.background": "#252525",
      "minimapGutter.addedBackground": "#00ff7b",
      "minimapGutter.modifiedBackground": "#37ff00",
      "minimapGutter.deletedBackground": "#770909",
      "scrollbarSlider.background": "#c97554",
      "scrollbarSlider.hoverBackground": "#fa2a1b",
      "scrollbarSlider.activeBackground": "#62fa1b",
    },
    terminal: { red: "#ff00ff", white: "#ffffff" },
  }),
  make("hc-dark", "High contrast dark", "dark", true, true, {
    bg: "#000000",
    text: "#ffffff",
    comment: "#b3bcc6",
    command: "#ffa24d",
    math: "#5fe3ff",
    string: "#b6f26b",
    number: "#ffd84a",
    function: "#8fb8ff",
    type: "#f09bff",
    brace: "#d0d7de",
    lineNumber: "#b8b8b8",
    lineNumberActive: "#ffffff",
    brackets: ["#ffd84a", "#f09bff", "#5fe3ff", "#ffa24d", "#b6f26b", "#8fb8ff"],
    selection: "#0a2463",
    added: "#5fe3ff",
    modified: "#ffd84a",
    deleted: "#ff8fd0",
    error: "#ff9a9a",
    warning: "#ffd84a",
    cursor: "#ffffff",
    focus: "#ffffff",
  }),
  make("hc-light", "High contrast light", "light", true, true, {
    bg: "#ffffff",
    text: "#000000",
    comment: "#3f4a55",
    command: "#7a3300",
    math: "#00457a",
    string: "#0b5428",
    number: "#5c4200",
    function: "#1633a0",
    type: "#6b1a7d",
    brace: "#2b323a",
    lineNumber: "#4a4a4a",
    lineNumberActive: "#000000",
    brackets: ["#5c4200", "#6b1a7d", "#00457a", "#7a3300", "#0b5428", "#1633a0"],
    selection: "#e3eeff",
    added: "#00457a",
    modified: "#5c4200",
    deleted: "#8f1a66",
    error: "#a40000",
    warning: "#5c4200",
    cursor: "#000000",
    focus: "#000000",
  }),
  make("dark-plus", "Dark+", "dark", false, false, {
    bg: "#1e1e1e",
    text: "#d4d4d4",
    comment: "#6a9955",
    command: "#569cd6",
    math: "#b5cea8",
    string: "#ce9178",
    number: "#b5cea8",
    function: "#dcdcaa",
    type: "#4ec9b0",
    brace: "#ffd700",
    lineNumber: "#858585",
    brackets: ["#ffd700", "#da70d6", "#179fff"],
  }),
  make("monokai", "Monokai", "dark", false, false, {
    bg: "#272822",
    text: "#f8f8f2",
    comment: "#75715e",
    command: "#f92672",
    math: "#ae81ff",
    string: "#e6db74",
    number: "#ae81ff",
    function: "#a6e22e",
    type: "#66d9ef",
    brace: "#f8f8f2",
    lineNumber: "#90908a",
    brackets: ["#f8f8f2"],
  }),
  make("solarized-dark", "Solarized Dark", "dark", false, false, {
    bg: "#002b36",
    text: "#839496",
    comment: "#586e75",
    command: "#859900",
    math: "#d33682",
    string: "#2aa198",
    number: "#d33682",
    function: "#268bd2",
    type: "#b58900",
    brace: "#839496",
    lineNumber: "#586e75",
    brackets: ["#839496"],
  }),
  make("solarized-light", "Solarized Light", "light", false, false, {
    bg: "#fdf6e3",
    text: "#657b83",
    comment: "#93a1a1",
    command: "#859900",
    math: "#d33682",
    string: "#2aa198",
    number: "#d33682",
    function: "#268bd2",
    type: "#b58900",
    brace: "#657b83",
    lineNumber: "#93a1a1",
    brackets: ["#657b83"],
  }),
  make("dracula", "Dracula", "dark", false, false, {
    bg: "#282a36",
    text: "#f8f8f2",
    comment: "#6272a4",
    command: "#ff79c6",
    math: "#bd93f9",
    string: "#f1fa8c",
    number: "#bd93f9",
    function: "#50fa7b",
    type: "#8be9fd",
    brace: "#f8f8f2",
    lineNumber: "#6272a4",
    brackets: ["#f8f8f2"],
  }),
  make("github-dark", "GitHub Dark", "dark", false, false, {
    bg: "#0d1117",
    text: "#c9d1d9",
    comment: "#8b949e",
    command: "#ff7b72",
    math: "#79c0ff",
    string: "#a5d6ff",
    number: "#79c0ff",
    function: "#d2a8ff",
    type: "#ffa657",
    brace: "#c9d1d9",
    lineNumber: "#6e7681",
    brackets: ["#c9d1d9"],
  }),
  make("github-light", "GitHub Light", "light", false, false, {
    bg: "#ffffff",
    text: "#24292f",
    comment: "#6e7781",
    command: "#cf222e",
    math: "#0550ae",
    string: "#0a3069",
    number: "#0550ae",
    function: "#8250df",
    type: "#953800",
    brace: "#24292f",
    lineNumber: "#8c959f",
    brackets: ["#24292f"],
  }),
];

export const BUILT_IN = SCHEMES.filter((scheme) => scheme.builtIn);
export const CLASSICS = SCHEMES.filter((scheme) => !scheme.builtIn);
/** `own`: those the person brought from a file. */
export const schemeOf = (id: string, own: readonly Scheme[] = []): Scheme | undefined =>
  [...SCHEMES, ...own].find((scheme) => scheme.id === id);

/** The most a person can bring: they are kept with the settings. */
export const OWN_LIMIT = 8;
/** The person's own schemes as the settings keep them; what is not one is left out. */
export function ownSchemesOf(stored: unknown): Scheme[] {
  try {
    const all: unknown = JSON.parse(typeof stored === "string" && stored !== "" ? stored : "[]");
    return Array.isArray(all) ? all.filter(isScheme) : [];
  } catch {
    return [];
  }
}
const isColour = (value: unknown): boolean =>
  typeof value === "string" && /^#[\da-f]{6}$/.test(value);
const isScheme = (value: unknown): value is Scheme => {
  const one = (value ?? {}) as Partial<Scheme>;
  return (
    typeof one.id === "string" &&
    typeof one.name === "string" &&
    (one.mode === "light" || one.mode === "dark") &&
    [one.bg, one.lineNumber, ...TOKEN_ROLES.map((role) => one[role])].every(isColour) &&
    Array.isArray(one.brackets) &&
    one.brackets.length > 0 &&
    one.brackets.every(isColour)
  );
};

// ---- Contrast (WCAG 2.x relative luminance; the script of the ADR's appendix) ----

const channels = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];
const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export function contrast(a: string, b: string): number {
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
/** `a` over `b`, `percent` of `a`: the ADR script's `mix`, and CSS `color-mix(in srgb, …)`. */
export function mix(a: string, b: string, percent: number): string {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  const part = (x: number, y: number) =>
    Math.round((x * percent) / 100 + (y * (100 - percent)) / 100)
      .toString(16)
      .padStart(2, "0");
  return `#${part(ar, br)}${part(ag, bg)}${part(ab, bb)}`;
}

/** The lowest contrast of a token foreground on the editor background (the "Lowest" column of ADR table 1). */
export function lowestToken(scheme: Scheme): number {
  return Math.min(...TOKEN_ROLES.map((role) => contrast(scheme[role], scheme.bg)));
}

export type Resolved = Required<Omit<Scheme, "monaco" | "terminal">> &
  Pick<Scheme, "monaco" | "terminal">;

/** A scheme with every colour of decision 5 filled: what a classic does not state follows from its own tokens. */
export function resolve(scheme: Scheme): Resolved {
  const dark = scheme.mode === "dark";
  const accent = scheme.id === "light" ? "#0d6e69" : scheme.id === "dark" ? "#3db5ac" : scheme.text;
  return {
    ...scheme,
    selection: scheme.selection ?? mix(scheme.text, scheme.bg, 22),
    lineNumberActive: scheme.lineNumberActive ?? scheme.text,
    added: scheme.added ?? scheme.string,
    modified: scheme.modified ?? scheme.number,
    deleted: scheme.deleted ?? scheme.command,
    error: scheme.error ?? (dark ? "#f2776c" : "#b3261e"),
    warning: scheme.warning ?? scheme.number,
    cursor: scheme.cursor ?? accent,
    focus: scheme.focus ?? accent,
  };
}

/** The default of a mode (ADR decision 4): `black` in dark, `light` in light. */
export const defaultSchemeId = (mode: "light" | "dark"): string =>
  mode === "dark" ? "black" : "light";

/** The scheme a stored id means in this mode: `default` (or an id that is gone) is the mode's default. */
export function chosenScheme(
  stored: string,
  mode: "light" | "dark",
  own: readonly Scheme[] = [],
): Scheme {
  const id = stored === "default" ? defaultSchemeId(mode) : stored;
  return schemeOf(id, own) ?? (schemeOf(defaultSchemeId(mode)) as Scheme);
}

// ---- Monaco (ADR decision 5) ----

const bare = (hex: string): string => hex.replace("#", "");

export interface MonacoThemeData {
  base: "vs" | "vs-dark";
  inherit: true;
  rules: { token: string; foreground?: string; fontStyle?: string }[];
  colors: Record<string, string>;
}

export function monacoTheme(scheme: Scheme): MonacoThemeData {
  const s = resolve(scheme);
  const brackets = Array.from(
    { length: 6 },
    (_, at) => s.brackets[at % s.brackets.length] as string,
  );
  const rule = (token: string, foreground: string, fontStyle?: string) => ({
    token,
    foreground: bare(foreground),
    ...(fontStyle ? { fontStyle } : {}),
  });
  const weight = s.hc ? "bold" : undefined;
  return {
    base: s.mode === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      rule("", s.text),
      rule("comment", s.comment, "italic"),
      rule("keyword", s.command, weight),
      rule("keyword.control", s.command, weight),
      rule("keyword.math", s.math),
      rule("type.identifier", s.type),
      rule("type.env", s.text, "bold"),
      rule("type.property", s.function),
      rule("string", s.string),
      rule("string.math", s.math),
      rule("number", s.number),
      rule("delimiter", s.brace),
      rule("delimiter.bracket", s.brace),
    ],
    colors: {
      "editor.background": s.bg,
      "editor.foreground": s.text,
      "editorLineNumber.foreground": s.lineNumber,
      "editorLineNumber.activeForeground": s.lineNumberActive,
      "editor.lineHighlightBackground": `${s.text}0a`,
      "editor.lineHighlightBorder": mix(s.text, s.bg, s.hc ? 25 : 12),
      "editorCursor.foreground": s.cursor,
      "editor.selectionBackground": s.selection,
      "editor.inactiveSelectionBackground": s.selection,
      "editorWidget.background": s.bg,
      "editorWidget.border": mix(s.text, s.bg, 35),
      "editorSuggestWidget.background": s.bg,
      "editorSuggestWidget.foreground": s.text,
      "editorSuggestWidget.border": mix(s.text, s.bg, 35),
      "editorSuggestWidget.selectedForeground": s.text,
      "editorSuggestWidget.selectedBackground": mix(s.text, s.bg, 16),
      "editorSuggestWidget.highlightForeground": s.focus,
      "editorSuggestWidget.focusHighlightForeground": s.focus,
      "editorHoverWidget.background": s.bg,
      "input.background": s.bg,
      "input.foreground": s.text,
      "input.border": mix(s.text, s.bg, 35),
      focusBorder: s.focus,
      "scrollbarSlider.background": `${mix(s.text, s.bg, 30)}99`,
      "scrollbarSlider.hoverBackground": `${mix(s.text, s.bg, 45)}bb`,
      "editorIndentGuide.background1": mix(s.text, s.bg, 18),
      "editorBracketHighlight.foreground1": brackets[0] as string,
      "editorBracketHighlight.foreground2": brackets[1] as string,
      "editorBracketHighlight.foreground3": brackets[2] as string,
      "editorBracketHighlight.foreground4": brackets[3] as string,
      "editorBracketHighlight.foreground5": brackets[4] as string,
      "editorBracketHighlight.foreground6": brackets[5] as string,
      "editorBracketHighlight.unexpectedBracket.foreground": s.error,
      "editorBracketMatch.border": s.hc ? s.text : s.cursor,
      "editorBracketMatch.background": s.selection,
      "editorGutter.addedBackground": s.added,
      "editorGutter.modifiedBackground": s.modified,
      "editorGutter.deletedBackground": s.deleted,
      "minimapGutter.addedBackground": s.added,
      "minimapGutter.modifiedBackground": s.modified,
      "minimapGutter.deletedBackground": s.deleted,
      "editorError.foreground": s.error,
      "editorWarning.foreground": s.warning,
      ...s.monaco,
    },
  };
}

/** The six colours that programs print with: where each is in the circle, and what it is when a scheme has none near. */
const PRINTED = {
  red: { hue: 0, light: "#b3261e", dark: "#f2776c" },
  green: { hue: 130, light: "#1f7a3d", dark: "#5fb878" },
  yellow: { hue: 45, light: "#8a5a00", dark: "#d9a441" },
  blue: { hue: 215, light: "#1f5fbf", dark: "#6ea8fe" },
  magenta: { hue: 295, light: "#8a3ea8", dark: "#c792ea" },
  cyan: { hue: 178, light: "#0d6e69", dark: "#3db5ac" },
} as const;

/** The place of a colour in the circle, 0 to 360, and nothing for a grey. */
function hueOf(hex: string): number | undefined {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [
    number,
    number,
    number,
  ];
  const most = Math.max(r, g, b);
  const range = most - Math.min(r, g, b);
  if (range < 40) return undefined;
  const sixth =
    most === r ? (g - b) / range : most === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return (sixth * 60 + 360) % 360;
}

/** A terminal in the colours of the editor beside it: a program that prints in green finds a green of the scheme. */
export function terminalTheme(scheme: Scheme) {
  const s = resolve(scheme);
  const own = [s.command, s.math, s.string, s.number, s.function, s.type, s.error, s.warning];
  const named = Object.fromEntries(
    Object.entries(PRINTED).map(([name, { hue, ...usual }]) => {
      const near = own
        .map((colour) => {
          const its = hueOf(colour);
          const apart = its === undefined ? 180 : Math.abs(its - hue);
          return { colour, apart: Math.min(apart, Math.abs(360 - apart)) };
        })
        .sort((a, b) => a.apart - b.apart)[0];
      return [name, near !== undefined && near.apart <= 22 ? near.colour : usual[s.mode]];
    }),
  );
  if (scheme.terminal !== undefined) named.red = scheme.terminal.red;
  const dark = s.mode === "dark";
  const bright = Object.fromEntries(
    Object.entries(named).map(([name, colour]) => [
      `bright${name[0]?.toUpperCase()}${name.slice(1)}`,
      mix(colour, s.text, 80),
    ]),
  );
  return {
    background: s.bg,
    foreground: s.text,
    cursor: s.cursor,
    cursorAccent: s.bg,
    selectionBackground: s.selection,
    black: dark ? s.bg : s.text,
    white: scheme.terminal?.white ?? (dark ? s.text : s.bg),
    brightBlack: s.comment,
    brightWhite: dark ? s.text : s.bg,
    ...named,
    ...bright,
  };
}

/** The custom properties a scheme sets for code drawn outside Monaco (`.tk-*`, the notebook's `--syn-*`). */
export function schemeProperties(scheme: Scheme): Record<string, string> {
  return {
    "--syn-cmd": scheme.command,
    "--syn-math": scheme.math,
    "--syn-brace": scheme.brace,
    "--syn-comment": scheme.comment,
    "--code-bg": scheme.bg,
    "--code-fg": scheme.text,
    ...(scheme.terminal === undefined
      ? {}
      : { "--ansi-red": scheme.terminal.red, "--ansi-white": scheme.terminal.white }),
  };
}
