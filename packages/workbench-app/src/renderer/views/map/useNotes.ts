import { useEffect, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";

export interface NoteFile {
  path: string;
  name: string;
}

/** A note's file name without its folder and extension: what the Notes tree and the tab call it. */
export const noteName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/** The front matter of a note and its body: only `tags` is read, in either of YAML's two list forms. */
export function splitNote(text: string): { tags: string[]; body: string } {
  const found = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!found) return { tags: [], body: text };
  const block = found[1] ?? "";
  const inline = /^tags:\s*\[(.*)\]\s*$/m.exec(block)?.[1];
  const listed = /^tags:\s*\r?\n((?:\s+-\s.*\r?\n?)+)/m.exec(block)?.[1];
  const raw =
    inline !== undefined
      ? inline.split(",")
      : listed !== undefined
        ? listed.split(/\r?\n/).map((line) => line.replace(/^\s*-\s*/, ""))
        : [];
  const tags = raw.map((tag) => tag.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  return { tags, body: text.slice(found[0].length) };
}

/**
 * The project's notes (the Markdown files under `notes/`) and the one open in the reading pane.
 * Reading only: there is no method that writes a note.
 */
export function useNotes() {
  const tree = useRequest("files.tree", { dir: "notes" });
  const [path, setPath] = useState<string>();
  const content = useRequest("files.read", path === undefined ? null : { path });
  const { reload } = tree;
  useEvent("files.changed", reload);
  const notes: NoteFile[] = (tree.data?.entries ?? [])
    .filter((entry) => entry.kind === "file" && /\.md$/i.test(entry.name))
    .map((entry) => ({ path: entry.path, name: noteName(entry.path) }));
  // A note that is deleted from outside closes.
  useEffect(() => {
    if (path !== undefined && tree.data !== undefined && !notes.some((note) => note.path === path))
      setPath(undefined);
  });
  return {
    notes,
    loading: tree.loading,
    path,
    open: setPath,
    close: () => setPath(undefined),
    text: content.data?.kind === "text" ? content.data.text : undefined,
    failure: content.error,
  };
}
