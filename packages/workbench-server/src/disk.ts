/**
 * What the application itself takes on this computer (Settings › About): the environments, its tools and what it keeps of
 * earlier downloads. The person's projects and libraries are theirs and are not counted. Cleaning deletes the downloads
 * and nothing else: two folders of the application whose files are fetched again when they are needed.
 */
import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { MethodError } from "./errors.js";
import type { Methods } from "./methods.js";

type Status = Methods["disk.status"]["result"];

export interface DiskOptions {
  readonly environmentsDir: string;
  /** The programs the application keeps, and the search model. */
  readonly toolDirs: readonly string[];
  /** What each kind of download is kept in. The LaTeX packages are inside the folder of a tool. */
  readonly downloads: Readonly<Record<Status["downloads"][number]["what"], string>>;
  /** Something is being installed from the downloads. */
  readonly busy: () => boolean;
  /** The person has a pixi of their own, which keeps its downloads where they decided. */
  readonly ownPixi: () => Promise<boolean>;
}

export function createDisk(options: DiskOptions) {
  const kinds = Object.entries(options.downloads) as [keyof DiskOptions["downloads"], string][];

  /** The bytes under a folder. A file with several names (pixi links its packages) counts once, for the first who has it. */
  async function measure(
    path: string,
    seen: Set<string>,
    except: ReadonlySet<string>,
  ): Promise<number> {
    if (except.has(path)) return 0;
    const info = await lstat(path).catch(() => undefined);
    // What is gone while counting takes nothing.
    if (info === undefined) return 0;
    if (info.isDirectory()) {
      let total = 0;
      for (const name of await readdir(path).catch(() => [] as string[]))
        total += await measure(join(path, name), seen, except);
      return total;
    }
    if (info.nlink > 1) {
      const key = `${info.dev}:${info.ino}`;
      if (seen.has(key)) return 0;
      seen.add(key);
    }
    return info.size;
  }

  async function status(): Promise<Status> {
    const seen = new Set<string>();
    const kept = new Set(Object.values(options.downloads));
    const nothing: ReadonlySet<string> = new Set();
    const environments = await measure(options.environmentsDir, seen, kept);
    let tools = 0;
    for (const dir of options.toolDirs) tools += await measure(dir, seen, kept);
    // Last: what an environment also has is the environment's, and deleting the download would free nothing of it.
    const downloads: Status["downloads"][number][] = [];
    for (const [what, dir] of kinds)
      downloads.push({ what, bytes: await measure(dir, seen, nothing) });
    return { environments, tools, downloads, ownPixi: await options.ownPixi() };
  }

  return {
    status,
    async clean(params: Methods["disk.clean"]["params"]): Promise<Status> {
      if (params?.consent !== true)
        throw new MethodError("confirmation_required", "deleting needs the person's confirmation");
      if (options.busy())
        throw new MethodError(
          "conflict",
          "An environment is being installed from these files. Clean up when it has ended.",
        );
      for (const [, dir] of kinds) await rm(dir, { recursive: true, force: true });
      return await status();
    },
  };
}
