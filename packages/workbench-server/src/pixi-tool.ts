/**
 * The pixi the application manages (ADR-0061, amendment of 2026-12-23): when the person has none, the application may fetch
 * one release and keep it in `<app data>/tools/pixi/bin/`. One pinned release, nothing without the person's confirmation,
 * checked before it is unpacked. A pixi the person installed is used first and never touched (`findPixi`).
 */
import { createManagedProgram } from "./managed-program.js";
import {
  assetOf,
  overrideFrom,
  type PinnedRelease,
  type ReleaseAsset,
  type ReleaseFacts,
  releaseFacts,
  type ToolTask,
} from "./managed-tool.js";

const BASE = "https://github.com/prefix-dev/pixi/releases/download/v0.87.0";
/**
 * `v0.87.0`, published 2026-12-14 (GitHub release API, read 2026-12-23: sizes and sha256 of every asset; `programBytes` is
 * the size of the bare program of the same release). The linux-x64 archive was downloaded on the same day: its sha256 is
 * the one below and it holds one file, `pixi`.
 */
export const PIXI_RELEASE: PinnedRelease = {
  version: "0.87.0",
  assets: {
    "linux-x64": {
      name: "pixi-x86_64-unknown-linux-musl.tar.gz",
      url: `${BASE}/pixi-x86_64-unknown-linux-musl.tar.gz`,
      bytes: 34366042,
      sha256: "8b101f60fcd7a3792e5788f92477f9e5d77ab7aa57f30ab25e244fbf7bac6aa7",
      archive: "tar.gz",
      programBytes: 76195616,
    },
    "linux-arm64": {
      name: "pixi-aarch64-unknown-linux-musl.tar.gz",
      url: `${BASE}/pixi-aarch64-unknown-linux-musl.tar.gz`,
      bytes: 37295076,
      sha256: "d30d089b12d00802d01cb5c87a5a74b2259feee045b4fef75956249910c08f34",
      archive: "tar.gz",
      programBytes: 79934800,
    },
    "darwin-x64": {
      name: "pixi-x86_64-apple-darwin.tar.gz",
      url: `${BASE}/pixi-x86_64-apple-darwin.tar.gz`,
      bytes: 38594266,
      sha256: "e1c337222f6f89d53a49ac68c06588c399e83480369689393cf5209f857b1672",
      archive: "tar.gz",
      programBytes: 88365664,
    },
    "darwin-arm64": {
      name: "pixi-aarch64-apple-darwin.tar.gz",
      url: `${BASE}/pixi-aarch64-apple-darwin.tar.gz`,
      bytes: 30964722,
      sha256: "7883851c1e442d13745b3a1c83c18a760869e55519e6e85177c359faf48d29f1",
      archive: "tar.gz",
      programBytes: 65884544,
    },
    "win32-x64": {
      name: "pixi-x86_64-pc-windows-msvc.zip",
      url: `${BASE}/pixi-x86_64-pc-windows-msvc.zip`,
      bytes: 35460068,
      sha256: "1228849939ff63824c5747942f3b18afa6d8daca3803eab22e34f7e9a0587420",
      archive: "zip",
      programBytes: 92876568,
    },
    "win32-arm64": {
      name: "pixi-aarch64-pc-windows-msvc.zip",
      url: `${BASE}/pixi-aarch64-pc-windows-msvc.zip`,
      bytes: 37588898,
      sha256: "ebfac7275d5676497457d01de3726b0563da100b06e42e9019d6864dabe45a40",
      archive: "zip",
      programBytes: 89947928,
    },
  },
};

/** The variable by which a test points the server at a local release. It is read from the server's own environment only. */
export const PIXI_RELEASE_OVERRIDE_ENV = "KINQUIRIA_TEST_PIXI_RELEASE";

export interface PixiToolOptions {
  /** `<app data>/tools/pixi`. */
  readonly home: string;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  /** The release asset; default: the test override in `env`, else the pinned one for this computer. */
  readonly asset?: ReleaseAsset;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** What the ids of its tasks begin with, when two servers of the application list theirs together. Default `PX`. */
  readonly idPrefix?: string;
  readonly emit?: (task: ToolTask) => void;
}

export function createPixiTool(options: PixiToolOptions) {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const asset =
    options.asset ??
    overrideFrom(options.env ?? {}, PIXI_RELEASE_OVERRIDE_ENV, "pixi-release") ??
    assetOf(PIXI_RELEASE, platform, arch);
  const managed = createManagedProgram({
    tool: "pixi",
    label: "pixi",
    idPrefix: options.idPrefix ?? "PX",
    program: "pixi",
    home: options.home,
    platform,
    arch,
    asset,
    ...(options.emit === undefined ? {} : { emit: options.emit }),
  });
  const { downloads } = managed;
  return {
    path: managed.path,
    binary: managed.binary,
    /** What a download would fetch; empty when the release has no build for this computer. */
    release: (): { readonly release?: ReleaseFacts } => releaseFacts(PIXI_RELEASE.version, asset),
    download: downloads.download,
    cancel: downloads.cancel,
    list: downloads.list,
    wait: downloads.wait,
    close: downloads.close,
    remove: () => managed.remove(),
  };
}
export type PixiTool = ReturnType<typeof createPixiTool>;
