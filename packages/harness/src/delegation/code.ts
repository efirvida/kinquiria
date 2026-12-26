import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { layoutRelative } from "@kinquiria/core";
import { envSetting } from "../env.js";
import { memoryProject } from "../memory.js";
import { readProject, renderProjectBrief } from "../project.js";
import { GROUNDING_BRIEF, GROUNDING_EXTENSION } from "./grounding.js";
import type { Thinking } from "./runtime.js";
import { capThinking, thinkingCeiling } from "./service.js";

const exec = promisify(execFile);
interface ProcessOptions {
  cwd: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
}
interface ProcessResult {
  exitCode: number | null;
  timedOut: boolean;
}
interface CodeDependencies {
  git(cwd: string, args: string[]): Promise<string>;
  run(command: string, args: string[], options: ProcessOptions): Promise<ProcessResult>;
}
const defaults: CodeDependencies = {
  async git(cwd, args) {
    return (
      await exec("git", args, {
        cwd,
        timeout: 10000,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      })
    ).stdout.trim();
  },
  async run(command, args, options) {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd: options.cwd,
        ...(options.env ? { env: options.env } : {}),
        stdio: ["ignore", "ignore", "ignore"],
        detached: true,
      });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          if (child.pid) process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }, options.timeoutMs);
      child.once("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.once("close", (exitCode) => {
        clearTimeout(timer);
        resolve({ exitCode, timedOut });
      });
    });
  },
};
const contains = (parent: string, child: string) => {
  const rel = relative(parent, child);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
};

/** The grounding brief plus the research project's own brief, so the code agent knows where things are. */
function projectGrounding(research: string): string {
  try {
    const descriptor = readProject(research);
    return descriptor ? `${GROUNDING_BRIEF}\n\n${renderProjectBrief(descriptor)}` : GROUNDING_BRIEF;
  } catch (error) {
    return `${GROUNDING_BRIEF}\n\nproject.yaml could not be read: ${(error as Error).message}.`;
  }
}

/** Runs only in an explicitly selected code subject, never in/above the research directory. */
export async function codeDelegate(
  request: {
    repo: string;
    researchDir: string;
    brief: string;
    gentlePi?: string;
    timeoutMs?: number;
    /** Where the grounding pack reads, relative to the research directory (#186). */
    grounding?: {
      ledgerRoot?: string;
      libraryRoot?: string;
      notesDir?: string;
      proposalsRoot?: string;
    };
  },
  dependencies: CodeDependencies = defaults,
) {
  const gentlePi = request.gentlePi ?? envSetting("GENTLE_PI");
  if (!gentlePi?.trim() || !isAbsolute(gentlePi))
    throw new Error("KINQUIRIA_GENTLE_PI must name an absolute installed gentle-pi path");
  const model = envSetting("CODE_MODEL") ?? "nan/glm5.3-flash";
  if (!model.trim() || model.includes(":"))
    throw new Error("KINQUIRIA_CODE_MODEL must name a model without a thinking suffix");
  const thinking = capThinking(
    (envSetting("CODE_THINKING") ?? "low") as Thinking,
    thinkingCeiling(),
  );
  const timeoutMs = request.timeoutMs ?? 180000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000)
    throw new Error("code timeout must be 1–600000 ms");
  if (!request.brief.trim() || request.brief.length > 16000)
    throw new Error("code brief must be 1–16000 characters");
  const repo = realpathSync(request.repo);
  const research = realpathSync(request.researchDir);
  if (contains(repo, research) || contains(research, repo))
    throw new Error(
      "code repository must be separate from the research directory and must not contain it",
    );
  let top: string;
  try {
    if ((await dependencies.git(repo, ["rev-parse", "--is-inside-work-tree"])).trim() !== "true")
      throw new Error();
    top = realpathSync((await dependencies.git(repo, ["rev-parse", "--show-toplevel"])).trim());
  } catch {
    throw new Error("code repository must be a git work tree");
  }
  if (contains(top, research) || contains(research, top))
    throw new Error("code git work tree must not contain the research directory");
  const handoffPath = join(repo, `.gs-handoff-${randomUUID()}.md`);
  // A provider bridge may forward none of the system prompt (ADR-0025), so the message carries it too.
  // The 16000 limit above is on the person's task text; the grounding is added after it is checked.
  const grounding = projectGrounding(research);
  const args = [
    "--offline",
    "--no-session",
    "--mode",
    "json",
    "--no-extensions",
    "--no-context-files",
    "--no-skills",
    "--no-mcp",
    "-e",
    gentlePi,
    "-e",
    GROUNDING_EXTENSION,
    "--append-system-prompt",
    grounding,
    "--model",
    model,
    "--thinking",
    thinking,
    `${grounding}\n\n${request.brief}\nWrite a file handoff at ${handoffPath}, including changed paths, tests, remaining risks and any review receipt path. Never stage, commit, push or publish.`,
  ];
  const g = request.grounding ?? {};
  const memory = memoryProject(research);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    KINQUIRIA_GROUNDING_WORKSPACE: research,
    // gentle-pi's own Engram memory joins the research project's (ADR-0024 decision 2).
    ...("project" in memory ? { ENGRAM_PROJECT: memory.project } : {}),
    ...(g.ledgerRoot ? { KINQUIRIA_GROUNDING_LEDGER: g.ledgerRoot } : {}),
    ...(g.libraryRoot ? { KINQUIRIA_GROUNDING_LIBRARY: g.libraryRoot } : {}),
    ...(g.notesDir ? { KINQUIRIA_GROUNDING_NOTES: g.notesDir } : {}),
    KINQUIRIA_GROUNDING_PROPOSALS: g.proposalsRoot ?? layoutRelative("proposals"),
  };
  const result = await dependencies.run("pi", args, { cwd: repo, timeoutMs, env });
  // Includes pre-existing dirty/untracked paths; it is a workspace observation, not authorship proof.
  let hasHead = true;
  try {
    await dependencies.git(top, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    hasHead = false;
  }
  const tracked = hasHead
    ? await dependencies.git(top, ["diff", "--name-only", "HEAD", "-z"])
    : `${await dependencies.git(top, ["diff", "--name-only", "--cached", "-z"])}\0${await dependencies.git(top, ["diff", "--name-only", "-z"])}`;
  const untracked = await dependencies.git(top, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ]);
  const changedPaths = [
    ...new Set(`${tracked}\0${untracked}`.split(/[\0\n]/).filter(Boolean)),
  ].sort();
  return { ...result, handoffPath, changedPaths };
}
