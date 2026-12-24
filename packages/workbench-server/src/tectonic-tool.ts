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
import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { createManagedProgram } from "./managed-program.js";
import {
  assetOf,
  overrideFrom as overrideEntry,
  type PinnedRelease,
  type ReleaseAsset,
  type ReleaseFacts,
  releaseFacts,
  sizeOfTree,
  type ToolTask,
} from "./managed-tool.js";
import { readVersion } from "./manuscript-build.js";

export type { ReleaseAsset, ToolTask };
export type TectonicRelease = PinnedRelease;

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
export const assetFor = (platform: string, arch: string): ReleaseAsset | undefined =>
  assetOf(TECTONIC_RELEASE, platform, arch);

/** The variable by which a test points the server at a local release. It is read from the server's own environment only. */
export const RELEASE_OVERRIDE_ENV = "KINQUIRIA_TEST_TECTONIC_RELEASE";

/** The release entry a test names in `KINQUIRIA_TEST_TECTONIC_RELEASE`; see `managed-tool.ts`. */
export const overrideFrom = (
  env: Readonly<Record<string, string | undefined>>,
): ReleaseAsset | undefined => overrideEntry(env, RELEASE_OVERRIDE_ENV, "tectonic-release");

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
  readonly release?: ReleaseFacts;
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
  /** What the ids of its tasks begin with, when two servers of the application list theirs together. Default `T`. */
  readonly idPrefix?: string;
  readonly emit?: (task: ToolTask) => void;
}

// ---- the tool ----------------------------------------------------------------------------------------------------------

export function createTectonicTool(options: TectonicToolOptions) {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const env = options.env ?? {};
  const asset = options.asset ?? overrideFrom(env) ?? assetFor(platform, arch);
  const version = options.version ?? TECTONIC_RELEASE.version;
  const { home } = options;
  const cacheDir = join(home, "cache");
  const managed = createManagedProgram({
    tool: "tectonic",
    label: "Tectonic",
    idPrefix: options.idPrefix ?? "T",
    program: "tectonic",
    home,
    platform,
    arch,
    asset,
    ...(options.emit === undefined ? {} : { emit: options.emit }),
  });
  const { downloads } = managed;
  let known: { key: string; version: string | undefined } | undefined;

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
    binary: managed.binary,
    hosts: downloads.hosts,

    async status(): Promise<TectonicStatus> {
      const present = await api.binary();
      const base = { keptIn: home, cacheDir, ...releaseFacts(version, asset) };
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

    download: downloads.download,
    cancel: downloads.cancel,
    list: downloads.list,
    wait: downloads.wait,
    close: downloads.close,

    /** Deletes the package cache, which is this tool's own folder, and nothing else. */
    async clearCache(): Promise<{ freedBytes: number }> {
      const freedBytes = await sizeOfTree(cacheDir);
      await rm(cacheDir, { recursive: true, force: true });
      return { freedBytes };
    },

    /** Deletes the program, the package cache and any partial download. */
    async remove(): Promise<void> {
      await managed.remove([cacheDir]);
      known = undefined;
    },
  };
  return api;
}
export type TectonicTool = ReturnType<typeof createTectonicTool>;
