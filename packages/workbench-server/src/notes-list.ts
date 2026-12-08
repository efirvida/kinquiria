/**
 * The project's notes as a view lists them (ADR-0067 d.4): the Markdown files of the notes folder. The folder is
 * the layout module's; nothing here names it.
 */
import { readdir } from "node:fs/promises";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import type { Methods } from "./methods.js";

export function createNotesListService(options: { projectDir: string }) {
  return {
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
