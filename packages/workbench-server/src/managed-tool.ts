/**
 * What every tool the application fetches and keeps has in common (the managed Tectonic of M0, LTeX+ of M8a, pixi; ADR-0066
 * second amendment, T2.4 "first-use fetch"). One pinned release per tool, and a download that:
 *
 * - runs only with the person's confirmation (`download` takes `consent: true`) and only for the pinned asset of this computer;
 * - follows redirects by hand (https only, or loopback http for a loopback start), counts the bytes, reports progress and the
 *   hosts it contacted, tells "cannot reach the host" (offline) from a transfer that began and broke;
 * - checks the size and the sha256 of the whole download before anything is unpacked;
 * - works in a `.partial-*` folder inside the tool's own folder (the same filesystem, so the last move is one rename) and
 *   leaves nothing behind when it fails or is cancelled. It is restartable: a failed fetch is started again from the
 *   beginning, and a partial left by a crash is swept at the start of the next one. It does not resume.
 *
 * What each tool does with the verified archive is its own `install`.
 */

import { createHash, randomBytes } from "node:crypto";
import { type FileHandle, lstat, mkdir, open, readdir, rm, rmdir, statfs } from "node:fs/promises";
import { join } from "node:path";
import type { MANAGED_TOOLS } from "./app-methods.js";
import { refusal, safeMessage } from "./errors.js";

export interface ReleaseAsset {
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly archive: "tar.gz" | "tar.zst" | "zip";
  /** The size of what is unpacked, when it was measured from the pinned asset; absent for a platform nobody measured. */
  readonly programBytes?: number;
}

export interface PinnedRelease {
  readonly version: string;
  /** By `<platform>-<arch>` as Node names them. */
  readonly assets: Readonly<Record<string, ReleaseAsset>>;
}

export type ManagedToolName = (typeof MANAGED_TOOLS)[number];

export interface ToolTask<Tool extends string = ManagedToolName> {
  readonly id: string;
  readonly kind: "managed_tool";
  readonly owner: "app";
  readonly state: "queued" | "running" | "done" | "failed" | "cancelled";
  readonly tool: Tool;
  /** Bytes fetched of bytes expected. */
  readonly progress?: { readonly done: number; readonly total: number };
  readonly error?: string;
  /** True when the failure was that the host could not be reached at all, as opposed to a transfer that began and broke. */
  readonly offline?: boolean;
  /** True when what arrived is not the file this version of the application expects (its size or its checksum); it was deleted. */
  readonly mismatch?: boolean;
  /** The host the download comes from, for the words around a failure. */
  readonly host?: string;
}

/** What a download would fetch, as a status reports it; absent when the release has no build for this computer. */
export interface ReleaseFacts {
  readonly version: string;
  readonly host: string;
  readonly bytes: number;
  readonly programBytes?: number;
}

/** The asset for a computer, or `undefined` for one the release has no build for. */
export function assetOf(
  release: PinnedRelease,
  platform: string,
  arch: string,
): ReleaseAsset | undefined {
  const key = `${platform}-${arch}`;
  return Object.hasOwn(release.assets, key) ? release.assets[key] : undefined;
}

export const isLoopback = (url: URL) =>
  url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");

/**
 * The release entry a test names in the server's environment variable `name` (JSON: `url`, `bytes`, `sha256`, optional `name`,
 * `archive`, `programBytes`), or `undefined` when there is none or it is not well formed. Only `https:` and `http://127.0.0.1`
 * are taken. The renderer cannot set it: the server reads its own process environment, which a page cannot reach.
 */
export function overrideFrom(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  fallbackName: string,
): ReleaseAsset | undefined {
  const raw = env[name];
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
    const programBytes = value.programBytes;
    return {
      name: typeof value.name === "string" ? value.name : fallbackName,
      url: url.href,
      bytes,
      sha256,
      archive: value.archive === "zip" || value.archive === "tar.zst" ? value.archive : "tar.gz",
      ...(typeof programBytes === "number" && Number.isInteger(programBytes) && programBytes > 0
        ? { programBytes }
        : {}),
    };
  } catch {
    return undefined;
  }
}

/** `more`: the bytes a tool fetches besides its asset. */
export const releaseFacts = (version: string, asset: ReleaseAsset | undefined, more = 0) =>
  asset === undefined
    ? {}
    : {
        release: {
          version,
          host: new URL(asset.url).hostname,
          bytes: asset.bytes + more,
          ...(asset.programBytes === undefined ? {} : { programBytes: asset.programBytes }),
        } satisfies ReleaseFacts,
      };

