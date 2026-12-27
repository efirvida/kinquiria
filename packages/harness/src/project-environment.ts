/**
 * The environment a project's results were made in, kept with the project (ADR-0061, amendment of 2026-12-27): the manifest and
 * the lock of pixi, so that another computer can make the same one. What a project received from another person says is read
 * as data: only the packages of conda-forge by name, version and address count, and a new manifest is written from them.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { layoutPath } from "@kinquiria/core";
import { writeWhole } from "@kinquiria/core/write-file";
import { parse } from "yaml";
import { ENVIRONMENT_NAME, PACKAGE_SPEC } from "./package-proposals.js";

const MANIFEST = "pixi.toml";
const LOCK = "pixi.lock";
const MAX_BYTES = 20 * 1024 * 1024;
const PLATFORM = /^[a-z0-9]+-[a-z0-9]+$/;
/** The address of one package of conda-forge. */
const FROM_FORGE =
  /^https:\/\/conda\.anaconda\.org\/conda-forge\/(?:noarch|[a-z0-9]+-[a-z0-9]+)\/[A-Za-z0-9._+-]+\.(?:conda|tar\.bz2)$/;

export interface ProjectEnvironment {
  readonly name: string;
  /** The first 8 characters of the sha256 of the lock, as an environment of this computer is told by. */
  readonly digest: string;
  readonly lock: string;
  /** What was asked for: `name` and `spec`, as the manifest has them. */
  readonly dependencies: readonly { readonly name: string; readonly spec: string }[];
  /** The systems the lock has exact versions for, and how many packages each has. */
  readonly platforms: Readonly<Record<string, number>>;
}

/** Why the environment kept in a project cannot be made: it is damaged, or takes packages from other places. */
export interface UnusableEnvironment {
  readonly problem: "unreadable" | "elsewhere";
}

export const lockDigest = (lock: string | Buffer): string =>
  createHash("sha256").update(lock).digest("hex").slice(0, 8);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const read = (projectDir: string, file: string): string | undefined => {
  try {
    const path = layoutPath(projectDir, "environmentCopy", file);
    return statSync(path).size > MAX_BYTES ? "" : readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};

/** The name and the packages of a manifest that pixi wrote for us; nothing when it says anything else. */
function manifestOf(
  text: string,
): Pick<ProjectEnvironment, "name" | "dependencies"> | UnusableEnvironment {
  let section = "";
  let name: string | undefined;
  const dependencies: { name: string; spec: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (line.startsWith("[")) {
      section = line;
      continue;
    }
    const [, key = "", value = ""] = /^"?([A-Za-z0-9._-]+)"?\s*=\s*(.+)$/.exec(line) ?? [];
    const plain = /^(["'])([^"']*)\1$/.exec(value)?.[2];
    if (section === "[workspace]" || section === "[project]") {
      if (key === "name") name = plain;
      if (key === "channels" && !/^\[\s*(["'])conda-forge\1\s*,?\s*\]$/.test(value))
        return { problem: "elsewhere" };
      continue;
    }
    // A package from a folder, an address or another index, a script to run: not something a project can ask for here.
    if (section !== "[dependencies]" || plain === undefined) return { problem: "elsewhere" };
    if (!PACKAGE_SPEC.test(key) || !/^[A-Za-z0-9.*<>=!~|, _+-]+$/.test(plain))
      return { problem: "unreadable" };
    dependencies.push({ name: key, spec: plain });
  }
  if (name === undefined || !ENVIRONMENT_NAME.test(name) || dependencies.length === 0)
    return { problem: "unreadable" };
  return { name, dependencies };
}

function platformsOf(lock: string): Record<string, number> | UnusableEnvironment {
  let value: unknown;
  try {
    value = parse(lock, { maxAliasCount: 0 });
  } catch {
    return { problem: "unreadable" };
  }
  const environments = isRecord(value) ? value.environments : undefined;
  const chosen = isRecord(environments) ? environments.default : undefined;
  const listed = isRecord(chosen) ? chosen.packages : undefined;
  const packages = isRecord(value) ? value.packages : undefined;
  if (!isRecord(environments) || !isRecord(listed) || !Array.isArray(packages))
    return { problem: "unreadable" };
  const fromForge = (one: unknown) =>
    isRecord(one) && typeof one.conda === "string" && FROM_FORGE.test(one.conda);
  if (Object.keys(environments).length !== 1 || !packages.every(fromForge))
    return { problem: "elsewhere" };
  const platforms: Record<string, number> = {};
  for (const [platform, all] of Object.entries(listed)) {
    if (!PLATFORM.test(platform) || !Array.isArray(all)) return { problem: "unreadable" };
    if (!all.every(fromForge)) return { problem: "elsewhere" };
    platforms[platform] = all.length;
  }
  return platforms;
}

/** The environment kept in a project; nothing when it has none. */
export function readProjectEnvironment(
  projectDir: string,
): ProjectEnvironment | UnusableEnvironment | undefined {
  const manifest = read(projectDir, MANIFEST);
  const lock = read(projectDir, LOCK);
  if (manifest === undefined && lock === undefined) return undefined;
  if (!manifest || !lock) return { problem: "unreadable" };
  const asked = manifestOf(manifest);
  if ("problem" in asked) return asked;
  const platforms = platformsOf(lock);
  if ("problem" in platforms) return platforms as UnusableEnvironment;
  return { ...asked, digest: lockDigest(lock), lock, platforms };
}

/** The exact packages of a lock for one system, as `conda list --explicit` says them; nothing when it has none for it. */
export function explicitPackages(lock: string, platform: string): string | undefined {
  const lines = lock.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `      ${platform}:`);
  if (start < 0) return undefined;
  const found: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const address = /^ {6}- conda: (\S+)$/.exec(line)?.[1];
    if (address === undefined) break;
    found.push(address);
  }
  return found.length === 0
    ? undefined
    : `# platform: ${platform}\n@EXPLICIT\n${found.join("\n")}\n`;
}

/** The digest of the lock kept in a project, without reading what it says. */
export function projectLockDigest(projectDir: string): string | undefined {
  const lock = read(projectDir, LOCK);
  return lock === undefined ? undefined : lockDigest(lock);
}

/** The manifest that makes an environment of a project on this computer: its packages, from conda-forge, for this system. */
export function manifestFor(
  environment: Pick<ProjectEnvironment, "dependencies">,
  name: string,
  platform: string,
): string {
  return [
    "[workspace]",
    'channels = ["conda-forge"]',
    `name = "${name}"`,
    `platforms = ["${platform}"]`,
    'version = "0.1.0"',
    "",
    "[tasks]",
    "",
    "[dependencies]",
    ...environment.dependencies.map((one) => `${one.name} = "${one.spec}"`),
    "",
  ].join("\n");
}

/** Keeps the manifest and the lock of an environment with the project, when they are not there already. */
export function keepProjectEnvironment(
  projectDir: string,
  files: { readonly manifest: string; readonly lock: string },
): void {
  for (const [file, text] of [
    [MANIFEST, files.manifest],
    [LOCK, files.lock],
  ] as const) {
    if (read(projectDir, file) === text) continue;
    mkdirSync(layoutPath(projectDir, "environmentCopy"), { recursive: true });
    writeWhole(layoutPath(projectDir, "environmentCopy", file), text);
  }
}
