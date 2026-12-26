/**
 * The LTeX+ the application manages (M8a of Phase M, T2.4 "first-use fetch"): `ltex-ls-plus`, the maintained fork of LTeX, is the
 * grammar and spelling server of the manuscript editor. It is not shipped. When the person asks for it and confirms, the
 * application fetches one pinned release, the asset that bundles its own Java runtime, and keeps it in its own folder.
 *
 * - One pinned release (`LTEX_RELEASE`): the version, and for each platform the asset's name, URL, size and sha256 (GitHub
 *   publishes the sha256 of every asset; the real fetch on linux-x64 verified it). Nothing else is fetched, and nothing is
 *   fetched without the person's confirmation: `download` takes `consent: true`. The transfer, its checks and its tasks are
 *   `managed-tool.ts`, shared with Tectonic; the safe unpacking of a tree is `managed-tool-archive.ts`.
 * - The release is unpacked into a `.partial-*` folder inside the tool's own folder and its one top folder
 *   (`ltex-ls-plus-<version>`) is renamed into place at the end, so a failed or cancelled fetch leaves nothing.
 * - It is the tree the release ships, unchanged, with its JDK: `bin/ltex-ls-plus` starts it (`bin/ltex-ls-plus.bat` on
 *   Windows) and needs no Java on the computer. This unit installs it and says its state; running it is the next unit's.
 * - Licences: LTeX+ is MPL-2.0, LanguageTool LGPL-2.1+, the bundled OpenJDK GPL-2.0 with the Classpath exception (ADR-0069).
 * - The files live per computer in `<app data>/tools/ltex-plus/`, never inside a project.
 */
import { join } from "node:path";
import { LTEX_LANGUAGES, type LtexLanguage, languagesIn } from "./ltex-languages.js";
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
import type { TreeLimits } from "./managed-tool-archive.js";
import { createManagedTree } from "./managed-tree.js";

export type { ReleaseAsset, ToolTask };
export type LtexRelease = PinnedRelease;

const BASE = "https://github.com/ltex-plus/ltex-ls-plus/releases/download/19.0.0";
const asset = (name: string, bytes: number, sha256: string): ReleaseAsset => ({
  name,
  url: `${BASE}/${name}`,
  bytes,
  sha256,
  archive: name.endsWith(".zip") ? "zip" : "tar.gz",
});

/**
 * `ltex-ls-plus` 19.0.0, published 2026-11-23 (GitHub release API of `ltex-plus/ltex-ls-plus`, read 2026-12-09, a plain
 * unauthenticated request). The sizes and sha256 are the ones the API publishes for each asset; the linux-x64 asset was
 * also downloaded on the same day, and its sha256 and size are these. It holds one folder, `ltex-ls-plus-19.0.0`, with
 * `bin/`, `lib/` (172 jars), `jdk-21.0.10+7/` and the licence files. `programBytes` (on disk) is set only where the unpacked
 * tree was measured, by this tool itself.
 */
export const LTEX_RELEASE: LtexRelease = {
  version: "19.0.0",
  assets: {
    "linux-x64": {
      ...asset(
        "ltex-ls-plus-19.0.0-linux-x64.tar.gz",
        321007604,
        "17a8e662883c9e55bae1549c491cd09b8dafbabe7d2778f4461470f577a0d80b",
      ),
      programBytes: 353928604,
    },
    "linux-arm64": asset(
      "ltex-ls-plus-19.0.0-linux-aarch64.tar.gz",
      320101246,
      "bd3510582ef8ce5c12fdf3ebfe486e53da77d35cbd8b06650649cd82f570262a",
    ),
    "darwin-x64": asset(
      "ltex-ls-plus-19.0.0-mac-x64.tar.gz",
      318287250,
      "0cdd01ae4ccf9ef6869fb143a21b10cf27f6fbe25dd1f32d179e9e2065c6c998",
    ),
    "darwin-arm64": asset(
      "ltex-ls-plus-19.0.0-mac-aarch64.tar.gz",
      317090687,
      "9ad02da1bbbd784751ae18be7814013af9fb74539bdeebe5211acec4d2d85057",
    ),
    "win32-x64": asset(
      "ltex-ls-plus-19.0.0-windows-x64.zip",
      318290637,
      "d754234568443b1c93220bb34d09eded8ccab6db3e1c1655b932a252f5957a76",
    ),
    "win32-arm64": asset(
      "ltex-ls-plus-19.0.0-windows-aarch64.zip",
      316066313,
      "18c81f8f723d5c041317a7361b128767526213934a0bfd3471cb0c587482dc77",
    ),
  },
};

