/**
 * Entry of the Electron `utilityProcess`: the server of the project `--project` names or, with `--application`, the one that
 * answers with no project open. `process.parentPort` is a global in a
 * utility process, so this file never imports `electron`.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fetchHttp } from "@kinquiria/discovery";
import { parseAgentScript, scriptAgent } from "./agent-setup.js";
import { createApplicationServer } from "./application.js";
import { browserOverPort } from "./browser.js";
import { liveDiscoveryHttp } from "./discover.js";
import { fetchProviderNetwork } from "./providers.js";
import { createWorkbenchServer } from "./server.js";
import { servePort } from "./transport-port.js";
import { trashOverPort } from "./trash.js";

interface MessagePortMainLike {
  on(event: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: unknown): void;
  start(): void;
}

interface ParentPortLike {
  postMessage(message: unknown): void;
  on(
    event: "message",
    listener: (event: { data: unknown; ports: MessagePortMainLike[] }) => void,
  ): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;
if (!parentPort) throw new Error("utility-entry must run in an Electron utility process");

const optionOf = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const projectDir = optionOf("project");
if (!projectDir && !process.argv.includes("--application"))
  throw new Error("utility-entry needs --project <dir> or --application");

// Plugins that drive another program (the Claude bridge) work in the process's own directory, not the session's:
// make that directory the project, so the agent sees this project and nothing around where the app was started.
if (projectDir) process.chdir(resolve(projectDir));

const registry = optionOf("registry");
const configDir = optionOf("config-dir");
const defaultLibraryRoot = optionOf("default-library-root");
// How another program starts the application for this project (ADR-0083): main knows.
const outsideCommand = optionOf("outside-command");
// A copy that is being developed does not look for a newer version of itself.
const installed = process.argv.includes("--installed");
const agentScript = optionOf("agent-script") ?? process.env.WORKBENCH_AGENT_SCRIPT;

// Main's browser arrives on its own port, after the server is made; requests wait for it.
const browser = browserOverPort();
// The trash of the system is main's too.
const trash = trashOverPort();

const server = projectDir
  ? createWorkbenchServer({
      browser: browser.session,
      trash: trash.trash,
      projectDir,
      // The app opts in only for explicit user actions. Server constructors/tests keep refusing defaults.
      http: liveDiscoveryHttp(),
      // Full texts are large and slow to come: a minute per request, said honestly who is asking.
      lookupHttp: fetchHttp({ userAgent: "kinquiria research harness", timeoutMs: 60_000 }),
      keepSessions: true,
      installed,
      providerNetwork: fetchProviderNetwork(),
      // The local Python kernel is on (ADR-0044 amendment 2026-11-04); KINQUIRIA_PYTHON_KERNEL=0 turns it off.
      ...(process.env.KINQUIRIA_PYTHON_KERNEL === "0" ? {} : { pythonKernel: {} }),
      ...(registry ? { registry } : {}),
      ...(configDir ? { configDir } : {}),
      ...(defaultLibraryRoot ? { defaultLibraryRoot } : {}),
      ...(outsideCommand ? { outsideCommand: JSON.parse(outsideCommand) as string[] } : {}),
      ...(agentScript
        ? { agent: scriptAgent(parseAgentScript(readFileSync(resolve(agentScript), "utf8"))) }
        : {}),
    })
  : createApplicationServer({
      installed,
      providerNetwork: fetchProviderNetwork(),
      ...(registry ? { dataDir: dirname(resolve(registry)) } : {}),
      ...(configDir ? { configDir } : {}),
    });

// The window's port comes first (no data); main's browser port says so in its data.
let windowServed = false;
let shutdown: Promise<void> | undefined;
parentPort.on("message", (event) => {
  // Main owns this channel. Flush the existing project-local services before acknowledging;
  // main then terminates the utility, or reports an explicit failure/timeout to the person.
  if ((event.data as { kind?: unknown } | null)?.kind === "workbench:shutdown") {
    shutdown ??= server.close();
    void shutdown.then(
      () => parentPort.postMessage({ kind: "workbench:closed", ok: true }),
      () => parentPort.postMessage({ kind: "workbench:closed", ok: false }),
    );
    return;
  }
  if (shutdown) return;
  const port = event.ports[0];
  if (!port) throw new Error("a parent message must carry a MessagePort");
  const side = {
    postMessage: (message: unknown) => port.postMessage(message),
    onMessage: (callback: (message: unknown) => void) =>
      port.on("message", (portEvent) => callback(portEvent.data)),
  };
  const kind = (event.data as { kind?: unknown } | null)?.kind;
  if (kind === "browser") browser.attach(side);
  else if (kind === "trash") trash.attach(side);
  else if (!windowServed) {
    windowServed = true;
    servePort(server, side);
  }
  port.start();
});
