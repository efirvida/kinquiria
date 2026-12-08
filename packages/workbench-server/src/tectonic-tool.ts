/**
 * The Tectonic the application manages (ADR-0066 second amendment of 2026-12-07, M0 of Phase M): when no LaTeX environment
 * is found, the person may have the application fetch one release of Tectonic and keep it in the application's own folder.
 *
 * - One pinned release (`TECTONIC_RELEASE`): the version, and for each platform the asset's name, URL, size and sha256.
 *   Nothing else is ever fetched, and nothing is fetched without the person's confirmation: `download` takes `consent: true`.
 * - The download goes to a temporary folder inside the tool's own folder (the same filesystem, so the last move is one
 *   atomic rename). The size and the sha256 are checked before anything is unpacked; only the one executable is unpacked
 *   (any other entry, an absolute path or a `..` refuses the archive); a failed or cancelled fetch leaves nothing behind.
 * - Tectonic keeps the LaTeX packages it fetches in a cache. The build points `TECTONIC_CACHE_DIR` at `cacheDir`, a folder of
 *   this tool's own, so clearing the cache and removing the tool delete only what the application made and never a cache the
 *   person shares with another Tectonic (`~/.cache/Tectonic`).
 * - The files live per computer in `<app data>/tools/tectonic/` (`bin/`, `cache/`), never inside a project.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  chmod,
  type FileHandle,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  stat,
} from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, inflateRawSync } from "node:zlib";
import { MethodError, safeMessage } from "./errors.js";
import { readVersion } from "./manuscript-build.js";

export interface ReleaseAsset {
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly archive: "tar.gz" | "zip";
  /** The size of the unpacked program, when it was measured from the pinned asset; absent for a platform nobody measured. */
  readonly programBytes?: number;
}

export interface TectonicRelease {
  readonly version: string;
  /** By `<platform>-<arch>` as Node names them. */
  readonly assets: Readonly<Record<string, ReleaseAsset>>;
}

const BASE = "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.17.0";
/**
 * `tectonic@0.17.0`, published 2026-07-27 (GitHub release API, read 2026-12-08). The linux-x64 asset was downloaded on
 * the same day: its sha256 is the one below and it holds one file, `tectonic`, of 26,401,904 bytes.
 */
export const TECTONIC_RELEASE: TectonicRelease = {
  version: "0.17.0",
  assets: {
    "linux-x64": {
      name: "tectonic-0.17.0-x86_64-unknown-linux-musl.tar.gz",
      url: `${BASE}/tectonic-0.17.0-x86_64-unknown-linux-musl.tar.gz`,
      bytes: 10151914,
      sha256: "8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7",
      archive: "tar.gz",
      programBytes: 26401904,
    },
    "linux-arm64": {
      name: "tectonic-0.17.0-aarch64-unknown-linux-musl.tar.gz",
      url: `${BASE}/tectonic-0.17.0-aarch64-unknown-linux-musl.tar.gz`,
      bytes: 9926834,
      sha256: "b10954a95404f3ab2328d2fa59a5ebab8e657f893fab096f98be8db7c0c979b8",
      archive: "tar.gz",
    },
    "darwin-x64": {
      name: "tectonic-0.17.0-x86_64-apple-darwin.tar.gz",
      url: `${BASE}/tectonic-0.17.0-x86_64-apple-darwin.tar.gz`,
      bytes: 21790177,
      sha256: "7c90ef5b6ddb1eb1937e4337add5237b79338e4b9676459fa91187d24d6cdf80",
      archive: "tar.gz",
    },
    "darwin-arm64": {
      name: "tectonic-0.17.0-aarch64-apple-darwin.tar.gz",
      url: `${BASE}/tectonic-0.17.0-aarch64-apple-darwin.tar.gz`,
      bytes: 21704674,
      sha256: "a3f1cac7c5678f01661a92212f58480ae3b0634115d880dbc59e2953ded45667",
      archive: "tar.gz",
    },
    "win32-x64": {
      name: "tectonic-0.17.0-x86_64-pc-windows-msvc.zip",
      url: `${BASE}/tectonic-0.17.0-x86_64-pc-windows-msvc.zip`,
      bytes: 21060223,
      sha256: "f61ce51f0b0ade1015b7de7ef368541c5424e9756ecbd0d7af97d6d48030845f",
      archive: "zip",
    },
  },
};

/** The asset for a computer, or `undefined` for one the release has no build for. */
export function assetFor(platform: string, arch: string): ReleaseAsset | undefined {
  return Object.hasOwn(TECTONIC_RELEASE.assets, `${platform}-${arch}`)
    ? TECTONIC_RELEASE.assets[`${platform}-${arch}`]
    : undefined;
}

