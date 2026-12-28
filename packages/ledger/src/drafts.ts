import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CheckRecord,
  type RevisionRef,
  validateCheck,
  validateLocator,
} from "@kinquiria/core";
import { type AdmissionResult, type FileLedger, sha256Hex } from "./engine.js";
import type { ClaimRecord, EvidenceLinkRecord } from "./index.js";
import { CANONICALIZATION_VERSION, revisionHash } from "./transactions.js";

/** One piece of evidence that waits to be admitted, with the revisions a check of it has to name. */
export interface DraftEvidence {
  readonly evidence: EvidenceLinkRecord;
  readonly subject: RevisionRef;
  readonly target: RevisionRef;
  /** Mechanical evidence retained with the draft; never an admitted check by itself. */
  readonly locatorCheck?: CheckRecord;
  /** What the person found when they compared the theorem with the claim (ADR-0085); a check once the claim is accepted. */
  readonly compared?: Compared;
}
/** Whether a theorem states what a claim says, by a person who read both. */
export interface Compared {
  readonly outcome: "pass" | "fail";
  readonly reason: string;
  readonly by: string;
  readonly at: string;
  /** The hash of the sentence and the limits it was compared with: other words were compared by nobody. */
  readonly words: string;
}
export interface ClaimDraft extends DraftEvidence {
  readonly draftVersion: 1;
  readonly path: string;
  readonly claim: ClaimRecord;
  readonly problems: readonly string[];
  /** Evidence after the first (ADR-0056, amendment 2026-12-24). */
  readonly also?: readonly DraftEvidence[];
  /** The person who wrote the claim; absent when the agent staged it. */
  readonly author?: string;
}
/** A draft file as it may be: a person's own has no evidence until they add some. */
export type StagedDraft = Omit<ClaimDraft, keyof DraftEvidence> & Partial<DraftEvidence>;

/** Every piece of evidence of a draft, the first one first. */
export function draftEvidence(draft: StagedDraft): readonly DraftEvidence[] {
  const { evidence, subject, target, locatorCheck, compared, also = [] } = draft;
  if (evidence === undefined || subject === undefined || target === undefined) return also;
  return [
    {
      evidence,
      subject,
      target,
      ...(locatorCheck === undefined ? {} : { locatorCheck }),
      ...(compared === undefined ? {} : { compared }),
    },
    ...also,
  ];
}

/** The draft with this evidence in the place of what it had. */
export function withDraftEvidence(
  draft: StagedDraft,
  evidence: readonly DraftEvidence[],
): StagedDraft {
  const {
    evidence: _e,
    subject: _s,
    target: _t,
    locatorCheck: _c,
    compared: _p,
    also: _a,
    ...rest
  } = draft;
  const [first, ...also] = evidence;
  return { ...rest, ...first, ...(also.length === 0 ? {} : { also }) };
}

/** What a comparison was made with: the sentence of a claim and what it applies to. */
export const wordsHash = ({ text, scope }: { text?: unknown; scope?: unknown }): string =>
  revisionHash({ text: String(text ?? ""), scope: String(scope ?? "") });

/** The revision a check of a link names, before the link is admitted and after. */
export const linkRevision = (link: EvidenceLinkRecord): RevisionRef => ({
  kind: "evidence-link",
  id: link.id,
  revision: sha256Hex(bytes("evidence-link", link)),
});
export interface PromotionContext {
  readonly transactionId: string;
  readonly ts: string;
  readonly agent: { readonly id: string; readonly session?: string };
}

/** Recognize intentional candidate envelopes, including candidates with invalid locators. */
export function isClaimDraft(value: unknown): boolean {
  const d = value as ClaimDraft | null;
  const candidate = (evidence: EvidenceLinkRecord | undefined): boolean =>
    typeof evidence?.id === "string" &&
    evidence.claimId === d?.claim.id &&
    typeof evidence.target?.id === "string" &&
    typeof evidence.locator === "object";
  return (
    d?.draftVersion === 1 &&
    typeof d.claim?.id === "string" &&
    typeof d.claim.text === "string" &&
    Array.isArray(d.claim.questionIds) &&
    // A person's own draft has no evidence until some is found (ADR-0056).
    (d.evidence === undefined || candidate(d.evidence)) &&
    (d.also === undefined ||
      (Array.isArray(d.also) && d.also.every((one) => candidate(one?.evidence))))
  );
}
function bytes(kind: string, record: object): string {
  return `${JSON.stringify({ ...record, schemaVersion: 1, kind }, null, 2)}\n`;
}

