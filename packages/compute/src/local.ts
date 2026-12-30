import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { arch, platform, release, tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ComputeBackend, RemoteStatus, RunSpec } from "./compute.js";
import {
  describeEnvironment,
  type EnvironmentDescriptor,
  environmentRefusal,
} from "./environment.js";
import { type IsolationLayer, type IsolationPosture, isolationRefusal } from "./isolation.js";

export interface SandboxRequest {
  readonly command: string;
  readonly cwd: string;
  readonly reads: readonly string[];
  readonly writes: readonly string[];
  readonly networkHosts: readonly string[];
  readonly wallSeconds: number;
  /** The process that holds it all, for who watches its memory or has to stop it. */
  readonly started?: (pid: number) => void;
}
export interface SandboxResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly isolation: IsolationPosture;
}
/** Our boundary: the research preview's global manager never reaches callers. */
export interface Sandbox {
  available(): Promise<boolean>;
  execute(request: SandboxRequest): Promise<SandboxResult>;
}
/** What isolates a command, loaded when one is run: a project is opened without it. */
const sandboxed = async () => (await import("@anthropic-ai/sandbox-runtime")).SandboxManager;
const hash = (bytes: string | Buffer) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const literal = (path: string) => ({ path, literal: true as const });
const seccompTools = resolve(
  dirname(fileURLToPath(import.meta.resolve("@anthropic-ai/sandbox-runtime"))),
  "../vendor/seccomp",
);
const PLATFORM_LAYER: Partial<Record<NodeJS.Platform, IsolationLayer>> = {
  linux: "bwrap",
  darwin: "seatbelt",
  win32: "winsbx",
};
/** Recorded when no sandbox result exists: nothing was applied, and the record says so. */
const NOT_APPLIED: IsolationPosture = { layers: ["none"], status: "unavailable" };
/**
 * Digests of the helpers the dependency actually ships, discovered rather than assumed:
 * a hardcoded list that resolves to nothing would record an empty pin, which is the
 * decoration ADR-0042 rejects. Paths are relative to the vendored seccomp root.
 */
