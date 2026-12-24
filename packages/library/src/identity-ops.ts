/**
 * Reversible identity decisions for library sources — ARCHITECTURE.md §22.2.2,
 * ADR-0005, reusing the M1 `IdentityEvent` contract.
 *
 * A merge or a split is an append-only record: it states a mapping, a reason,
 * an actor and the revisions it was decided against. It never rewrites a source,
 * a version, an asset, a locator or a mention. Following the mapping is a view
 * (`LibraryCatalog.currentSourceId`), and what still points at a superseded id
 * is reported for explicit rebinding instead of being moved.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  canonicalJson,
  type IdentityEvent,
  joinsInForce,
  revisionHash,
  sha256Hex,
  validateIdentityEvent,
} from "@kinquiria/ledger";
import {
  type AdmitImportInput,
  Counters,
  finalize,
  idsOnDisk,
  type PlannedRecord,
  SOURCE_DIRECTORY,
} from "./admission.js";
import { type CatalogState, loadCatalogState, loadLibraryState } from "./catalog.js";
import { inTurn } from "./record-commit.js";
import type { SourceRecord } from "./records.js";

/** Where identity decisions live inside the library. */
export const IDENTITY_DIRECTORY = "library/identity";

/** A request to record one reversible identity decision. */
export interface IdentityRequest {
  readonly root: string;
  readonly kind: "merge" | "split";
  /** The surviving source (merge) or the divided source (split). */
  readonly subjectSourceId: string;
  /** The entities folded away (merge) or the resulting entities (split). */
  readonly otherSourceIds: readonly string[];
  readonly reason: string;
  readonly note?: string;
  /**
   * A merge the reading view shows (merges.ts): the fields kept from another reference, by the id of that
   * reference. Without it the merge is a recorded mapping only.
   */
  readonly kept?: Readonly<Record<string, string>>;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
}

/** What an identity decision recorded. */
export interface IdentityOutcome {
  readonly accepted: boolean;
  readonly replay: boolean;
  readonly transactionId?: string;
  readonly eventId?: string;
  readonly problems: readonly string[];
}

/** Stable operation identity, shared by fresh decisions and retries. */
function decisionDescriptor(input: {
  readonly kind: IdentityRequest["kind"];
  readonly subjectSourceId: string;
  readonly otherSourceIds: readonly string[];
  readonly reason: string;
  readonly note?: string;
  readonly kept?: Readonly<Record<string, string>>;
}): Readonly<Record<string, unknown>> {
  return {
    route: "identity-decision",
    kind: input.kind,
    subjectSourceId: input.subjectSourceId,
    otherSourceIds: [...input.otherSourceIds].sort(),
    reason: input.reason,
    note: input.note ?? null,
    ...(input.kept === undefined ? {} : { kept: input.kept }),
  };
}

/** Record one merge or split decision. Nothing is rewritten; only the decision is added. */
export const recordIdentityDecision = (input: IdentityRequest): Promise<IdentityOutcome> =>
  inTurn(input.root, () => decide(input));

/** A source by its id as its own record states it, also when it is shown as part of another. */
function recorded(root: string, state: CatalogState, id: string): SourceRecord | undefined {
  const shown = state.sources.find((source) => source.id === id);
  if (shown !== undefined || !joinsInForce(state.identityEvents).some(({ from }) => from === id))
    return shown;
  return JSON.parse(
    readFileSync(join(root, SOURCE_DIRECTORY, `${id}.json`), "utf8"),
  ) as SourceRecord;
}

