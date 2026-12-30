import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import type { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { pi } from "./pi.js";
import { inChild } from "./plugins-child.js";

/** The app's own Pi environment: packages live in `agentDir`, never in a Pi that belongs to someone else. */
export interface PackageEnvironment {
  agentDir: string;
}

export interface InstalledPackage {
  /** Pi's package source: `npm:name`, or the absolute path of a local package. */
  source: string;
  /** Where it is installed on disk; absent when not installed yet. */
  installedPath: string | undefined;
}

export interface RegistryPackage {
  name: string;
  version: string;
  description: string;
  /** Whether it adds models; absent when that could not be known. */
  addsModels?: boolean;
}

/**
 * npm comes with the application and runs on its own Node, so nobody needs to have either. Install scripts of the packages
 * never run: installing only unpacks files.
 */
const NPM_COMMAND = [
  process.execPath,
  fileURLToPath(new URL("bin/npm-cli.js", import.meta.resolve("npm/package.json"))),
  "--ignore-scripts",
  // A registry that does not answer is said soon: npm would try for more than a minute.
  "--fetch-retries=1",
  "--fetch-retry-mintimeout=2000",
];

const managers = new Map<string, { manager: DefaultPackageManager; settings: SettingsManager }>();

async function manager(environment: PackageEnvironment) {
  return (await managerFor(environment)).manager;
}

async function managerFor(environment: PackageEnvironment) {
  const { DefaultPackageManager, SettingsManager } = await pi();
  const { agentDir } = environment;
  const existing = managers.get(agentDir);
  if (existing) return existing;
  mkdirSync(agentDir, { recursive: true, mode: 0o700 });
  const file = join(agentDir, "settings.json");
  const current = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>)
    : {};
  if (JSON.stringify(current.npmCommand) !== JSON.stringify(NPM_COMMAND))
    writeFileSync(file, `${JSON.stringify({ ...current, npmCommand: NPM_COMMAND }, null, 2)}\n`, {
      mode: 0o600,
    });
  // The agent directory doubles as the working directory so no project's own `.pi` is ever read.
  const settings = SettingsManager.create(agentDir, agentDir);
  const created = {
    manager: new DefaultPackageManager({
      cwd: agentDir,
      agentDir,
      settingsManager: settings,
      // What npm says of a failure goes into the error, and not to a terminal that nobody sees.
      commandOutput: "capture",
    }),
    settings,
  };
  managers.set(agentDir, created);
  return created;
}

export async function listPackages(environment: PackageEnvironment): Promise<InstalledPackage[]> {
  return (await manager(environment))
    .listConfiguredPackages()
    .filter((p) => p.scope === "user")
    .map((p) => ({ source: p.source, installedPath: p.installedPath }));
}

/** A local package is loaded where it is; nothing is copied or run. */
export async function addLocalPackage(
  environment: PackageEnvironment,
  path: string,
): Promise<void> {
  const { manager: m, settings } = await managerFor(environment);
  m.addSourceToSettings(path);
  await settings.flush();
}

/** Downloads the package into the app's own directory and records it, or takes it out. For the child process only. */
export async function changePackageInProcess(
  { agentDir, source }: PackageEnvironment & { source: string },
  change: "install" | "remove",
): Promise<void> {
  const { manager: m, settings } = await managerFor({ agentDir });
  if (change === "install") await m.installAndPersist(source);
  else {
    await m.remove(source);
    m.removeSourceFromSettings(source);
  }
  await settings.flush();
}

/** npm needs a process that behaves as plain Node, and what it changes on disk is read again after. */
async function changePackage(
  environment: PackageEnvironment,
  source: string,
  change: "install" | "remove",
): Promise<void> {
  await managerFor(environment);
  try {
    await inChild(change, { ...environment, source }, 10 * 60_000);
  } finally {
    managers.delete(environment.agentDir);
  }
}
export const installPackage = (environment: PackageEnvironment, source: string): Promise<void> =>
  changePackage(environment, source, "install");
export const removePackage = (environment: PackageEnvironment, source: string): Promise<void> =>
  changePackage(environment, source, "remove");

/** The registry npm uses: the public one, or that of the person's network. */
const registry = (): string =>
  (process.env.npm_config_registry ?? "https://registry.npmjs.org/").replace(/\/*$/, "/");
/** A package larger than this is not read to know what it adds. */
const MOST_BYTES = 4_000_000;
const READ_AT_ONCE = 10;
/** What was read once: a version of a package never changes. */
const known = new Map<string, boolean>();

/**
 * Whether the code of a package adds models: Pi has two calls for it, and their names survive any bundler. The file is read as
 * text in memory; nothing is unpacked nor run. Nothing is said of a package that could not be read.
 */
async function addsModels(
  name: string,
  version: string,
  fetcher: typeof fetch,
  signal: AbortSignal,
): Promise<boolean | undefined> {
  try {
    const about = await fetcher(new URL(`${name.replace("/", "%2f")}/${version}`, registry()), {
      headers: { accept: "application/json" },
      signal,
    });
    const { dist } = (await about.json()) as { dist?: { tarball?: unknown } };
    if (typeof dist?.tarball !== "string") return undefined;
    const file = await fetcher(dist.tarball, { signal });
    if (!file.ok || Number(file.headers.get("content-length") ?? 0) > MOST_BYTES) {
      await file.body?.cancel();
      return undefined;
    }
    const packed = Buffer.from(await file.arrayBuffer());
    if (packed.length > MOST_BYTES) return undefined;
    const text = gunzipSync(packed, { maxOutputLength: 20 * MOST_BYTES });
    return text.includes("registerProvider") || text.includes("registerNativeProvider");
  } catch {
    return undefined;
  }
}

/** One explicit request to the npm registry for Pi packages (those tagged `pi-package`). */
export async function searchRegistry(
  query: string,
  fetcher: typeof fetch = fetch,
): Promise<RegistryPackage[]> {
  const url = new URL("-/v1/search", registry());
  // Most packages of Pi are not about models: with nothing to look for, the word that those have.
  url.searchParams.set("text", `keywords:pi-package ${query || "provider"}`);
  url.searchParams.set("size", "40");
  const response = await fetcher(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("The registry did not answer.");
  const body = (await response.json()) as {
    objects?: { package?: { name?: unknown; version?: unknown; description?: unknown } }[];
  };
  const found = (body.objects ?? []).flatMap(({ package: p }): RegistryPackage[] =>
    typeof p?.name === "string" && typeof p.version === "string"
      ? [
          {
            name: p.name,
            version: p.version,
            description: typeof p.description === "string" ? p.description.slice(0, 300) : "",
          },
        ]
      : [],
  );
  const signal = AbortSignal.timeout(20_000);
  const queue = found.values();
  await Promise.all(
    Array.from({ length: READ_AT_ONCE }, async () => {
      for (const one of queue) {
        const key = `${one.name}@${one.version}`;
        const adds = known.get(key) ?? (await addsModels(one.name, one.version, fetcher, signal));
        if (adds === undefined) continue;
        known.set(key, adds);
        one.addsModels = adds;
      }
    }),
  );
  return found;
}
