/**
 * What a ledger answers about its record: the chain behind a claim, what rests on a source, what a retraction leaves to look at
 * again, how far a question was checked and what became of a finding. Everything is derived; nothing here writes.
 */
import {
  type CheckDimension,
  type CheckOutcome,
  type CheckRecord,
  type EntityRef,
  type LedgerEvent,
  type RevisionRef,
  validateCheck,
} from "@kinquiria/core";
import type { AdmittedHistory, IndexedEntity } from "./engine.js";
import type { CheckCoverage, ImpactResult, LineageNode, StaleItem, StaleResult } from "./index.js";

/** An indexed ledger, as these questions read it. */
export interface RecordView {
  indexedEntities(): readonly IndexedEntity[];
  indexedEvents(): readonly LedgerEvent[];
  entityByRef(kind: string, id: string): IndexedEntity | undefined;
  /** The hash of the bytes the index has for an entity: its revision. */
  currentRevision(kind: string, id: string): string | undefined;
  /** What the file of an entity says now, or nothing when it cannot be read. */
  entityContent(path: string): Record<string, unknown> | undefined;
  /** The hash of the file as it is now, or nothing when it is not there. */
  liveHash(path: string): string | undefined;
  checks(subject: EntityRef, revision?: string): Promise<readonly CheckRecord[]>;
}

/** A historical failing check and its derived review lifecycle, not a truth verdict. */
export interface FindingStatus {
  readonly findingCheckId: string;
  readonly dimension: CheckDimension;
  readonly failingRevision: string;
  readonly status: "open" | "addressed" | "confirmed";
  readonly confirmingCheckId?: string;
  readonly currentRevision?: string;
  readonly limitations: readonly string[];
}