/** The variable by which a test points the server at a local release. It is read from the server's own environment only. */
export const RELEASE_OVERRIDE_ENV = "KINQUIRIA_TEST_TECTONIC_RELEASE";

const isLoopback = (url: URL) =>
  url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");

/**
 * The release entry a test names in `KINQUIRIA_TEST_TECTONIC_RELEASE` (JSON: `url`, `bytes`, `sha256`, optional `name`,
 * `archive`), or `undefined` when there is none or it is not well formed. Only `https:` and `http://127.0.0.1` are taken.
 * The renderer cannot set it: the server reads its own process environment, which a page cannot reach.
 */
export function overrideFrom(
  env: Readonly<Record<string, string | undefined>>,
): ReleaseAsset | undefined {
  const raw = env[RELEASE_OVERRIDE_ENV];
  if (raw === undefined || raw === "") return undefined;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const url = new URL(String(value.url));
    if (url.protocol !== "https:" && !isLoopback(url)) return undefined;
    const sha256 = String(value.sha256);
    const bytes = value.bytes;
    if (
      !/^[0-9a-f]{64}$/.test(sha256) ||
      typeof bytes !== "number" ||
      !Number.isInteger(bytes) ||
      bytes <= 0
    )
      return undefined;
    return {
      name: typeof value.name === "string" ? value.name : "tectonic-release",
      url: url.href,
      bytes,
      sha256,
      archive: value.archive === "zip" ? "zip" : "tar.gz",
    };
  } catch {
    return undefined;
  }
}

export interface ToolTask {
  readonly id: string;
  readonly kind: "managed_tool";
  readonly owner: "app";
  readonly state: "queued" | "running" | "done" | "failed" | "cancelled";
  readonly tool: "tectonic";
  /** Bytes fetched of bytes expected. */
  readonly progress?: { readonly done: number; readonly total: number };
  readonly error?: string;
  /** True when the failure was that the host could not be reached at all, as opposed to a transfer that began and broke. */
  readonly offline?: boolean;
  /** The host the download comes from, for the words around a failure. */
  readonly host?: string;
}

export interface TectonicStatus {
  readonly installed: boolean;
  readonly version?: string;
  readonly path?: string;
  readonly programBytes?: number;
  readonly cacheBytes?: number;
  /** The tool's own folder. */
  readonly keptIn: string;
  readonly cacheDir: string;
  /** What a download would fetch; absent when the release has no build for this computer. */
  readonly release?: {
    readonly version: string;
    readonly host: string;
    readonly bytes: number;
    readonly programBytes?: number;
  };
}

export interface TectonicToolOptions {
  /** `<app data>/tools/tectonic`. */
  readonly home: string;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  /** The release asset; default: the test override in `env`, else the pinned one for this computer. */
  readonly asset?: ReleaseAsset;
  readonly version?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly emit?: (task: ToolTask) => void;
}

const MAX_PROGRAM_BYTES = 256 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const PROGRESS_INTERVAL_MS = 100;
const OFFLINE_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ECONNREFUSED",
  "UND_ERR_CONNECT_TIMEOUT",
  "ETIMEDOUT",
]);

class Refused extends Error {}
const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const shown = (name: string) => JSON.stringify(name.slice(0, 80));

function codeOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const code = (current as NodeJS.ErrnoException).code;
    if (code !== undefined) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

// ---- archives ----------------------------------------------------------------------------------------------------------

const cstring = (bytes: Buffer): string => {
  const end = bytes.indexOf(0);
  return bytes.subarray(0, end === -1 ? bytes.length : end).toString("utf8");
};

/** The program of a `.tar.gz` that holds exactly one regular file, named `expected`. */
export function programFromTarGz(archive: Buffer, expected: string): Buffer {
  const tar = gunzipSync(archive, { maxOutputLength: MAX_PROGRAM_BYTES + 4096 });
  const found: Buffer[] = [];
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = cstring(header.subarray(0, 100));
    const prefix = cstring(header.subarray(345, 500));
    const full = prefix === "" ? name : `${prefix}/${name}`;
    const type = String.fromCharCode(header[156] ?? 0);
    const sizeText = cstring(header.subarray(124, 136)).trim();
    const size = /^[0-7]+$/.test(sizeText) ? Number.parseInt(sizeText, 8) : Number.NaN;
    // The checksum counts the header with its own field read as spaces.
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (header[i] as number);
    if (
      !Number.isSafeInteger(size) ||
      size > MAX_PROGRAM_BYTES ||
      sum !== Number.parseInt(cstring(header.subarray(148, 156)).trim() || "x", 8)
    )
      throw new Refused(
        "The archive is damaged: a header in it cannot be read. Nothing was installed.",
      );
    if ((type !== "0" && type !== "\0") || full !== expected || found.length > 0)
      throw new Refused(
        `The archive has an entry this application will not unpack: ${shown(full)}. Only ${expected} is taken. Nothing was installed.`,
      );
    const body = tar.subarray(offset + 512, offset + 512 + size);
    if (body.length !== size)
      throw new Refused("The archive is damaged: it ends inside a file. Nothing was installed.");
    found.push(Buffer.from(body));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  const only = found[0];
  if (only === undefined)
    throw new Refused(`The archive does not hold ${expected}. Nothing was installed.`);
  return only;
}

