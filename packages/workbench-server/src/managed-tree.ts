/**
 * A managed tool that is a tree of files (LTeX+ with its Java, Pandoc with its licence): an archive with one top folder named
 * by the version, unpacked by `managed-tool-archive.ts` into a partial folder and renamed into place at the end, so a failed or
 * cancelled fetch leaves nothing. The download, its checks and its task are those of `managed-tool.ts`.
 */
import { readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  createDownloads,
  type DownloadsOptions,
  type InstallContext,
  Refused,
  sweepPartials,
} from "./managed-tool.js";
import { extractTree, TREE_LIMITS, type TreeLimits } from "./managed-tool-archive.js";

export interface ManagedTreeOptions extends Omit<DownloadsOptions, "install"> {
  /** The top folder of the archive this application asks for. */
  readonly folder: string;
  /** Any version of it: the first group is the version. */
  readonly folders: RegExp;
  /** The file that says the tree is whole, inside the top folder. */
  readonly program: readonly string[];
  /** What that file is called when it is missing: "its launcher". */
  readonly programName: string;
  readonly limits?: TreeLimits;
  /** What a tool adds to the unpacked tree before it is moved into place. */
  complete?(tree: string, context: InstallContext): Promise<void>;
}

export function createManagedTree(options: ManagedTreeOptions) {
  const { home, folder: top } = options;
  const programOf = (folder: string) => join(home, folder, ...options.program);
  const isFile = (path: string) =>
    stat(path).then(
      (info) => info.isFile(),
      () => false,
    );

  /** The folders of this tool that hold its program: what is installed, by the version in the folder's name. */
  async function installed(): Promise<{ folder: string; version: string; program: string }[]> {
    const found: { folder: string; version: string; program: string }[] = [];
    for (const name of await readdir(home).catch(() => [] as string[])) {
      const version = options.folders.exec(name)?.[1];
      const program = programOf(name);
      if (version !== undefined && (await isFile(program)))
        found.push({ folder: join(home, name), version, program });
    }
    return found;
  }

  async function install(context: InstallContext): Promise<void> {
    const { archivePath, partial, asset, signal } = context;
    const tree = join(partial, "tree");
    await extractTree(asset.archive, archivePath, tree, options.limits ?? TREE_LIMITS, signal);
    const names = await readdir(tree);
    if (
      names.length !== 1 ||
      names[0] !== top ||
      !(await isFile(join(tree, top, ...options.program)))
    )
      throw new Refused(
        `The archive does not hold ${top} with ${options.programName}. Nothing was installed.`,
      );
    await options.complete?.(join(tree, top), context);
    signal.throwIfAborted();
    // What was installed before goes aside first, so a failed move gives it back.
    const aside: { from: string; to: string }[] = [];
    try {
      let n = 0;
      for (const { folder } of await installed()) {
        const to = join(partial, `old-${n++}`);
        await rename(folder, to);
        aside.push({ from: to, to: folder });
      }
      await rename(join(tree, top), join(home, top));
    } catch (error) {
      for (const { from, to } of aside) await rename(from, to).catch(() => undefined);
      throw error;
    }
  }

  const downloads = createDownloads({ ...options, install });
  return {
    ...downloads,
    /** What is in place; `undefined` when nothing is. */
    present: async () => (await installed())[0],
    /** Deletes the tree and any partial download, then the folder if nothing else is in it. */
    async remove(): Promise<void> {
      downloads.assertIdle();
      for (const { folder } of await installed())
        await rm(folder, { recursive: true, force: true });
      await sweepPartials(home);
      await rmdir(home).catch(() => undefined);
    },
  };
}
