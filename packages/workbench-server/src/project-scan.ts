/**
 * Finding the person's own work by file type (ADR-0067 decision 5). Notebooks, manuscripts and maps are
 * found anywhere in the project, in whatever folders the person keeps them: `*.ipynb`, `*.py`, `*.tex`, `*.canvas`.
 * No folder name means anything here. This is the one walk of the project tree the listers share.
 *
 * What is skipped: hidden folders (the application's `.kinquiria/`, `.git`, ...), `node_modules`, Python caches
 * and the folder the build writes generated LaTeX into. Symlinks are neither listed nor followed, so nothing here
 * can lead out of the project. The walk is breadth-first (the shallow work of a big project comes first) and
 * bounded in depth, in entries read and in files kept per kind; when a bound is reached the scan says so
 * (`truncated`), so a list can say it is not complete instead of passing as complete.
 *
 * The result is kept while the project watcher is active and is dropped when a change could alter it: a path
 * of a kind the scan looks for, or a folder (or anything that is no longer there). Without a watcher nothing
 * would drop it, so nothing is kept and every scan walks.
 */
import { type Dirent, realpathSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { defaultLocations } from "@kinquiria/core";
import { readViewerSettings } from "./viewers.js";

export const SCAN_KINDS = {
  notebook: [".ipynb"],
  script: [".py"],
  manuscript: [".tex"],
  map: [".canvas"],
} as const satisfies Record<string, readonly string[]>;

export type ScanKind = keyof typeof SCAN_KINDS;

export interface ProjectScan {
  /** Project-relative paths with `/`, by kind, sorted. */
  readonly files: Readonly<Record<ScanKind, readonly string[]>>;
  /** Per kind: more files of that kind exist than the scan kept, or the walk stopped before the end. */
  readonly truncated: Readonly<Record<ScanKind, boolean>>;
}

export interface ProjectScanLimits {
  /** Folders deeper than this under the project are not entered. */
  readonly maxDepth: number;
  /** Directory entries read in all, then the walk stops. */
  readonly maxEntries: number;
  /** Files kept per kind. */
  readonly maxPerKind: number;
}

export const DEFAULT_SCAN_LIMITS: ProjectScanLimits = Object.freeze({
  maxDepth: 16,
  maxEntries: 50_000,
  maxPerKind: 1000,
});

export interface ProjectScannerOptions {
  readonly projectDir: string;
  readonly limits?: Partial<ProjectScanLimits>;
  /** Whether a change of the project is always reported to `changed` (the watcher is active). Default false: no cache. */
  readonly live?: () => boolean;
}

const KINDS = Object.keys(SCAN_KINDS) as ScanKind[];

/** A folder the scan does not enter, and a name the file methods keep out of lists. */
export const skippedName = (name: string): boolean =>
  name.startsWith(".") ||
  name === "node_modules" ||
  name === "__pycache__" ||
  // The packages of an environment kept in the project are not its scripts.
  name === "site-packages" ||
  name === "kq-generated";

/** Whether any part of a project-relative path is skipped. */
export const skippedPath = (path: string): boolean => path.split(/[\\/]/).some(skippedName);

/** The kind a path is, by its extension alone. */
export function kindOf(path: string): ScanKind | undefined {
  const extension = extname(path).toLowerCase();
  return KINDS.find((kind) => (SCAN_KINDS[kind] as readonly string[]).includes(extension));
}

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function createProjectScanner(options: ProjectScannerOptions) {
  const limits: ProjectScanLimits = { ...DEFAULT_SCAN_LIMITS, ...options.limits };
  let kept: Promise<ProjectScan> | undefined;
  /** Bumped by every change that could alter the result: a walk that began before it is not kept. */
  let generation = 0;
  /** Changes still being judged: a scan waits for them, so it never answers from a cache they would drop. */
  const judging = new Set<Promise<void>>();

  async function walk(): Promise<ProjectScan> {
    const root = realpathSync(options.projectDir);
    const files: Record<ScanKind, string[]> = {
      notebook: [],
      script: [],
      manuscript: [],
      map: [],
    };
    const truncated: Record<ScanKind, boolean> = {
      notebook: false,
      script: false,
      manuscript: false,
      map: false,
    };
    let entries = 0;
    let cut = false;
    let level: { dir: string; rel: string }[] = [{ dir: root, rel: "" }];
    for (let depth = 0; level.length > 0 && !cut; depth++) {
      const next: { dir: string; rel: string }[] = [];
      for (const { dir, rel } of level) {
        let dirents: Dirent[];
        try {
          dirents = await readdir(dir, { withFileTypes: true });
        } catch {
          continue; // A folder that vanished or cannot be read is not a reason to fail the whole scan.
        }
        dirents.sort((a, b) => byPath(a.name, b.name));
        for (const dirent of dirents) {
          if (++entries > limits.maxEntries) {
            cut = true;
            break;
          }
          if (skippedName(dirent.name)) continue;
          const path = rel === "" ? dirent.name : `${rel}/${dirent.name}`;
          if (dirent.isDirectory()) {
            if (depth + 1 > limits.maxDepth) cut = true;
            else next.push({ dir: join(dir, dirent.name), rel: path });
          } else if (dirent.isFile()) {
            const kind = kindOf(dirent.name);
            if (kind === undefined) continue;
            if (files[kind].length >= limits.maxPerKind) truncated[kind] = true;
            else files[kind].push(path);
          }
        }
        if (cut) break;
      }
      level = next;
    }
    if (cut) for (const kind of KINDS) truncated[kind] = true;
    for (const kind of KINDS) files[kind].sort(byPath);
    return { files, truncated };
  }

  /**
   * Drop the cache when a reported path could alter the scan. A file of a kind it looks for matters when it
   * appeared or went (editing one changes nothing); anything else matters only when it is a folder (made,
   * renamed, removed) or no longer there.
   */
  async function judge(paths: readonly string[]): Promise<void> {
    const current = kept;
    if (current === undefined) return;
    const known = await current.catch(() => undefined);
    const root = realpathSync(options.projectDir);
    for (const path of paths) {
      if (skippedPath(path)) continue;
      const stat = await lstat(join(root, ...path.split("/"))).catch(() => undefined);
      const kind = kindOf(path);
      const altered =
        kind === undefined
          ? stat === undefined || stat.isDirectory()
          : known === undefined || (stat?.isFile() === true) !== known.files[kind].includes(path);
      if (altered) {
        generation++;
        if (kept === current) kept = undefined;
        return;
      }
    }
  }

  return {
    /** What the project holds now, from the cache when the watcher keeps it true. */
    async scan(): Promise<ProjectScan> {
      await Promise.all([...judging]);
      if (options.live?.() !== true) return walk();
      if (kept === undefined) {
        const started = generation;
        const run = walk();
        kept = run;
        // A failed walk is not kept, and neither is one that a change overtook.
        run.then(
          () => {
            if (generation !== started && kept === run) kept = undefined;
          },
          () => {
            if (kept === run) kept = undefined;
          },
        );
      }
      return kept;
    },
    /** Paths the watcher or a document change reported (see `judge`). */
    changed(paths: readonly string[]): Promise<void> {
      const judged = judge(paths);
      judging.add(judged);
      const done = () => void judging.delete(judged);
      judged.then(done, done);
      return judged;
    },
  };
}

export type ProjectScanner = ReturnType<typeof createProjectScanner>;

/**
 * The folder a new notebook or map is made in when the person does not say where: the project's own
 * `locations.<name>` when its descriptor names one, else the default of the layout. The folder itself is made
 * by whoever makes the file, so a project has no folder it was not asked for.
 */
export function defaultFolder(projectDir: string, name: "notebooks" | "maps"): string {
  return (
    readViewerSettings(projectDir).locationPaths[name] ??
    defaultLocations().find((location) => location.name === name)?.path ??
    ""
  );
}

/** What a new notebook or script is called: as the data it reads, else `Untitled`. */
export const nameFor = (data: string | undefined): string =>
  (data === undefined ? "" : basename(data).replace(/(?<=.)\.[^.]*$/, "")) || "Untitled";
