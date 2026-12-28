/**
 * What the agent's tool for proofs reaches (ADR-0085 decision 8). A Lean text runs what is written in it, so one of the agent
 * runs isolated: no network, Lean and its libraries to read, and its own empty folder to write.
 */
import { readFile, realpath } from "node:fs/promises";
import { RuntimeSandbox, type Sandbox } from "@kinquiria/compute";
import { endTree } from "@kinquiria/core/process-tree";
import type { ProofPort } from "@kinquiria/harness";
import { toSay } from "./errors.js";
import { projectFiles } from "./files.js";
import { checkLean, type LeanPlace, type RunLean, runLean } from "./lean-check.js";
import { guardMemory } from "./memory-guard.js";
import { confineToProject } from "./project-path.js";

const MOST_SECONDS = 300;
const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** Runs a program of Lean where it reaches nothing but Lean and its own folder. */
export const isolatedLean =
  (sandbox: Sandbox, lean: LeanPlace): RunLean =>
  async (program, args, { cwd, env, signal }) => {
    signal?.throwIfAborted();
    let unguard = () => undefined as void;
    let stop = () => undefined as void;
    let over = false;
    const settings = ["PATH", "LEAN_PATH", "LEAN_NUM_THREADS"].flatMap((name) =>
      env[name] === undefined ? [] : [`${name}=${quoted(env[name])}`],
    );
    try {
      const { exitCode, stdout, stderr } = await sandbox.execute({
        command: [...settings, ...[program, ...args].map(quoted)].join(" "),
        cwd,
        reads: [lean.root, ...lean.libraries],
        writes: [cwd],
        networkHosts: [],
        wallSeconds: MOST_SECONDS,
        started: (pid) => {
          unguard = guardMemory(pid, {
            over: () => {
              over = true;
            },
          });
          stop = () => endTree(pid);
          if (signal?.aborted) stop();
          else signal?.addEventListener("abort", stop, { once: true });
        },
      });
      signal?.throwIfAborted();
      return {
        code: exitCode,
        out: stdout.split("\n").filter((line) => line !== ""),
        err: over ? toSay("It needed more memory than this computer can give it.") : stderr,
      };
    } finally {
      unguard();
      signal?.removeEventListener("abort", stop);
    }
  };

export function createProofPort(options: {
  readonly projectDir: string;
  readonly lean: LeanPlace;
  readonly workDir: string;
  readonly env: Readonly<Record<string, string>>;
  readonly sandbox?: Sandbox;
  /** Ends when the check that the person asked for does: two at once may not fit in the memory. */
  readonly free?: () => Promise<void>;
}): ProofPort {
  const sandbox = options.sandbox ?? new RuntimeSandbox();
  return {
    async list() {
      const found: string[] = [];
      for await (const file of projectFiles(options.projectDir))
        if (file !== undefined && /\.lean$/i.test(file.name)) found.push(file.path);
      return found;
    },
    async read(path) {
      try {
        // As the page of files does: a link out of the project is not followed.
        const { target } = confineToProject(options.projectDir, path, "files");
        return await readFile(target, "utf8");
      } catch {
        return undefined;
      }
    },
    isolated: () => sandbox.available(),
    async check(text, signal) {
      await options.free?.();
      signal?.throwIfAborted();
      // Isolated, only the real folders are there: a link to them is not.
      const lean = {
        root: await realpath(options.lean.root),
        libraries: await Promise.all(options.lean.libraries.map((at) => realpath(at))),
      };
      const found = await checkLean({
        lean,
        text,
        workDir: options.workDir,
        env: options.env,
        run: (await sandbox.available()) ? isolatedLean(sandbox, lean) : runLean,
        ...(signal === undefined ? {} : { signal }),
      });
      return {
        state: found.state,
        ...("why" in found ? { why: found.why } : {}),
        messages: "messages" in found ? found.messages : [],
        // Those that Lean makes of its own for a structure are on no line of the file.
        theorems:
          found.state === "checked" ? found.theorems.filter(({ end }) => end !== undefined) : [],
      };
    },
  };
}
