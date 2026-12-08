/**
 * The project's notes as a view lists them (ADR-0067 d.4): the Markdown files of the notes folder. The folder is
 * the layout module's; nothing here names it.
 */
import { open, readdir } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { workspacePath } from "@kinquiria/harness";
import { MethodError } from "./errors.js";
import type { Methods } from "./methods.js";

const MAX_NOTE_BYTES = 512 * 1024;

export function createNotesListService(options: { projectDir: string }) {
  return {
    /** A note by the path `list` gave: one Markdown file directly in the notes folder, confined and never a symlink. */
    async read(path: string): Promise<Methods["notes.read"]["result"]> {
      const target = workspacePath(options.projectDir, path);
      const folder = workspacePath(options.projectDir, layoutRelative("notes"));
      if (dirname(target) !== folder || !/\.md$/i.test(basename(target)))
        throw new MethodError("rejected", "not a note");
      let handle: Awaited<ReturnType<typeof open>>;
      try {
        handle = await open(target, "r");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          throw new MethodError("not_found", "not found");
        throw error;
      }
      try {
        if (!(await handle.stat()).isFile()) throw new MethodError("rejected", "not a note");
        const buffer = Buffer.alloc(MAX_NOTE_BYTES);
        const { bytesRead } = await handle.read(buffer, 0, MAX_NOTE_BYTES, 0);
        return { text: buffer.toString("utf8", 0, bytesRead) };
      } finally {
        await handle.close();
      }
    },
    async list(): Promise<Methods["notes.list"]["result"]> {
      let names: string[];
      try {
        const entries = await readdir(layoutPath(options.projectDir, "notes"), {
          withFileTypes: true,
        });
        names = entries
          .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name))
          .map((entry) => entry.name);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return { notes: [] };
        throw error;
      }
      return {
        notes: names
          .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
          .map((name) => ({ path: layoutRelative("notes", name), name })),
      };
    },
  };
}
