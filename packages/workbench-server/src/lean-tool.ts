/**
 * The Lean the application manages (ADR-0085): one pinned release of Lean and the compiled Mathlib of the same version, in the
 * application's own folder and only when the person asks for it.
 *
 * - Lean is the archive its project publishes, checked by its size and its sha256 as every managed tool is.
 * - Mathlib comes compiled from its own store, in thousands of small files, and Lean brings the program that unpacks them
 *   (`leantar`). Neither git nor Mathlib's tool, which would have to be compiled first, is needed. The files are named here
 *   and one digest covers them all, so nothing unpacked is other than what was tried.
 * - Everything goes in the one folder of the version, moved into place at the end: a failed or cancelled fetch leaves nothing.
 * - The C that Mathlib was compiled to (`build/ir`) is deleted: only who builds programs with it needs it.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { endTree, OWN_GROUP } from "@kinquiria/core/process-tree";
import type { LeanPlace } from "./lean-check.js";
import { MATHLIB_FILES } from "./lean-mathlib-files.js";
import {
  assetOf,
  type InstallContext,
  isOffline,
  Mismatch,
  overrideFrom,
  type PinnedRelease,
  Refused,
  type ReleaseAsset,
  type ReleaseFacts,
  releaseFacts,
  type ToolTask,
} from "./managed-tool.js";
import { createManagedTree } from "./managed-tree.js";

const BASE = "https://github.com/leanprover/lean4/releases/download/v4.37.1";
/** Lean and Mathlib unpacked, measured on Linux; the compiled Mathlib is the same on every system. */
const ON_DISK = 10_300_000_000;
const asset = (name: string, bytes: number, sha256: string): ReleaseAsset => ({
  name: `${name}.tar.zst`,
  url: `${BASE}/${name}.tar.zst`,
  bytes,
  sha256,
  archive: "tar.zst",
  programBytes: ON_DISK,
});

/** Lean 4.37.1: sizes and sha256 as GitHub publishes them for each file (read 2026-12-28). */
export const LEAN_RELEASE: PinnedRelease = {
  version: "4.37.1",
  assets: {
    "linux-x64": asset(
      "lean-4.37.1-linux",
      661235214,
      "dd354d8f12414de3ca9c53290c70c38f4272bd6d6c9b659da24fd3438873bea1",
    ),
    "linux-arm64": asset(
      "lean-4.37.1-linux_aarch64",
      663376354,
      "58a922df91f3ffb084639f0cacc2cf370716c520a41d26c2a4da7e22fc31078f",
    ),
    "darwin-x64": asset(
      "lean-4.37.1-darwin",
      700290143,
      "ec5de78c1ee5749b68de230e7181211d99ab79517b674d63f05ddeee94682b27",
    ),
    "darwin-arm64": asset(
      "lean-4.37.1-darwin_aarch64",
      690173677,
      "0df6123af7fc756bd9f5688afebf700f1bf6412d997e581b27e341afb45c8a75",
    ),
    "win32-x64": asset(
      "lean-4.37.1-windows",
      688151277,
      "a1e619c20898254ca487566410ff56fcaf896c8ce7e93a6dcd73119dcd66bdc1",
    ),
  },
};

export interface MathlibFiles {
  /** The folder of the store: a file is `<store>/<name>.ltar`. */
  readonly store: string;
  readonly names: readonly string[];
  readonly bytes: number;
  readonly digest: string;
}

/** The files of Mathlib this version of the application was tried with. */
export const pinnedMathlib = (): MathlibFiles => ({
  store: "https://cache.mathlib.org/mathlib4-master/f",
  names: Buffer.from(MATHLIB_FILES.names, "base64").toString("hex").match(/.{16}/g) as string[],
  bytes: MATHLIB_FILES.bytes,
  digest: MATHLIB_FILES.digest,
});

const TOGETHER = 16;
const TRIES = 3;

/** Fetches every file into `folder`, `TOGETHER` at a time, and checks them all with one digest. */
export async function fetchMathlib(
  files: MathlibFiles,
  folder: string,
  { signal, fetched }: Pick<InstallContext, "signal" | "fetched">,
): Promise<void> {
  const { host } = new URL(files.store);
  const sums = new Array<Buffer>(files.names.length);
  const failed = new AbortController();
  const stop = AbortSignal.any([signal, failed.signal]);
  let next = 0;
  let arrived = 0;
  const one = async (name: string): Promise<Buffer> => {
    for (let n = 1; ; n++)
      try {
        const response = await fetch(`${files.store}/${name}.ltar`, { signal: stop });
        if (response.ok) return Buffer.from(await response.arrayBuffer());
        await response.body?.cancel();
        throw new Refused(`${host} answered ${response.status} instead of a file of Mathlib.`);
      } catch (error) {
        if (stop.aborted) throw error;
        if (n < TRIES) continue;
        if (error instanceof Refused) throw error;
        throw isOffline(error)
          ? Object.assign(new Refused(`The application cannot reach ${host}.`), { offline: true })
          : new Refused(`The connection to ${host} closed.`);
      }
  };
  const worker = async () => {
    for (let at = next++; at < files.names.length; at = next++) {
      const name = files.names[at] as string;
      const body = await one(name);
      sums[at] = createHash("sha256").update(body).digest();
      await writeFile(join(folder, `${name}.ltar`), body);
      arrived += body.length;
      if (arrived > files.bytes) throw new Mismatch(WRONG);
      fetched(arrived);
    }
  };
  // The first that fails stops the others, and all have ended before the folder is deleted.
  const ended = await Promise.allSettled(
    Array.from({ length: TOGETHER }, () =>
      worker().catch((error: unknown) => {
        failed.abort(error);
        throw error;
      }),
    ),
  );
  if (ended.some(({ status }) => status === "rejected")) throw stop.reason;
  const digest = createHash("sha256").update(Buffer.concat(sums)).digest("hex");
  if (arrived !== files.bytes || digest !== files.digest) throw new Mismatch(WRONG);
}
const WRONG =
  "Mathlib does not match the checksum this version of the application expects. Nothing was installed.";

