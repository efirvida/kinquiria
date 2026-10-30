import { readFileSync } from "node:fs";
import { loadPluginCatalogInProcess } from "./plugins.js";

/** Child-process entry: `{paths, agentDir, cwd}` on stdin, the plugin catalog as JSON on stdout. */
const input = JSON.parse(readFileSync(0, "utf8")) as Parameters<
  typeof loadPluginCatalogInProcess
>[0];
const result = await loadPluginCatalogInProcess(input);
process.stdout.write(JSON.stringify(result), () => process.exit(0));
