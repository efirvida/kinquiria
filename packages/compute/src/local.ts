import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { arch, platform, release } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SandboxManager } from "@anthropic-ai/sandbox-runtime";
import type { ComputeBackend, RemoteStatus, RunSpec } from "./compute.js";

export interface SandboxRequest {
  readonly command: string;
  readonly cwd: string;
  readonly reads: readonly string[];
  readonly writes: readonly string[];
  readonly networkHosts: readonly string[];
  readonly wallSeconds: number;
}
export interface SandboxResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}
/** Our boundary: the research preview's global manager never reaches callers. */
export interface Sandbox {
  available(): Promise<boolean>;
  execute(request: SandboxRequest): Promise<SandboxResult>;
}
const hash = (bytes: string | Buffer) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const literal = (path: string) => ({ path, literal: true as const });
const seccompTools = resolve(
  dirname(fileURLToPath(import.meta.resolve("@anthropic-ai/sandbox-runtime"))),
  "../vendor/seccomp",
);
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
export function localSpec(request: SandboxRequest): RunSpec {
  const checked = validate(request);
  for (const output of checked.writes) fileHash(output);
  return {
    ...checked,
    codeHash: hash(checked.command),
    inputs: Object.fromEntries(checked.reads.map((p) => [p, fileHash(p)])),
    envDigest: hash(
      JSON.stringify({
        platform: platform(),
        arch: arch(),
        kernel: release(),
        node: process.version,
        sandbox: "@anthropic-ai/sandbox-runtime@0.0.81",
        shell: fileHash("/bin/bash"),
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
      const request = validate({
        command: spec.command,
        cwd: spec.cwd,
        reads: spec.reads,
        writes: spec.writes ?? [],
        networkHosts: spec.networkHosts ?? [],
        wallSeconds: spec.wallSeconds,
      });
      const result = await this.sandbox.execute(request);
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
        ...(result.exitCode === 0 ? {} : { failure: `command exited ${result.exitCode}` }),
      });
    } catch (error) {
      this.jobs.set(handle, {
        state: "failed",
        cost: 0,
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
  async available(): Promise<boolean> {
    if (process.platform !== "linux") return false;
    const check = await SandboxManager.checkDependenciesAsync();
    return check.errors.length === 0 && check.warnings.length === 0;
  }
  execute(request: SandboxRequest): Promise<SandboxResult> {
    const run = tail.then(() => this.run(validate(request)));
    tail = run.catch(() => undefined);
    return run;
  }
  private async run(request: SandboxRequest): Promise<SandboxResult> {
    if (!(await this.available())) throw new Error("sandbox unavailable");
    try {
      await SandboxManager.initialize({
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
      const wrapped = await SandboxManager.wrapWithSandbox(request.command, "/bin/bash");
      // A fixed environment: no inherited credentials, shell startup hooks or proxy settings.
      return await new Promise<SandboxResult>((resolve, reject) => {
        const child = spawn("/bin/bash", ["--noprofile", "--norc", "-c", wrapped], {
          cwd: request.cwd,
          detached: true,
          stdio: ["ignore", "pipe", "pipe"],
          env: { PATH: "/usr/bin:/bin", LANG: "C", HOME: "/nonexistent" },
        });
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
          });
        });
      });
    } finally {
      await SandboxManager.reset();
    }
  }
}
