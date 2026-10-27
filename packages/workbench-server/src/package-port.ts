import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PackagePort } from "./plugins.js";

/** The app's own Pi environment, inside its data directory. No other Pi's settings, packages or credentials are read. */
export const piHome = (dataDir: string) => join(dataDir, "pi");

/** Default port: the driver's Pi package manager over the app's own environment. The driver loads only when used. */
export function driverPackagePort(dataDir: string): PackagePort {
  const environment = { agentDir: piHome(dataDir) };
  const driver = () => import("@gentle-science/driver");
  return {
    // Cheap check so a server with no plugins never loads Pi at startup.
    any: () => {
      const file = join(environment.agentDir, "settings.json");
      if (!existsSync(file)) return false;
      try {
        const packages = (JSON.parse(readFileSync(file, "utf8")) as { packages?: unknown })
          .packages;
        return Array.isArray(packages) && packages.length > 0;
      } catch {
        return false;
      }
    },
    list: async () => (await driver()).listPackages(environment),
    addLocal: async (path) => (await driver()).addLocalPackage(environment, path),
    install: async (source) => (await driver()).installPackage(environment, source),
    remove: async (source) => (await driver()).removePackage(environment, source),
    search: async (query) => (await driver()).searchRegistry(query),
    load: async (paths) =>
      (await driver()).loadPluginCatalog({
        paths,
        agentDir: environment.agentDir,
        cwd: environment.agentDir,
      }),
  };
}