/** The program of a `.zip` that holds exactly one file, named `expected`. */
export function programFromZip(archive: Buffer, expected: string): Buffer {
  let end = -1;
  for (let i = archive.length - 22; i >= Math.max(0, archive.length - 22 - 65535); i--)
    if (archive.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end === -1)
    throw new Refused("The archive is damaged: no directory in it. Nothing was installed.");
  const count = archive.readUInt16LE(end + 10);
  let at = archive.readUInt32LE(end + 16);
  let program: Buffer | undefined;
  for (let n = 0; n < count; n++) {
    if (at + 46 > archive.length || archive.readUInt32LE(at) !== 0x02014b50)
      throw new Refused(
        "The archive is damaged: a directory entry cannot be read. Nothing was installed.",
      );
    const method = archive.readUInt16LE(at + 10);
    const packed = archive.readUInt32LE(at + 20);
    const unpacked = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const extraLength = archive.readUInt16LE(at + 30);
    const commentLength = archive.readUInt16LE(at + 32);
    const local = archive.readUInt32LE(at + 42);
    const name = archive.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + extraLength + commentLength;
    if (name !== expected || program !== undefined || unpacked > MAX_PROGRAM_BYTES)
      throw new Refused(
        `The archive has an entry this application will not unpack: ${shown(name)}. Only ${expected} is taken. Nothing was installed.`,
      );
    if (local + 30 > archive.length || archive.readUInt32LE(local) !== 0x04034b50)
      throw new Refused(
        "The archive is damaged: a file header cannot be read. Nothing was installed.",
      );
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const data = archive.subarray(start, start + packed);
    if (method !== 0 && method !== 8)
      throw new Refused(
        "The archive uses a compression this application does not read. Nothing was installed.",
      );
    program =
      method === 0
        ? Buffer.from(data)
        : inflateRawSync(data, { maxOutputLength: MAX_PROGRAM_BYTES });
    if (program.length !== unpacked)
      throw new Refused(
        "The archive is damaged: a file is not the size it states. Nothing was installed.",
      );
  }
  if (program === undefined)
    throw new Refused(`The archive does not hold ${expected}. Nothing was installed.`);
  return program;
}

// ---- the tool ----------------------------------------------------------------------------------------------------------

async function sizeOfTree(path: string): Promise<number> {
  const info = await lstat(path).catch(() => undefined);
  if (info === undefined) return 0;
  if (!info.isDirectory()) return info.size;
  let total = 0;
  for (const name of await readdir(path)) total += await sizeOfTree(join(path, name));
  return total;
}

interface Entry {
  task: ToolTask;
  readonly controller: AbortController;
  done: Promise<void>;
}
const active = (task: ToolTask) => task.state === "queued" || task.state === "running";

