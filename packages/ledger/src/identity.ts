/**
 * Reversible merge/split and internal identity contracts — §22.2.
 *
 * Internal IDs are the primary key. External identifiers (DOI, ORCID,
 * citekeys) are provenance-carrying assertions (`ExternalIdAssertion` in
 * `transactions.ts`), never primary keys (§22.2.1).
 *
 * A merge or a split is a NEW `IdentityEvent` with an explicit mapping,
 * reason, actor and the base revisions it was decided against (§22.2.2).
 * It never rewrites history: evidence links, locators, versions, assets and
 * checks stay bound to the entities and revisions they were recorded on.
 * They are not silently moved, merged or inherited; attaching them to a
 * surviving entity is a separate, explicit decision that requires
 * reassessment. A reverse correction is another new IdentityEvent that
 * references the original one — never an edit or a deletion.
 */

import { ALL_ENTITY_KINDS, type EntityKind, type EntityRef } from "@kinquiria/core";
import type { ValidationProblem } from "./transactions.js";

/** Version of the identity-event envelope. */
export const IDENTITY_EVENT_VERSION = 1;

/** A merge folds sources into a surviving subject; a split divides it. */
export const MERGE_SPLIT_KIND = {
  merge: "merge",
  split: "split",
} as const;

export type MergeSplitKind = (typeof MERGE_SPLIT_KIND)[keyof typeof MERGE_SPLIT_KIND];

/** One mapping edge: `from` is resolved to every id in `to` (usually one). */
export interface IdentityMapping {
  readonly from: string;
  readonly to: readonly string[];
}

/** A revision-pinned entity reference: what the decision was made against. */
export interface PinnedRef {
  readonly kind: EntityKind;
  readonly id: string;
  readonly revision: string;
}

/**
 * A reversible merge/split decision. Append-only: correcting it means
 * appending another IdentityEvent, never editing or deleting this one.
 */
export interface IdentityEvent {
  readonly schemaVersion: number;
  /** Unique id of this decision, e.g. `ide-0001`. A reverse correction cites it in `note`. */
  readonly id: string;
  readonly kind: MergeSplitKind;
  /** ISO 8601 timestamp. */
  readonly ts: string;
  readonly actor: { readonly id: string; readonly session?: string };
  /** For merge: the surviving canonical entity. For split: the entity being divided. */
  readonly subject: EntityRef;
  /** For merge: the entities merged away. For split: the resulting entities. */
  readonly sources: readonly EntityRef[];
  /** Why the merge/split was decided. Empty reasons are rejected. */
  readonly reason: string;
  /** Old-id → new-id mapping. The record of the decision, not a rewrite. */
  readonly mapping: readonly IdentityMapping[];
  /** Revisions of the involved entities at decision time. */
  readonly baseRevisions: readonly PinnedRef[];
  readonly note?: string;
  /**
   * On a merge a person made: the reading view shows the entities as one, and each field named here shows
   * what the entity of that id says. A merge without it is a recorded mapping that no reader applies.
   */
  readonly kept?: Readonly<Record<string, string>>;
}

/** One entity that the reading view shows as part of another, and since when. */
export interface JoinInForce {
  readonly from: string;
  readonly to: string;
  readonly event: IdentityEvent;
}

/**
 * The merges no split has undone, in the order they were decided. The edges are kept, not only the last
 * representative: undoing B into A must leave the earlier C into B.
 */
export function mergesInForce(events: readonly IdentityEvent[]): readonly JoinInForce[] {
  const active: JoinInForce[] = [];
  for (const event of events) {
    if (event.kind === "merge") {
      for (const { from, to } of event.mapping)
        if (to.length === 1 && to[0] !== undefined) active.push({ from, to: to[0], event });
      continue;
    }
    for (const result of event.sources) {
      const undone = active.findLastIndex(
        (edge) => edge.from === result.id && edge.to === event.subject.id,
      );
      if (undone >= 0) active.splice(undone, 1);
    }
  }
  return active;
}

/** The merges in force that the reading view applies: the ones a person made of two references of one work. */
export const joinsInForce = (events: readonly IdentityEvent[]): readonly JoinInForce[] =>
  mergesInForce(events).filter(({ event }) => event.kept !== undefined);

/** Identity decisions in the order they were admitted: ID-10000 follows ID-9999, not ID-1000. */
export function orderedIdentityEvents(events: readonly IdentityEvent[]): IdentityEvent[] {
  const n = (id: string) => BigInt(/-(\d+)$/.exec(id)?.[1] ?? "0");
  return [...events].sort((a, b) => {
    const [left, right] = [n(a.id), n(b.id)];
    return left < right ? -1 : left > right ? 1 : a.id.localeCompare(b.id);
  });
}

/**
 * Receipt of an idempotent re-admission: re-importing the same input
 * (same stable replay key) must not increase canonical Sources,
 * Authorships, edges or mentions. The receipt proves the replay was a
 * no-op and is recordable separately without inflating the graph.
 */
