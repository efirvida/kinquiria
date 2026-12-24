/**
 * Tag suggestions for notes (ADR-0030 decisions 2 and 5): the free tags the project already uses, the
 * vocabulary the project selected, and every theme of the project's libraries. Files only; nothing leaves the machine.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { workspacePath } from "@kinquiria/harness";
import { readTagsField, tagKey } from "@kinquiria/library";
import { domainAsync } from "./errors.js";
import type { Methods } from "./methods.js";

const CAP = 200;
const MAX_NOTE_BYTES = 512 * 1024;
const MAX_FILES = 5000;
const MAX_DEPTH = 4;

type Selection = Methods["keywords.selection.list"]["result"];
type Result = Methods["notes.tagSuggestions"]["result"];

export function createNoteTagsService(options: {
  projectDir: string;
  /** The project's selection, as the Keywords view lists it. */
  selection: () => Selection;
  /** The current themes of every library in the project's path, as the Taxonomy view lists them, with the words of what each includes. */
  themes: () => readonly { id: string; label: string; includes: readonly string[] }[];
}) {
  /** Every tag of every note file, one list per note. */
  async function tagsOfNotes(): Promise<string[][]> {
    const found: string[][] = [];
    let seen = 0;
    const walk = async (dir: string, depth: number): Promise<void> => {
      let entries: import("node:fs").Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith(".")) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth < MAX_DEPTH) await walk(full, depth + 1);
        } else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
          if (++seen > MAX_FILES) return;
          if ((await stat(full)).size > MAX_NOTE_BYTES) continue;
          const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(await readFile(full, "utf8"));
          const tags = head === null ? [] : readTagsField(head[1] ?? "");
          if (tags.length > 0) found.push(tags);
        }
      }
    };
    await walk(workspacePath(options.projectDir, layoutRelative("notes")), 0);
    return found;
  }

  const byCountThenLabel = (
    a: { label: string; count: number },
    b: { label: string; count: number },
  ) => b.count - a.count || a.label.localeCompare(b.label);

  async function suggestions(): Promise<Result> {
    const counts = new Map<string, { label: string; count: number }>();
    for (const tags of await tagsOfNotes()) {
      for (const tag of tags) {
        const key = tagKey(tag);
        const entry = counts.get(key);
        if (entry === undefined) counts.set(key, { label: tag, count: 1 });
        else entry.count += 1;
      }
    }
    const { items } = options.selection();
    const keywords = new Map<string, { label: string; count: number }>();
    for (const item of items) {
      if (!item.resolved || item.label.trim() === "") continue;
      if (item.kind === "theme") continue;
      const key = tagKey(item.label);
      if (!keywords.has(key))
        keywords.set(key, { label: item.label, count: counts.get(key)?.count ?? 0 });
    }
    const themes = new Map<string, { id: string; label: string; includes: Set<string> }>();
    for (const theme of options.themes()) {
      const key = tagKey(theme.label);
      if (theme.label.trim() === "" || key === "") continue;
      const held = themes.get(key) ?? { id: theme.id, label: theme.label, includes: new Set() };
      for (const word of theme.includes) held.includes.add(word);
      themes.set(key, held);
    }
    return {
      used: [...counts.values()].sort(byCountThenLabel).slice(0, CAP),
      keywords: [...keywords.values()].sort(byCountThenLabel).slice(0, CAP),
      themes: [...themes.values()]
        .sort((a, b) => a.label.localeCompare(b.label))
        .slice(0, CAP)
        .map((theme) => ({ ...theme, includes: [...theme.includes].slice(0, CAP) })),
    };
  }

  return { suggestions: () => domainAsync(suggestions) };
}
