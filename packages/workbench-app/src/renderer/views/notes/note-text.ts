// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { normalForm } from "./note-tags.ts";

/** The front matter a file starts with, and the blank lines after it: the record of the note, which the app keeps and no one writes by hand. */
export const frontOf = (text: string): string =>
  /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n)*/.exec(text)?.[0] ?? "";

/** The note without its front matter: what a person reads and writes. */
export const bodyOf = (text: string): string => text.slice(frontOf(text).length);

/** What Reading draws under the title: the note without its front matter, and without a first heading that only says the title again. */
export function proseOf(text: string, title: string): string {
  const body = bodyOf(text).replace(/^\s+/, "");
  const heading = /^#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/.exec(body);
  return heading?.[1] !== undefined && normalForm(heading[1]) === normalForm(title)
    ? body.slice(heading[0].length).replace(/^\s+/, "")
    : body;
}

/** The first words of a note, for a card of a map: without headings, and without the pictures, which are no words. */
export const wordsOf = (text: string): string =>
  bodyOf(text)
    .replace(/^#{1,6}[ \t].*$/gm, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

/** A map's name: its file, without the folder and the extension. */
export const mapName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.canvas$/i, "");