/** Unpacks the files with Lean's own program. */
const unpack = (
  leantar: string,
  names: readonly string[],
  from: string,
  into: string,
  signal: AbortSignal,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn(leantar, ["-x", "-C", into, "--jobs", "4", "-"], {
      ...OWN_GROUP,
      cwd: from,
      stdio: ["pipe", "ignore", "ignore"],
    });
    const stop = () => endTree(child.pid);
    signal.addEventListener("abort", stop, { once: true });
    const end = (error?: unknown) => {
      signal.removeEventListener("abort", stop);
      if (error === undefined) resolve();
      else reject(error);
    };
    child.stdin.on("error", () => undefined);
    child.once("error", end);
    child.once("close", (code) =>
      end(
        signal.aborted
          ? signal.reason
          : code === 0
            ? undefined
            : new Refused("Mathlib could not be unpacked. Nothing was installed."),
      ),
    );
    child.stdin.end(names.map((name) => `${join(from, `${name}.ltar`)}\n`).join(""));
  });

const MATHLIB = "mathlib";
/** The `build` folders in it: Mathlib's own, and that of each library it needs. */
async function builds(mathlib: string): Promise<string[]> {
  const packages = join(mathlib, ".lake", "packages");
  const names = await readdir(packages).catch(() => [] as string[]);
  return [mathlib, ...names.sort().map((name) => join(packages, name))].map((at) =>
    join(at, ".lake", "build"),
  );
}
export interface LeanStatus {
  readonly installed: boolean;
  readonly version?: string;
  readonly keptIn: string;
  readonly release?: ReleaseFacts;
}

export interface LeanToolOptions {
  /** `<app data>/tools/lean`. */
  readonly home: string;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  readonly asset?: ReleaseAsset;
  readonly mathlib?: MathlibFiles;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly idPrefix?: string;
  readonly emit?: (task: ToolTask) => void;
}

/** The one folder of the archive for a computer: `lean-4.37.1-linux`. */
export const LEAN_FOLDER = (
  platform: string = process.platform,
  arch: string = process.arch,
): string =>
  (assetOf(LEAN_RELEASE, platform, arch)?.name ?? `lean-${LEAN_RELEASE.version}-none`).replace(
    /\.tar\.zst$/,
    "",
  );

/** The variable by which a test points the server at a local release, which has no Mathlib. */
export const RELEASE_OVERRIDE_ENV = "KINQUIRIA_TEST_LEAN_RELEASE";

export function createLeanTool(options: LeanToolOptions) {
  const { home } = options;
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const { version } = LEAN_RELEASE;
  const override = overrideFrom(options.env ?? {}, RELEASE_OVERRIDE_ENV, "lean-release.tar.gz");
  const real = assetOf(LEAN_RELEASE, platform, arch);
  const wanted = options.asset ?? override ?? real;
  const none: MathlibFiles = { store: "", names: [], bytes: 0, digest: "" };
  const mathlib = options.mathlib ?? (wanted === real ? pinnedMathlib() : none);
  const exe = platform === "win32" ? ".exe" : "";
  const { present, ...tree } = createManagedTree({
    tool: "lean",
    label: "Lean",
    idPrefix: options.idPrefix ?? "LN",
    home,
    platform,
    arch,
    asset: wanted,
    more: mathlib.bytes,
    folder: LEAN_FOLDER(platform, arch),
    folders: /^lean-(\d+\.\d+\.\d+)-\w+$/,
    program: ["bin", `lean${exe}`],
    programName: "Lean",
    limits: { maxBytes: 6 * 1024 ** 3, maxEntries: 60_000 },
    ...(options.emit === undefined ? {} : { emit: options.emit }),
    async complete(folder, context) {
      const into = join(folder, MATHLIB);
      await mkdir(into);
      if (mathlib.names.length === 0) return;
      // The archive has been unpacked: its room is given back before Mathlib arrives.
      await rm(context.archivePath, { force: true });
      const from = join(context.partial, "mathlib");
      await mkdir(from);
      await fetchMathlib(mathlib, from, context);
      await unpack(join(folder, "bin", `leantar${exe}`), mathlib.names, from, into, context.signal);
      await rm(from, { recursive: true, force: true });
      for (const build of await builds(into))
        await rm(join(build, "ir"), { recursive: true, force: true });
    },
  });

  return {
    ...tree,
    home,
    /** Where Lean and its library are, for who runs it; `undefined` when it is not installed. */
    async place(): Promise<LeanPlace | undefined> {
      const found = await present();
      if (found === undefined) return undefined;
      return {
        root: found.folder,
        libraries: (await builds(join(found.folder, MATHLIB))).map((at) => join(at, "lib", "lean")),
      };
    },
    async status(): Promise<LeanStatus> {
      const found = await present();
      return {
        installed: found !== undefined,
        ...(found === undefined ? {} : { version: found.version }),
        keptIn: home,
        ...releaseFacts(version, wanted, mathlib.bytes),
      };
    },
  };
}
export type LeanTool = ReturnType<typeof createLeanTool>;
