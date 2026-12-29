import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { CatalogEntry } from "@kinquiria/driver/catalog";
import { InvalidParams, refusal } from "./errors.js";
import { inTurn } from "./in-turn.js";
import type { Methods } from "./methods.js";
import { detectPlugins } from "./plugins-detect.js";

type Row = Methods["plugins.list"]["result"]["plugins"][number];
type Loaded = { entries: CatalogEntry[]; errors: { path: string; message: string }[] };

/** The app's own Pi packages: installed, added and loaded only inside the app's environment. */
export interface PackagePort {
  /** Whether anything is installed, without loading Pi. */
  any(): boolean;
  list(): Promise<{ source: string; installedPath: string | undefined }[]>;
  addLocal(path: string): Promise<void>;
  install(source: string): Promise<void>;
  remove(source: string): Promise<void>;
  search(
    query: string,
  ): Promise<{ name: string; version: string; description: string; addsModels?: boolean }[]>;
  /** Loads these installed packages and reports the providers they register. Runs the packages' code. */
  load(paths: readonly string[]): Promise<Loaded>;
}

const NPM_NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
const npmName = (source: string) => source.replace(/^npm:/, "").replace(/(?<=.)@[^@/]*$/, "");

/** A person-readable name: the package's own name, else the file's. Never the path. */
export function pluginName(source: string, installedPath: string | undefined): string {
  if (source.startsWith("npm:")) return npmName(source);
  let dir = installedPath ?? source;
  try {
    if (!statSync(dir).isDirectory()) dir = dirname(dir);
  } catch {
    return "Plugin";
  }
  for (let depth = 0; depth < 6; depth++) {
    try {
      const name = (
        JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: unknown }
      ).name;
      if (typeof name === "string" && name) return name;
    } catch {
      /* no package.json here */
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return basename(installedPath ?? source).replace(/\.[a-z]+$/i, "");
}

/** Why npm did not install a package, in words. */
function notInstalled(error: unknown): Error {
  // What npm said comes after the command, which has paths of this computer.
  const said = (error instanceof Error ? error.message : String(error)).replace(
    /^.*? failed with (code \S+)(?::\n|$)/s,
    "npm ended with $1. ",
  );
  if (/\bE404\b/.test(said))
    return refusal("rejected", "It was not installed: the registry has no package with this name.");
  if (/\b(ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENETUNREACH)\b/.test(said))
    return refusal("rejected", "It was not installed: the registry did not answer. Try again.");
  if (/\bENOSPC\b/.test(said))
    return refusal("rejected", "It was not installed: there is no space left on the disk.");
  if (/\b(EACCES|EPERM|EROFS)\b/.test(said))
    return refusal(
      "rejected",
      "It was not installed: this computer does not let the application write in its own folder.",
    );
  const reason =
    /npm error (?!(?:code|syscall|path|dest|errno)\b)(?:notarget )?(.+)/.exec(said)?.[1] ??
    said.split("\n")[0] ??
    "";
  return refusal("rejected", "It was not installed: {reason}", {
    // No path of this computer, which npm writes in some of them.
    reason: reason.replace(/(?<![\w:/])(?:\/|[A-Z]:\\)[^\s'"]+/g, "…").slice(0, 200),
  });
}

/** Plugins of the app, global to the user. Only these are ever loaded. */
export function createPluginsService(options: {
  port: PackagePort;
  /** Environment for detection (PATH). */
  env: Readonly<Record<string, string | undefined>>;
  /** Searching and installing reach the npm registry; only on an explicit press and only when allowed. */
  online?: () => boolean;
  /** Called after the set of plugin providers changed. */
  changed?: () => void;
}) {
  let rows: Row[] = [];
  let entries: CatalogEntry[] = [];
  let paths: string[] = [];
  let loading = options.port.any();
  const loadOne = async (source: string, installedPath: string | undefined) => {
    const name = pluginName(source, installedPath);
    if (!installedPath)
      return { row: { id: source, name, providers: [], error: "Not installed." }, entries: [] };
    try {
      const loaded = await options.port.load([installedPath]);
      const error = loaded.errors[0]?.message;
      return {
        row: {
          id: source,
          name,
          providers: loaded.entries.map((e) => e.name),
          ...(error ? { error } : {}),
        },
        entries: loaded.entries,
        path: installedPath,
      };
    } catch (error) {
      return {
        row: { id: source, name, providers: [], error: (error as Error).message },
        entries: [],
      };
    }
  };
  const refresh = async () => {
    // Plugins load side by side: each one can take seconds, and the providers wait for all of them.
    const results = await Promise.all(
      (await options.port.list()).map((p) => loadOne(p.source, p.installedPath)),
    );
    rows = results.map((r) => r.row);
    entries = results.flatMap((r) => r.entries);
    paths = results.flatMap((r) => ("path" in r && r.path && !r.row.error ? [r.path] : []));
    loading = false;
    options.changed?.();
  };
  let unread = false;
  const ready = loading
    ? refresh().catch((error: unknown) => {
        loading = false;
        unread = true;
        options.changed?.();
        throw error;
      })
    : Promise.resolve();
  const list = (): Methods["plugins.list"]["result"] => ({ plugins: rows });
  /** Each change reads what is installed and writes it whole: two at once would lose one. */
  const change = inTurn();
  const installedNames = async () => (await options.port.list()).map((p) => npmName(p.source));
  const requireOnline = () => {
    if (!options.online?.())
      throw refusal("rejected", "offline: no network connection or grant; nothing was sent.");
  };
  /** A plugin is kept only if it loads and adds a provider; otherwise it is taken out again. */
  const keepIfUseful = async (source: string) => {
    await refresh();
    const row = rows.find((r) => r.id === source);
    if (!row || row.error || !row.providers.length) {
      await options.port.remove(source).catch(() => undefined);
      await refresh();
      throw row?.error === undefined
        ? refusal("rejected", "It adds no model provider, so it was taken out again.")
        : refusal("rejected", "It was taken out again, because it could not be loaded: {reason}", {
            reason: row.error,
          });
    }
  };
  return {
    ready,
    /** The plugins installed before are still being loaded, for the first time since the application opened. */
    loading: (): boolean => loading,
    /** A plugin is installed and did not load. */
    failed: (): boolean => unread || rows.some((row) => row.error !== undefined),
    /** Installed packages that loaded, as paths for Pi to load alongside a session. For the server only. */
    paths: (): string[] => paths,
    entries: (): readonly CatalogEntry[] => entries,
    list,
    detect: async (): Promise<Methods["plugins.detect"]["result"]> => ({
      detected: detectPlugins(options.env, await installedNames()),
    }),
    async search({
      query,
    }: Methods["plugins.search"]["params"]): Promise<Methods["plugins.search"]["result"]> {
      requireOnline();
      let found: Awaited<ReturnType<PackagePort["search"]>>;
      try {
        found = await options.port.search(query);
      } catch {
        throw refusal("rejected", "The plugin registry did not answer; try again.");
      }
      const have = await installedNames();
      // What could not be known is shown: installing it says whether it adds something.
      const useful = found.filter((one) => one.addsModels !== false);
      return {
        results: useful.map(({ name, version, description }) => ({
          name,
          version,
          description,
          installed: have.includes(name),
        })),
        left: found.length - useful.length,
      };
    },
    async install({ name }: Methods["plugins.install"]["params"]) {
      if (!NPM_NAME.test(name)) throw new InvalidParams("That is not a package name.");
      requireOnline();
      const source = `npm:${name}`;
      return change(async () => {
        if (!(await installedNames()).includes(name)) {
          try {
            await options.port.install(source);
          } catch (error) {
            throw notInstalled(error);
          }
          await keepIfUseful(source);
        }
        return list();
      });
    },
    async add({ path }: Methods["plugins.add"]["params"]) {
      if (!isAbsolute(path) || /^[a-z][a-z0-9+.-]+:/i.test(path))
        throw new InvalidParams("A plugin is a local folder or file, given by its full path.");
      if (!existsSync(path)) throw new InvalidParams("That path does not exist.");
      // Package managers install through symbolic links; the person chose this path, so keep where it really is.
      const real = realpathSync(path);
      if (!(statSync(real).isDirectory() || statSync(real).isFile()))
        throw new InvalidParams("That path is not a file or a folder.");
      return change(async () => {
        if (!(await options.port.list()).some((p) => p.installedPath === real)) {
          await options.port.addLocal(real);
          const added = (await options.port.list()).find((p) => p.installedPath === real);
          await keepIfUseful(added?.source ?? real);
        }
        return list();
      });
    },
    async retry() {
      await refresh();
      return list();
    },
    async remove({ id }: Methods["plugins.remove"]["params"]) {
      return change(async () => {
        await options.port.remove(id);
        await refresh();
        return list();
      });
    },
  };
}
export type PluginsService = ReturnType<typeof createPluginsService>;