export function createTectonicTool(options: TectonicToolOptions) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? {};
  const asset =
    options.asset ?? overrideFrom(env) ?? assetFor(platform, options.arch ?? process.arch);
  const version = options.version ?? TECTONIC_RELEASE.version;
  const { home } = options;
  const programName = platform === "win32" ? "tectonic.exe" : "tectonic";
  const binDir = join(home, "bin");
  const cacheDir = join(home, "cache");
  const binary = join(binDir, programName);
  const entries = new Map<string, Entry>();
  let counter = 0;
  let known: { key: string; version: string | undefined } | undefined;
  /** The hosts the last download talked to, redirects included, for the person who wants to know. */
  let contacted: string[] = [];

  const publish = (entry: Entry, change: Partial<ToolTask>): void => {
    entry.task = { ...entry.task, ...change } as ToolTask;
    options.emit?.(entry.task);
  };
  const running = () => [...entries.values()].find((entry) => active(entry.task));

  /** Opens the URL, following redirects by hand: each hop must be https (or loopback http for a loopback start). */
  async function fetchAsset(url: string, signal: AbortSignal): Promise<Response> {
    const first = new URL(url);
    contacted = [];
    let current = first;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(current.protocol === "https:" || (isLoopback(first) && isLoopback(current))))
        throw new Refused(
          `The server redirected the download to an address this application will not follow (${current.protocol}).`,
        );
      contacted.push(current.host);
      const response = await fetch(current, { redirect: "manual", signal });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => undefined);
        if (location === null) throw new Refused("The server redirected the download to nowhere.");
        current = new URL(location, current);
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        throw new Refused(`${current.hostname} answered ${response.status} instead of the file.`);
      }
      return response;
    }
    throw new Refused("The download was redirected too many times.");
  }

  async function run(entry: Entry, wanted: ReleaseAsset): Promise<void> {
    const { signal } = entry.controller;
    const host = new URL(wanted.url).hostname;
    const partial = join(home, `.partial-${randomBytes(6).toString("hex")}`);
    let received = 0;
    publish(entry, { state: "running", progress: { done: 0, total: wanted.bytes }, host });
    let file: FileHandle | undefined;
    try {
      await mkdir(home, { recursive: true });
      // A crash may have left a partial download: it is ours and it is nothing.
      for (const name of await readdir(home))
        if (name.startsWith(".partial-"))
          await rm(join(home, name), { recursive: true, force: true });
      await mkdir(partial);
      if (signal.aborted) return void publish(entry, { state: "cancelled" });
      const response = await fetchAsset(wanted.url, signal).catch((error: unknown) => {
        if (error instanceof Refused || signal.aborted) throw error;
        const offline = OFFLINE_CODES.has(codeOf(error) ?? "");
        throw Object.assign(
          new Refused(
            offline
              ? `The application cannot reach ${host}.`
              : `The connection to ${host} failed: ${safeMessage(error, "unknown error")}`,
          ),
          { offline },
        );
      });
      const body = response.body;
      if (body === null) throw new Refused(`${host} sent an empty answer.`);
      const archivePath = join(partial, "asset");
      file = await open(archivePath, "wx");
      const hash = createHash("sha256");
      let last = 0;
      // A transfer that stalls must still show the bytes that did arrive: what the throttle held back goes out later.
      let trailing: NodeJS.Timeout | undefined;
      const reader = body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.length;
          if (received > wanted.bytes)
            throw new Refused(
              `The download is larger than the ${wanted.bytes} bytes this version of the application expects. Nothing was installed.`,
            );
          hash.update(value);
          await file.write(value);
          const at = Date.now();
          if (at - last >= PROGRESS_INTERVAL_MS) {
            last = at;
            clearTimeout(trailing);
            trailing = undefined;
            publish(entry, { progress: { done: received, total: wanted.bytes } });
          } else if (trailing === undefined) {
            trailing = setTimeout(() => {
              trailing = undefined;
              last = Date.now();
              publish(entry, { progress: { done: received, total: wanted.bytes } });
            }, PROGRESS_INTERVAL_MS);
          }
        }
      } catch (error) {
        if (signal.aborted || error instanceof Refused) throw error;
        throw new Refused(
          `The connection to ${host} closed after ${Math.round(received / 1e6)} of ${megabytes(wanted.bytes)}.`,
        );
      } finally {
        clearTimeout(trailing);
        reader.releaseLock();
      }
      await file.close();
      file = undefined;
      // Verified before anything is unpacked.
      if (received !== wanted.bytes)
        throw new Refused(
          `The download is smaller than the ${wanted.bytes} bytes this version of the application expects (${received}). Nothing was installed.`,
        );
      if (hash.digest("hex") !== wanted.sha256)
        throw new Refused(
          "The download does not match the checksum this version of the application expects. Nothing was installed.",
        );
      publish(entry, { progress: { done: received, total: wanted.bytes } });
      const archive = await readFile(archivePath);
      const program =
        wanted.archive === "zip"
          ? programFromZip(archive, programName)
          : programFromTarGz(archive, programName);
      const unpacked = join(partial, programName);
      await (async () => {
        const out = await open(unpacked, "wx", 0o755);
        try {
          await out.write(program);
        } finally {
          await out.close();
        }
      })();
      await chmod(unpacked, 0o755);
      await mkdir(binDir, { recursive: true });
      await rename(unpacked, binary);
      known = undefined;
      publish(entry, { state: "done" });
    } catch (error) {
      if (signal.aborted) publish(entry, { state: "cancelled" });
      else {
        const offline = (error as { offline?: boolean }).offline === true;
        publish(entry, {
          state: "failed",
          error:
            error instanceof Refused ? error.message : safeMessage(error, "the download failed"),
          ...(offline ? { offline: true } : {}),
        });
      }
    } finally {
      await file?.close().catch(() => undefined);
      await rm(partial, { recursive: true, force: true });
      // The folder this made is removed again when nothing was installed.
      await rmdir(home).catch(() => undefined);
    }
  }

  async function version_(path: string): Promise<string | undefined> {
    const info = await stat(path);
    const key = `${info.size}:${info.mtimeMs}`;
    if (known?.key === key) return known.version;
    const text = await readVersion(path, env);
    const found = text === undefined ? undefined : /^\s*Tectonic\s+(\S+)/m.exec(text)?.[1];
    known = { key, version: found };
    return found;
  }

  const api = {
    home,
    cacheDir,
    /** The program, when it is in place; `undefined` otherwise. */
    binary: async (): Promise<string | undefined> =>
      (await stat(binary).then(
        (info) => info.isFile(),
        () => false,
      ))
        ? binary
        : undefined,
    /** The hosts the last download contacted, redirects included. */
    hosts: () => [...contacted],

    async status(): Promise<TectonicStatus> {
      const present = await api.binary();
      const base = {
        keptIn: home,
        cacheDir,
        ...(asset === undefined
          ? {}
          : {
              release: {
                version,
                host: new URL(asset.url).hostname,
                bytes: asset.bytes,
                ...(asset.programBytes === undefined ? {} : { programBytes: asset.programBytes }),
              },
            }),
      };
      if (present === undefined) return { installed: false, ...base };
      const found = await version_(present);
      return {
        installed: true,
        path: present,
        ...(found === undefined ? {} : { version: found }),
        programBytes: (await stat(present)).size,
        cacheBytes: await sizeOfTree(cacheDir),
        ...base,
      };
    },

    /** Starts the download. Without the person's confirmation nothing starts. */
    download(params: { consent: true }): { taskId: string } {
      if (params?.consent !== true)
        throw new MethodError(
          "confirmation_required",
          "downloading Tectonic needs the person's confirmation",
        );
      if (asset === undefined)
        throw new MethodError(
          "rejected",
          `this release of Tectonic has no build for ${platform} ${options.arch ?? process.arch}`,
        );
      const existing = running();
      if (existing !== undefined) return { taskId: existing.task.id };
      const id = `T-${String(++counter).padStart(4, "0")}`;
      const entry: Entry = {
        task: { id, kind: "managed_tool", owner: "app", state: "queued", tool: "tectonic" },
        controller: new AbortController(),
        done: Promise.resolve(),
      };
      entries.set(id, entry);
      options.emit?.(entry.task);
      // The answer to the request that started it goes out before any work.
      entry.done = new Promise<void>((resolve) => setImmediate(resolve)).then(() =>
        run(entry, asset),
      );
      return { taskId: id };
    },

    cancel(params: { taskId: string }): { taskId: string; state: ToolTask["state"] } {
      const entry = entries.get(params.taskId);
      if (entry === undefined) throw new MethodError("not_found", `unknown task: ${params.taskId}`);
      if (active(entry.task)) entry.controller.abort();
      return { taskId: params.taskId, state: entry.task.state };
    },

    list: (): ToolTask[] => [...entries.values()].map((entry) => entry.task),

    /** The task once it has ended. */
    async wait(taskId: string): Promise<ToolTask> {
      const entry = entries.get(taskId);
      if (entry === undefined) throw new MethodError("not_found", `unknown task: ${taskId}`);
      await entry.done;
      return entry.task;
    },

    /** Deletes the package cache, which is this tool's own folder, and nothing else. */
    async clearCache(): Promise<{ freedBytes: number }> {
      const freedBytes = await sizeOfTree(cacheDir);
      await rm(cacheDir, { recursive: true, force: true });
      return { freedBytes };
    },

    /** Deletes the program, the cache and any partial download, then the folder if nothing else is in it. */
    async remove(): Promise<void> {
      if (running() !== undefined)
        throw new MethodError("conflict", "a download of Tectonic is running: cancel it first");
      await rm(binDir, { recursive: true, force: true });
      await rm(cacheDir, { recursive: true, force: true });
      for (const name of await readdir(home).catch(() => [] as string[]))
        if (name.startsWith(".partial-"))
          await rm(join(home, name), { recursive: true, force: true });
      await rmdir(home).catch(() => undefined);
      known = undefined;
    },

    async close(): Promise<void> {
      for (const entry of entries.values()) entry.controller.abort();
      await Promise.all([...entries.values()].map((entry) => entry.done));
    },
  };
  return api;
}
export type TectonicTool = ReturnType<typeof createTectonicTool>;
