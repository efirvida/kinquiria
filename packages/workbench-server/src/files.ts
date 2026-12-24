/**
 * The Files view's server side: one level of the project tree with git markers, a typed read of
 * one file, and a debounced change feed. Every path is confined to the project by the harness's
 * `workspacePath` (lexical containment, no symlink anywhere on the path), never by code here.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { type FSWatcher, watch as fsWatch, realpathSync } from "node:fs";
import { lstat, open, readdir, readFile } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { isInsideApplicationFolder, layoutRelative } from "@kinquiria/core";
import { decodeText, mediaTypeOf, onlyIn, searchLines, searchPattern } from "@kinquiria/formats";
import { NOTE_SUGGESTIONS_FILE, workspacePath } from "@kinquiria/harness";
import { refuseApplicationFolder } from "./application-folder.js";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import type { Methods } from "./methods.js";

export const WATCH_DEBOUNCE_MS = 200;
const DEFAULT_TEXT_BYTES = 512 * 1024;
const MAX_TEXT_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** A larger text is not looked at by Search in files. */
const MAX_SEARCH_BYTES = 2 * 1024 * 1024;
const GIT_TIMEOUT_MS = 10_000;

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};
const BINARY_TYPES: Readonly<Record<string, string>> = {
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".tar": "application/x-tar",
  ".parquet": "application/vnd.apache.parquet",
  ".npy": "application/x-npy",
  ".h5": "application/x-hdf5",
};

type TreeResult = Methods["files.tree"]["result"];
type Entry = TreeResult["entries"][number];
type ReadResult = Methods["files.read"]["result"];
type Marker = NonNullable<Entry["status"]>;

export type WatchState = "active" | "unavailable" | "off";

export interface FilesServiceOptions {
  readonly projectDir: string;
  readonly changed: (paths: readonly string[]) => void;
  /** Default true. `false` never starts a watcher, which is not the same as unavailable. */
  readonly watch?: boolean;
  readonly watchFn?: typeof fsWatch;
}

const posix = (path: string) => path.split(sep).join("/");
const hiddenName = (name: string) => name.startsWith(".") || name === "node_modules";
/** The notes are in the hidden folder (ADR-0067 d.4); they and the tags suggested for them are what views follow in it. */
const isNote = (path: string) =>
  path.startsWith(`${layoutRelative("notes")}/`) || path === NOTE_SUGGESTIONS_FILE;
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

/** A path that names nothing, or something under a file, is simply not found. */
async function present<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (errno(error) === "ENOTDIR") throw new MethodError("not_found", "not found");
    throw error;
  }
}

interface GitStatus {
  readonly files: ReadonlyMap<string, Marker>;
  readonly newDirs: readonly string[];
  /** Every directory that contains a changed path. */
  readonly ancestors: ReadonlySet<string>;
}

const run = promisify(execFile);

const git = async (cwd: string, args: readonly string[]): Promise<string | undefined> =>
  (await gitBytes(cwd, args))?.toString("utf8");

async function gitBytes(cwd: string, args: readonly string[]): Promise<Buffer | undefined> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[name];
  try {
    const { stdout } = await run("git", [...args], {
      cwd,
      env,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 32 * 1024 * 1024,
      encoding: "buffer",
    });
    return stdout;
  } catch {
    // No git binary, not a work tree, too much output: all mean "no markers", none is an error.
    return undefined;
  }
}

