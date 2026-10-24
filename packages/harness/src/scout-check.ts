/**
 * Check a scout's `path:line` references against the files — the contract says every finding
 * points at a place, and a model can read a file and still cite the wrong lines (seen in a real
 * run: it cited `checks.ts:35-44` for a constant at line 52). A finding that names a `symbol` is
 * confirmed only if the cited lines contain it; one without a symbol is `unchecked`, not trusted.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { type ScoutReport, validateScoutReport } from "@gentle-science/core";

export type RefStatus =
  | "confirmed"
  | "mismatch"
  | "unchecked"
  | "missing_file"
  | "out_of_range"
  | "refused";

export interface CheckedFinding {
  readonly ref: string;
  readonly status: RefStatus;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function checkScoutFindings(
  report: unknown,
  root: string,
): { findings: readonly CheckedFinding[]; allConfirmed: boolean } {
  if (validateScoutReport(report).length > 0) throw new Error("not a valid scout report");
  const base = resolve(root);
  const findings = (report as ScoutReport).findings.map((finding): CheckedFinding => {
    const match = /^(.+?):(\d+)(?:-(\d+))?$/.exec(finding.ref);
    if (match === null) return { ref: finding.ref, status: "refused" };
    const [, path, from, to] = match as unknown as [string, string, string, string | undefined];
    const target = resolve(base, path);
    if (target !== base && !target.startsWith(base + sep))
      return { ref: finding.ref, status: "refused" };
    if (!existsSync(target) || !statSync(target).isFile())
      return { ref: finding.ref, status: "missing_file" };
    if (statSync(target).size > MAX_FILE_BYTES) return { ref: finding.ref, status: "refused" };
    const lines = readFileSync(target, "utf8").split("\n");
    const start = Number(from);
    const end = Number(to ?? from);
    if (start < 1 || end < start || end > lines.length)
      return { ref: finding.ref, status: "out_of_range" };
    if (finding.symbol === undefined) return { ref: finding.ref, status: "unchecked" };
    return {
      ref: finding.ref,
      status: lines
        .slice(start - 1, end)
        .join("\n")
        .includes(finding.symbol)
        ? "confirmed"
        : "mismatch",
    };
  });
  return {
    findings,
    allConfirmed: findings.length > 0 && findings.every((f) => f.status === "confirmed"),
  };
}
