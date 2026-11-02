/**
 * Launcher for the SECOND PASS of notebook-p1-journey.mjs: like packages/workbench-server/dist/http-entry.js
 * but with the opt-in local Python kernel switched on (`pythonKernel: {}`), which the real entry cannot do.
 * Only ever point it at a THROWAWAY COPY of a project (e.g. /tmp/gs-p1-copy).
 *
 *   node tests/live/serve-notebook-kernel.mjs --project <dir> --static packages/workbench-app/dist/renderer [--registry <file>]
 *
 * Prints `{ origin, token }` on one line, like http-entry.js. Needs the built packages/workbench-server/dist.
 */
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const dist = (f) => import(pathToFileURL(`${repo}/packages/workbench-server/dist/${f}`).href);
const { createWorkbenchServer } = await dist("server.js");
const { serveHttp } = await dist("transport-http.js");
const { liveDiscoveryHttp } = await dist("discover.js");
const { fetchProviderNetwork } = await dist("providers.js");

const option = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const projectDir = resolve(option("project") ?? process.cwd());
process.chdir(projectDir);
const staticDir = option("static");
const registry = option("registry");
const token = randomBytes(24).toString("base64url");

const server = createWorkbenchServer({
  projectDir,
  http: liveDiscoveryHttp(),
  keepSessions: true,
  providerNetwork: fetchProviderNetwork(),
  pythonKernel: {}, // the opt-in local Python kernel
  ...(registry ? { registry: resolve(registry) } : {}),
});
const http = await serveHttp(server, staticDir ? { staticDir: resolve(staticDir), token } : { token });
console.log(JSON.stringify({ origin: http.origin, token }));

const stop = async () => {
  await http.close();
  await server.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
