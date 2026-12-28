/**
 * What is kept of a run (ADR-0043): what it used, the files it opened, and where it ran. A notebook's cell keeps it in
 * its metadata and a script's run in the project's record (ADR-0073); it is the same record.
 */
import type { KernelInfo } from "./kernel-sessions.js";
import type { RunFiles, RunReport } from "./notebook.js";

export interface StoredRun {
  readonly wallSeconds: number;
  readonly cpuSeconds: number;
  readonly peakRssKb: number;
  readonly files?: RunFiles;
  readonly environment?: string;
  readonly python?: string;
  /** Another language that ran it, and its version, in place of Python's. */
  readonly language?: string;
  readonly version?: string;
  readonly lockfile?: string;
  /** It ran on another computer (ADR-0087): its name here, its number in the queue there, and the lines before it. */
  readonly computer?: {
    readonly name: string;
    readonly number?: string;
    readonly node?: string;
    readonly before?: string;
    /** The environment of the project that was sent for it: its exact packages are known. */
    readonly environment?: { readonly name: string; readonly lock: string };
  };
  /** The agent ran it; without it, a person did. */
  readonly by?: "agent";
}

export const runRecordOf = (report: RunReport, kernel: KernelInfo): StoredRun => ({
  wallSeconds: report.wallSeconds,
  cpuSeconds: report.cpuSeconds,
  peakRssKb: report.peakRssKb,
  ...(report.files === undefined ? {} : { files: report.files }),
  ...(kernel.environment === undefined ? {} : { environment: kernel.environment }),
  ...(kernel.python === undefined ? {} : { python: kernel.python }),
  ...(kernel.version === undefined || kernel.language === undefined
    ? {}
    : { language: kernel.language, version: kernel.version }),
  ...(kernel.lockfile === undefined ? {} : { lockfile: kernel.lockfile }),
});
