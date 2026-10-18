/**
 * Resumable handoff (ARCHITECTURE.md §21.4 M4): a deterministic, timestamp-free
 * reading of ledger state that another person or host can use without the
 * original session. It lists what is open, failed and alternative; it never
 * summarizes the research into a verdict (ADR-0001).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_CHECK_DIMENSIONS, type CheckDimension, type CheckOutcome } from "@gentle-science/core";
import type { FileLedger } from "./engine.js";
import type { CheckCoverage, DriftReport } from "./index.js";

export interface PendingCheck {
  readonly subject: { readonly kind: string; readonly id: string };
  readonly dimension: CheckDimension;
  /** `stale`: history exists but nothing applies to the subject's current revision. */
  readonly reason: "not_run" | "inconclusive" | "stale" | "fail";
}

export interface HandoffQuestion {
  readonly id: string;
  readonly coverage: readonly CheckCoverage[];
  readonly open: readonly PendingCheck[];
  readonly failed: readonly PendingCheck[];
}

export interface BranchAttempt {
  readonly id: string;
  readonly status: string;
  readonly hypothesis?: string;
  readonly criterion?: string;
  readonly rationale?: string;
}

/** A compute Run another host may need to reconcile (`handle`) or must not mistake for a result. */
export interface RunSummary {
  readonly id: string;
  readonly state: string;
  readonly backend?: string;
  readonly handle?: string;
  readonly reason?: string;
}

export interface Handoff {
  readonly integrity: {
    readonly ok: boolean;
    readonly drift: readonly DriftReport[];
    readonly conflicts: readonly string[];
  };
  readonly questions: readonly HandoffQuestion[];
  /** `active`: queued/running, resume by reconciling the handle. `failed`: failed, blocked or cancelled. Done runs are results, not pending. */
  readonly runs: { readonly active: readonly RunSummary[]; readonly failed: readonly RunSummary[] };
  readonly branches: readonly {
    readonly base: string;
    readonly attempts: readonly BranchAttempt[];
  }[];
  readonly limits: readonly string[];
}

export const HANDOFF_LIMITS: readonly string[] = [
  "Counts and lists reflect recorded checks only; they say nothing about whether the content is correct.",
  "Open checks are listed only for dimensions with at least one recorded check on the question; other dimensions appear as not_run counts in coverage.",
  "Branches follow a default-reversible convention: decision entities with a `base`; attempts are never merged or deleted by this tool.",
  "Run state is the last one written to the ledger; it may lag the backend until a compute refresh is committed.",
  "Cold start was verified on a fresh directory and ledger object, not on a second host or user.",
];

const byKey =
  <T>(f: (x: T) => string) =>
  (a: T, b: T) =>
    f(a).localeCompare(f(b));

