/**
 * Jobs (ADR-0053 decision 4): a script, or the first cells of a notebook, run in a kernel of their own that ends with
 * them, so that work of hours leaves the console and the notebook free. A job has a time. When it is over, or the person
 * stops it, the code is interrupted and has some more time to save what it has; then its process is ended. What it was,
 * what it printed and the files it wrote are kept in the project. A job lives as long as the application: one that was
 * running when the application was closed says so the next time.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { placeOutput } from "@kinquiria/formats";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import type { NbOutput } from "./ipynb.js";
import { JOB_LIMITS, type Job } from "./jobs-methods.js";
import { type KernelSessions, NO_KERNEL_REASON } from "./kernel-sessions.js";
import type { WantedKernel } from "./kernelspecs.js";
import type { Methods } from "./methods.js";
import type { RunFile, RunReport, RunStatus, ScriptRun } from "./notebook.js";
import { runRecordOf, type StoredRun } from "./run-record.js";

/** Jobs kept for the project, and how much of what one prints: the oldest go first. */
const MAX_JOBS = 200;
const MAX_OUTPUT_CHARS = 4 * 1024 * 1024;
/** What a job has to save when the application is closed under it: nobody waits minutes for a window to close. */
const CLOSING_MS = 5000;
/** How often the views are told that a job printed something. */
const TOLD_EVERY_MS = 500;

/** The code a job runs, one part after another in the same process; the first that fails ends it. */
export interface JobCode {
  readonly parts: readonly {
    readonly source: string;
    readonly script?: ScriptRun;
    /** Of a notebook: the cell it is, and whether an error in it is what its author wants to show. */
    readonly cell?: { readonly id?: string; readonly index: number; readonly mayFail: boolean };
  }[];
  readonly kernel?: WantedKernel;
  /** Of a script: what its run is recorded with. */
  readonly record?: (run: {
    readonly at: string;
    readonly name: string;
    readonly status: RunStatus;
    readonly stored: StoredRun;
    /** The revision that ran, when it is not the one that is read now. */
    readonly source?: string | undefined;
  }) => Promise<unknown>;
}

export interface JobsOptions {
  readonly projectDir: string;
  readonly sessions: KernelSessions;
  /** Reads what a job will run, or refuses it. */
  readonly code: (path: string, cells: number | undefined) => Promise<JobCode>;
  readonly changed: (path: string) => void;
  /** The job as the list of what runs in the application has it. */
  readonly emit: (job: Job) => void;
}

interface Kept {
  readonly job: Job;
  readonly outputs: readonly NbOutput[];
}
interface Live {
  job: Job;
  outputs: NbOutput[];
  /** Ends its time. */
  end(by: "person" | "limit"): void;
  readonly done: Promise<void>;
}

const SESSION = "job:";
export const isJobSession = (session: string): boolean => session.startsWith(SESSION);
const ID = /^J-[0-9a-f]{8}$/;

