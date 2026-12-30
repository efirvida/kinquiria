import { mix, type Scheme } from "./schemes.ts";

/**
 * A colour theme of VS Code read as a scheme of the editor: the colours of the editor, and for each role of a text the colour
 * its theme gives to the scopes that role has in VS Code. The file has comments and commas at the end of its lists, as VS Code
 * writes it with "Developer: Generate Color Theme From Current Settings".
 */
type ThemeProblem = "unreadable" | "no-colours";
export type ReadTheme = { readonly scheme: Scheme } | { readonly problem: ThemeProblem };

/** The scopes of each role, the first that the theme colours. */
const SCOPES = {
  comment: ["comment"],
  command: ["keyword.control", "keyword", "storage.type", "storage"],
  math: ["constant.language", "constant.other", "constant.numeric", "constant"],
  string: ["string.quoted", "string"],
  number: ["constant.numeric", "constant"],
  function: ["entity.name.function", "support.function"],
  type: ["entity.name.type", "support.type", "support.class", "storage.type"],
} as const;

/** What VS Code itself has when a theme says nothing. */
const USUAL = {
  dark: { bg: "#1e1e1e", text: "#d4d4d4", brackets: ["#ffd700", "#da70d6", "#179fff"] },
  light: { bg: "#ffffff", text: "#333333", brackets: ["#0431fa", "#319331", "#7b3814"] },
} as const;

/** JSON with comments and trailing commas; what is inside a text stays as it is. */
export const plainJson = (text: string): string =>
  text
    .replace(/^\uFEFF/, "")
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, kept?: string) => kept ?? "")
    .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/g, (_, kept?: string) => kept ?? "");

/** A colour of the file as six digits, over the background when it lets it be seen. */
function solid(value: unknown, bg: string): string | undefined {
  if (typeof value !== "string" || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value))
    return undefined;
  const digits = value.slice(1).toLowerCase();
  const long = digits.length < 6 ? [...digits].map((digit) => digit + digit).join("") : digits;
  const colour = `#${long.slice(0, 6)}`;
  if (long.length === 6) return colour;
  return mix(colour, bg, (100 * Number.parseInt(long.slice(6), 16)) / 255);
}

interface Rule {
  readonly scope?: unknown;
  readonly settings?: { readonly foreground?: unknown };
}
const scopesOf = ({ scope }: Rule): string[] =>
  (Array.isArray(scope) ? scope : typeof scope === "string" ? scope.split(",") : [])
    .filter((one) => typeof one === "string")
    .map((one) => one.trim());

/** The rule that says most about a scope wins, and of two that say the same, the last. */
function colourOf(rules: readonly Rule[], scope: string, bg: string): string | undefined {
  let best: { colour: string; says: number } | undefined;
  for (const rule of rules) {
    const colour = solid(rule.settings?.foreground, bg);
    if (colour === undefined) continue;
    for (const one of scopesOf(rule))
      if ((scope === one || scope.startsWith(`${one}.`)) && one.length >= (best?.says ?? 0))
        best = { colour, says: one.length };
  }
  return best?.colour;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `file`: its name, for a theme that does not say its own. */
export function readTheme(text: string, file: string): ReadTheme {
  let theme: unknown;
  try {
    theme = JSON.parse(plainJson(text));
  } catch {
    return { problem: "unreadable" };
  }
  if (!isRecord(theme)) return { problem: "unreadable" };
  const colors = isRecord(theme.colors) ? theme.colors : {};
  const rules = (Array.isArray(theme.tokenColors) ? theme.tokenColors : []).filter(isRecord);
  // One that only names another file, or that colours the window and not the text.
  if (rules.length === 0) return { problem: "no-colours" };
  const said = typeof theme.type === "string" ? theme.type : undefined;
  const ground = solid(colors["editor.background"], "#000000");
  const mode =
    said === undefined
      ? ground !== undefined && Number.parseInt(ground.slice(3, 5), 16) > 127
        ? "light"
        : "dark"
      : /light/i.test(said)
        ? "light"
        : "dark";
  const usual = USUAL[mode];
  const bg = ground ?? usual.bg;
  const at = (key: string) => solid(colors[key], bg);
  const all = rules.find((rule) => (rule as Rule).scope === undefined) as Rule | undefined;
  const ink = at("editor.foreground") ?? solid(all?.settings?.foreground, bg) ?? usual.text;
  const role = (name: keyof typeof SCOPES): string => {
    for (const scope of SCOPES[name]) {
      const colour = colourOf(rules, scope, bg);
      if (colour !== undefined) return colour;
    }
    return ink;
  };
  const brackets = [1, 2, 3, 4, 5, 6]
    .map((level) => at(`editorBracketHighlight.foreground${level}`))
    .filter((colour) => colour !== undefined);
  const pairs = brackets.length === 0 ? [...usual.brackets] : brackets;
  const name = (
    typeof theme.name === "string" && theme.name.trim() !== ""
      ? theme.name
      : file.replace(/(?:[-.]color-theme)?\.jsonc?$/i, "")
  )
    .trim()
    .slice(0, 60);
  const own: Partial<Scheme> = Object.fromEntries(
    Object.entries({
      selection: at("editor.selectionBackground"),
      lineNumberActive: at("editorLineNumber.activeForeground"),
      cursor: at("editorCursor.foreground"),
    }).filter(([, colour]) => colour !== undefined),
  );
  return {
    scheme: {
      id: `own-${
        name
          .toLowerCase()
          .replace(/[^a-z\d]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 40) || "scheme"
      }`,
      name,
      mode,
      hc: false,
      builtIn: false,
      bg,
      text: ink,
      comment: role("comment"),
      command: role("command"),
      math: role("math"),
      string: role("string"),
      number: role("number"),
      function: role("function"),
      type: role("type"),
      brace: pairs[0] ?? ink,
      lineNumber: at("editorLineNumber.foreground") ?? mix(ink, bg, 55),
      brackets: pairs,
      ...own,
    },
  };
}