function read(root: string, path: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(join(root, path), "utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

export async function buildHandoff(ledger: FileLedger): Promise<Handoff> {
  await ledger.reindex();
  const entities = ledger.indexedEntities();
  const check = await ledger.check();
  const content = (e: { path: string }) => read(ledger.root, e.path) ?? {};

  const questions: HandoffQuestion[] = [];
  for (const q of entities.filter((e) => e.kind === "question").sort(byKey((e) => e.id))) {
    const claims = entities.filter(
      (e) =>
        e.kind === "claim" &&
        ((content(e).questionIds as string[] | undefined) ?? []).includes(q.id),
    );
    const subjects = claims.flatMap((c) => [
      c,
      ...entities.filter((l) => l.kind === "evidence-link" && content(l).claimId === c.id),
    ]);
    const coverage: CheckCoverage[] = [];
    for (const d of ALL_CHECK_DIMENSIONS) coverage.push(await ledger.checkCoverage(q.id, d));

    const histories = new Map<string, Awaited<ReturnType<FileLedger["checks"]>>>();
    for (const s of subjects)
      histories.set(s.id, await ledger.checks({ kind: s.kind as never, id: s.id }));
    const inPlay = new Set<CheckDimension>();
    for (const h of histories.values()) for (const r of h) inPlay.add(r.dimension);

    const open: PendingCheck[] = [];
    const failed: PendingCheck[] = [];
    for (const s of subjects) {
      for (const dimension of ALL_CHECK_DIMENSIONS.filter((d) => inPlay.has(d))) {
        const subject = { kind: s.kind, id: s.id };
        const applicable = (
          await ledger.checks({ kind: s.kind as never, id: s.id }, s.byteHash)
        ).filter((r) => r.dimension === dimension);
        if (applicable.length === 0) {
          const had = (histories.get(s.id) ?? []).some((r) => r.dimension === dimension);
          open.push({ subject, dimension, reason: had ? "stale" : "not_run" });
          continue;
        }
        const outcome = (applicable[0] as { outcome: CheckOutcome }).outcome;
        if (outcome === "fail") failed.push({ subject, dimension, reason: "fail" });
        else if (outcome !== "pass")
          open.push({ subject, dimension, reason: outcome as "inconclusive" | "not_run" });
      }
    }
    const order = byKey((p: PendingCheck) => `${p.subject.id}/${p.dimension}/${p.reason}`);
    questions.push({ id: q.id, coverage, open: open.sort(order), failed: failed.sort(order) });
  }

  const groups = new Map<string, BranchAttempt[]>();
  for (const e of entities.filter((x) => x.kind === "decision")) {
    const c = content(e);
    const base = typeof c.base === "string" ? c.base : "(no base)";
    const attempt: BranchAttempt = {
      id: e.id,
      status: typeof c.status === "string" ? c.status : "open",
      ...(typeof c.hypothesis === "string" ? { hypothesis: c.hypothesis } : {}),
      ...(typeof c.criterion === "string" ? { criterion: c.criterion } : {}),
      ...(typeof c.rationale === "string" ? { rationale: c.rationale } : {}),
    };
    groups.set(base, [...(groups.get(base) ?? []), attempt]);
  }
  const branches = [...groups.entries()]
    .sort(byKey(([b]) => b))
    .map(([base, attempts]) => ({ base, attempts: attempts.sort(byKey((a) => a.id)) }));

  const runs: RunSummary[] = entities
    .filter((e) => e.kind === "run")
    .map((e) => {
      const c = content(e);
      const str = (k: string) => (typeof c[k] === "string" ? (c[k] as string) : undefined);
      const reason = str("failure") ?? str("blockedReason");
      return {
        id: e.id,
        state: str("state") ?? "unknown",
        ...(str("backend") ? { backend: str("backend") as string } : {}),
        ...(str("handle") ? { handle: str("handle") as string } : {}),
        ...(reason ? { reason } : {}),
      };
    })
    .sort(byKey((r) => r.id));
  const runGroups = {
    active: runs.filter((r) => r.state === "queued" || r.state === "running"),
    failed: runs.filter((r) => ["failed", "blocked", "cancelled", "unknown"].includes(r.state)),
  };

  return {
    integrity: {
      ok: check.drift.length === 0 && check.conflicts.length === 0,
      drift: check.drift,
      conflicts: check.conflicts,
    },
    questions,
    runs: runGroups,
    branches,
    limits: HANDOFF_LIMITS,
  };
}

export function renderHandoffMarkdown(h: Handoff): string {
  const out: string[] = ["# Research handoff", "", "## Integrity", ""];
  if (h.integrity.ok) out.push("No drift or conflicts detected by `check()`.");
  else {
    out.push("**Resolve before relying on anything below.**");
    for (const d of h.integrity.drift)
      out.push(`- drift \`${d.kind}\` at \`${d.path}\`${d.detail ? `: ${d.detail}` : ""}`);
    for (const c of h.integrity.conflicts) out.push(`- conflict: ${c}`);
  }
  for (const q of h.questions) {
    out.push("", `## Question ${q.id}`, "", "### Open checks", "");
    if (q.open.length === 0) out.push("- none recorded");
    for (const p of q.open)
      out.push(`- ${p.subject.kind} ${p.subject.id} — ${p.dimension}: ${p.reason}`);
    out.push("", "### Failed checks", "");
    if (q.failed.length === 0) out.push("- none recorded");
    for (const p of q.failed)
      out.push(`- ${p.subject.kind} ${p.subject.id} — ${p.dimension}: ${p.reason}`);
    out.push("", "### Coverage (denominator, not a verdict)", "");
    for (const c of q.coverage) {
      const n = c.counts;
      out.push(
        `- ${c.dimension}: pass ${n.pass}, fail ${n.fail}, inconclusive ${n.inconclusive}, not_run ${n.not_run}`,
      );
    }
  }
  out.push("", "## Compute runs", "", "### Active (reconcile by handle)", "");
  if (h.runs.active.length === 0) out.push("- none recorded");
  for (const r of h.runs.active)
    out.push(`- ${r.id} [${r.state}] backend ${r.backend ?? "?"}, handle ${r.handle ?? "none"}`);
  out.push("", "### Failed, blocked or cancelled", "");
  if (h.runs.failed.length === 0) out.push("- none recorded");
  for (const r of h.runs.failed)
    out.push(`- ${r.id} [${r.state}]${r.reason ? ` — ${r.reason}` : ""}`);
  out.push("", "## Branches", "");
  if (h.branches.length === 0) out.push("- none recorded");
  for (const b of h.branches) {
    out.push(`### Base ${b.base}`, "");
    for (const a of b.attempts)
      out.push(
        `- ${a.id} [${a.status}]${a.rationale ? ` — ${a.rationale}` : ""}${a.criterion ? ` (criterion: ${a.criterion})` : ""}`,
      );
    out.push("");
  }
  out.push("## Limits", "", ...h.limits.map((l) => `- ${l}`), "");
  return out.join("\n");
}