/** `git status --porcelain=v1 -z` of the project, paths made relative to the project. */
async function gitStatus(root: string): Promise<GitStatus | undefined> {
  const where = await git(root, ["rev-parse", "--is-inside-work-tree", "--show-prefix"]);
  if (where === undefined) return undefined;
  const [inside, prefix = ""] = where.split("\n");
  if (inside !== "true") return undefined;
  const out = await git(root, [
    "status",
    "--porcelain=v1",
    "-z",
    "--no-renames",
    "--untracked-files=normal",
  ]);
  if (out === undefined) return undefined;
  const files = new Map<string, Marker>();
  const newDirs: string[] = [];
  const ancestors = new Set<string>();
  for (const record of out.split("\0")) {
    if (record.length < 4) continue;
    const code = record.slice(0, 2);
    let path = record.slice(3);
    if (code === "!!" || !path.startsWith(prefix)) continue;
    path = path.slice(prefix.length);
    const marker: Marker = code === "??" || code[0] === "A" ? "new" : "modified";
    if (path.endsWith("/")) {
      path = path.slice(0, -1);
      if (marker === "new") newDirs.push(path);
    } else files.set(path, marker);
    for (let cut = path.lastIndexOf("/"); cut > 0; cut = path.lastIndexOf("/", cut - 1))
      ancestors.add(path.slice(0, cut));
  }
  return { files, newDirs, ancestors };
}

function markerOf(status: GitStatus, path: string, kind: Entry["kind"]): Marker | undefined {
  if (status.newDirs.some((dir) => path === dir || path.startsWith(`${dir}/`))) return "new";
  const own = status.files.get(path);
  if (own !== undefined) return own;
  if (kind === "dir" && status.ancestors.has(path)) return "modified";
  return undefined;
}

const GENERATED_FIRST_LINE = "% Generated by the application";

/**
 * A file the build wrote: anything under a `kq-generated/` folder, or a `.bib` or `.tex` whose first line is the
 * application's mark (`GENERATED_MARK` in bibliography.ts, kq-preprocess.ts). Nothing else is called generated.
 */
