import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { relative, sep } from "node:path";
import {
  ComputeService,
  type Grant,
  LocalBackend,
  localSpec,
  RunStore,
  RuntimeSandbox,
  type Sandbox,
} from "@kinquiria/compute";
import { slashed } from "@kinquiria/core/slashes";
import { assertLedgerTree, workspacePath } from "./pdf.js";

/** What a permission is about, for a channel that can remember the answer (ADR-0052); a plain one ignores it. */
export type ComputePermission =
  | {
      readonly kind: "command";
      readonly command: string;
      readonly seconds: number;
      readonly reads: readonly string[];
      readonly writes: readonly string[];
      readonly sites: readonly string[];
    }
  | { readonly kind: "site"; readonly site: string };

export interface ComputeConfirmUi {
  readonly hasUI: boolean;
  confirm(title: string, message: string, permission?: ComputePermission): Promise<boolean>;
}

export interface ExecuteRequest {
  readonly workspace: string;
  readonly runsRoot: string;
  readonly command: string;
  readonly reads?: readonly string[];
  readonly writes?: readonly string[];
  readonly networkHosts?: readonly string[];
  readonly wallSeconds: number;
  /** The host's own programs without it. */
  readonly environment?: CommandEnvironment;
}
/** The environment of the project, where a command finds its programs. */
export interface CommandEnvironment {
  readonly name: string;
  readonly prefix: string;
  /** Its exact packages, as `conda list --explicit` says them. */
  readonly lock: string;
}

/** `tool_call`: the application says which environment a command runs in; the model does not choose it. */
export const commandEnvironmentExtension =
  (environment: () => CommandEnvironment | undefined) =>
  (pi: {
    on(
      event: "tool_call",
      handler: (event: { toolName: string; input: Record<string, unknown> }) => void,
    ): void;
  }): void =>
    pi.on("tool_call", ({ toolName, input }) => {
      if (toolName !== "compute_execute") return;
      const chosen = environment();
      if (chosen !== undefined) input.environment = chosen;
    });

/** What the model reads of each stream: its beginning and its end, where the errors are. */
const MOST = 18_000;
const ends = (text: string): string =>
  text.length <= MOST
    ? text
    : `${text.slice(0, MOST / 2)}\n… ${text.length - MOST} characters left out: print less, or write a file and read a part of it …\n${text.slice(-MOST / 2)}`;

/** A finished command as the model reads it. The record keeps the whole of it, with each package of the environment. */
export function toldRun(
  done: Awaited<ReturnType<typeof executeCompute>>,
): Awaited<ReturnType<typeof executeCompute>> | object {
  if (done.status !== "recorded") return done;
  const { environment, outputs, ...run } = done.run;
  return {
    ...done,
    run: {
      ...run,
      ...(environment.kind === "conda"
        ? { environment: { kind: environment.kind, name: environment.name } }
        : { environment }),
      ...(outputs === undefined
        ? {}
        : {
            outputs: {
              ...outputs,
              stdout: ends(outputs.stdout ?? ""),
              stderr: ends(outputs.stderr ?? ""),
            },
          }),
    },
  };
}

/** One person-approved grant per command, never a reusable agent-created permission. */
export async function executeCompute(
  request: ExecuteRequest,
  context: { ui: ComputeConfirmUi; sandbox?: Sandbox; clock?: () => number },
) {
  if (!context.ui.hasUI)
    throw new Error(
      "running a command needs a person to confirm it; this session has no interactive user",
    );
  const workspace = realpathSync(request.workspace);
  const root = workspacePath(workspace, request.runsRoot);
  if (root === workspace) throw new Error("runsRoot must be a dedicated directory");
  assertLedgerTree(workspace, root);
  const reads = (request.reads ?? []).map((p) => workspacePath(workspace, p));
  const writes = (request.writes ?? []).map((p) => workspacePath(workspace, p));
  for (const p of [...reads, ...writes]) {
    const rel = relative(p, root);
    if (rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".."))
      throw new Error("Run records cannot be granted to a command");
    if (p.startsWith(`${root}${sep}`))
      throw new Error("Run records cannot be granted to a command");
  }
  const networkHosts = [...(request.networkHosts ?? [])];
  const { environment } = request;
  const message = [
    request.command,
    `Working directory: ${workspace}`,
    `Read: ${reads.join(", ") || "none"}`,
    `Write: ${writes.join(", ") || "none"}`,
    `Network: ${networkHosts.join(", ") || "off"}`,
    `Timeout: ${request.wallSeconds} seconds`,
    environment === undefined
      ? "Environment: host toolchain only (no pinned scientific environment)"
      : `Environment: ${environment.name}, the one of the project`,
    "Read-only toolchain baseline: /usr, /bin, /lib, /lib64, loader cache, CA certificates and sandbox seccomp helpers. Logs are retained. This does not check reproduction.",
  ].join("\n");
  // Each site is its own question: the person may let the agent reach one from now on without allowing every command.
  for (const site of networkHosts)
    if (
      !(await context.ui.confirm(
        `Reach ${site}?`,
        `The command it wants to run needs it:\n${request.command}`,
        { kind: "site", site },
      ))
    )
      return { status: "declined" as const };
  const inProject = (paths: readonly string[]) =>
    paths.map((path) => slashed(relative(workspace, path)));
  if (
    !(await context.ui.confirm("Grant this sandboxed command?", message, {
      kind: "command",
      command: request.command,
      seconds: request.wallSeconds,
      reads: inProject(reads),
      writes: inProject(writes),
      sites: networkHosts,
    }))
  )
    return { status: "declined" as const };
  const clock = context.clock ?? Date.now;
  const sandbox = context.sandbox ?? new RuntimeSandbox(environment?.prefix);
  // Refuse before creating a store or reading input bytes without an approved grant.
  if (!(await sandbox.available())) throw new Error("sandbox unavailable; execution refused");
  const spec = localSpec({
    command: request.command,
    cwd: workspace,
    reads,
    writes,
    networkHosts,
    wallSeconds: request.wallSeconds,
    environment:
      environment === undefined
        ? { kind: "none" }
        : { kind: "conda", name: environment.name, lock: environment.lock },
  });
  const grant: Grant = {
    id: `G-${randomUUID()}`,
    backend: "local",
    operations: ["submit", "collect", "cancel"],
    maxCost: 0,
    maxWallSeconds: request.wallSeconds,
    readPaths: reads,
    writePaths: writes,
    network: networkHosts.length > 0,
    networkHosts,
    secrets: [],
    expiresAt: clock() + (request.wallSeconds + 30) * 1000,
  };
  const service = new ComputeService({
    store: new RunStore(root),
    backend: new LocalBackend(sandbox),
    grants: [grant],
    clock,
  });
  const queued = await service.submit(spec);
  const runs = await service.refresh();
  return { status: "recorded" as const, run: runs.find((r) => r.id === queued.id) ?? queued };
}
