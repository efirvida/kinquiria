/**
 * Domain review lenses — ADR-0016 decision 4, issue #10.
 *
 * gentle's four software lenses review code; this project's lenses review claims, evidence and
 * method. A lens is a versioned Markdown asset: an id, a version, the check dimension it serves
 * and a list of questions. A panel given lenses puts the same questions in every reviewer's brief
 * and names each lens as `id@version`, so a check can record the procedure it followed. A lens
 * guides a reviewer; it decides nothing.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_CHECK_DIMENSIONS, type CheckDimension } from "@kinquiria/core";

export interface ReviewLens {
  readonly id: string;
  readonly version: string;
  readonly title: string;
  readonly dimension: CheckDimension;
  readonly questions: readonly string[];
}

export const LENS_DIRECTORY = fileURLToPath(new URL("../lenses/", import.meta.url));

/** Load every lens in a directory; an invalid file is reported with its problems and skipped. */
export function loadLenses(dir: string = LENS_DIRECTORY): {
  lenses: ReviewLens[];
  problems: string[];
} {
  const lenses: ReviewLens[] = [];
  const problems: string[] = [];
  if (!existsSync(dir)) return { lenses, problems: [`no lens directory ${dir}`] };
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()) {
    const text = readFileSync(join(dir, file), "utf8");
    const front = /^---\n([\s\S]*?)\n---\n?/.exec(text);
    const fields: Record<string, string> = {};
    for (const line of (front?.[1] ?? "").split("\n")) {
      const kv = /^([a-z]+):\s*(.*)$/.exec(line);
      if (kv?.[1]) fields[kv[1]] = (kv[2] ?? "").trim();
    }
    const questions = text
      .slice(front?.[0].length ?? 0)
      .split("\n")
      .map((l) => /^- (.+)$/.exec(l.trim())?.[1]?.trim())
      .filter((q): q is string => Boolean(q));
    const found: string[] = [];
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(fields.id ?? ""))
      found.push("id must be lowercase words joined by hyphens");
    if (!/^\d+$/.test(fields.version ?? "")) found.push("version must be a whole number");
    if (!fields.title) found.push("title is required");
    if (!(ALL_CHECK_DIMENSIONS as readonly string[]).includes(fields.dimension ?? ""))
      found.push(`dimension must be one of ${ALL_CHECK_DIMENSIONS.join(", ")}`);
    if (questions.length === 0)
      found.push("a lens needs at least one question, as a `- ` list item");
    if (found.length > 0) {
      problems.push(...found.map((p) => `${file}: ${p}`));
      continue;
    }
    lenses.push({
      id: fields.id as string,
      version: fields.version as string,
      title: fields.title as string,
      dimension: fields.dimension as CheckDimension,
      questions,
    });
  }
  return { lenses, problems };
}

/** The brief section for the chosen lenses. An unknown lens id is refused. */
export function lensBrief(lenses: readonly ReviewLens[], ids: readonly string[]): string {
  return ids
    .map((id) => {
      const lens = lenses.find((l) => l.id === id);
      if (!lens)
        throw new Error(`unknown review lens ${id}; known: ${lenses.map((l) => l.id).join(", ")}`);
      return [
        `Review lens ${lens.id}@${lens.version} (${lens.title}, ${lens.dimension}). Answer each question in your judgements or limitations:`,
        ...lens.questions.map((q) => `- ${q}`),
      ].join("\n");
    })
    .join("\n\n");
}