/** Supplied candidates only: no extraction, CLI, or implicit gate on direct ledger writes. */
export class DraftClaims {
  constructor(private readonly ledger: FileLedger) {}

  private path(id: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(id))
      throw new Error("draft claim id must be a filename-safe identifier");
    return `claims/draft/${id}.json`;
  }
  private save(draft: ClaimDraft): void {
    mkdirSync(join(this.ledger.root, "claims/draft"), { recursive: true });
    writeFileSync(
      join(this.ledger.root, this.path(draft.claim.id)),
      `${JSON.stringify(draft, null, 2)}\n`,
    );
  }
  inspect(id: string): ClaimDraft | undefined {
    const path = join(this.ledger.root, this.path(id));
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as ClaimDraft) : undefined;
  }
  async stage(
    claim: ClaimRecord,
    evidence: EvidenceLinkRecord,
    locatorCheck?: (draft: ClaimDraft) => CheckRecord,
  ): Promise<ClaimDraft> {
    const path = this.path(claim.id);
    await this.ledger.reindex();
    const target = this.ledger.entityByRef(evidence.target.kind, evidence.target.id);
    const draft: ClaimDraft = {
      draftVersion: 1,
      path,
      claim,
      evidence,
      subject: linkRevision(evidence),
      target: { ...evidence.target, revision: target?.byteHash ?? "" },
      problems: ["draft only: promotion requires a current matching locator-validity pass"],
    };
    // Restaging intentionally replaces the old candidate and discards its old check.
    // Build from the same pins as stage, then validate before crossing the save boundary.
    const check = locatorCheck?.(draft);
    if (check) {
      const problems = validateCheck(check).map((p) => `${p.path}: ${p.message}`);
      if (check.dimension !== "locator-validity")
        problems.push("draft check must be locator-validity");
      if (
        check.subject.kind !== draft.subject.kind ||
        check.subject.id !== draft.subject.id ||
        check.subject.revision !== draft.subject.revision
      )
        problems.push("draft check must pin the staged evidence revision");
      if (
        !check.inputs.some(
          (r) =>
            r.kind === draft.target.kind &&
            r.id === draft.target.id &&
            r.revision === draft.target.revision,
        )
      ) {
        problems.push("draft check must pin the staged target revision");
      }
      if (problems.length) throw new Error(problems.join("; "));
    }
    this.save(check ? { ...draft, locatorCheck: check } : draft);
    return this.inspect(claim.id) as ClaimDraft;
  }
  /** Admits a draft with all its evidence. `check` is the pass of the first; the others carry their own. */
  async promote(
    id: string,
    check: CheckRecord,
    context: PromotionContext,
  ): Promise<AdmissionResult> {
    const draft = this.inspect(id);
    if (!draft) return { accepted: false, problems: [`draft not found: ${id}`] };
    const [first, ...also] = draftEvidence(draft);
    if (!first) return { accepted: false, problems: [`draft has no evidence: ${id}`] };
    const result = await this.admit(
      [{ ...first, locatorCheck: check }, ...also],
      draft.claim.id,
      context,
      "ledger.draft-promotion",
      draft.claim,
    );
    this.save({ ...draft, problems: result.problems });
    return result;
  }

  /** Admits more evidence of a claim that is in the record, by the same rule as a promotion. */
  async admitEvidence(
    claimId: string,
    evidence: readonly DraftEvidence[],
    context: PromotionContext,
  ): Promise<AdmissionResult> {
    return this.admit(evidence, claimId, context, "claims-page");
  }

  private async admit(
    evidence: readonly DraftEvidence[],
    claimId: string,
    context: PromotionContext,
    instrument: string,
    claim?: ClaimRecord,
  ): Promise<AdmissionResult> {
    const malformed = evidence.flatMap(({ locatorCheck }) =>
      locatorCheck === undefined
        ? ["locator not_run: the passage was not looked for"]
        : validateCheck(locatorCheck).map((p) => `check ${p.path}: ${p.message}`),
    );
    if (malformed.length) return { accepted: false, problems: malformed };
    await this.ledger.reindex();
    const problems = evidence.flatMap((one) => this.problemsOf(one, claimId));
    if (claim !== undefined && !claim.text.trim())
      problems.push("candidate claim/evidence mismatch");
    const integrity = await this.ledger.check();
    if (integrity.drift.length || integrity.conflicts.length)
      problems.push("ledger integrity findings require resolution before promotion");
    if (problems.length) return { accepted: false, problems };
    const records = [
      ...(claim === undefined
        ? []
        : [{ path: `claims/${claim.id}.json`, kind: "claim" as const, record: claim }]),
      ...evidence.flatMap(({ evidence: link, locatorCheck }) => {
        const check = locatorCheck as CheckRecord;
        return [
          {
            path: `evidence-links/${link.id}.json`,
            kind: "evidence-link" as const,
            record: link,
          },
          { path: `checks/${check.id}.json`, kind: "check" as const, record: check },
        ];
      }),
    ];
    const used = new Map(
      evidence.flatMap(({ locatorCheck }) =>
        (locatorCheck?.inputs ?? []).map((ref) => [`${ref.kind}/${ref.id}`, ref] as const),
      ),
    );
    const contents = Object.fromEntries(records.map((r) => [r.path, bytes(r.kind, r.record)]));
    return this.ledger.commitTransaction({
      transaction: {
        schemaVersion: 1,
        transactionId: context.transactionId,
        phase: "commit",
        ts: context.ts,
        author: context.agent,
        baseRevisions: [],
        canonicalization: CANONICALIZATION_VERSION,
        eventId: context.transactionId,
        changes: records.map((r) => ({
          path: r.path,
          operation: "create",
          newByteHash: sha256Hex(contents[r.path] as string),
          newCanonicalHash: revisionHash(JSON.parse(contents[r.path] as string)),
        })),
      },
      event: {
        schemaVersion: 1,
        id: context.transactionId,
        ts: context.ts,
        type: "derivation",
        activity: { kind: "extraction", instrument, capabilityVersion: "1" },
        used: [...used.values()],
        generated: records.map((r) => ({ kind: r.kind, id: r.record.id })),
        agent: context.agent,
        outcome: "success",
      },
      contents,
    });
  }

  /** What keeps one piece of evidence out of the record: only a current pass of its own locator lets it in. */
  private problemsOf(entry: DraftEvidence, claimId: string): string[] {
    const { evidence, target } = entry;
    const check = entry.locatorCheck as CheckRecord;
    const problems = validateLocator(evidence.locator).map(
      (p) => `locator ${p.path}: ${p.message}`,
    );
    if (evidence.claimId !== claimId) problems.push("candidate claim/evidence mismatch");
    if (!["supports", "refutes", "mentions"].includes(evidence.relation))
      problems.push("invalid evidence relation");
    const subject = linkRevision(evidence);
    if (check.dimension !== "locator-validity")
      problems.push("promotion requires locator-validity, not another dimension");
    if (check.outcome !== "pass") problems.push(`locator ${check.outcome}: ${check.reason}`);
    if (
      check.subject.kind !== subject.kind ||
      check.subject.id !== subject.id ||
      check.subject.revision !== subject.revision
    )
      problems.push("check does not match the draft evidence locator revision");
    if (evidence.target.kind !== target.kind || evidence.target.id !== target.id)
      problems.push("draft evidence target does not match the pinned target identity");
    if (
      !check.inputs.some(
        (r) => r.kind === target.kind && r.id === target.id && r.revision === target.revision,
      )
    )
      problems.push("check must pin the draft evidence target revision");
    const current = this.ledger.indexedEntities();
    for (const ref of [target, ...check.inputs])
      if (
        !current.some((e) => e.kind === ref.kind && e.id === ref.id && e.byteHash === ref.revision)
      )
        problems.push(`stale or missing input: ${ref.kind}/${ref.id}@${ref.revision}`);
    return problems;
  }
}
