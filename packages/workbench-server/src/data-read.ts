/**
 * The files a kept result came from, as they were then (ADR-0094): written down when it is kept, with their hash, and compared
 * with what is there now. A file that is somewhere else or gone says nothing: only one that is there and is another does.
 */
import { readFileSync, statSync } from "node:fs";
import { contentHash } from "@kinquiria/core/content-hash";
import { sha256OfFile } from "./file-io.js";
import type { RunFile } from "./notebook.js";
import { confineToProject } from "./project-path.js";
import { skippedPath } from "./project-scan.js";

export interface DataRead {
  readonly path: string;
  /** `sha256:` of what was read; absent when nobody can say it any more, or it is too large. */
  readonly hash?: string;
  readonly bytes?: number;
  /** When the file had been changed last, to the second. */
  readonly at?: string;
  /** It had changed already when the result was kept: what was read is not there to be looked at. */
  readonly changed?: true;
}

/** A larger file is told apart by its size alone. */
const HASHED_BYTES = 256 * 1024 * 1024;
const MOST_FILES = 100;
/** The worker writes the time of a file to the second. */
const second = (at: Date): string => `${at.toISOString().slice(0, 19)}Z`;

interface Now {
  readonly target: string;
  readonly bytes: number;
  readonly at: string;
  readonly changedAt: string;
  readonly ms: number;
}
function nowOf(projectDir: string, path: string): Now | undefined {
  try {
    const { target } = confineToProject(projectDir, path, "read");
    const info = statSync(target);
    return info.isFile()
      ? {
          target,
          bytes: info.size,
          at: second(info.mtime),
          changedAt: info.mtime.toISOString(),
          ms: info.mtimeMs,
        }
      : undefined;
  } catch {
    return undefined;
  }
}

/** What an analysis read, from what its runs opened, in the order they ran. What it writes itself is its own work, not its data. */
export async function dataRead(
  projectDir: string,
  opened: readonly RunFile[],
  analysis: string | undefined,
): Promise<DataRead[]> {
  const written = new Set(opened.flatMap(({ role, path }) => (role === "written" ? [path] : [])));
  const last = new Map<string, RunFile>();
  for (const one of opened)
    if (
      one.role === "read" &&
      one.bytes !== undefined &&
      one.mtime !== undefined &&
      one.path !== analysis &&
      !written.has(one.path) &&
      !skippedPath(one.path)
    )
      last.set(one.path, one);
  const out: DataRead[] = [];
  for (const { path, bytes, mtime } of [...last.values()].slice(0, MOST_FILES)) {
    const now = nowOf(projectDir, path);
    const was = { path, bytes: bytes as number, at: mtime as string };
    if (now === undefined) out.push(was);
    else if (now.bytes !== bytes || now.at !== mtime) out.push({ ...was, changed: true });
    else if (now.bytes > HASHED_BYTES) out.push(was);
    else out.push({ ...was, hash: await sha256OfFile(now.target) });
  }
  return out;
}

const hashes = new Map<string, { readonly stamp: string; readonly hash: string }>();
function hashOf({ target, bytes, ms }: Now): string {
  const stamp = `${bytes}-${ms}`;
  const before = hashes.get(target);
  if (before?.stamp === stamp) return before.hash;
  const hash = contentHash(readFileSync(target));
  hashes.set(target, { stamp, hash });
  return hash;
}

/** When a file became another than the one that was read; undefined while it is the same, or nobody can tell. */
export function changedSince(projectDir: string, read: DataRead): string | undefined {
  const now = nowOf(projectDir, read.path);
  if (now === undefined) return undefined;
  if (now.bytes === read.bytes && now.at === read.at) return undefined;
  if (read.changed === true || (read.bytes !== undefined && now.bytes !== read.bytes))
    return now.changedAt;
  if (read.hash === undefined || now.bytes > HASHED_BYTES) return undefined;
  try {
    return hashOf(now) === read.hash ? undefined : now.changedAt;
  } catch {
    return undefined;
  }
}
