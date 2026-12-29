/** `node dist/http-entry.js --project <dir> --static <dir> [--agent-script <file>]`: print `{ origin, token }` on one line. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseAgentScript, scriptAgent } from "./agent-setup.js";
import { liveDiscoveryHttp } from "./discover.js";
import { fetchProviderNetwork } from "./providers.js";
import { createWorkbenchServer } from "./server.js";
import { serveHttp } from "./transport-http.js";

const option = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
};

const projectDir = resolve(option("project") ?? process.cwd());
// See utility-entry.ts: plugins that drive another program work in the process's own directory.
process.chdir(projectDir);
const staticDir = option("static");
const token = randomBytes(24).toString("base64url");

const registry = option("registry");
const agentScript = option("agent-script") ?? process.env.WORKBENCH_AGENT_SCRIPT;
const server = createWorkbenchServer({
  projectDir,
  // The app opts in only for explicit user actions. Server constructors/tests keep refusing defaults.
  http: liveDiscoveryHttp(),
  keepSessions: true,
  providerNetwork: fetchProviderNetwork(),
  // The local Python kernel is on (ADR-0044 amendment 2026-11-04); KINQUIRIA_PYTHON_KERNEL=0 turns it off.
  ...(process.env.KINQUIRIA_PYTHON_KERNEL === "0" ? {} : { pythonKernel: {} }),
  ...(registry ? { registry: resolve(registry) } : {}),
  ...(agentScript
    ? { agent: scriptAgent(parseAgentScript(readFileSync(resolve(agentScript), "utf8"))) }
    : {}),
});
const http = await serveHttp(
  server,
  staticDir ? { staticDir: resolve(staticDir), token, projectDir } : { token, projectDir },
);
console.log(JSON.stringify({ origin: http.origin, token }));

const stop = async () => {
  await http.close();
  await server.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
