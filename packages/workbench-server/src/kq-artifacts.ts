/**
 * Reading a kept notebook output for the preprocessor (ADR-0068 decisions 5 and 6): the file a figure or table reference
 * names, inside the project, and the check that it is still what was kept ("never from drifted bytes", `writing.ts:5-7`).
 */

import { lstat, readFile, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import { isKeptFile, keptPlace, layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";

export const readJson = async (path: string): Promise<Record<string, unknown> | undefined> => {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

/** The record of a kept file: what it is, and where it came from. Only what is in the folder of kept outputs has one. */
export const recordOf = async (projectDir: string, artifact: string) =>
  isKeptFile(keptPlace(projectDir, artifact))
    ? readJson(layoutPath(projectDir, "keptOutputRecords", `${basename(artifact)}.artifact.json`))
    : undefined;

export type KeptFile =
  | {
      readonly ok: true;
      readonly bytes: Buffer;
      /** `sha256:` of the bytes read, equal to the reference's hash. */
      readonly current: string;
      /** The artifact's own record (`<file>.artifact.json`), when there is one and it is JSON. */
      readonly sidecar: Record<string, unknown> | undefined;
    }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly code: "missing" | "too_large" | "changed";
    };

/**
 * The bytes of the kept file `artifact` (a project path), when it is a regular file inside the project, not larger than
 * `maxBytes`, and has the hash the reference recorded. The sidecar's own hash, when it has one, must agree with the bytes.
 */
export async function readKept(
  projectDir: string,
  artifact: string,
  hash: string,
  maxBytes: number,
): Promise<KeptFile> {
  const root = await realpath(projectDir);
  const source = resolve(root, keptPlace(root, artifact));
  let bytes: Buffer;
  try {
    const real = await realpath(source);
    const rel = relative(root, real);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel))
      return { ok: false, reason: "file missing", code: "missing" };
    const info = await lstat(real);
    if (!info.isFile()) return { ok: false, reason: "file missing", code: "missing" };
    if (info.size > maxBytes)
      return { ok: false, reason: "file too large to include", code: "too_large" };
    bytes = await readFile(real);
  } catch {
    return { ok: false, reason: "file missing", code: "missing" };
  }
  const current = contentHash(bytes);
  const sidecar = await recordOf(projectDir, artifact);
  const kept = typeof sidecar?.hash === "string" ? sidecar.hash : undefined;
  if (current !== hash || (kept !== undefined && current !== kept))
    return { ok: false, reason: "changed since kept", code: "changed" };
  return { ok: true, bytes, current, sidecar };
}

/** Where a kept output came from, in words, for the comment above a definition. */
export function fromWords(anchor: {
  readonly notebook?: string | undefined;
  readonly cell?: string | undefined;
  readonly run?: number | undefined;
  readonly chart?: string | undefined;
  readonly composed?: string | undefined;
  readonly file?: string | undefined;
}): string {
  const parts = [
    anchor.notebook === undefined ? undefined : `notebook ${anchor.notebook}`,
    anchor.cell === undefined ? undefined : `cell ${anchor.cell}`,
    anchor.run === undefined ? undefined : `run ${anchor.run}`,
    anchor.chart === undefined ? undefined : `chart ${anchor.chart}, an estimate`,
    anchor.composed === undefined ? undefined : `figure ${anchor.composed}`,
    anchor.file === undefined ? undefined : `file ${anchor.file}`,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? "" : `, from ${parts.join(", ")}`;
}
