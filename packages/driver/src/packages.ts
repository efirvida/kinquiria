import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";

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
}

// npm install scripts of third-party packages never run: installing only unpacks files.
const NPM_COMMAND = ["npm", "--ignore-scripts"];

const managers = new Map<string, { manager: DefaultPackageManager; settings: SettingsManager }>();

function manager(environment: PackageEnvironment) {
  return managerFor(environment).manager;
}

function managerFor(environment: PackageEnvironment) {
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
    manager: new DefaultPackageManager({ cwd: agentDir, agentDir, settingsManager: settings }),
    settings,
  };
  managers.set(agentDir, created);
  return created;
}

export function listPackages(environment: PackageEnvironment): InstalledPackage[] {
  return manager(environment)
    .listConfiguredPackages()
    .filter((p) => p.scope === "user")
    .map((p) => ({ source: p.source, installedPath: p.installedPath }));
}

/** A local package is loaded where it is; nothing is copied or run. */
export async function addLocalPackage(
  environment: PackageEnvironment,
  path: string,
): Promise<void> {
  const { manager: m, settings } = managerFor(environment);
  m.addSourceToSettings(path);
  await settings.flush();
}

/** Downloads the package into the app's own directory and records it. Never runs its install scripts. */
export async function installPackage(
  environment: PackageEnvironment,
  source: string,
): Promise<void> {
  const { manager: m, settings } = managerFor(environment);
  await m.installAndPersist(source);
  await settings.flush();
}

export async function removePackage(
  environment: PackageEnvironment,
  source: string,
): Promise<void> {
  const { manager: m, settings } = managerFor(environment);
  await m.remove(source);
  m.removeSourceFromSettings(source);
  await settings.flush();
}

/** One explicit request to the npm registry for Pi packages (those tagged `pi-package`). */
export async function searchRegistry(
  query: string,
  fetcher: typeof fetch = fetch,
): Promise<RegistryPackage[]> {
  const url = new URL("https://registry.npmjs.org/-/v1/search");
  url.searchParams.set("text", `keywords:pi-package ${query}`.trim());
  url.searchParams.set("size", "20");
  const response = await fetcher(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("The registry did not answer.");
  const body = (await response.json()) as {
    objects?: { package?: { name?: unknown; version?: unknown; description?: unknown } }[];
  };
  return (body.objects ?? []).flatMap((entry) => {
    const p = entry.package;
    return typeof p?.name === "string" && typeof p.version === "string"
      ? [
          {
            name: p.name,
            version: p.version,
            description: typeof p.description === "string" ? p.description.slice(0, 300) : "",
          },
        ]
      : [];
  });
}
