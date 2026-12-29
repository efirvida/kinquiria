/**
 * The environment of the project, packed so that it can be made again on a computer with no internet (ADR-0087 decision 5):
 * `pixi-pack` puts the exact packages of the lock in one file that unpacks itself. pixi fetches that program, and the packages
 * that this computer does not have.
 *
 * A lock that was solved for this system alone is solved for the other one too, in a copy: the environment here stays as it is.
 */
import { existsSync, readFileSync } from "node:fs";
import { copyFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { explicitPackages } from "@kinquiria/harness";
import type { Environments } from "./environments.js";
import { refusal } from "./errors.js";

const PACKER = "pixi-pack=0.7.12";
/** What `uname -m` says, by the name conda gives it. */
export const PLATFORM_OF = { x86_64: "linux-64", aarch64: "linux-aarch64" } as const;
export type FarArch = keyof typeof PLATFORM_OF;

export interface EnvironmentToSend {
  readonly name: string;
  /** The first characters of the hash of its lock. */
  readonly lock: string;
  /** About how large it is packed, for a computer with Linux as most are; not known when it was not solved for one. */
  readonly bytes?: number;
}

/** The program that unpacks them there, which goes in the pack. */
const UNPACKER_BYTES = 12_000_000;

/** About what is sent for the packages of a lock on one system. */
export function packedBytes(lock: string, platform: string): number | undefined {
  const wanted = new Set(explicitPackages(lock, platform)?.split("\n").slice(2, -1));
  let bytes = 0;
  let counted = false;
  for (const line of lock.split(/\r?\n/)) {
    const address = /^- conda: (\S+)$/.exec(line)?.[1];
    if (address !== undefined) counted = wanted.has(address);
    const size = /^ {2}size: (\d+)$/.exec(line)?.[1];
    if (counted && size !== undefined) bytes += Number(size);
  }
  return bytes === 0 ? undefined : bytes + UNPACKER_BYTES;
}

export function createEnvironmentPacks(
  environments: Pick<
    Environments,
    "defaultEnvironment" | "directoryOf" | "locatePixi" | "runPixi" | "useMirror"
  >,
) {
  /** What it takes was counted from this lock: reading one takes long, and it is asked often. */
  let counted: { readonly lock: string; readonly bytes: number | undefined } | undefined;
  return {
    /** The environment that would be sent: the one that this project uses. */
    current(): EnvironmentToSend | undefined {
      const found = environments.defaultEnvironment();
      if (found?.lockDigest === undefined) return undefined;
      if (counted?.lock !== found.lockDigest) {
        const lock = readFileSync(join(environments.directoryOf(found.name), "pixi.lock"), "utf8");
        counted = { lock: found.lockDigest, bytes: packedBytes(lock, PLATFORM_OF.x86_64) };
      }
      const { bytes } = counted;
      return {
        name: found.name,
        lock: found.lockDigest,
        ...(bytes === undefined ? {} : { bytes }),
      };
    },
    /** Packs it in the empty folder `own`; the answer is the name of the file. */
    async pack(name: string, arch: FarArch, own: string, signal: AbortSignal): Promise<string> {
      const pixi = await environments.locatePixi();
      const from = environments.directoryOf(name);
      if (!pixi.found || !existsSync(join(from, "pixi.lock")))
        throw refusal("rejected", "The environment {name} is not ready on this computer.", {
          name,
        });
      for (const file of ["pixi.toml", "pixi.lock"])
        await copyFile(join(from, file), join(own, file));
      await environments.useMirror(own);
      const run = async (args: readonly string[]) => {
        const done = await environments.runPixi(pixi, args, { cwd: own, signal });
        signal.throwIfAborted();
        if (done.code === 0) return;
        // Its own words: the page says around them what they are about.
        const said = `${done.stderr}\n${done.stdout}`.trim().split("\n").slice(-6).join("\n");
        throw new Error(said === "" ? "?" : said);
      };
      const platform = PLATFORM_OF[arch];
      if (explicitPackages(readFileSync(join(own, "pixi.lock"), "utf8"), platform) === undefined)
        await run(["workspace", "platform", "add", "--no-install", platform]);
      const config = join(own, ".pixi", "config.toml");
      const file = "pack.sh";
      await run([
        "exec",
        "--spec",
        PACKER,
        "pixi-pack",
        "--create-executable",
        "--platform",
        platform,
        "--output-file",
        join(own, file),
        ...(existsSync(config) ? ["--config", config] : []),
        join(own, "pixi.toml"),
      ]);
      await stat(join(own, file));
      return file;
    },
  };
}
export type EnvironmentPacks = ReturnType<typeof createEnvironmentPacks>;
