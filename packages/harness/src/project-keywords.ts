/** The project's chosen labels, not a vocabulary: identity never stems or removes punctuation. */

import { randomUUID } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { layoutRelative } from "@kinquiria/core";
import { workspacePath } from "./pdf.js";

export interface KeywordOrigin {
  readonly library?: string;
  readonly sourceId?: string;
  readonly workKey?: string;
}
export interface ProjectKeyword {
  readonly id: string;
  readonly label: string;
  readonly key: string;
  readonly addedBy: "person" | "agent";
  readonly ts: string;
  readonly from: readonly KeywordOrigin[];
}
export function projectKeywordKey(label: string): string {
  return label.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}
export function validateProjectKeywordLabel(label: string): void {
  if (
    typeof label !== "string" ||
    label.trim().length === 0 ||
    label.trim().length > 120 ||
    projectKeywordKey(label) === ""
  )
    throw new Error("label must contain 1 to 120 characters after trimming");
}
const pathOf = (workspace: string) =>
  workspacePath(workspace, layoutRelative("keywords", "base.json"));
export function listProjectKeywords(workspace: string): ProjectKeyword[] {
  const path = pathOf(workspace);
  try {
    return JSON.parse(readFileSync(path, "utf8")) as ProjectKeyword[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error; // Corrupt storage must never be treated as an empty base.
  }
}
export function isRecognised(workspace: string, label: string): boolean {
  return listProjectKeywords(workspace).some((entry) => entry.key === projectKeywordKey(label));
}
/** Exclusive cross-process lock covers the entire read/merge/atomic-replace transaction. */
export async function addProjectKeywords(
  workspace: string,
  labels: readonly { readonly label: string; readonly from?: KeywordOrigin }[],
  by: "person" | "agent",
  ts: string,
): Promise<{ added: number; existing: number; keywords: ProjectKeyword[] }> {
  if (labels.length < 1 || labels.length > 100)
    throw new Error("labels must contain 1 to 100 entries");
  for (const { label } of labels) validateProjectKeywordLabel(label);
  const path = pathOf(workspace);
  mkdirSync(join(path, ".."), { recursive: true });
  const lock = workspacePath(workspace, layoutRelative("keywords", "base.lock"));
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("project keywords are busy; try again");
      await setTimeout(10);
    }
  }
  try {
    const keywords = listProjectKeywords(workspace);
    let highest = Math.max(0, ...keywords.map((entry) => Number(entry.id.slice(2))));
    let added = 0;
    let existing = 0;
    for (const input of labels) {
      const key = projectKeywordKey(input.label);
      const index = keywords.findIndex((entry) => entry.key === key);
      const from = input.from === undefined ? [] : [{ ...input.from }];
      if (index >= 0) {
        existing++;
        const entry = keywords[index];
        if (entry === undefined) throw new Error(`keyword index ${index} is out of range`);
        const merged = [...entry.from];
        for (const origin of from)
          if (
            !merged.some(
              (known) =>
                known.library === origin.library &&
                known.sourceId === origin.sourceId &&
                known.workKey === origin.workKey,
            )
          )
            merged.push(origin);
        keywords[index] = { ...entry, from: merged };
      } else {
        added++;
        keywords.push({
          id: `K-${String(++highest).padStart(4, "0")}`,
          label: input.label.trim(),
          key,
          addedBy: by,
          ts,
          from,
        });
      }
    }
    const temp = workspacePath(workspace, layoutRelative("keywords", `base.${randomUUID()}.tmp`));
    try {
      writeFileSync(temp, `${JSON.stringify(keywords, null, 2)}\n`, { flag: "wx", mode: 0o600 });
      renameSync(temp, pathOf(workspace));
    } catch (error) {
      try {
        unlinkSync(temp);
      } catch {
        /* no temporary file was created */
      }
      throw error;
    }
    return { added, existing, keywords };
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
