/**
 * Resumable handoff (ARCHITECTURE.md §21.4 M4): a deterministic, timestamp-free
 * reading of ledger state that another person or host can use without the
 * original session. It lists what is open, failed and alternative; it never
 * summarizes the research into a verdict (ADR-0001).
 */
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, normalize, sep } from "node:path";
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

export interface RecordedRun {
  readonly id: string;
  readonly activityKind?: string;
  readonly tool?: string;
}

/** A check that applies to the subject's current revision. */
export interface AppliedCheck {
  readonly id: string;
  readonly dimension: CheckDimension;
  readonly outcome: CheckOutcome;
  readonly performedBy: { readonly id: string; readonly exposure: string };
  /** The file this check points to; `included` when it is present under `<ledger>/evidence/`. */
  readonly evidence?: {
    readonly path: string;
    readonly included: boolean;
    /** The item of the evidence file this check corresponds to, when the check records it. */
    readonly item?: string;
  };
}

export interface LinkReport {
  readonly id: string;
  readonly relation: string;
  readonly target: { readonly kind: string; readonly id: string };
  readonly qualifier?: { readonly value: string; readonly by: string; readonly note?: string };
  /** For a `limits` link: the claim whose reach the passage narrows. */
  readonly limits?: { readonly claimId: string; readonly claimText: string };
  /** Page and first quote of the link's locator, when it has them. */
  readonly locator?: { readonly page?: string; readonly quote?: string };
  readonly checks: readonly AppliedCheck[];
}

/**
 * Whether a claim may be stated, derived mechanically from recorded links and
 * checks under the rule in `HANDOFF_LIMITS`; never a verdict on correctness.
 */
export interface ClaimStatement {
  readonly claimId: string;
  readonly status: "statable" | "contested" | "do_not_state";
  readonly reason: string;
  readonly scope?: string;
  /** Confirmed supporting links only. */
  readonly support: readonly {
    readonly link: string;
    readonly target: { readonly kind: string; readonly id: string };
    readonly page?: string;
  }[];
  readonly limitations: readonly {
    readonly link: string;
    readonly by: string;
    readonly quote?: string;
    readonly page?: string;
    readonly note?: string;
    /** The claim this passage limits. */
    readonly limits: { readonly claimId: string; readonly claimText: string };
    readonly confirmed: boolean;
  }[];
  /** Refuting link ids. */
  readonly counterEvidence: readonly string[];
}

/** A source the evidence links point to; its files are never included. */
export interface HandoffSource {
  readonly id: string;
  readonly title?: string;
  readonly doi?: string;
  readonly assets: readonly string[];
}

/** One claim, whether or not any question lists it. */
export interface ClaimReport {
  readonly id: string;
  readonly text: string;
  readonly scope?: string;
  /** Set when the claim has refuting links and no supporting one. */
  readonly note?: string;
  readonly links: readonly LinkReport[];
  readonly checks: readonly AppliedCheck[];
}

export interface DimensionReport {
  readonly catalogue: readonly { readonly dimension: CheckDimension; readonly meaning: string }[];
  /** Dimensions with no check on any subject in the ledger. */
  readonly neverRun: readonly CheckDimension[];
}

export interface Handoff {
  readonly integrity: {
    readonly ok: boolean;
    readonly drift: readonly DriftReport[];
    readonly conflicts: readonly string[];
  };
  readonly questions: readonly HandoffQuestion[];
  readonly claims: readonly ClaimReport[];
  readonly statements: readonly ClaimStatement[];
  readonly sources: readonly HandoffSource[];
  readonly dimensions: DimensionReport;
  /** `active`: queued/running, resume by reconciling the handle. `failed`: failed, blocked or cancelled. Done runs are results, not pending. */
  readonly runs: {
    readonly active: readonly RunSummary[];
    readonly failed: readonly RunSummary[];
    /** Runs with no compute status (e.g. extractions): recorded, neither pending nor failed. */
    readonly recorded: readonly RecordedRun[];
  };
  readonly branches: readonly {
    readonly base: string;
    readonly attempts: readonly BranchAttempt[];
  }[];
  readonly limits: readonly string[];
}

