// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { normalForm } from "./note-tags.ts";

/** The note without its front matter: what Reading draws (the tags are the server's). */
export const bodyOf = (text: string): string => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");

/** What Reading draws under the title: the note without its front matter, and without a first heading that only says the title again. */
export function proseOf(text: string, title: string): string {
  const body = bodyOf(text).replace(/^\s+/, "");
  const heading = /^#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/.exec(body);
  return heading?.[1] !== undefined && normalForm(heading[1]) === normalForm(title)
    ? body.slice(heading[0].length).replace(/^\s+/, "")
    : body;
}

/** A map's name: its file, without the folder and the extension. */
export const mapName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.canvas$/i, "");