/** The page of a FragmentSelector `page=N` value, if any selector carries one. */
function pageOf(selectors: readonly unknown[]): string | undefined {
  for (const selector of selectors) {
    const { type, value } = (selector ?? {}) as { type?: unknown; value?: unknown };
    if (type !== "FragmentSelector" || typeof value !== "string") continue;
    const match = /(?:^|&)page=(\d+)/.exec(value);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

/**
 * Derive finding history from admitted transactions, without storing lifecycle
 * state. Byte-hash ancestry establishes revision order; neither hash sorting
 * nor timestamps do. A later failure is a new finding, not a retraction of an
 * earlier confirmation (checks do not carry issue identity).
 */
export function findingsIn(
  history: AdmittedHistory,
  subject: EntityRef,
  dimension?: CheckDimension,
): readonly FindingStatus[] {
  const revisions: {
    hash: string;
    base?: string;
    path: string;
    author: string;
  }[] = [];
  const current = new Map<string, string>();
  const checks = new Map<string, CheckRecord>();
  for (const { record } of history.accepted) {
    for (const change of record.transaction.changes) {
      if (change.operation === "delete") {
        current.delete(change.path);
        checks.delete(change.path);
        continue;
      }
      const bytes = record.staged[change.path];
      if (bytes === undefined) continue;
      const content = JSON.parse(bytes) as Record<string, unknown>;
      // Identity changes on a path cannot silently extend the subject chain.
      if (content.kind !== subject.kind || content.id !== subject.id) {
        current.delete(change.path);
      } else if (change.newByteHash !== undefined) {
        current.set(change.path, change.newByteHash);
        revisions.push({
          hash: change.newByteHash,
          ...(change.baseByteHash !== undefined ? { base: change.baseByteHash } : {}),
          path: change.path,
          author: record.transaction.author.id,
        });
      }
      checks.delete(change.path);
      if (content.kind === "check" && validateCheck(content).length === 0) {
        checks.set(change.path, content as unknown as CheckRecord);
      }
    }
  }
  // A repeated hash denotes multiple revision occurrences, which a check's
  // hash-only reference cannot distinguish. Refuse to invent an occurrence.
  const unique = (hash: string) => {
    const matches = revisions.filter((revision) => revision.hash === hash);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const laterThan = (newer: string, older: string): boolean => {
    const ancestor = unique(older);
    let node = unique(newer);
    if (ancestor === undefined || node === undefined || newer === older) return false;
    const seen = new Set<string>();
    while (node.base !== undefined && !seen.has(node.hash)) {
      seen.add(node.hash);
      const parent = unique(node.base);
      if (parent === undefined || parent.path !== node.path) return false;
      if (parent === ancestor) return true;
      node = parent;
    }
    return false;
  };
  const currentRevision = current.size === 1 ? [...current.values()][0] : undefined;
  const records = [...checks.values()].filter(
    (check) =>
      check.subject.kind === subject.kind &&
      check.subject.id === subject.id &&
      (dimension === undefined || check.dimension === dimension),
  );
  return records
    .filter((check) => check.outcome === "fail")
    .map((finding) => {
      const failingRevision = finding.subject.revision;
      const ordered =
        currentRevision !== undefined &&
        unique(failingRevision) !== undefined &&
        (currentRevision === failingRevision || laterThan(currentRevision, failingRevision));
      const confirming = ordered
        ? records.find(
            (check) =>
              check.outcome === "pass" &&
              check.dimension === finding.dimension &&
              check.performedBy.id !== finding.performedBy.id &&
              check.performedBy.id !== unique(check.subject.revision)?.author &&
              laterThan(check.subject.revision, failingRevision),
          )
        : undefined;
      return {
        findingCheckId: finding.id,
        dimension: finding.dimension,
        failingRevision,
        ...(currentRevision !== undefined ? { currentRevision } : {}),
        status:
          confirming !== undefined
            ? "confirmed"
            : ordered && currentRevision === failingRevision
              ? "open"
              : "addressed",
        ...(confirming !== undefined ? { confirmingCheckId: confirming.id } : {}),
        limitations: ordered
          ? []
          : ["Revision ordering could not be established from admitted history."],
      };
    });
}

/** Walk the derivation chain behind a claim from the indexed events. */
export function lineageOf(record: RecordView, claimId: string): readonly LineageNode[] {
  const nodes: LineageNode[] = [];
  const eventsProducing = record
    .indexedEvents()
    .filter((event) => event.generated.some((ref) => ref.kind === "claim" && ref.id === claimId));
  for (const event of eventsProducing) {
    nodes.push({
      entity: { kind: "claim", id: claimId },
      producedBy: `${event.id} (${event.activity.instrument})`,
      used: [...event.used],
    });
  }
  nodes.push(...evidenceNodes(record, claimId));
  return nodes;
}

/**
 * One lineage node per admitted evidence link on the claim, by link id.
 * Like `checks()`, a record that cannot be served as valid is skipped, not
 * repaired: a link whose live bytes differ from the admitted revision is
 * drift, and `check()` is where it gets reported.
 */
function evidenceNodes(record: RecordView, claimId: string): LineageNode[] {
  const nodes: LineageNode[] = [];
  const links = record
    .indexedEntities()
    .filter((entity) => entity.kind === "evidence-link")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const entity of links) {
    if (record.liveHash(entity.path) !== entity.byteHash) continue;
    const link = record.entityContent(entity.path);
    if (link === undefined || link.claimId !== claimId) continue;
    const target = link.target as { kind?: unknown; id?: unknown } | undefined;
    const locator = link.locator as { assetId?: unknown; selectors?: unknown } | undefined;
    const selectors = Array.isArray(locator?.selectors) ? (locator.selectors as unknown[]) : [];
    const qualifier = link.qualifier as { value?: unknown; by?: unknown } | undefined;
    const ref: EntityRef = { kind: "evidence-link", id: entity.id };
    const producer = record
      .indexedEvents()
      .find((event) =>
        event.generated.some((generated) => generated.kind === ref.kind && generated.id === ref.id),
      );
    const page = pageOf(selectors);
    nodes.push({
      entity: ref,
      ...(producer !== undefined
        ? { producedBy: `${producer.id} (${producer.activity.instrument})` }
        : {}),
      used: producer !== undefined ? [...producer.used] : [],
      ...(typeof link.relation === "string" ? { relation: link.relation } : {}),
      ...(typeof target?.kind === "string" && typeof target.id === "string"
        ? { target: { kind: target.kind, id: target.id } as EntityRef }
        : {}),
      locator: {
        ...(typeof locator?.assetId === "string" ? { assetId: locator.assetId } : {}),
        selectors,
        ...(page !== undefined ? { page } : {}),
      },
      ...(typeof qualifier?.value === "string" && typeof qualifier.by === "string"
        ? { qualifier: { value: qualifier.value, by: qualifier.by } }
        : {}),
    });
  }
  return nodes;
}

/** What needs reassessment if this source is retracted. Not a falsity verdict. */
export function impactOf(record: RecordView, sourceId: string): ImpactResult {
  const affectedClaims = new Set<string>();
  const affectedArtifacts = new Set<string>();
  const affectedQuestions = new Set<string>();

  // Direct evidence links pointing at the source.
  for (const entity of record.indexedEntities()) {
    if (entity.kind !== "evidence-link") continue;
    const link = record.entityContent(entity.path) as
      | { claimId?: string; target?: { kind?: string; id?: string } }
      | undefined;
    if (
      link?.target?.kind === "source" &&
      link.target.id === sourceId &&
      link.claimId !== undefined
    ) {
      affectedClaims.add(link.claimId);
    }
  }
  // Derivations that consumed the source: their generated artifacts are affected.
  for (const event of record.indexedEvents()) {
    const usedThisSource = event.used.some((ref) => ref.kind === "source" && ref.id === sourceId);
    if (!usedThisSource) continue;
    for (const ref of event.generated) {
      if (ref.kind === "artifact") affectedArtifacts.add(ref.id);
    }
  }
  // Questions inherit the claims' exposure.
  for (const claimId of affectedClaims) {
    const claimEntity = record.entityByRef("claim", claimId);
    const claim = claimEntity
      ? (record.entityContent(claimEntity.path) as { questionIds?: string[] } | undefined)
      : undefined;
    for (const questionId of claim?.questionIds ?? []) affectedQuestions.add(questionId);
  }
  return {
    affectedClaims: [...affectedClaims].sort(),
    affectedArtifacts: [...affectedArtifacts].sort(),
    affectedQuestions: [...affectedQuestions].sort(),
  };
}

/**
 * Everything that needs reassessment because a retracted source sits upstream,
 * to a fixed point: claims linked to a retracted source or an affected artifact
 * or claim, artifacts generated from them, questions of affected claims. Each
 * item lists the retracted sources it traces to. Not a falsity verdict.
 */
export function staleIn(record: RecordView): StaleResult {
  const edges: [string, string][] = [];
  for (const entity of record.indexedEntities()) {
    const content = record.entityContent(entity.path) as
      | {
          claimId?: string;
          questionIds?: string[];
          target?: { kind?: string; id?: string };
        }
      | undefined;
    if (entity.kind === "evidence-link" && content?.claimId && content.target) {
      edges.push([`${content.target.kind}:${content.target.id}`, `claim:${content.claimId}`]);
    } else if (entity.kind === "claim") {
      for (const questionId of content?.questionIds ?? []) {
        edges.push([`claim:${entity.id}`, `question:${questionId}`]);
      }
    }
  }
  const reasons = new Map<string, Set<string>>();
  for (const event of record.indexedEvents()) {
    if (event.type === "retraction") {
      for (const ref of event.used) {
        if (ref.kind === "source") reasons.set(`source:${ref.id}`, new Set([ref.id]));
      }
      continue;
    }
    for (const used of event.used) {
      for (const made of event.generated) {
        if (made.kind === "artifact")
          edges.push([`${used.kind}:${used.id}`, `artifact:${made.id}`]);
      }
    }
  }
  const retractedSources = [...reasons.values()].map((set) => [...set][0] as string).sort();
  for (let changed = true; changed; ) {
    changed = false;
    for (const [from, to] of edges) {
      const upstream = reasons.get(from);
      if (upstream === undefined) continue;
      const downstream = reasons.get(to) ?? new Set<string>();
      for (const why of upstream) {
        if (!downstream.has(why)) {
          downstream.add(why);
          changed = true;
        }
      }
      reasons.set(to, downstream);
    }
  }
  const items = (kind: string): readonly StaleItem[] =>
    [...reasons.entries()]
      .filter(([key]) => key.startsWith(`${kind}:`))
      .map(([key, why]) => ({ id: key.slice(kind.length + 1), because: [...why].sort() }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    retractedSources,
    claims: items("claim"),
    artifacts: items("artifact"),
    questions: items("question"),
  };
}

/** Outcome counts for one dimension across a question's claims and links. */
export async function coverageOf(
  record: RecordView,
  questionId: string,
  dimension: CheckDimension,
): Promise<CheckCoverage> {
  const counts: Record<CheckOutcome, number> = { pass: 0, fail: 0, inconclusive: 0, not_run: 0 };
  const subjects: RevisionRef[] = [];
  for (const entity of record.indexedEntities()) {
    if (entity.kind !== "claim") continue;
    const claim = record.entityContent(entity.path) as { questionIds?: string[] } | undefined;
    if (!claim?.questionIds?.includes(questionId)) continue;
    const revision = record.currentRevision("claim", entity.id);
    if (revision !== undefined) subjects.push({ kind: "claim", id: entity.id, revision });
    // A claim's evidence links are subjects too.
    for (const linkEntity of record.indexedEntities()) {
      if (linkEntity.kind !== "evidence-link") continue;
      const link = record.entityContent(linkEntity.path) as { claimId?: string } | undefined;
      if (link?.claimId !== entity.id) continue;
      const linkRevision = record.currentRevision("evidence-link", linkEntity.id);
      if (linkRevision !== undefined) {
        subjects.push({ kind: "evidence-link", id: linkEntity.id, revision: linkRevision });
      }
    }
  }
  for (const subject of subjects) {
    const applicable = await record.checks(
      { kind: subject.kind, id: subject.id },
      subject.revision,
    );
    const onDimension = applicable.filter((check) => check.dimension === dimension);
    if (onDimension.length === 0) {
      counts.not_run += 1; // no applicable check for the current revision
    } else {
      const first = onDimension[0] as CheckRecord;
      counts[first.outcome] += 1;
    }
  }
  return { questionId, dimension, counts };
}
