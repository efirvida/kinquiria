/**
 * What a person writes on the claims of a ledger from the Claims page: a draft, its acceptance or its removal, a new
 * version of a claim, the check they made themselves, and what to do with a record that was changed outside the
 * application. Every admitted change is one transaction with the person's name; a draft is a staged file (ADR-0002).
 * Refusals are thrown as `ClaimRefusal`, in words a person can read.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckDimension, CheckOutcome, CheckRecord, EntityKind } from "@kinquiria/core";
import { type ClaimDraft, DraftClaims } from "./drafts.js";
import { FileLedger, sha256Hex } from "./engine.js";
import { CANONICALIZATION_VERSION, revisionHash } from "./transactions.js";

export class ClaimRefusal extends Error {}

export interface ClaimActor {
  readonly actor: string;
  readonly now: Date;
}

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const draftFile = (root: string, id: string): string => {
  if (!SAFE_ID.test(id)) throw new ClaimRefusal(`no claim ${id}`);
  return join(root, "claims", "draft", `${id}.json`);
};
const readRecord = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
const bytesOf = (record: object): string => `${JSON.stringify(record, null, 2)}\n`;

/** The text and the limits of a claim, as the person typed them. */
export interface ClaimWords {
  readonly text: string;
  readonly scope?: string | undefined;
}
const trimmed = ({ text, scope }: ClaimWords): { text: string; scope?: string } => {
  const words = text.trim();
  if (words === "") throw new ClaimRefusal("a claim needs a sentence");
  const limits = scope?.trim() ?? "";
  return { text: words, ...(limits === "" ? {} : { scope: limits }) };
};

/** One transaction by a person, and its event. */
async function commit(
  ledger: FileLedger,
  { actor, now }: ClaimActor,
  instrument: string,
  kind: "claim" | "check",
  record: Record<string, unknown> & { readonly id: string },
  base?: string,
): Promise<void> {
  const path = `${kind === "claim" ? "claims" : "checks"}/${record.id}.json`;
  const bytes = bytesOf(record);
  const id = `tx-${randomUUID()}`;
  const ts = now.toISOString();
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: id,
      phase: "commit",
      ts,
      author: { id: actor },
      baseRevisions: [],
      canonicalization: CANONICALIZATION_VERSION,
      eventId: id,
      changes: [
        {
          path,
          operation: base === undefined ? "create" : "replace",
          ...(base === undefined ? {} : { baseByteHash: base }),
          newByteHash: sha256Hex(bytes),
          newCanonicalHash: revisionHash(record),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id,
      ts,
      type: "derivation",
      activity: {
        kind: kind === "check" ? "verification" : "synthesis",
        instrument,
        capabilityVersion: "1",
      },
      used: [],
      generated: [{ kind, id: record.id }],
      agent: { id: actor },
      outcome: "success",
    },
    contents: { [path]: bytes },
  });
  if (!result.accepted) throw new ClaimRefusal(result.problems.join("; "));
}

async function openLedger(root: string): Promise<FileLedger> {
  const ledger = new FileLedger(root);
  await ledger.reindex();
  return ledger;
}
const admitted = (ledger: FileLedger, id: string) =>
  ledger.indexedEntities().find((entity) => entity.kind === "claim" && entity.id === id);

/** The next free `C-NNN`, over the ids every ledger of the project already uses. */
export function nextClaimId(taken: Iterable<string>): string {
  let last = 0;
  for (const id of taken) last = Math.max(last, Number(/^C-(\d+)$/.exec(id)?.[1] ?? 0));
  return `C-${String(last + 1).padStart(3, "0")}`;
}

/** A person's new claim: a draft with no evidence yet, which nobody can accept until it has some. */
export function writeDraft(root: string, id: string, words: ClaimWords): void {
  const file = draftFile(root, id);
  if (existsSync(file)) throw new ClaimRefusal(`${id} already exists`);
  mkdirSync(join(root, "claims", "draft"), { recursive: true });
  writeFileSync(
    file,
    bytesOf({
      draftVersion: 1,
      path: `claims/draft/${id}.json`,
      claim: { id, ...trimmed(words), questionIds: [] },
      problems: [],
    }),
  );
}

