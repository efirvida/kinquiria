import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The record files of a library as they are read and kept: each with the stamp (size and time) it had just before it
 * was read, so one change is one file to look at, and not the whole library again.
 */

type Validate = (value: unknown) => readonly { path: string; message: string }[];
/** What one record file held: its record, or what is wrong with it. */
type ReadFile = { readonly record: unknown } | { readonly problem: string };

/** The stamp of each record file of a folder by its name, in the order of the names. */
type Stamps = ReadonlyMap<string, string>;
/** A folder as it looks on disk. */
interface Look {
  /** When a file last came to it or left it; `undefined` when that was too short ago to tell the next one from it. */
  readonly at: string | undefined;
  readonly stamps: Stamps;
}

/** The records of one folder. */
export interface RecordFolder extends Look {
  readonly files: ReadonlyMap<string, ReadFile>;
  readonly records: readonly unknown[];
  readonly problems: readonly string[];
}

/** The stamp of one file; `undefined` when it is not there. */
function stampOf(path: string): string | undefined {
  const stat = statSync(path, { bigint: true, throwIfNoEntry: false });
  return stat === undefined ? undefined : `${stat.size}:${stat.mtimeNs}`;
}

/** The time of a folder moves in steps: of some milliseconds in Windows, of up to a second or two in some disks. */
const STEP_MS = 2_000;

/** When a file last came to a folder or left it, once another one would give another time. */
function settledAt(folder: string): string | undefined {
  const stat = statSync(folder, { bigint: true, throwIfNoEntry: false });
  return stat === undefined || Date.now() - Number(stat.mtimeMs) < STEP_MS
    ? undefined
    : String(stat.mtimeNs);
}

/** The names of the record files of a folder. */
function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
}

/** Every record file of a folder. One stat for each, and none is read. */
const stampAll = (folder: string): Stamps =>
  new Map(
    namesIn(folder)
      .sort()
      .map((name) => [name, stampOf(join(folder, name)) ?? "gone"]),
  );

/** The stamps of before, looking only at these files. The same map when they are as they were. */
function restamp(folder: string, before: Stamps, names: ReadonlySet<string>): Stamps {
  const moved = [...names]
    .map((name) => [name, stampOf(join(folder, name))] as const)
    .filter(([name, stamp]) => before.get(name) !== stamp);
  if (moved.length === 0) return before;
  const now = new Map(before);
  for (const [name, stamp] of moved)
    if (stamp === undefined) now.delete(name);
    else now.set(name, stamp);
  if (moved.every(([name]) => before.has(name))) return now;
  return new Map([...now].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The files that are in a folder and were not, or the other way round. */
function cameOrLeft(before: Stamps, folder: string): string[] {
  const now = new Set(namesIn(folder));
  return [
    ...[...now].filter((name) => !before.has(name)),
    ...[...before.keys()].filter((name) => !now.has(name)),
  ];
}

const same = (one: Stamps, other: Stamps): boolean =>
  one === other ||
  (one.size === other.size && [...one].every(([name, stamp]) => other.get(name) === stamp));

/** Which record files changed, by folder, from the paths that changed under a library. `undefined`: any may have. */
function byFolder(
  directories: readonly string[],
  paths: ReadonlySet<string>,
): ReadonlyMap<string, ReadonlySet<string>> | undefined {
  const known = new Set(directories);
  const out = new Map<string, Set<string>>();
  for (const path of paths) {
    // A folder was told, and not what changed in it.
    if (path === "" || known.has(path) || directories.some((one) => one.startsWith(`${path}/`)))
      return undefined;
    const cut = path.lastIndexOf("/");
    const directory = path.slice(0, Math.max(cut, 0));
    if (!known.has(directory) || !path.endsWith(".json")) continue;
    const names = out.get(directory);
    if (names === undefined) out.set(directory, new Set([path.slice(cut + 1)]));
    else names.add(path.slice(cut + 1));
  }
  return out;
}

/**
 * What the folders of records look like on disk, taken before any is read. A committed write (an atomic rename), a
 * removal, and an edit made in place by a person or another program all change it. With `paths`, those that changed since
 * `before`, only they are looked at, and those that came or left with no word of it yet: another program may have just
 * written the work that is about to be added.
 */
export function stampFolders(
  root: string,
  directories: readonly string[],
  before?: ReadonlyMap<string, RecordFolder>,
  paths?: ReadonlySet<string>,
): ReadonlyMap<string, Look> {
  const changed = paths === undefined ? undefined : byFolder(directories, paths);
  return new Map(
    directories.map((directory) => {
      const folder = join(root, directory);
      const known = before?.get(directory);
      const at = settledAt(folder);
      if (known === undefined || changed === undefined)
        return [directory, { at, stamps: stampAll(folder) }];
      const told = changed.get(directory) ?? [];
      return [
        directory,
        {
          at,
          stamps: restamp(
            folder,
            known.stamps,
            new Set(
              at !== undefined && at === known.at
                ? told
                : [...told, ...cameOrLeft(known.stamps, folder)],
            ),
          ),
        },
      ];
    }),
  );
}

/** Whether every folder is as it was when it was read. */
export const unmoved = (
  before: ReadonlyMap<string, RecordFolder>,
  now: ReadonlyMap<string, Look>,
): boolean =>
  [...now].every(([directory, { stamps }]) => {
    const known = before.get(directory);
    return known !== undefined && same(known.stamps, stamps);
  });

function readFile(root: string, path: string, validate: Validate): ReadFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(root, path), "utf8")) as unknown;
  } catch {
    return { problem: `${path}: not readable as JSON` };
  }
  const found = validate(parsed);
  return found.length > 0
    ? {
        problem: `${path}: ${found.map((problem) => `${problem.path} ${problem.message}`).join("; ")}`,
      }
    : { record: parsed };
}

/** The records of one folder. A file that is as it was in `before` is not read again. */
export function readFolder(
  root: string,
  directory: string,
  validate: Validate,
  { at, stamps }: Look = { at: undefined, stamps: new Map() },
  before?: RecordFolder,
): RecordFolder {
  if (before !== undefined && same(before.stamps, stamps)) return { ...before, at };
  const files = new Map<string, ReadFile>();
  const records: unknown[] = [];
  const problems: string[] = [];
  for (const [name, stamp] of stamps) {
    const kept = before?.stamps.get(name) === stamp ? before.files.get(name) : undefined;
    const read = kept ?? readFile(root, `${directory}/${name}`, validate);
    files.set(name, read);
    if ("problem" in read) problems.push(read.problem);
    else records.push(read.record);
  }
  return { at, stamps, files, records, problems };
}
