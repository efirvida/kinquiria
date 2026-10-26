import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { CatalogEntry } from "@gentle-science/driver/catalog";
import { InvalidParams } from "./errors.js";
import type { Methods } from "./methods.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Row = Methods["plugins.list"]["result"]["plugins"][number];

/** Loads the plugin packages at `paths` and reports the providers they register. Runs the plugins' code. */
export interface PluginLoader {
  (paths: readonly string[]): Promise<{
    entries: CatalogEntry[];
    errors: { path: string; message: string }[];
  }>;
}

/** Plugin packages the person chose (a global user list, never a project setting). Only these are ever loaded. */
export function createPluginsService(options: {
  path: string;
  load: PluginLoader;
  /** Called after the set of plugin providers changed. */
  changed?: () => void;
}) {
  const stored = (): string[] => {
    const data = readConfiguration(options.path) as { paths?: unknown };
    return Array.isArray(data.paths) && data.paths.every((p) => typeof p === "string")
      ? (data.paths as string[])
      : [];
  };
  let rows: Row[] = [];
  let entries: CatalogEntry[] = [];
  const loadOne = async (path: string): Promise<{ row: Row; entries: CatalogEntry[] }> => {
    try {
      const loaded = await options.load([path]);
      const error = loaded.errors[0]?.message;
      return {
        row: {
          path,
          providers: loaded.entries.map((e) => e.name),
          ...(error ? { error } : {}),
        },
        entries: loaded.entries,
      };
    } catch {
      return {
        row: { path, providers: [], error: "The plugin could not be loaded." },
        entries: [],
      };
    }
  };
  const refresh = async () => {
    const results = [];
    for (const path of stored()) results.push(await loadOne(path));
    rows = results.map((r) => r.row);
    entries = results.flatMap((r) => r.entries);
    options.changed?.();
  };
  const ready = stored().length ? refresh() : Promise.resolve();
  const list = (): Methods["plugins.list"]["result"] => ({ plugins: rows });
  return {
    ready,
    paths: (): string[] => stored(),
    entries: (): readonly CatalogEntry[] => entries,
    list,
    async add(params: Methods["plugins.add"]["params"]) {
      if (!isAbsolute(params.path) || /^[a-z][a-z0-9+.-]*:/i.test(params.path))
        throw new InvalidParams("A plugin is a local folder or file, given by its full path.");
      if (!existsSync(params.path))
        throw new InvalidParams("That path does not exist.");
      // Package managers install through symbolic links; the person chose this path, so keep where it really is.
      const path = realpathSync(params.path);
      if (!(statSync(path).isDirectory() || statSync(path).isFile()))
        throw new InvalidParams("That path is not a file or a folder.");
      const paths = stored();
      if (!paths.includes(path)) {
        const probe = await loadOne(path);
        if (probe.row.error) throw new InvalidParams(probe.row.error);
        if (!probe.entries.length)
          throw new InvalidParams("This plugin does not add any model provider.");
        writeConfiguration(options.path, { paths: [...paths, path] });
        await refresh();
      }
      return list();
    },
    async remove({ path }: Methods["plugins.remove"]["params"]) {
      writeConfiguration(options.path, { paths: stored().filter((p) => p !== path) });
      await refresh();
      return list();
    },
  };
}
export type PluginsService = ReturnType<typeof createPluginsService>;

/** Default loader: the driver's Pi plugin loader. Imported only when a plugin is present or being added. */
export const driverPluginLoader =
  (agentDir: string, cwd: string): PluginLoader =>
  async (paths) => {
    const { loadPluginCatalog } = await import("@gentle-science/driver");
    return loadPluginCatalog({ paths, agentDir, cwd });
  };