async function decide(input: IdentityRequest): Promise<IdentityOutcome> {
  const { state, problems: loadProblems } = loadCatalogState(input.root);
  const problems: string[] = [...loadProblems];
  // Typed callers can still receive malformed external data. Reject before
  // dereferencing it, and before allocating or committing anything.
  if (typeof input.reason !== "string") problems.push("a merge or split needs a reason");
  if (
    !Array.isArray(input.otherSourceIds) ||
    !input.otherSourceIds.every((id) => typeof id === "string")
  ) {
    problems.push("otherSourceIds must be an array of source ids");
  }
  if (input.actor === null || typeof input.actor !== "object")
    problems.push("must identify an actor");
  if (problems.length > 0) return { accepted: false, replay: false, problems };
  const subject = state.sources.find((source) => source.id === input.subjectSourceId);
  if (subject === undefined) problems.push(`source ${input.subjectSourceId} does not exist`);
  if (input.reason.trim().length === 0) problems.push("a merge or split needs a reason");
  if (input.otherSourceIds.length === 0)
    problems.push("a merge or split needs at least one other id");
  if (input.otherSourceIds.includes(input.subjectSourceId)) {
    problems.push("the subject cannot also be one of the other entities");
  }
  if (new Set(input.otherSourceIds).size !== input.otherSourceIds.length) {
    problems.push("other source ids must be unique");
  }
  const others = input.otherSourceIds.map((id) => recorded(input.root, state, id));
  others.forEach((source, index) => {
    if (source === undefined) problems.push(`source ${input.otherSourceIds[index]} does not exist`);
  });
  if (problems.length > 0) return { accepted: false, replay: false, problems };

  const descriptor = decisionDescriptor(input);
  const previous = state.identityEvents.find(
    (event) =>
      canonicalJson(
        decisionDescriptor({
          kind: event.kind,
          subjectSourceId: event.subject.id,
          otherSourceIds: event.sources.map((source) => source.id),
          reason: event.reason,
          ...(event.note === undefined ? {} : { note: event.note }),
          ...(event.kept === undefined ? {} : { kept: event.kept }),
        }),
      ) === canonicalJson(descriptor),
  );
  const counters = new Counters();
  counters.seed("ID", idsOnDisk(input.root, IDENTITY_DIRECTORY));
  const eventId = previous?.id ?? counters.next("ID");

  const involved = [subject, ...others].filter(
    (source): source is NonNullable<typeof source> => source !== undefined,
  );
  const event: IdentityEvent = {
    schemaVersion: 1,
    id: eventId,
    kind: input.kind,
    ts: input.ts,
    actor: {
      id: input.actor.id,
      ...(input.actor.session === undefined ? {} : { session: input.actor.session }),
    },
    subject: { kind: "source", id: input.subjectSourceId },
    sources: input.otherSourceIds.map((id) => ({ kind: "source", id })),
    reason: input.reason,
    mapping:
      input.kind === "merge"
        ? input.otherSourceIds.map((id) => ({ from: id, to: [input.subjectSourceId] }))
        : [{ from: input.subjectSourceId, to: [input.subjectSourceId, ...input.otherSourceIds] }],
    baseRevisions: involved.map((source) => ({
      kind: "source",
      id: source.id,
      revision: revisionHash(source as unknown as Record<string, unknown>),
    })),
    ...(input.note === undefined ? {} : { note: input.note }),
    ...(input.kept === undefined ? {} : { kept: input.kept }),
  };

  const invalid = validateIdentityEvent(event);
  if (invalid.length > 0) {
    return {
      accepted: false,
      replay: false,
      problems: invalid.map((problem) => `${problem.path}: ${problem.message}`),
    };
  }

  const planned: PlannedRecord[] = [
    { kind: "identity", path: `${IDENTITY_DIRECTORY}/${eventId}.json`, record: previous ?? event },
  ];
  const pseudo: AdmitImportInput = {
    root: input.root,
    importId: `identity-${eventId}`,
    format: "csl-json",
    adapterVersion: "library.identity.v1",
    payloadHash: sha256Hex(canonicalJson(descriptor)),
    entries: [],
    state: loadLibraryState(input.root),
    actor: input.actor,
    ts: input.ts,
  };

  const outcome = await finalize({
    input: pseudo,
    planned,
    entries: [],
    counters,
    identity: descriptor,
    extraCounts: {},
    note: `identity ${input.kind} recorded as ${eventId}`,
  });

  return {
    accepted: outcome.accepted,
    replay: outcome.replay,
    ...(outcome.transactionId === undefined ? {} : { transactionId: outcome.transactionId }),
    ...(outcome.accepted ? { eventId } : {}),
    problems: outcome.problems,
  };
}