async function isGenerated(root: string, path: string, absolute: string): Promise<boolean> {
  if (path.split("/").slice(0, -1).includes("kq-generated")) return true;
  if (!/\.(bib|tex)$/i.test(path)) return false;
  try {
    const handle = await open(absolute, "r");
    try {
      const buffer = Buffer.alloc(GENERATED_FIRST_LINE.length);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return buffer.toString("utf8", 0, bytesRead) === GENERATED_FIRST_LINE;
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

export function createFilesService(options: FilesServiceOptions) {
  const confine = (path: string): { root: string; target: string } => {
    if (path.includes("\0")) throw new InvalidParams("path must not contain a NUL byte");
    // Resolved per call: the harness check realpaths the root itself.
    const root = realpathSync(options.projectDir);
    // The application's folder is neither listed nor read as files (ADR-0067 d.7), by the path as written.
    refuseApplicationFolder(relative(root, resolve(root, path)));
    return { root, target: workspacePath(options.projectDir, path) };
  };

  async function tree(params: Methods["files.tree"]["params"]): Promise<TreeResult> {
    return domainAsync(() =>
      present(async () => {
        const { root, target } = confine(params.dir ?? ".");
        if (!(await lstat(target)).isDirectory())
          throw new MethodError("rejected", "not a directory");
        const status = await gitStatus(root);
        const entries: Entry[] = [];
        for (const dirent of await readdir(target, { withFileTypes: true })) {
          if (!params.includeHidden && hiddenName(dirent.name)) continue;
          // `includeHidden` shows the person's dot-files; the application's folder is never one of them.
          if (isInsideApplicationFolder(posix(relative(root, join(target, dirent.name))))) continue;
          // Symlinks are not listed: nothing in the view can lead out of the project.
          const kind = dirent.isDirectory() ? "dir" : dirent.isFile() ? "file" : undefined;
          if (kind === undefined) continue;
          const path = posix(relative(root, join(target, dirent.name)));
          const marker = status && markerOf(status, path, kind);
          const size = kind === "file" ? (await lstat(join(target, dirent.name))).size : undefined;
          const generated =
            kind === "file" && (await isGenerated(root, path, join(target, dirent.name)));
          entries.push({
            path,
            name: dirent.name,
            kind,
            ...(size === undefined ? {} : { size }),
            ...(marker ? { status: marker } : {}),
            ...(generated ? { generated: true as const } : {}),
          });
        }
        entries.sort(
          (a, b) =>
            Number(b.kind === "dir") - Number(a.kind === "dir") ||
            (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
        );
        return {
          entries,
          vcs: status ? "git" : "none",
          changed: status ? status.files.size + status.newDirs.length : 0,
        };
      }),
    );
  }

  /** The most entries one search looks at: a project folder can hold a whole data set. */
  const FIND_BUDGET = 50_000;
  const FIND_SKIPS = new Set(["node_modules", "__pycache__"]);

  /**
   * Every file the tree would list, nearest folders first, so a file at the top comes before its namesake in a deep one.
   * `undefined` at the end says that the project has more entries than a search looks at.
   */
  /** The text of a file in the last snapshot; nothing when it is not in one, or is not text. */
  async function snapshot({
    path,
  }: Methods["files.snapshot"]["params"]): Promise<Methods["files.snapshot"]["result"]> {
    const { root, target } = confine(path);
    const bytes = await gitBytes(root, ["show", `HEAD:./${relative(root, target)}`]);
    const text = bytes === undefined ? undefined : decodeText(bytes)?.text;
    return text === undefined ? {} : { text };
  }

  async function* everyFile(
    root: string,
  ): AsyncGenerator<{ path: string; name: string } | undefined> {
    const folders = ["."];
    let seen = 0;
    for (let at = 0; at < folders.length; at++) {
      const folder = join(root, folders[at] ?? ".");
      const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of entries) {
        if (++seen > FIND_BUDGET) return void (yield undefined);
        if (hiddenName(entry.name) || FIND_SKIPS.has(entry.name)) continue;
        const path = posix(relative(root, join(folder, entry.name)));
        if (isInsideApplicationFolder(path)) continue;
        if (entry.isDirectory()) folders.push(path);
        else if (entry.isFile()) yield { path, name: entry.name };
      }
    }
  }

  async function find(
    params: Methods["files.find"]["params"],
  ): Promise<Methods["files.find"]["result"]> {
    return domainAsync(async () => {
      const { root } = confine(".");
      const limit = Math.max(1, Math.min(params.limit ?? 20, 100));
      const words = params.query.toLowerCase().split(/\s+/).filter(Boolean);
      const found: { path: string; name: string }[] = [];
      for await (const file of everyFile(root)) {
        if (file === undefined) return { files: found, truncated: true };
        if (!words.every((word) => file.path.toLowerCase().includes(word))) continue;
        if (found.length === limit) return { files: found, truncated: true };
        found.push(file);
      }
      return { files: found, truncated: false };
    });
  }

  async function search(
    params: Methods["files.search"]["params"],
  ): Promise<Methods["files.search"]["result"]> {
    let pattern: RegExp;
    try {
      pattern = searchPattern(params);
    } catch {
      throw new InvalidParams("query: not a valid regular expression");
    }
    const wanted = onlyIn(params.only ?? "");
    if (wanted === undefined) throw new InvalidParams("only: not a list of files");
    const limit = Math.max(1, Math.min(params.limit ?? 500, 2000));
    return domainAsync(async () => {
      const { root } = confine(".");
      const files: Methods["files.search"]["result"]["files"][number][] = [];
      let matches = 0;
      for await (const file of everyFile(root)) {
        if (file === undefined) return { files, matches, truncated: true };
        if (!wanted(file.path)) continue;
        // What a name already says is bytes is not read at all.
        const type = mediaTypeOf(file.path);
        if (
          type !== undefined &&
          /^(image\/(?!svg)|audio|video|application\/(pdf|zip|gzip))/.test(type)
        )
          continue;
        const target = join(root, file.path);
        const stat = await lstat(target).catch(() => undefined);
        if (stat === undefined || stat.size > MAX_SEARCH_BYTES) continue;
        const text = await readFile(target).then(
          (bytes) => decodeText(bytes)?.text,
          () => undefined,
        );
        if (text === undefined) continue;
        const hits = searchLines(text, pattern, limit - matches);
        if (hits.length === 0) continue;
        const generated = await isGenerated(root, file.path, target);
        files.push({
          path: file.path,
          hits: hits.map(({ line, text, ranges }) => ({
            line,
            text,
            ranges: ranges.map(([from, to]): [number, number] => [from, to]),
          })),
          ...(generated ? { generated } : {}),
        });
        matches += hits.reduce((sum, hit) => sum + hit.ranges.length, 0);
        if (matches >= limit) return { files, matches, truncated: true };
      }
      return { files, matches, truncated: false };
    });
  }

  async function readHead(target: string, limit: number): Promise<Buffer> {
    const handle = await open(target, "r");
    try {
      const buffer = Buffer.alloc(limit);
      const { bytesRead } = await handle.read(buffer, 0, limit, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  async function hashFile(target: string): Promise<string> {
    const hash = createHash("sha256");
    const handle = await open(target, "r");
    try {
      for await (const chunk of handle.createReadStream()) hash.update(chunk as Buffer);
    } finally {
      await handle.close();
    }
    return `sha256:${hash.digest("hex")}`;
  }

  async function read(params: Methods["files.read"]["params"]): Promise<ReadResult> {
    const limit = params.maxBytes ?? DEFAULT_TEXT_BYTES;
    if (limit < 1 || limit > MAX_TEXT_BYTES)
      throw new InvalidParams(`maxBytes must be between 1 and ${MAX_TEXT_BYTES}`);
    return domainAsync(() =>
      present(async () => {
        const { target } = confine(params.path);
        const stat = await lstat(target);
        if (!stat.isFile()) throw new MethodError("rejected", "not a file");
        const bytes = stat.size;
        const ext = extname(target).toLowerCase();
        const binary = (mediaType?: string): ReadResult => ({
          kind: "binary",
          bytes,
          ...(mediaType === undefined ? {} : { mediaType }),
        });

        const imageType = IMAGE_TYPES[ext];
        if (imageType !== undefined) {
          if (bytes > MAX_IMAGE_BYTES) return binary(imageType);
          // Only ever a data URL for an <img>: an SVG's scripts do not run there.
          const data = (await readFile(target)).toString("base64");
          return {
            kind: "image",
            mediaType: imageType,
            dataUrl: `data:${imageType};base64,${data}`,
            bytes,
          };
        }
        if (ext === ".pdf") return { kind: "pdf", bytes, byteHash: await hashFile(target) };

        const truncated = bytes > limit;
        const text = decodeText(await readHead(target, limit), truncated)?.text;
        if (text === undefined) return binary(BINARY_TYPES[ext]);
        return { kind: "text", text, truncated };
      }),
    );
  }

  // One recursive watcher on the project; a platform without one just has no events.
  let state: WatchState = "off";
  let watcher: FSWatcher | undefined;
  let timer: NodeJS.Timeout | undefined;
  const pending = new Set<string>();

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    pending.clear();
    watcher?.close();
    watcher = undefined;
  };
  const flush = () => {
    timer = undefined;
    const paths = [...pending].sort();
    pending.clear();
    if (paths.length > 0 && watcher !== undefined) options.changed(paths);
  };

  if (options.watch !== false) {
    try {
      const root = realpathSync(options.projectDir);
      watcher = (options.watchFn ?? fsWatch)(
        root,
        { recursive: true, persistent: false },
        (_event, filename) => {
          if (filename === null || filename === undefined) return;
          const path = posix(String(filename));
          if (!isNote(path) && path.split("/").some(hiddenName)) return;
          pending.add(path);
          clearTimeout(timer);
          timer = setTimeout(flush, WATCH_DEBOUNCE_MS);
          timer.unref();
        },
      );
      watcher.on("error", () => {
        stop();
        state = "unavailable";
      });
      state = "active";
    } catch {
      watcher = undefined;
      state = "unavailable";
    }
  }

  return {
    tree,
    find,
    snapshot,
    search,
    read,
    get watch(): WatchState {
      return state;
    },
    async close(): Promise<void> {
      stop();
    },
  };
}
