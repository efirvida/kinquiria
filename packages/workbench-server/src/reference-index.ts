/**
 * The project's references by id (ADR-0063; ADR-0068 decision 1). A reference is a note file under `notes/` whose front
 * matter holds it; this reads those files and nothing else. A file that is not a note, or whose reference does not
 * validate, is not one. Two files with one id: the first in name order is the reference.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath, parseNote, type Reference } from "@kinquiria/core";

export type ReferenceIndex = (id: string) => Reference | undefined;

/** Every reference of the project, in file-name order; the first of two with one id. */
export function listReferences(projectDir: string): Reference[] {
  const dir = layoutPath(projectDir, "notes");
  const held = new Map<string, Reference>();
  let names: string[] = [];
  try {
    names = readdirSync(dir)
      .filter((name) => name.endsWith(".md"))
      .sort();
  } catch {
    /* no notes folder: no references */
  }
  for (const name of names) {
    try {
      const parsed = parseNote(readFileSync(join(dir, name), "utf8"));
      if ("note" in parsed && !held.has(parsed.note.reference.id))
        held.set(parsed.note.reference.id, parsed.note.reference);
    } catch {
      /* unreadable: not a reference */
    }
  }
  return [...held.values()];
}

export function readReferences(projectDir: string): ReferenceIndex {
  const held = new Map(listReferences(projectDir).map((reference) => [reference.id, reference]));
  return (id) => held.get(id);
}
