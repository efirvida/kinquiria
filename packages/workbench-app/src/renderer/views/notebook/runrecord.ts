import type { NbCell } from "./types";

/** What a finished run reports: its count and what it cost (ADR-0044 decision 5). */
export interface RunRecord {
  executionCount?: number;
  usage: { wallSeconds: number; cpuSeconds: number; peakRssKb: number };
}

/** What a cell keeps of its last run, in `metadata.kinquiria.run`. */
export interface StoredRun {
  wallSeconds: number;
  cpuSeconds: number;
  peakRssKb: number;
  /** Where it ran, said as it is: `host toolchain only` for the local kernel (ADR-0043). */
  environment?: string;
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
  };
  return {
    ...cell,
    execution_count: record.executionCount ?? cell.execution_count,
    metadata: { ...(cell.metadata ?? {}), kinquiria: { ...mark, run } },
  };
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** The run a cell stores, or nothing when it has none or the file holds something else. */
export function runOf(cell: NbCell): StoredRun | undefined {
  const run = object(object(cell.metadata?.kinquiria)?.run);
  if (run === undefined) return undefined;
  if (!finite(run.wallSeconds) || !finite(run.cpuSeconds) || !finite(run.peakRssKb))
    return undefined;
  return {
    wallSeconds: run.wallSeconds,
    cpuSeconds: run.cpuSeconds,
    peakRssKb: run.peakRssKb,
    ...(typeof run.environment === "string" ? { environment: run.environment } : {}),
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