/** One-line meanings, from the `CHECK_DIMENSION` doc comments in `@gentle-science/core`. */
const DIMENSION_MEANING: Record<CheckDimension, string> = {
  "locator-validity": "The locator resolves and matches the exact asset revision.",
  "semantic-support":
    "The evidence supports, refutes or merely mentions the claim, under its scope.",
  "execution-reproduction":
    "A recorded execution reproduces the result within declared tolerances.",
  "methodological-assessment":
    "Assumptions, design, uncertainty and inferential scope under a domain profile.",
};

export const HANDOFF_LIMITS: readonly string[] = [
  "Statements are derived mechanically from recorded links and checks under the stated rule; they say nothing about correctness, and a statable claim must be stated with its scope and limitations.",
  "Counts and lists reflect recorded checks only; they say nothing about whether the content is correct.",
  "Open checks are listed only for dimensions with at least one recorded check on the question; other dimensions appear as not_run counts in coverage, and dimensions with no check anywhere are listed under Check dimensions.",
  "Claims are listed whether or not a question references them; a claim's checks are those bound to its current revision, so older checks are not shown there.",
  "A run with no compute status is listed as recorded: it was not tracked as a compute job, which says nothing about whether it succeeded.",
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

/** A relative evidence path that stays inside the evidence directory, or undefined. */
function evidenceRelative(path: string): string | undefined {
  if (isAbsolute(path)) return undefined;
  const rel = normalize(path);
  return rel === ".." || rel.startsWith(`..${sep}`) ? undefined : rel;
}

/** What a `limits` passage limits: the claim, the passage, its page, who declared it and any note. */
function limitsLine(
  limits: { readonly claimId: string; readonly claimText: string },
  quote: string | undefined,
  page: string | undefined,
  by: string,
  note: string | undefined,
): string {
  const passage = [quote !== undefined ? `"${quote}"` : "no quoted passage"];
  if (page !== undefined) passage.push(`page ${page}`);
  return `limits claim ${limits.claimId} ("${limits.claimText}"): ${passage.join(", ")}, declared by ${by}${note !== undefined ? ` — note: ${note}` : ""}`;
}

function locatorOf(locator: unknown): { page?: string; quote?: string } | undefined {
  const selectors = (locator as { selectors?: { type?: string; exact?: string; value?: string }[] })
    ?.selectors;
  if (!Array.isArray(selectors)) return undefined;
  const quote = selectors.find((x) => x.type === "TextQuoteSelector" && x.exact)?.exact;
  const page = selectors
    .map((x) =>
      x.type === "FragmentSelector" ? /^page=(\d+)$/.exec(x.value ?? "")?.[1] : undefined,
    )
    .find((x) => x !== undefined);
  if (quote === undefined && page === undefined) return undefined;
  return { ...(page !== undefined ? { page } : {}), ...(quote !== undefined ? { quote } : {}) };
}

export async function buildHandoff(
  ledger: FileLedger,
  options: { libraryRoot?: string } = {},
): Promise<Handoff> {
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

  const includedEvidence = (path: string): boolean => {
    const rel = evidenceRelative(path);
    return rel !== undefined && existsSync(join(ledger.root, "evidence", rel));
  };
  const appliedChecks = async (e: { kind: string; id: string; byteHash: string }) =>
    (await ledger.checks({ kind: e.kind as never, id: e.id }, e.byteHash))
      .map(
        (r): AppliedCheck => ({
          id: r.id,
          dimension: r.dimension,
          outcome: r.outcome,
          performedBy: { id: r.performedBy.id, exposure: r.performedBy.exposure },
          ...(typeof r.evidence === "string"
            ? {
                evidence: {
                  path: r.evidence,
                  included: includedEvidence(r.evidence),
                  ...(typeof r.evidenceItem === "string" ? { item: r.evidenceItem } : {}),
                },
              }
            : {}),
        }),
      )
      .sort(byKey((k) => `${k.dimension}/${k.performedBy.id}/${k.id}`));

  const claims: ClaimReport[] = [];
  for (const c of entities.filter((e) => e.kind === "claim").sort(byKey((e) => e.id))) {
    const body = content(c);
    const claimText = typeof body.text === "string" ? body.text : "";
    const links: LinkReport[] = [];
    for (const l of entities
      .filter((e) => e.kind === "evidence-link" && content(e).claimId === c.id)
      .sort(byKey((e) => e.id))) {
      const lc = content(l);
      const target = (lc.target ?? {}) as { kind?: unknown; id?: unknown };
      const q = lc.qualifier as { value?: unknown; by?: unknown; note?: unknown } | undefined;
      const locator = locatorOf(lc.locator);
      links.push({
        id: l.id,
        relation: typeof lc.relation === "string" ? lc.relation : "?",
        target: {
          kind: typeof target.kind === "string" ? target.kind : "?",
          id: typeof target.id === "string" ? target.id : "?",
        },
        ...(q && typeof q.value === "string"
          ? {
              qualifier: {
                value: q.value,
                by: typeof q.by === "string" ? q.by : "?",
                ...(typeof q.note === "string" && q.note.trim() !== "" ? { note: q.note } : {}),
              },
            }
          : {}),
        ...(q?.value === "limits" ? { limits: { claimId: c.id, claimText: claimText } } : {}),
        ...(locator ? { locator } : {}),
        checks: await appliedChecks(l),
      });
    }
    const refuters = links.filter((l) => l.relation === "refutes").map((l) => l.id);
    const supported = links.some((l) => l.relation === "supports");
    claims.push({
      id: c.id,
      text: claimText,
      ...(body.scope !== undefined
        ? { scope: typeof body.scope === "string" ? body.scope : JSON.stringify(body.scope) }
        : {}),
      ...(!supported && refuters.length > 0
        ? { note: `no supporting link; refuted by ${refuters.join(", ")}` }
        : {}),
      links,
      checks: await appliedChecks(c),
    });
  }

  const outcomesOf = (checks: readonly AppliedCheck[], dimension: CheckDimension) =>
    checks.filter((k) => k.dimension === dimension).map((k) => k.outcome);
  const allPass = (outcomes: readonly CheckOutcome[]) =>
    outcomes.length > 0 && outcomes.every((o) => o === "pass");
  const isConfirmed = (l: LinkReport) =>
    allPass(outcomesOf(l.checks, "locator-validity")) &&
    allPass(outcomesOf(l.checks, "semantic-support"));
  const statements: ClaimStatement[] = claims.map((c) => {
    const supporting = c.links.filter((l) => l.relation === "supports");
    const confirmed = supporting.filter(isConfirmed);
    const refuting = c.links.filter((l) => l.relation === "refutes").map((l) => l.id);
    const ids = (ls: readonly { id: string }[]) => ls.map((l) => l.id).join(", ");
    let status: ClaimStatement["status"];
    let reason: string;
    if (!check.drift.length && !check.conflicts.length) {
      if (confirmed.length > 0 && refuting.length === 0) {
        status = "statable";
        reason = `confirmed support: ${ids(confirmed)}`;
      } else if (confirmed.length > 0) {
        status = "contested";
        reason = `confirmed support (${ids(confirmed)}) and refuting link(s) ${refuting.join(", ")}: do not state as supported`;
      } else if (refuting.length > 0) {
        status = "do_not_state";
        reason = `refuted by ${refuting.join(", ")}; no confirmed supporting link`;
      } else if (supporting.length > 0) {
        status = "do_not_state";
        reason = `support not confirmed on current revision: ${ids(supporting)}`;
      } else {
        status = "do_not_state";
        reason = "no supporting link";
      }
    } else {
      status = "do_not_state";
      reason = "integrity not ok: resolve drift or conflicts first";
    }
    const limitations = c.links
      .filter(
        (l) =>
          l.relation === "mentions" &&
          l.qualifier?.value === "limits" &&
          l.qualifier.by.trim() !== "" &&
          l.qualifier.by !== "?",
      )
      .map((l) => ({
        link: l.id,
        by: l.qualifier?.by as string,
        ...(l.locator?.quote !== undefined ? { quote: l.locator.quote } : {}),
        ...(l.locator?.page !== undefined ? { page: l.locator.page } : {}),
        ...(l.qualifier?.note !== undefined ? { note: l.qualifier.note } : {}),
        limits: { claimId: c.id, claimText: c.text },
        confirmed: allPass(outcomesOf(l.checks, "semantic-support")),
      }));
    return {
      claimId: c.id,
      status,
      reason,
      ...(c.scope !== undefined ? { scope: c.scope } : {}),
      support: confirmed.map((l) => ({
        link: l.id,
        target: l.target,
        ...(l.locator?.page !== undefined ? { page: l.locator.page } : {}),
      })),
      limitations,
      counterEvidence: refuting,
    };
  });

  const libraryRoot = options.libraryRoot ?? join(ledger.root, "library");
  const sourceAssets = new Map<string, Set<string>>();
  for (const l of entities.filter((e) => e.kind === "evidence-link")) {
    const lc = content(l);
    const target = lc.target as { kind?: unknown; id?: unknown } | undefined;
    if (target?.kind !== "source" || typeof target.id !== "string") continue;
    const assets = sourceAssets.get(target.id) ?? new Set<string>();
    const loc = lc.locator as { assetId?: unknown; asset?: unknown } | undefined;
    for (const a of [loc?.assetId, loc?.asset]) if (typeof a === "string") assets.add(a);
    sourceAssets.set(target.id, assets);
  }
  const sources: HandoffSource[] = [...sourceAssets.entries()]
    .sort(byKey(([id]) => id))
    .map(([id, assets]) => {
      const meta = read(libraryRoot, `sources/${id}.json`);
      const ids = Array.isArray(meta?.externalIds)
        ? (meta.externalIds as { scheme?: unknown; value?: unknown }[])
        : [];
      const doi = ids.find((x) => x.scheme === "doi" && typeof x.value === "string")?.value;
      return {
        id,
        ...(typeof meta?.title === "string" ? { title: meta.title } : {}),
        ...(typeof doi === "string" ? { doi } : {}),
        assets: [...assets].sort(),
      };
    });

  const dimensionsRun = new Set(
    entities.filter((e) => e.kind === "check").map((e) => content(e).dimension),
  );
  const dimensions: DimensionReport = {
    catalogue: ALL_CHECK_DIMENSIONS.map((dimension) => ({
      dimension,
      meaning: DIMENSION_MEANING[dimension],
    })),
    neverRun: ALL_CHECK_DIMENSIONS.filter((d) => !dimensionsRun.has(d)),
  };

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
    failed: runs.filter((r) => ["failed", "blocked", "cancelled"].includes(r.state)),
  };
  const recorded: RecordedRun[] = entities
    .filter((e) => e.kind === "run" && typeof content(e).state !== "string")
    .map((e) => {
      const a = content(e).activity as { kind?: unknown; tool?: unknown } | undefined;
      return {
        id: e.id,
        ...(typeof a?.kind === "string" ? { activityKind: a.kind } : {}),
        ...(typeof a?.tool === "string" ? { tool: a.tool } : {}),
      };
    })
    .sort(byKey((r) => r.id));

  return {
    integrity: {
      ok: check.drift.length === 0 && check.conflicts.length === 0,
      drift: check.drift,
      conflicts: check.conflicts,
    },
    questions,
    claims,
    statements,
    sources,
    dimensions,
    runs: { ...runGroups, recorded },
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
  out.push("", "## Statements (derived from recorded links and checks, not a verdict)", "");
  if (h.statements.length === 0) out.push("- none recorded");
  for (const s of h.statements) {
    const label =
      s.status === "statable"
        ? "**statable**"
        : s.status === "contested"
          ? "**contested**"
          : "**do not state**";
    out.push(`- ${s.claimId} — ${label}: ${s.reason}`);
    if (s.scope) out.push(`  - scope: ${s.scope.replace(/^scope:\s*/i, "")}`);
    for (const p of s.support)
      out.push(
        `  - support: ${p.link} → ${p.target.kind} ${p.target.id}${p.page !== undefined ? `, page ${p.page}` : ""}`,
      );
    for (const l of s.limitations)
      out.push(
        `  - limitation (${l.link}, declared by ${l.by}, ${l.confirmed ? "confirmed" : "unconfirmed"})${l.quote !== undefined ? `: "${l.quote}"` : ""}`,
        `    - ${limitsLine(l.limits, l.quote, l.page, l.by, l.note)}`,
      );
    if (s.counterEvidence.length > 0)
      out.push(`  - counter-evidence: ${s.counterEvidence.join(", ")}`);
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
  out.push("", "## Claims", "");
  if (h.claims.length === 0) out.push("- none recorded");
  const renderChecks = (checks: readonly AppliedCheck[], indent: string) => {
    if (checks.length === 0)
      out.push(
        indent === ""
          ? "- checks on the claim itself: none (support is judged on its links, below)"
          : `${indent}- checks on this link's current revision: none`,
      );
    for (const k of checks)
      out.push(
        `${indent}- check ${k.id}: ${k.dimension} / ${k.outcome} / ${k.performedBy.id} / ${k.performedBy.exposure}${k.evidence ? ` / evidence: ${k.evidence.path} — ${k.evidence.item !== undefined ? `item ${k.evidence.item}` : "item: none recorded"} (${k.evidence.included ? "included" : "not included"} in this record)` : ""}`,
      );
  };
  for (const c of h.claims) {
    out.push(`### ${c.id} — ${c.text}`, "");
    if (c.scope) out.push(`- scope: ${c.scope.replace(/^scope:\s*/i, "")}`);
    if (c.note) out.push(`- **${c.note}**`);
    renderChecks(c.checks, "");
    for (const l of c.links) {
      const q = l.qualifier ? ` (qualifier: ${l.qualifier.value}, by ${l.qualifier.by})` : "";
      out.push(`- link ${l.id}: ${l.relation}${q} → ${l.target.kind} ${l.target.id}`);
      if (l.limits)
        out.push(
          `  - ${limitsLine(l.limits, l.locator?.quote, l.locator?.page, l.qualifier?.by ?? "?", l.qualifier?.note)}`,
        );
      renderChecks(l.checks, "  ");
    }
    out.push("");
  }
  out.push("## Sources (files not included; obtain by DOI and verify the hash)", "");
  if (h.sources.length === 0) out.push("- none recorded");
  for (const s of h.sources)
    out.push(
      `- ${s.id} — ${s.title ?? "untitled"} — doi ${s.doi ?? "unknown"} — asset ${s.assets.join(", ") || "none"}`,
    );
  out.push("", "## Check dimensions", "");
  out.push(
    h.dimensions.neverRun.length === 0
      ? "Every dimension has at least one recorded check."
      : `Never run on any subject: ${h.dimensions.neverRun.join(", ")}`,
    "",
  );
  for (const d of h.dimensions.catalogue) out.push(`- ${d.dimension}: ${d.meaning}`);
  out.push("", "## Compute runs", "", "### Active (reconcile by handle)", "");
  if (h.runs.active.length === 0) out.push("- none recorded");
  for (const r of h.runs.active)
    out.push(`- ${r.id} [${r.state}] backend ${r.backend ?? "?"}, handle ${r.handle ?? "none"}`);
  out.push("", "### Failed, blocked or cancelled", "");
  if (h.runs.failed.length === 0) out.push("- none recorded");
  for (const r of h.runs.failed)
    out.push(`- ${r.id} [${r.state}]${r.reason ? ` — ${r.reason}` : ""}`);
  out.push("", "### Recorded runs (no compute status)", "");
  if (h.runs.recorded.length === 0) out.push("- none recorded");
  for (const r of h.runs.recorded)
    out.push(
      `- ${r.id}${r.activityKind ? ` ${r.activityKind}` : ""}${r.tool ? ` (${r.tool})` : ""}`,
    );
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