function sandboxAssets(): Record<string, string> {
  const assets: Record<string, string> = {};
  let architectures: string[];
  try {
    architectures = readdirSync(seccompTools, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return assets;
  }
  for (const architecture of architectures) {
    const dir = join(seccompTools, architecture);
    for (const name of readdirSync(dir)) {
      try {
        assets[`${architecture}/${name}`] = fileHash(join(dir, name));
      } catch {
        /* absent or not a regular file */
      }
    }
  }
  return assets;
}
function path(value: string): string {
  if (!isAbsolute(value) || value.includes("\0") || /[*?[\]]/.test(value))
    throw new Error("sandbox paths must be absolute literal paths");
  return realpathSync(value);
}
/** Never block on a FIFO, follow a substituted final symlink, or hash unbounded bytes. */
function fileHash(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024)
      throw new Error("local inputs and outputs must be regular files of at most 64 MiB");
    return hash(readFileSync(fd));
  } finally {
    closeSync(fd);
  }
}
function validate(request: SandboxRequest): SandboxRequest {
  if (!request.command.trim() || request.command.includes("\0")) throw new Error("invalid command");
  if (
    !Number.isFinite(request.wallSeconds) ||
    request.wallSeconds <= 0 ||
    request.wallSeconds > 600
  )
    throw new Error("wallSeconds must be finite and in (0, 600]");
  for (const host of request.networkHosts) {
    if (!/^(?=.{1,253}$)[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*(?::[0-9]{1,5})?$/.test(host))
      throw new Error("network hosts must be explicit hostnames, optionally with a port");
  }
  return {
    ...request,
    cwd: path(request.cwd),
    reads: request.reads.map(path),
    writes: request.writes.map(path),
    networkHosts: [...request.networkHosts],
  };
}
/** The digest describes this captured local runtime, not a locked scientific environment. */
export function localSpec(
  request: SandboxRequest & { readonly environment?: EnvironmentDescriptor },
): RunSpec {
  const environment: EnvironmentDescriptor = request.environment ?? { kind: "none" };
  const environmentSnapshot = describeEnvironment(environment);
  const { environment: _environment, started: _started, ...sandboxRequest } = request;
  const checked = validate(sandboxRequest);
  for (const output of checked.writes) fileHash(output);
  return {
    ...checked,
    environment,
    environmentSnapshot,
    codeHash: hash(checked.command),
    inputs: Object.fromEntries(checked.reads.map((p) => [p, fileHash(p)])),
    envDigest: hash(
      JSON.stringify({
        platform: platform(),
        arch: arch(),
        kernel: release(),
        node: process.version,
        sandbox: "@anthropic-ai/sandbox-runtime@0.0.81",
        // Windows has none: a command is described there too, and refused when it is asked to run.
        shell: existsSync("/bin/bash") ? fileHash("/bin/bash") : "none",
        environment: { PATH: "/usr/bin:/bin", LANG: "C", HOME: "/nonexistent" },
      }),
    ),
    network: checked.networkHosts.length > 0,
    secrets: [],
    estimatedCost: 0,
  };
}

/** Synchronous bounded local work behind the existing durable submit/refresh protocol. */
export class LocalBackend implements ComputeBackend {
  readonly id = "local";
  private readonly jobs = new Map<string, RemoteStatus>();
  constructor(private readonly sandbox: Sandbox) {}
  async submit(spec: RunSpec): Promise<string> {
    const handle = randomUUID();
    let isolation: IsolationPosture = NOT_APPLIED;
    try {
      if (!(await this.sandbox.available())) throw new Error("sandbox unavailable");
      if (
        !spec.cwd ||
        !spec.envDigest ||
        !spec.inputs ||
        spec.secrets.length ||
        spec.codeHash !== hash(spec.command) ||
        spec.network !== Boolean(spec.networkHosts?.length)
      )
        throw new Error("invalid local Run specification");
      const environmentReason = environmentRefusal(spec.environment, spec.environmentSnapshot);
      if (environmentReason) throw new Error(environmentReason);
      const request = validate({
        command: spec.command,
        cwd: spec.cwd,
        reads: spec.reads,
        writes: spec.writes ?? [],
        networkHosts: spec.networkHosts ?? [],
        wallSeconds: spec.wallSeconds,
      });
      const result = await this.sandbox.execute(request);
      isolation = result.isolation ?? NOT_APPLIED;
      const isolationReason = isolationRefusal(result.isolation);
      if (isolationReason) throw new Error(isolationReason);
      const outputs: Record<string, string> = {
        stdout: result.stdout,
        stderr: result.stderr,
        exitCode: String(result.exitCode),
      };
      for (const output of request.writes) {
        try {
          outputs[output] = fileHash(output);
        } catch {
          outputs[output] = "unavailable: output removed, replaced or exceeds capture limit";
        }
      }
      this.jobs.set(handle, {
        state: result.exitCode === 0 ? "done" : "failed",
        cost: 0,
        outputs,
        isolation,
        ...(result.exitCode === 0 ? {} : { failure: `command exited ${result.exitCode}` }),
      });
    } catch (error) {
      this.jobs.set(handle, {
        state: "failed",
        cost: 0,
        isolation,
        failure: error instanceof Error ? error.message : String(error),
      });
    }
    return handle;
  }
  async poll(handle: string): Promise<RemoteStatus> {
    return this.jobs.get(handle) ?? { state: "unknown" };
  }
  async cancel(_handle: string): Promise<void> {
    // submit completes before returning. No detached work survives its timeout.
  }
}

// The dependency owns global state. Serialize ALL adapter instances, including cleanup.
let tail: Promise<unknown> = Promise.resolve();
export class RuntimeSandbox implements Sandbox {
  private posturePromise?: Promise<IsolationPosture>;
  private works = false;
  /** `prefix`: a conda environment whose programs a command finds first. It is only read. */
  constructor(private readonly prefix?: string) {}
  /**
   * Whether a command really runs isolated here, tried once with one that does nothing. Having the programs is not
   * enough: Ubuntu 24.04 has them and forbids what they need. A failure is tried again, since the person may fix it.
   */
  async available(): Promise<boolean> {
    if (!this.works && (await this.installed())) {
      const trial = {
        command: "true",
        cwd: tmpdir(),
        reads: [],
        writes: [],
        networkHosts: [],
        wallSeconds: 10,
      };
      this.works = await this.execute(trial).then(
        ({ exitCode }) => exitCode === 0,
        () => false,
      );
    }
    return this.works;
  }
  /** Why nothing runs isolated here: the programs are missing, or they are here and the system does not let them work. */
  async problem(): Promise<"missing" | "forbidden" | undefined> {
    if (await this.available()) return undefined;
    return (await this.installed()) ? "forbidden" : "missing";
  }
  private async installed(): Promise<boolean> {
    if (process.platform !== "linux") return false;
    const check = await (await sandboxed()).checkDependenciesAsync();
    return check.errors.length === 0 && check.warnings.length === 0;
  }
  /** Computed once per instance: the platform layer, whether it is enforced, and the helper digests. */
  private posture(): Promise<IsolationPosture> {
    this.posturePromise ??= this.computePosture();
    return this.posturePromise;
  }
  private async computePosture(): Promise<IsolationPosture> {
    const layer = PLATFORM_LAYER[process.platform] ?? "none";
    const assets = sandboxAssets();
    // A bwrap Run whose helper cannot be named is not a verified posture, so it is unavailable.
    const identified = layer !== "bwrap" || Object.keys(assets).length > 0;
    const status = (await this.installed()) && identified ? "enforced" : "unavailable";
    return { layers: [layer], status, assets };
  }
  execute(request: SandboxRequest): Promise<SandboxResult> {
    const run = tail.then(() => this.run(validate(request)));
    tail = run.catch(() => undefined);
    return run;
  }
  private async run(request: SandboxRequest): Promise<SandboxResult> {
    if (!(await this.installed())) throw new Error("sandbox unavailable");
    const isolation = await this.posture();
    try {
      await (await sandboxed()).initialize({
        network: {
          allowedDomains: [...request.networkHosts],
          deniedDomains: [],
          strictAllowlist: true,
          allowLocalBinding: false,
        },
        filesystem: {
          denyRead: ["/"],
          // Explicit toolchain baseline, not the home, project, /etc or /tmp.
          allowRead: [
            "/usr",
            "/bin",
            "/lib",
            "/lib64",
            "/etc/ld.so.cache",
            "/etc/ssl/certs",
            seccompTools,
            ...(this.prefix === undefined ? [] : [this.prefix]),
            ...request.reads,
            ...request.writes,
          ].map(literal),
          allowWrite: request.writes.map(literal),
          denyWrite: ["/tmp/claude"],
        },
        enableWeakerNestedSandbox: false,
        enableWeakerNetworkIsolation: false,
        allowNestedUserNamespaces: false,
      });
      const wrapped = await (await sandboxed()).wrapWithSandbox(request.command, "/bin/bash");
      // A fixed environment: no inherited credentials, shell startup hooks or proxy settings.
      return await new Promise<SandboxResult>((resolve, reject) => {
        const child = spawn("/bin/bash", ["--noprofile", "--norc", "-c", wrapped], {
          cwd: request.cwd,
          detached: true,
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            PATH: `${this.prefix === undefined ? "" : `${join(this.prefix, "bin")}:`}/usr/bin:/bin`,
            LANG: "C",
            HOME: "/nonexistent",
            ...(this.prefix === undefined ? {} : { CONDA_PREFIX: this.prefix }),
          },
        });
        if (child.pid !== undefined) request.started?.(child.pid);
        let stdout = "";
        let stderr = "";
        let failure: string | undefined;
        const kill = () => {
          if (child.pid) {
            try {
              process.kill(-child.pid, "SIGKILL");
            } catch {
              /* already exited */
            }
          }
        };
        const timer = setTimeout(() => {
          failure = "sandbox command timed out";
          kill();
        }, request.wallSeconds * 1000);
        const capture = (chunk: Buffer, stream: "stdout" | "stderr") => {
          if (stream === "stdout") stdout += chunk.toString();
          else stderr += chunk.toString();
          if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > 1024 * 1024) {
            failure = "sandbox output exceeded 1 MiB";
            kill();
          }
        };
        child.stdout.on("data", (chunk: Buffer) => capture(chunk, "stdout"));
        child.stderr.on("data", (chunk: Buffer) => capture(chunk, "stderr"));
        child.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once("close", (code) => {
          clearTimeout(timer);
          kill();
          resolve({
            exitCode: failure ? 124 : (code ?? 1),
            stdout: stdout.slice(0, 1024 * 1024),
            stderr: failure ?? stderr.slice(0, 1024 * 1024),
            isolation,
          });
        });
      });
    } finally {
      await (await sandboxed()).reset();
    }
  }
}