/** The asset for a computer, or `undefined` for one the release has no build for. */
export const assetFor = (platform: string, arch: string): ReleaseAsset | undefined =>
  assetOf(LTEX_RELEASE, platform, arch);

/** The variable by which a test points the server at a local release. It is read from the server's own environment only. */
export const RELEASE_OVERRIDE_ENV = "KINQUIRIA_TEST_LTEX_RELEASE";
export const overrideFrom = (
  env: Readonly<Record<string, string | undefined>>,
): ReleaseAsset | undefined => overrideEntry(env, RELEASE_OVERRIDE_ENV, "ltex-release");

export interface LtexStatus {
  readonly installed: boolean;
  readonly version?: string;
  /** The launcher: `<keptIn>/ltex-ls-plus-<version>/bin/ltex-ls-plus`. */
  readonly path?: string;
  /** What the tree takes on the disk, measured. */
  readonly diskBytes?: number;
  /**
   * The languages this installation can check (its `lib/` holds their modules), by LanguageTool code and name. With none
   * installed, those LTeX+ has: the language of the manuscripts can be chosen before.
   */
  readonly languages?: readonly { readonly code: string; readonly name: string }[];
  /** The tool's own folder. */
  readonly keptIn: string;
  /** What a download would fetch; absent when the release has no build for this computer. */
  readonly release?: ReleaseFacts;
}

export interface LtexToolOptions {
  /** `<app data>/tools/ltex-plus`. */
  readonly home: string;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  /** The release asset; default: the test override in `env`, else the pinned one for this computer. */
  readonly asset?: ReleaseAsset;
  readonly version?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly limits?: TreeLimits;
  /** What the ids of its tasks begin with, when two servers of the application list theirs together. Default `L`. */
  readonly idPrefix?: string;
  readonly emit?: (task: ToolTask) => void;
}

export function createLtexTool(options: LtexToolOptions) {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const env = options.env ?? {};
  const wanted = options.asset ?? overrideFrom(env) ?? assetFor(platform, arch);
  const version = options.version ?? LTEX_RELEASE.version;
  const { home } = options;
  const { present, ...tree } = createManagedTree({
    tool: "ltex-plus",
    label: "LTeX+",
    idPrefix: options.idPrefix ?? "L",
    home,
    platform,
    arch,
    asset: wanted,
    folder: `ltex-ls-plus-${version}`,
    folders: /^ltex-ls-plus-(\d[\w.+-]*)$/,
    program: ["bin", platform === "win32" ? "ltex-ls-plus.bat" : "ltex-ls-plus"],
    programName: "its launcher",
    ...(options.limits === undefined ? {} : { limits: options.limits }),
    ...(options.emit === undefined ? {} : { emit: options.emit }),
  });

  return {
    ...tree,
    home,
    /** The launcher, when it is in place; `undefined` otherwise. */
    launcher: async (): Promise<string | undefined> => (await present())?.program,

    async status(): Promise<LtexStatus> {
      const named = (languages: readonly LtexLanguage[]) =>
        languages.map(({ code, name }) => ({ code, name }));
      const base = { keptIn: home, ...releaseFacts(version, wanted) };
      const found = await present();
      if (found === undefined)
        return { installed: false, languages: named(LTEX_LANGUAGES), ...base };
      return {
        installed: true,
        version: found.version,
        path: found.program,
        diskBytes: await sizeOfTree(found.folder),
        languages: named(await languagesIn(join(found.folder, "lib"))),
        ...base,
      };
    },
  };
}
export type LtexTool = ReturnType<typeof createLtexTool>;