export function createJobsService(options: JobsOptions) {
  const { projectDir, sessions } = options;
  const folder = layoutPath(projectDir, "jobs");
  const fileOf = (id: string) => join(folder, `${id}.json`);
  const live = new Map<string, Live>();

  function stored(id: string): Kept | undefined {
    if (!ID.test(id)) return undefined;
    try {
      const kept = JSON.parse(readFileSync(fileOf(id), "utf8")) as Kept;
      if (kept.job.id !== id || !Array.isArray(kept.outputs)) return undefined;
      // Nothing runs it now: the application was closed under it.
      if (kept.job.state !== "running" || live.has(id)) return kept;
      const { endsBy: _, ...job } = kept.job;
      return { ...kept, job: { ...job, state: "closed" } };
    } catch {
      return undefined;
    }
  }
  const store = (kept: Kept): void => writeWhole(fileOf(kept.job.id), jsonText(kept));
  const names = (): string[] => {
    try {
      return readdirSync(folder).flatMap((name) =>
        name.endsWith(".json") && ID.test(name.slice(0, -5)) ? [name.slice(0, -5)] : [],
      );
    } catch {
      return [];
    }
  };
  const all = (): Kept[] =>
    names()
      .flatMap((id) => live.get(id) ?? stored(id) ?? [])
      .sort((a, b) => b.job.at.localeCompare(a.job.at));

  /** The oldest that ended go when there are too many. */
  function trim(): void {
    for (const { job } of all().slice(MAX_JOBS))
      if (!live.has(job.id)) rmSync(fileOf(job.id), { force: true });
  }

  const written = (reports: readonly RunReport[]): NonNullable<Job["files"]> => {
    const paths = new Set(
      reports.flatMap(({ files }) =>
        (files?.entries ?? [])
          .filter((file: RunFile) => file.role === "written")
          .map(({ path }) => path),
      ),
    );
    return [...paths].flatMap((path) => {
      try {
        const { size } = statSync(join(projectDir, path));
        return [{ path, bytes: size }];
      } catch {
        return []; // A file it took away again.
      }
    });
  };

  async function start({
    path,
    name,
    maxSeconds,
    graceSeconds,
    cells,
  }: Methods["jobs.start"]["params"]): Promise<Methods["jobs.start"]["result"]> {
    return domainAsync(async () => {
      if (maxSeconds < 1 || maxSeconds > JOB_LIMITS.maxSeconds)
        throw new InvalidParams(`params.maxSeconds: from 1 to ${JOB_LIMITS.maxSeconds}`);
      if (graceSeconds < 0 || graceSeconds > JOB_LIMITS.graceSeconds)
        throw new InvalidParams(`params.graceSeconds: from 0 to ${JOB_LIMITS.graceSeconds}`);
      const code = await options.code(path, cells);
      const id = `J-${randomUUID().slice(0, 8)}`;
      const session = SESSION + id;
      if (code.kernel !== undefined) sessions.want(session, code.kernel);
      const info = sessions.info(session);
      if (!info.available)
        return { status: "kernel_unavailable", reason: info.reason ?? NO_KERNEL_REASON };

      const from = new Date();
      const began = performance.now();
      let over: "person" | "limit" | undefined;
      const time = new AbortController();
      const timer = setTimeout(() => end("limit"), maxSeconds * 1000);
      const end = (by: "person" | "limit"): void => {
        over ??= by;
        clearTimeout(timer);
        time.abort();
      };
      const entry = {
        job: {
          id,
          path,
          name: name.trim().slice(0, 120),
          state: "running",
          at: from.toISOString(),
          maxSeconds,
          endsBy: new Date(from.getTime() + maxSeconds * 1000).toISOString(),
          ...(cells === undefined ? {} : { cells }),
        } as Job,
        outputs: [] as NbOutput[],
        end,
      };

      let telling: NodeJS.Timeout | undefined;
      const tell = (): void => {
        telling ??= setTimeout(() => {
          telling = undefined;
          options.changed(path);
        }, TOLD_EVERY_MS);
      };
      let chars = 0;
      const part = ({ source, script }: JobCode["parts"][number]) =>
        new Promise<{ status: RunStatus; report: RunReport | undefined }>((resolve) => {
          let clearing = false;
          const runId: string = sessions.start(
            session,
            source,
            {
              output(output) {
                entry.outputs = placeOutput(entry.outputs, output, clearing);
                clearing = false;
                chars += JSON.stringify(output).length;
                // The last of what it printed is kept: it says how it ended.
                while (chars > MAX_OUTPUT_CHARS && entry.outputs.length > 1)
                  chars -= JSON.stringify(entry.outputs.shift()).length;
                tell();
              },
              clear(wait) {
                clearing = wait;
                if (!wait) entry.outputs = [];
                tell();
              },
              // Nobody is there to answer.
              inputRequested: () => sessions.input(runId, ""),
              done: (status, report) => resolve({ status, report }),
            },
            {
              ...(script === undefined ? {} : { script }),
              limit: { over: time.signal, graceMs: graceSeconds * 1000 },
            },
          );
        });

      async function run(): Promise<void> {
        const reports: RunReport[] = [];
        let status: RunStatus = "ok";
        for (const one of code.parts) {
          const ended = await part(one);
          if (ended.report !== undefined) reports.push(ended.report);
          status = ended.status;
          if (status !== "ok" || over !== undefined) break;
        }
        clearTimeout(timer);
        const kernel = sessions.info(session);
        sessions.shutdown(session);
        const seconds = (performance.now() - began) / 1000;
        const { endsBy: _, ...was } = entry.job;
        const ended: Job = {
          ...was,
          state:
            closing || status === "cancelled"
              ? "closed"
              : over === "limit"
                ? "limit"
                : over === "person"
                  ? "stopped"
                  : status === "ok"
                    ? "finished"
                    : "failed",
          seconds,
          cpuSeconds: reports.reduce((sum, report) => sum + report.cpuSeconds, 0),
          peakRssKb: Math.max(0, ...reports.map((report) => report.peakRssKb)),
          files: written(reports),
        };
        const last = reports.at(-1);
        await code
          .record?.({
            at: entry.job.at,
            name: entry.job.name,
            status: over === undefined ? status : "cancelled",
            stored: runRecordOf(
              last ?? { wallSeconds: seconds, cpuSeconds: 0, peakRssKb: 0 },
              kernel,
            ),
          })
          .catch(() => undefined);
        // Only now: who sees that it ended finds its record too.
        entry.job = ended;
      }
      store({ job: entry.job, outputs: [] });
      trim();
      const running: Live = Object.assign(entry, {
        done: Promise.resolve()
          .then(run)
          .catch(() => {
            const { endsBy: _, ...was } = entry.job;
            entry.job = { ...was, state: "failed" };
          })
          .finally(() => {
            clearTimeout(timer);
            clearTimeout(telling);
            live.delete(id);
            try {
              if (existsSync(projectDir)) store({ job: entry.job, outputs: entry.outputs });
            } catch {
              // A project that cannot be written still says in this window how the job ended.
            }
            options.changed(path);
            options.emit(entry.job);
          }),
      });
      live.set(id, running);
      options.changed(path);
      options.emit(entry.job);
      return { id };
    });
  }

  const find = (id: string): Kept => {
    const found = live.get(id) ?? stored(id);
    if (found === undefined) throw refusal("not_found", "no such job");
    return found;
  };
  let closing = false;

  return {
    start,
    list: (path: string): Methods["jobs.list"]["result"] => ({
      jobs: all().flatMap(({ job }) => (job.path === path ? [job] : [])),
    }),
    read(id: string): Methods["jobs.read"]["result"] {
      const { job, outputs } = find(id);
      return { job, outputs: [...outputs] };
    },
    stop(id: string): Record<string, never> {
      find(id);
      live.get(id)?.end("person");
      return {};
    },
    forget(id: string): Record<string, never> {
      const { job } = find(id);
      if (live.has(id)) throw refusal("rejected", "The job is running. Stop it first.");
      rmSync(fileOf(id), { force: true });
      options.changed(job.path);
      return {};
    },
    /** What runs now. */
    running: (): Job[] => [...live.values()].map(({ job }) => job),
    /** The application is closing: what runs is interrupted, has a few seconds to save, and says so the next time. */
    async close(): Promise<void> {
      closing = true;
      const ending = Promise.all([...live.values()].map(({ done }) => done));
      for (const job of live.values()) job.end("person");
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        ending,
        new Promise((resolve) => {
          timer = setTimeout(resolve, CLOSING_MS);
        }),
      ]);
      clearTimeout(timer);
      for (const id of live.keys()) sessions.shutdown(SESSION + id);
      await ending;
    },
  };
}
export type JobsService = ReturnType<typeof createJobsService>;
