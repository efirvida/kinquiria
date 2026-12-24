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

export interface ClaimDraft {
  readonly draftVersion: 1;
  readonly path: string;
  readonly claim: ClaimRecord;
  readonly evidence: EvidenceLinkRecord;
  readonly subject: RevisionRef;
  readonly target: RevisionRef;
  readonly problems: readonly string[];
  /** Mechanical evidence retained with the draft; never an admitted check by itself. */
  readonly locatorCheck?: CheckRecord;
}
export interface PromotionContext {
  readonly transactionId: string;
  readonly ts: string;
  readonly agent: { readonly id: string; readonly session?: string };
}

/** Recognize intentional candidate envelopes, including candidates with invalid locators. */
export function isClaimDraft(value: unknown): boolean {
  const d = value as ClaimDraft | null;
  return (
    d?.draftVersion === 1 &&
    typeof d.claim?.id === "string" &&
    typeof d.claim.text === "string" &&
    Array.isArray(d.claim.questionIds) &&
    // A person's own draft has no evidence until some is found (ADR-0056).
    (d.evidence === undefined ||
      (typeof d.evidence.id === "string" &&
        d.evidence.claimId === d.claim.id &&
        typeof d.evidence.target?.id === "string" &&
        typeof d.evidence.locator === "object"))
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
    const target = this.ledger
      .indexedEntities()
      .find((e) => e.kind === evidence.target.kind && e.id === evidence.target.id);
    const draft: ClaimDraft = {
      draftVersion: 1,
      path,
      claim,
      evidence,
      subject: {
        kind: "evidence-link",
        id: evidence.id,
        revision: sha256Hex(bytes("evidence-link", evidence)),
      },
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
  async promote(
    id: string,
    check: CheckRecord,
    context: PromotionContext,
  ): Promise<AdmissionResult> {
    const draft = this.inspect(id);
    if (!draft) return { accepted: false, problems: [`draft not found: ${id}`] };
    if (!draft.evidence) return { accepted: false, problems: [`draft has no evidence: ${id}`] };
    const finish = (result: AdmissionResult): AdmissionResult => {
      this.save({ ...draft, problems: result.problems });
      return result;
    };
    const problems = validateCheck(check).map((p) => `check ${p.path}: ${p.message}`);
    if (problems.length) return finish({ accepted: false, problems });
    problems.push(
      ...validateLocator(draft.evidence.locator).map((p) => `locator ${p.path}: ${p.message}`),
    );
    if (!draft.claim.text.trim() || draft.evidence.claimId !== draft.claim.id)
      problems.push("candidate claim/evidence mismatch");
    if (!["supports", "refutes", "mentions"].includes(draft.evidence.relation))
      problems.push("invalid evidence relation");
    const subject = {
      kind: "evidence-link",
      id: draft.evidence.id,
      revision: sha256Hex(bytes("evidence-link", draft.evidence)),
    };
    if (check.dimension !== "locator-validity")
      problems.push("promotion requires locator-validity, not another dimension");
    if (check.outcome !== "pass") problems.push(`locator ${check.outcome}: ${check.reason}`);
    if (
      check.subject.kind !== subject.kind ||
      check.subject.id !== subject.id ||
      check.subject.revision !== subject.revision
    ) {
      problems.push("check does not match the draft evidence locator revision");
    }
    await this.ledger.reindex();
    const current = this.ledger.indexedEntities();
    if (
      draft.evidence.target.kind !== draft.target.kind ||
      draft.evidence.target.id !== draft.target.id
    ) {
      problems.push("draft evidence target does not match the pinned target identity");
    }
    if (
      !check.inputs.some(
        (r) =>
          r.kind === draft.target.kind &&
          r.id === draft.target.id &&
          r.revision === draft.target.revision,
      )
    ) {
      problems.push("check must pin the draft evidence target revision");
    }
    for (const ref of [draft.target, ...check.inputs]) {
      if (
        !current.some((e) => e.kind === ref.kind && e.id === ref.id && e.byteHash === ref.revision)
      ) {
        problems.push(`stale or missing input: ${ref.kind}/${ref.id}@${ref.revision}`);
      }
    }
    const integrity = await this.ledger.check();
    if (integrity.drift.length || integrity.conflicts.length)
      problems.push("ledger integrity findings require resolution before promotion");
    if (problems.length) return finish({ accepted: false, problems });
    const records = [
      { path: `claims/${draft.claim.id}.json`, kind: "claim" as const, record: draft.claim },
      {
        path: `evidence-links/${draft.evidence.id}.json`,
        kind: "evidence-link" as const,
        record: draft.evidence,
      },
      { path: `checks/${check.id}.json`, kind: "check" as const, record: check },
    ];
    const contents = Object.fromEntries(records.map((r) => [r.path, bytes(r.kind, r.record)]));
    return finish(
      await this.ledger.commitTransaction({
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
          activity: {
            kind: "extraction",
            instrument: "ledger.draft-promotion",
            capabilityVersion: "1",
          },
          used: check.inputs,
          generated: records.map((r) => ({ kind: r.kind, id: r.record.id })),
          agent: context.agent,
          outcome: "success",
        },
        contents,
      }),
    );
  }
}
