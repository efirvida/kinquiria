export type Indent = 2 | 4 | "tab";

/** How a text indents, by its first indented lines: a tab, or the narrowest run of spaces; `none` when no line says. */
export function indentOf(text: string, none: Indent = 2): Indent {
  let narrow = 0;
  let seen = 0;
  for (const line of text.slice(0, 200_000).split("\n")) {
    if (line.startsWith("\t")) return "tab";
    const spaces = /^( +)\S/.exec(line)?.[1]?.length;
    if (spaces === undefined || spaces === 1) continue;
    narrow = narrow === 0 ? spaces : Math.min(narrow, spaces);
    if (++seen === 50) break;
  }
  if (narrow === 0) return none;
  return narrow >= 4 ? 4 : 2;
}