/** The person changes the sentence: a draft in place, an admitted claim as its next version. */
export async function reviseClaim(
  root: string,
  id: string,
  words: ClaimWords,
  by: ClaimActor,
): Promise<void> {
  const next = trimmed(words);
  const ledger = await openLedger(root);
  const entity = admitted(ledger, id);
  if (entity === undefined) {
    const file = draftFile(root, id);
    if (!existsSync(file)) throw new ClaimRefusal(`no claim ${id}`);
    const draft = readRecord(file);
    const { scope: _old, ...claim } = draft.claim as Record<string, unknown>;
    writeFileSync(file, bytesOf({ ...draft, claim: { ...claim, ...next } }));
    return;
  }
  const live = readFileSync(join(root, entity.path), "utf8");
  if (sha256Hex(live) !== entity.byteHash)
    throw new ClaimRefusal(`${id} was changed outside the application: settle that first`);
  const { scope, canonicalHash, ...record } = JSON.parse(live) as Record<string, unknown> & {
    id: string;
  };
  if (record.text === next.text && scope === next.scope) return;
  const changed = { ...record, ...next };
  await commit(
    ledger,
    by,
    "claims-page",
    "claim",
    canonicalHash === undefined ? changed : { ...changed, canonicalHash: revisionHash(changed) },
    entity.byteHash,
  );
}

/** The person accepts a draft: it enters the record with their name, and its checks stay as they are. */
export async function acceptDraft(root: string, id: string, by: ClaimActor): Promise<void> {
  const ledger = await openLedger(root);
  const drafts = new DraftClaims(ledger);
  const draft = existsSync(draftFile(root, id)) ? drafts.inspect(id) : undefined;
  if (draft === undefined) throw new ClaimRefusal(`no draft ${id}`);
  if (draft.locatorCheck === undefined)
    throw new ClaimRefusal("a claim needs a passage that was found before it can be accepted");
  const result = await drafts.promote(id, draft.locatorCheck, {
    transactionId: `tx-${randomUUID()}`,
    ts: by.now.toISOString(),
    agent: { id: by.actor },
  });
  if (!result.accepted) throw new ClaimRefusal(result.problems.join("; "));
  rmSync(draftFile(root, id), { force: true });
}

export function discardDraft(root: string, id: string): void {
  const file = draftFile(root, id);
  if (!existsSync(file)) throw new ClaimRefusal(`no draft ${id}`);
  rmSync(file);
}

/** The check a person made themselves, on the claim as it is now. */
export async function recordCheck(
  root: string,
  id: string,
  check: {
    readonly dimension: CheckDimension;
    readonly outcome: CheckOutcome;
    readonly reason: string;
    readonly limitations: readonly string[];
  },
  by: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  const entity = admitted(ledger, id);
  if (entity === undefined)
    throw new ClaimRefusal("a draft has to be accepted before a check can be recorded on it");
  await commit(ledger, by, "claims-page", "check", {
    schemaVersion: 1,
    kind: "check",
    id: `K-${randomUUID()}`,
    dimension: check.dimension,
    subject: { kind: "claim", id, revision: entity.byteHash },
    inputs: [],
    procedure: { id: "person-judgment", version: "1" },
    performedBy: { id: by.actor, exposure: "exposed" },
    outcome: check.outcome,
    reason: check.reason,
    limitations: check.limitations,
  });
}

/** One evidence link of a claim, or of a draft, with the revisions a check of it has to name. */
export interface CheckableLink {
  readonly link: Record<string, unknown> & { readonly id: string };
  readonly subject: CheckRecord["subject"];
  readonly inputs: CheckRecord["inputs"];
}

/** The evidence of a claim whose passages can be looked for again. */
export async function linksOf(root: string, id: string): Promise<readonly CheckableLink[]> {
  const ledger = await openLedger(root);
  if (admitted(ledger, id) === undefined) {
    if (!existsSync(draftFile(root, id))) return [];
    const draft = readRecord(draftFile(root, id)) as unknown as ClaimDraft;
    return draft.evidence === undefined
      ? []
      : [{ link: { ...draft.evidence }, subject: draft.subject, inputs: [draft.target] }];
  }
  const entities = ledger.indexedEntities();
  return entities.flatMap((entity) => {
    if (entity.kind !== "evidence-link") return [];
    const live = readFileSync(join(root, entity.path), "utf8");
    if (sha256Hex(live) !== entity.byteHash) return [];
    const link = JSON.parse(live) as Record<string, unknown> & { id: string };
    if (link.claimId !== id) return [];
    const target = link.target as { kind?: string; id?: string } | undefined;
    const source = entities.find((one) => one.kind === target?.kind && one.id === target?.id);
    return [
      {
        link,
        subject: { kind: "evidence-link", id: entity.id, revision: entity.byteHash },
        inputs:
          source === undefined
            ? []
            : [{ kind: source.kind as EntityKind, id: source.id, revision: source.byteHash }],
      },
    ];
  });
}

