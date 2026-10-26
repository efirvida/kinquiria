/**
 * Entry of the Electron `utilityProcess`. `process.parentPort` is a global in a
 * utility process, so this file never imports `electron`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseAgentScript, scriptAgent } from "./agent.js";
import { liveDiscoveryHttp } from "./discover.js";
import { fetchProviderNetwork } from "./providers.js";
import { createWorkbenchServer } from "./server.js";
import { servePort } from "./transport-port.js";

interface MessagePortMainLike {
  on(event: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: unknown): void;
  start(): void;
}

interface ParentPortLike {
  once(
    event: "message",
    listener: (event: { data: unknown; ports: MessagePortMainLike[] }) => void,
  ): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;
if (!parentPort) throw new Error("utility-entry must run in an Electron utility process");

const flag = process.argv.indexOf("--project");
const projectDir = flag >= 0 ? process.argv[flag + 1] : undefined;
if (!projectDir) throw new Error("utility-entry needs --project <dir>");

// Plugins that drive another program (the Claude bridge) work in the process's own directory, not the session's:
// make that directory the project, so the agent sees this project and nothing around where the app was started.
process.chdir(resolve(projectDir));

const optionOf = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const registry = optionOf("registry");
const defaultLibraryRoot = optionOf("default-library-root");
const agentScript = optionOf("agent-script") ?? process.env.WORKBENCH_AGENT_SCRIPT;

const server = createWorkbenchServer({
  projectDir,
  // The app opts in only for explicit user actions. Server constructors/tests keep refusing defaults.
  http: liveDiscoveryHttp(),
  keepSessions: true,
  providerNetwork: fetchProviderNetwork(),
  ...(registry ? { registry } : {}),
  ...(defaultLibraryRoot ? { defaultLibraryRoot } : {}),
  ...(agentScript
    ? { agent: scriptAgent(parseAgentScript(readFileSync(resolve(agentScript), "utf8"))) }
    : {}),
});

parentPort.once("message", (event) => {
  const port = event.ports[0];
  if (!port) throw new Error("the first parent message must carry a MessagePort");
  servePort(server, {
    postMessage: (message) => port.postMessage(message),
    onMessage: (callback) => port.on("message", (portEvent) => callback(portEvent.data)),
  });
  port.start();
});