export interface ReAdmissionReceipt {
  /** Stable replay key: import / input / position. */
  readonly inputKey: string;
  readonly admittedAt: string;
  readonly entityRef: EntityRef;
  readonly countsUnchanged: true;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validate a stable internal ID: uppercase segments joined by hyphens with a
 * numeric suffix of at least four digits (e.g. `C-0001`, `S-0123`).
 */
export function validateInternalId(value: unknown): readonly ValidationProblem[] {
  if (typeof value !== "string" || !/^[A-Z][A-Z0-9-]*-[0-9]{4,}$/.test(value)) {
    return [
      {
        path: "$",
        message: "must be a stable internal id like C-0001 (uppercase, hyphen, 4+ digit suffix)",
      },
    ];
  }
  return [];
}

/** Validate an identity event. Empty array means well-formed. */
export function validateIdentityEvent(value: unknown): readonly ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!isPlainObject(value)) {
    return [{ path: "$", message: "identity event must be an object" }];
  }

  if (value.schemaVersion !== IDENTITY_EVENT_VERSION) {
    problems.push({
      path: "$.schemaVersion",
      message: `unsupported identity event version: expected ${String(IDENTITY_EVENT_VERSION)}, got ${String(value.schemaVersion)}`,
    });
  }

  if (!isNonEmptyString(value.id)) {
    problems.push({ path: "$.id", message: "must be a non-empty unique id" });
  }

  if (
    typeof value.kind !== "string" ||
    !Object.values(MERGE_SPLIT_KIND).includes(value.kind as never)
  ) {
    problems.push({ path: "$.kind", message: `unknown kind: ${String(value.kind)}` });
  }

  if (!isNonEmptyString(value.ts) || Number.isNaN(Date.parse(value.ts as string))) {
    problems.push({ path: "$.ts", message: "must be a parseable ISO 8601 timestamp" });
  }

  if (!isPlainObject(value.actor) || !isNonEmptyString(value.actor.id)) {
    problems.push({ path: "$.actor", message: "must identify an actor" });
  }

  const checkRef = (ref: unknown, path: string): void => {
    if (!isPlainObject(ref)) {
      problems.push({ path, message: "must be an entity reference" });
      return;
    }
    if (!ALL_ENTITY_KINDS.includes(ref.kind as EntityKind)) {
      problems.push({ path: `${path}.kind`, message: `unknown entity kind: ${String(ref.kind)}` });
    }
    if (!isNonEmptyString(ref.id)) {
      problems.push({ path: `${path}.id`, message: "must be a non-empty string" });
    }
  };

  checkRef(value.subject, "$.subject");
  if (!Array.isArray(value.sources)) {
    problems.push({ path: "$.sources", message: "must be an array of entity references" });
  } else {
    value.sources.forEach((ref, index) => {
      checkRef(ref, `$.sources[${index}]`);
    });
  }

  if (!isNonEmptyString(value.reason)) {
    problems.push({ path: "$.reason", message: "a merge/split decision needs a reason" });
  }

  if (!Array.isArray(value.mapping) || value.mapping.length === 0) {
    problems.push({ path: "$.mapping", message: "must record at least one mapping edge" });
  } else {
    value.mapping.forEach((edge, index) => {
      if (!isPlainObject(edge)) {
        problems.push({ path: `$.mapping[${index}]`, message: "must be a mapping edge" });
        return;
      }
      if (!isNonEmptyString(edge.from)) {
        problems.push({ path: `$.mapping[${index}].from`, message: "must be a non-empty old id" });
      }
      if (
        !Array.isArray(edge.to) ||
        edge.to.length === 0 ||
        !edge.to.every((t) => isNonEmptyString(t))
      ) {
        problems.push({
          path: `$.mapping[${index}].to`,
          message: "must be a non-empty array of new ids",
        });
      }
    });
  }

  if (
    value.kept !== undefined &&
    (!isPlainObject(value.kept) || !Object.values(value.kept).every(isNonEmptyString))
  )
    problems.push({ path: "$.kept", message: "must name the entity each field is kept from" });

  if (!Array.isArray(value.baseRevisions)) {
    problems.push({ path: "$.baseRevisions", message: "must be an array of pinned revisions" });
  } else {
    value.baseRevisions.forEach((ref, index) => {
      if (!isPlainObject(ref) || !isNonEmptyString(ref.revision)) {
        problems.push({ path: `$.baseRevisions[${index}]`, message: "must pin a revision" });
      } else {
        checkRef(ref, `$.baseRevisions[${index}]`);
      }
    });
  }

  // Semantic rule: a merge cannot fold an entity into itself.
  const subjectId = isPlainObject(value.subject) ? value.subject.id : undefined;
  if (
    value.kind === MERGE_SPLIT_KIND.merge &&
    typeof subjectId === "string" &&
    Array.isArray(value.sources) &&
    value.sources.some((ref) => isPlainObject(ref) && ref.id === subjectId)
  ) {
    problems.push({
      path: "$.sources",
      message: `a merge cannot list the subject ${String(subjectId)} among its own sources`,
    });
  }

  return problems;
}