const MAX_REDIRECTS = 5;
const PROGRESS_INTERVAL_MS = 100;
const OFFLINE_CODES: ReadonlySet<string> = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ECONNREFUSED",
  "UND_ERR_CONNECT_TIMEOUT",
  "ETIMEDOUT",
]);

/** A refusal whose words are for the person: the message is shown as it is. */
export class Refused extends Error {}
/** What arrived is not the pinned file: its size or its checksum is another. */
export class Mismatch extends Refused {}
export const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
export const shown = (name: string) => JSON.stringify(name.slice(0, 80));

function codeOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const code = (current as NodeJS.ErrnoException).code;
    if (code !== undefined) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Whether a failure says that the host could not be reached at all: no name, no route or nobody listening. */
export const isOffline = (error: unknown): boolean => OFFLINE_CODES.has(codeOf(error) ?? "");

/** The bytes in a file or a tree, measured on disk (a symlink counts as itself, never as what it points to). */
export async function sizeOfTree(path: string): Promise<number> {
  const info = await lstat(path).catch(() => undefined);
  if (info === undefined) return 0;
  if (!info.isDirectory()) return info.size;
  let total = 0;
  for (const name of await readdir(path)) total += await sizeOfTree(join(path, name));
  return total;
}

/** Refuses what would fill the disk, before any of it is fetched. A disk that does not say is not refused. */
export async function assertRoom(
  folder: string,
  bytes: number,
  freeOf: (folder: string) => Promise<number> = async (at) => {
    const { bavail, bsize } = await statfs(at);
    return bavail * bsize;
  },
): Promise<void> {
  const free = await freeOf(folder).catch(() => Number.POSITIVE_INFINITY);
  if (free < bytes)
    throw new Refused(
      `This needs ${gigabytes(bytes)} of disk and there are ${gigabytes(free)} free. Nothing was downloaded.`,
    );
}

/** Deletes the partial downloads a crash or a failure may have left in a tool's folder. They are ours and they are nothing. */
export async function sweepPartials(home: string): Promise<void> {
  for (const name of await readdir(home).catch(() => [] as string[]))
    if (name.startsWith(".partial-")) await rm(join(home, name), { recursive: true, force: true });
}

export interface InstallContext {
  /** The verified download. */
  readonly archivePath: string;
  /** A fresh empty folder in the tool's own folder; it is deleted afterwards, whatever happens. */
  readonly partial: string;
  readonly asset: ReleaseAsset;
  readonly signal: AbortSignal;
  /** Says how many of the `more` bytes have arrived. */
  fetched(bytes: number): void;
}

export interface DownloadsOptions<Tool extends string = ManagedToolName> {
  readonly tool: Tool;
  /** The name the person reads: "Tectonic", "LTeX+". */
  readonly label: string;
  /** Makes the ids of this tool's tasks (`T-0001`, `L-0001`) different from every other tool's, for `tasks.list`. */
  readonly idPrefix: string;
  /** The tool's own folder, `<app data>/tools/<tool>`. */
  readonly home: string;
  readonly platform: string;
  readonly arch: string;
  readonly asset: ReleaseAsset | undefined;
  /** The bytes `install` fetches besides the asset; they count in the progress. */
  readonly more?: number;
  /** Unpacks and moves into place what was downloaded, or throws `Refused`. Nothing is left in `home` but what is kept. */
  install(context: InstallContext): Promise<void>;
  readonly emit?: (task: ToolTask<Tool>) => void;
}

interface Entry<Tool extends string> {
  task: ToolTask<Tool>;
  readonly controller: AbortController;
  done: Promise<void>;
}
export const active = (task: Pick<ToolTask, "state">) =>
  task.state === "queued" || task.state === "running";