/** What looking for a passage again found: kept with the draft, or admitted on the evidence link. */
export async function recordPassageCheck(
  root: string,
  claimId: string,
  check: CheckRecord,
  by: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  if (admitted(ledger, claimId) === undefined) {
    const file = draftFile(root, claimId);
    writeFileSync(file, bytesOf({ ...readRecord(file), locatorCheck: check }));
    return;
  }
  await commit(ledger, by, "claims-page", "check", { schemaVersion: 1, kind: "check", ...check });
}

/** A claim whose file no longer matches what was recorded. */
export interface DamagedClaim {
  readonly id: string;
  readonly recorded: string;
  /** Absent when the file is gone or cannot be read. */
  readonly current?: { readonly text: string; readonly scope?: string };
  readonly at?: string;
}

/** The claims somebody changed, or lost, outside the application. Reads only. */
export async function damagedClaims(ledger: FileLedger): Promise<readonly DamagedClaim[]> {
  const { drift } = await ledger.check();
  const stamps = new Map<string, string>();
  for (const event of ledger.indexedEvents())
    for (const ref of event.generated) if (ref.kind === "claim") stamps.set(ref.id, event.ts);
  const history = ledger.admittedHistory();
  return drift.flatMap(({ kind, path }): DamagedClaim[] => {
    const id = /^claims\/([A-Za-z0-9_-]+)\.json$/.exec(path)?.[1];
    if (id === undefined || (kind !== "content-hash-mismatch" && kind !== "missing-file"))
      return [];
    const recorded = recordedBytes(ledger.root, ledger.revisionsOf(path, history).at(-1));
    if (recorded === undefined) return [];
    const at = stamps.get(id);
    let current: DamagedClaim["current"];
    try {
      const { text, scope } = readRecord(join(ledger.root, path));
      if (typeof text === "string")
        current = { text, ...(typeof scope === "string" ? { scope } : {}) };
    } catch {
      // Gone, or no longer JSON: there is a recorded text and no current one.
    }
    return [
      {
        id,
        recorded: String((JSON.parse(recorded) as { text?: unknown }).text ?? ""),
        ...(current === undefined ? {} : { current }),
        ...(at === undefined ? {} : { at }),
      },
    ];
  });
}

/** The exact bytes of a revision, which the ledger keeps by their hash. */
export function recordedBytes(root: string, hash: string | undefined): string | undefined {
  const hex = hash?.replace(/^sha256:/, "");
  if (hex === undefined) return undefined;
  const file = join(root, "ledger/revisions", hex.slice(0, 2), `${hex}.json`);
  if (!existsSync(file)) return undefined;
  const bytes = readFileSync(file, "utf8");
  return sha256Hex(bytes) === hash ? bytes : undefined;
}

/** Bring back the recorded text, or keep the change as a new version whose checks have to be done again. */
export async function settleDamage(
  root: string,
  id: string,
  keep: boolean,
  by: ClaimActor,
): Promise<void> {
  if (!SAFE_ID.test(id)) throw new ClaimRefusal(`no claim ${id}`);
  const ledger = await openLedger(root);
  const damage = (await damagedClaims(ledger)).find((one) => one.id === id);
  if (damage === undefined) throw new ClaimRefusal(`${id} matches what was recorded`);
  if (keep && damage.current === undefined)
    throw new ClaimRefusal("there is no changed text to keep");
  const path = `claims/${id}.json`;
  // A change is admitted over the recorded text, as any other version.
  writeFileSync(join(root, path), recordedBytes(root, ledger.revisionsOf(path).at(-1)) as string);
  if (keep && damage.current !== undefined) await reviseClaim(root, id, damage.current, by);
}

/** The person says that a source was retracted. The claims on it stay; each one says so. */
export async function retractSource(
  root: string,
  sourceId: string,
  reason: string,
  { actor }: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  const result = await ledger.retractSource(sourceId, { reason, agent: actor });
  if (!result.accepted) throw new ClaimRefusal(result.problems.join("; "));
}
