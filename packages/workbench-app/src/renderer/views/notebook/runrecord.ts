import type { NbCell } from "../../outputs/types";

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
  /** When it ended (ISO), and the mark of the text that ran (`textMark`). */
  at?: string;
  source?: string;
}

/** Where a run ran: the kernel's environment, its Python and the mark of its exact versions. */
export interface RunPlace {
  readonly environment?: string | undefined;
  readonly python?: string | undefined;
  /** Another language, and its version. */
  readonly language?: string | undefined;
  readonly version?: string | undefined;
  readonly lockfile?: string | undefined;
}

/** What a cell keeps of its last run, in `metadata.kinquiria.run`. */
export interface StoredRun {
  wallSeconds: number;
  cpuSeconds: number;
  peakRssKb: number;
  /** Where it ran, said as it is: `host toolchain only` for the local kernel (ADR-0043). */
  environment?: string;
  /** The Python that ran it and the first characters of its `pixi.lock`'s hash (ADR-0061). */
  python?: string;
  /** Another language that ran it, and its version, in place of Python's. */
  language?: string;
  version?: string;
  lockfile?: string;
  /** The project files the run read and wrote; absent when its kernel did not say. */
  files?: RunFiles;
  /** When it ended, and the mark of the text that ran: another text now means the output is from an earlier one. */
  at?: string;
  source?: string;
  /** The agent ran it; without it, a person did. */
  by?: "agent";
}

const object = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** The cell with its count and use of the run that just ended; every other key stays. */
export function withRun(cell: NbCell, record: RunRecord, place: RunPlace | undefined): NbCell {
  if (cell.cell_type !== "code") return cell;
  const mark = object(cell.metadata?.kinquiria) ?? {};
  const run: StoredRun = {
    ...record.usage,
    ...(place?.environment === undefined ? {} : { environment: place.environment }),
    ...(place?.python === undefined ? {} : { python: place.python }),
    ...(place?.version === undefined || place.language === undefined
      ? {}
      : { language: place.language, version: place.version }),
    ...(place?.lockfile === undefined ? {} : { lockfile: place.lockfile }),
    ...(record.at === undefined ? {} : { at: record.at }),
    ...(record.source === undefined ? {} : { source: record.source }),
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
    ...(typeof run.python === "string" ? { python: run.python } : {}),
    ...(typeof run.language === "string" ? { language: run.language } : {}),
    ...(typeof run.version === "string" ? { version: run.version } : {}),
    ...(typeof run.lockfile === "string" ? { lockfile: run.lockfile } : {}),
    ...(typeof run.at === "string" ? { at: run.at } : {}),
    ...(typeof run.source === "string" ? { source: run.source } : {}),
    ...(run.by === "agent" ? { by: "agent" as const } : {}),
    ...(files === undefined ? {} : { files }),
  };
}

/** A duration as the mockup writes it: `40 ms`, `1.2 s`, `31 s`, `2 min 5 s`, `2 h 14 min`. */
export function duration(seconds: number): string {
  if (seconds < 0.1) return `${Math.round(seconds * 1000)} ms`;
  if (seconds < 9.95) return `${seconds.toFixed(1)} s`;
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole} s`;
  if (whole < 3600)
    return `${Math.floor(whole / 60)} min${whole % 60 === 0 ? "" : ` ${whole % 60} s`}`;
  const minutes = Math.round(whole / 60);
  return `${Math.floor(minutes / 60)} h${minutes % 60 === 0 ? "" : ` ${minutes % 60} min`}`;
}

/** The most memory a run held, as the mockup writes it: `96 MB`. */
export const memory = (peakRssKb: number): string => {
  const mb = (peakRssKb * 1024) / 1e6;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
};
