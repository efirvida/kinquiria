/**
 * The most memory of its own a program may take. Lean's `--memory` counts the pages of Mathlib too, which are shared with
 * the disk and given back when another program needs them: with 0.1 GB of its own it reads 4.6 GB, and a file that is right
 * is stopped or not by what else was read before. Here only what cannot be given back counts, and only Linux says it.
 */
import { readFileSync } from "node:fs";
import { totalmem } from "node:os";
import { toSay } from "./errors.js";

const EVERY_MS = 500;
export const TOO_MUCH_MEMORY = toSay("It needed more memory than this computer can give it.");

/** 4 GB, or half of what the computer has. */
const mostOwnMemory = (): number => Math.min(4 * 1024 ** 3, totalmem() / 2);

/** For the systems that do not say it: Lean's own limit, above what Mathlib can hold. */
export const leanMemoryLimit = (platform: NodeJS.Platform = process.platform): readonly string[] =>
  platform === "linux" ? [] : ["--memory=14336"];

/** What is of the process alone, in bytes; `undefined` when it ended or the system does not say it. */
function ownMemory(pid: number): number | undefined {
  try {
    const found = /^RssAnon:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
    return found === null ? undefined : Number(found[1]) * 1024;
  } catch {
    return undefined;
  }
}

function withChildren(pid: number): number[] {
  try {
    const children = readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8").trim();
    return [pid, ...children.split(" ").filter(Boolean).map(Number).flatMap(withChildren)];
  } catch {
    return [pid];
  }
}

/** Ends whichever process of `pid` and its children takes more than `most`. The answer stops the watch. */
export function guardMemory(
  pid: number | undefined,
  options: { readonly most?: number; readonly over?: () => void } = {},
): () => void {
  if (pid === undefined || process.platform !== "linux") return () => undefined;
  const most = options.most ?? mostOwnMemory();
  const timer = setInterval(() => {
    for (const one of withChildren(pid)) {
      if ((ownMemory(one) ?? 0) <= most) continue;
      options.over?.();
      try {
        process.kill(one, "SIGKILL");
      } catch {
        /* It ended meanwhile. */
      }
    }
  }, EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
