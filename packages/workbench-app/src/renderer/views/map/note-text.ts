/** What the Maps and notes view says about the text of a note and the names it is made with. Pure: no React, no bridge. */

/** A note's file name without its folder and extension: what the Notes tree and the tab call it. */
export const noteName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/** The note without its front matter: what Reading draws (the tags are the server's). */
export const bodyOf = (text: string): string => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");

export type Making = "map" | "note";

/** The most a note's title is: the server's rule, so a person is told before the request. */
export const MAX_TITLE = 120;

/** What the person typed, as the thing to make, or the reason it cannot be: `<name>.canvas` for a map, the title for a note. */
export function nameFor(
  kind: Making,
  typed: string,
): { name: string; file?: string } | { problem: string } {
  if (kind === "note") {
    const title = typed.trim();
    if (title === "") return { problem: "Give the note a title." };
    if (title.length > MAX_TITLE)
      return { problem: `A title has at most ${MAX_TITLE} characters.` };
    // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what is being refused
    if (/[\u0000-\u001f\u007f]/.test(title)) return { problem: "A title is one line." };
    return { name: title };
  }
  const name = typed.trim().replace(/\.canvas$/i, "");
  if (name === "") return { problem: "Give the map a name." };
  if (/[\\/]/.test(name)) return { problem: "A name cannot contain a slash." };
  if (name.startsWith(".")) return { problem: "A name cannot start with a dot." };
  return { name, file: `${name}.canvas` };
}
