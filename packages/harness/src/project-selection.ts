/**
 * The project's selection (ADR-0038 decision 4): the keywords, preferred terms and themes of the
 * libraries on its path that the person chose. A plain append-only log in the project, never written
 * to a library; the current selection is its fold. Items are qualified references (ADR-0027).
 */

import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { layoutRelative } from "@kinquiria/core";
import { personActorId } from "@kinquiria/core/person";
import { workspacePath } from "./pdf.js";

export type SelectionKind = "keyword" | "term" | "theme";
export interface SelectionRef {
  readonly libraryId: string;
  readonly kind: SelectionKind;
  /** A keyword's normal form, a preferred term's `C-nnnn`, a theme's id. */
  readonly id: string;
}
export interface SelectionItem extends SelectionRef {
  readonly addedBy: "person" | "agent";
  readonly ts: string;
}
interface SelectionEvent {
  readonly op: "add" | "remove";
  readonly ref: SelectionRef;
  readonly by: "person" | "agent";
  /** Which person, when it was one: `human:<name>`. Records made before 2026-12-28 do not say it. */
  readonly actor?: string;
  readonly ts: string;
}

const FILE = layoutRelative("selection", "selection.jsonl");
export const selectionKey = (ref: SelectionRef): string =>
  `${ref.libraryId}\u0000${ref.kind}\u0000${ref.id}`;

function readEvents(workspace: string): SelectionEvent[] {
  const path = workspacePath(workspace, FILE);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as SelectionEvent); // Corrupt storage must never read as empty.
}

/** The current selection, in the order items were last added. */
export function listSelection(workspace: string): SelectionItem[] {
  const current = new Map<string, SelectionItem>();
  for (const event of readEvents(workspace)) {
    const key = selectionKey(event.ref);
    if (event.op === "remove") current.delete(key);
    else if (!current.has(key)) current.set(key, { ...event.ref, addedBy: event.by, ts: event.ts });
  }
  return [...current.values()];
}

/** Every item the log ever mentions: a person's removal outranks the older project keywords (`keywords/base.json`). */
export function touchedSelection(workspace: string): Set<string> {
  return new Set(readEvents(workspace).map((event) => selectionKey(event.ref)));
}

/** One lock covers the read of the current set and the append, so two writers lose nothing. */
export async function changeSelection(
  workspace: string,
  ops: readonly { readonly op: "add" | "remove"; readonly ref: SelectionRef }[],
  by: "person" | "agent",
  ts: string,
  /** Keys held without a line in the log (the older project keywords); a log line for one of them wins from then on. */
  implicit: ReadonlySet<string> = new Set(),
): Promise<{ changed: SelectionRef[]; unchanged: SelectionRef[] }> {
  const path = workspacePath(workspace, FILE);
  mkdirSync(join(path, ".."), { recursive: true });
  const lock = workspacePath(workspace, layoutRelative("selection", "selection.lock"));
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("the project selection is busy; try again");
      await setTimeout(10);
    }
  }
  try {
    const touched = touchedSelection(workspace);
    const held = new Set(listSelection(workspace).map(selectionKey));
    for (const key of implicit) if (!touched.has(key)) held.add(key);
    const changed: SelectionRef[] = [];
    const unchanged: SelectionRef[] = [];
    const lines: string[] = [];
    for (const { op, ref } of ops) {
      const key = selectionKey(ref);
      if (held.has(key) === (op === "add")) {
        unchanged.push(ref);
        continue;
      }
      if (op === "add") held.add(key);
      else held.delete(key);
      changed.push(ref);
      lines.push(
        JSON.stringify({
          op,
          ref: { libraryId: ref.libraryId, kind: ref.kind, id: ref.id },
          by,
          ...(by === "person" ? { actor: personActorId() } : {}),
          ts,
        } satisfies SelectionEvent),
      );
    }
    if (lines.length > 0) appendFileSync(path, `${lines.join("\n")}\n`, { mode: 0o600 });
    return { changed, unchanged };
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