/** The consent, the transfer, the checks and the tasks of one managed tool. */
export function createDownloads<Tool extends string = ManagedToolName>(
  options: DownloadsOptions<Tool>,
) {
  const { home, label, tool } = options;
  const entries = new Map<string, Entry<Tool>>();
  let counter = 0;
  /** The hosts the last download talked to, redirects included, for the person who wants to know. */
  let contacted: string[] = [];

  const publish = (entry: Entry<Tool>, change: Partial<ToolTask<Tool>>): void => {
    entry.task = { ...entry.task, ...change } as ToolTask<Tool>;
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

  async function run(entry: Entry<Tool>, wanted: ReleaseAsset): Promise<void> {
    const { signal } = entry.controller;
    const host = new URL(wanted.url).hostname;
    const partial = join(home, `.partial-${randomBytes(6).toString("hex")}`);
    let received = 0;
    const total = wanted.bytes + (options.more ?? 0);
    publish(entry, { state: "running", progress: { done: 0, total }, host });
    let file: FileHandle | undefined;
    try {
      await mkdir(home, { recursive: true });
      await sweepPartials(home);
      await mkdir(partial);
      await assertRoom(home, total + (wanted.programBytes ?? 0));
      if (signal.aborted) return void publish(entry, { state: "cancelled" });
      const response = await fetchAsset(wanted.url, signal).catch((error: unknown) => {
        if (error instanceof Refused || signal.aborted) throw error;
        const offline = isOffline(error);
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
            throw new Mismatch(
              `The download is larger than the ${wanted.bytes} bytes this version of the application expects. Nothing was installed.`,
            );
          hash.update(value);
          await file.write(value);
          const at = Date.now();
          if (at - last >= PROGRESS_INTERVAL_MS) {
            last = at;
            clearTimeout(trailing);
            trailing = undefined;
            publish(entry, { progress: { done: received, total } });
          } else if (trailing === undefined) {
            trailing = setTimeout(() => {
              trailing = undefined;
              last = Date.now();
              publish(entry, { progress: { done: received, total } });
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
        throw new Mismatch(
          `The download is smaller than the ${wanted.bytes} bytes this version of the application expects (${received}). Nothing was installed.`,
        );
      if (hash.digest("hex") !== wanted.sha256)
        throw new Mismatch(
          "The download does not match the checksum this version of the application expects. Nothing was installed.",
        );
      publish(entry, { progress: { done: received, total } });
      let told = 0;
      const fetched = (bytes: number) => {
        const at = Date.now();
        if (at - told < PROGRESS_INTERVAL_MS && wanted.bytes + bytes < total) return;
        told = at;
        publish(entry, { progress: { done: wanted.bytes + bytes, total } });
      };
      await options.install({ archivePath, partial, asset: wanted, signal, fetched });
      if (signal.aborted) return void publish(entry, { state: "cancelled" });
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
          ...(error instanceof Mismatch ? { mismatch: true } : {}),
        });
      }
    } finally {
      await file?.close().catch(() => undefined);
      await rm(partial, { recursive: true, force: true });
      // The folder this made is removed again when nothing was installed.
      await rmdir(home).catch(() => undefined);
    }
  }

  return {
    /** The hosts the last download contacted, redirects included. */
    hosts: () => [...contacted],
    isRunning: () => running() !== undefined,

    /** Starts the download. Without the person's confirmation nothing starts. */
    download(params: { consent: true }): { taskId: string } {
      if (params?.consent !== true)
        throw refusal(
          "confirmation_required",
          "downloading {label} needs the person's confirmation",
          {
            label,
          },
        );
      const asset = options.asset;
      if (asset === undefined)
        throw refusal("rejected", "this release of {label} has no build for {platform} {arch}", {
          label,
          platform: options.platform,
          arch: options.arch,
        });
      const existing = running();
      if (existing !== undefined) return { taskId: existing.task.id };
      const id = `${options.idPrefix}-${String(++counter).padStart(4, "0")}`;
      const entry: Entry<Tool> = {
        task: { id, kind: "managed_tool", owner: "app", state: "queued", tool },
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
      if (entry === undefined)
        throw refusal("not_found", "unknown task: {taskId}", { taskId: params.taskId });
      if (active(entry.task)) entry.controller.abort();
      return { taskId: params.taskId, state: entry.task.state };
    },

    list: (): ToolTask<Tool>[] => [...entries.values()].map((entry) => entry.task),

    /** The task once it has ended. */
    async wait(taskId: string): Promise<ToolTask<Tool>> {
      const entry = entries.get(taskId);
      if (entry === undefined) throw refusal("not_found", "unknown task: {taskId}", { taskId });
      await entry.done;
      return entry.task;
    },

    /** Refuses while a download runs: the person cancels it first. */
    assertIdle(): void {
      if (running() !== undefined)
        throw refusal("conflict", "a download of {label} is running: cancel it first", { label });
    },

    async close(): Promise<void> {
      for (const entry of entries.values()) entry.controller.abort();
      await Promise.all([...entries.values()].map((entry) => entry.done));
    },
  };
}
export type Downloads<Tool extends string = ManagedToolName> = ReturnType<
  typeof createDownloads<Tool>
>;
