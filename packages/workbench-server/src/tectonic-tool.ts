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
import { chmod, mkdir, open, readFile, rename, rm, rmdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, inflateRawSync } from "node:zlib";
import {
  assetOf,
  createDownloads,
  type InstallContext,
  overrideFrom as overrideEntry,
  type PinnedRelease,
  Refused,
  type ReleaseAsset,
  type ReleaseFacts,
  releaseFacts,
  shown,
  sizeOfTree,
  sweepPartials,
  type ToolTask,
} from "./managed-tool.js";
import { readVersion } from "./manuscript-build.js";

export type { ReleaseAsset, ToolTask };
export type TectonicRelease = PinnedRelease;

const MAX_PROGRAM_BYTES = 256 * 1024 * 1024;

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
  readonly emit?: (task: ToolTask) => void;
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

export function createTectonicTool(options: TectonicToolOptions) {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const env = options.env ?? {};
  const asset = options.asset ?? overrideFrom(env) ?? assetFor(platform, arch);
  const version = options.version ?? TECTONIC_RELEASE.version;
  const { home } = options;
  const programName = platform === "win32" ? "tectonic.exe" : "tectonic";
  const binDir = join(home, "bin");
  const cacheDir = join(home, "cache");
  const binary = join(binDir, programName);
  let known: { key: string; version: string | undefined } | undefined;

  /** Only the one executable is unpacked, into the partial folder, and then moved to its place in one rename. */
  async function install({ archivePath, partial, asset: wanted }: InstallContext): Promise<void> {
    const archive = await readFile(archivePath);
    const program =
      wanted.archive === "zip"
        ? programFromZip(archive, programName)
        : programFromTarGz(archive, programName);
    const unpacked = join(partial, programName);
    const out = await open(unpacked, "wx", 0o755);
    try {
      await out.write(program);
    } finally {
      await out.close();
    }
    await chmod(unpacked, 0o755);
    await mkdir(binDir, { recursive: true });
    await rename(unpacked, binary);
    known = undefined;
  }
  const downloads = createDownloads({
    tool: "tectonic",
    label: "Tectonic",
    idPrefix: "T",
    home,
    platform,
    arch,
    asset,
    install,
    ...(options.emit === undefined ? {} : { emit: options.emit }),
  });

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

    /** Deletes the program, the cache and any partial download, then the folder if nothing else is in it. */
    async remove(): Promise<void> {
      downloads.assertIdle();
      await rm(binDir, { recursive: true, force: true });
      await rm(cacheDir, { recursive: true, force: true });
      await sweepPartials(home);
      await rmdir(home).catch(() => undefined);
      known = undefined;
    },
  };
  return api;
}
export type TectonicTool = ReturnType<typeof createTectonicTool>;
