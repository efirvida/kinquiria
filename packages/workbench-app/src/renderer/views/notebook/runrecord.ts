import type { NbCell } from "./types";

/** One project file a run opened (ADR-0043); `bytes` and `mtime` are absent for a file that was not there. */
export interface RunFile {
  readonly path: string;
  readonly role: "read" | "written";
  readonly bytes?: number;
  readonly mtime?: string;
}

/** The files of a run and how they were seen; `dropped` counts the ones the list leaves out. */
export interface RunFiles {
  readonly via: "python-audit-hook";
  readonly entries: readonly RunFile[];
  readonly dropped?: number;
}

/** What a finished run reports: its count, what it cost (ADR-0044 decision 5) and the files it opened (ADR-0043). */
export interface RunRecord {
  executionCount?: number;
  usage: { wallSeconds: number; cpuSeconds: number; peakRssKb: number };
  files?: RunFiles;
}

/** What each way of seeing files cannot see, in words: said with the files, never left out. */
export const FILES_SEEN: Record<RunFiles["via"], string> = {
  "python-audit-hook":
    "Seen through Python's open() in the kernel: a file that a subprocess or native code opens is not listed.",
};

/** What a cell keeps of its last run, in `metadata.kinquiria.run`. */
export interface StoredRun {
  wallSeconds: number;
  cpuSeconds: number;
  peakRssKb: number;
  /** Where it ran, said as it is: `host toolchain only` for the local kernel (ADR-0043). */
  environment?: string;
  /** The project files the run read and wrote; absent when its kernel did not say. */
  files?: RunFiles;
}

const object = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** The cell with its count and use of the run that just ended; every other key stays. */
export function withRun(cell: NbCell, record: RunRecord, environment: string | undefined): NbCell {
  if (cell.cell_type !== "code") return cell;
  const mark = object(cell.metadata?.kinquiria) ?? {};
  const run: StoredRun = {
    ...record.usage,
    ...(environment === undefined ? {} : { environment }),
    ...(record.files === undefined ? {} : { files: record.files }),
  };
  return {
    ...cell,
    execution_count: record.executionCount ?? cell.execution_count,
    metadata: { ...(cell.metadata ?? {}), kinquiria: { ...mark, run } },
  };
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** The files a run stored, or nothing when the file holds something this version does not know. */
function filesOf(value: unknown): RunFiles | undefined {
  const files = object(value);
  if (files?.via !== "python-audit-hook" || !Array.isArray(files.entries)) return undefined;
  const entries: RunFile[] = [];
  for (const raw of files.entries) {
    const entry = object(raw);
    if (typeof entry?.path !== "string" || (entry.role !== "read" && entry.role !== "written"))
      return undefined;
    entries.push({
      path: entry.path,
      role: entry.role,
      ...(finite(entry.bytes) ? { bytes: entry.bytes } : {}),
      ...(typeof entry.mtime === "string" ? { mtime: entry.mtime } : {}),
    });
  }
  return { via: files.via, entries, ...(finite(files.dropped) ? { dropped: files.dropped } : {}) };
}

/** The run a cell stores, or nothing when it has none or the file holds something else. */
export function runOf(cell: NbCell): StoredRun | undefined {
  const run = object(object(cell.metadata?.kinquiria)?.run);
  if (run === undefined) return undefined;
  if (!finite(run.wallSeconds) || !finite(run.cpuSeconds) || !finite(run.peakRssKb))
    return undefined;
  const files = filesOf(run.files);
  return {
    wallSeconds: run.wallSeconds,
    cpuSeconds: run.cpuSeconds,
    peakRssKb: run.peakRssKb,
    ...(typeof run.environment === "string" ? { environment: run.environment } : {}),
    ...(files === undefined ? {} : { files }),
  };
}

/** A duration as the mockup writes it: `1.2 s`, or milliseconds when it is short. */
export function duration(seconds: number): string {
  return seconds < 0.1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(1)} s`;
}

/** `1.2 s · 0.5 s CPU · 212 MiB peak`. */
export function usageText(run: {
  wallSeconds: number;
  cpuSeconds: number;
  peakRssKb: number;
}): string {
  const peak =
    run.peakRssKb >= 1024
      ? `${Math.round(run.peakRssKb / 1024)} MiB`
      : `${Math.round(run.peakRssKb)} KiB`;
  return `${duration(run.wallSeconds)} · ${duration(run.cpuSeconds)} CPU · ${peak} peak`;
}
