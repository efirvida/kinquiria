/**
 * Runs a command inside one conda environment, with no OS isolation layer
 * (ADR-0042, amended 2026-11-02). The environment decides which tools exist;
 * nothing here restricts files or network. Its posture says exactly that.
 *
 * POSIX only for now: Windows needs its own shell and layout (the platform slice).
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { IsolationPosture } from "./isolation.js";
import type { Sandbox, SandboxRequest, SandboxResult } from "./local.js";

const OUTPUT_CAP = 1024 * 1024;

export class EnvironmentSandbox implements Sandbox {
  private readonly bin: string;
  constructor(private readonly prefix: string) {
    this.bin = join(prefix, "bin");
  }

  async available(): Promise<boolean> {
    return process.platform !== "win32" && existsSync(this.bin);
  }

  async execute(request: SandboxRequest): Promise<SandboxResult> {
    if (!(await this.available())) throw new Error("sandbox unavailable");
    const isolation: IsolationPosture = { layers: ["none"], status: "environment-only" };
    return new Promise<SandboxResult>((resolve, reject) => {
      const child = spawn("/bin/bash", ["--noprofile", "--norc", "-c", request.command], {
        cwd: request.cwd,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: `${this.bin}:/usr/bin:/bin`,
          CONDA_PREFIX: this.prefix,
          LANG: "C",
          HOME: "/nonexistent",
        },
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
        failure = "command timed out";
        kill();
      }, request.wallSeconds * 1000);
      const capture = (chunk: Buffer, stream: "stdout" | "stderr") => {
        if (stream === "stdout") stdout += chunk.toString();
        else stderr += chunk.toString();
        if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > OUTPUT_CAP) {
          failure = "output exceeded 1 MiB";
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
          stdout: stdout.slice(0, OUTPUT_CAP),
          stderr: failure ?? stderr.slice(0, OUTPUT_CAP),
          isolation,
        });
      });
    });
  }
}
