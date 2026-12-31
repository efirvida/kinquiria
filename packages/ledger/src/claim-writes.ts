/**
 * What a person writes on the claims of a ledger from the Claims page: a draft, its acceptance or its removal, a new
 * version of a claim, the check they made themselves, and what to do with a record that was changed outside the
 * application. Every admitted change is one transaction with the person's name; a draft is a staged file (ADR-0002).
 * Refusals are thrown as `ClaimRefusal`, in words a person can read.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CheckDimension,
  type CheckOutcome,
  type CheckRecord,
  type EntityKind,
  type EntityRef,
  FRAGMENT_SPEC,
  LOCATOR_REASONS,
} from "@kinquiria/core";
import { removeComments } from "./comments.js";
import { bytesOf, type ClaimActor, commitRecords } from "./commit-records.js";
import {
  type Compared,
  DraftClaims,
  type DraftEvidence,
  draftEvidence,
  linkRevision,
  type StagedDraft,
  withDraftEvidence,
  wordsHash,
} from "./drafts.js";
import { FileLedger, sha256Hex } from "./engine.js";
import type { EvidenceLinkRecord } from "./index.js";
import { ClaimRefusal, refusedBy } from "./refusal.js";
import { revisionHash } from "./transactions.js";

export type { ClaimActor };
export { ClaimRefusal };

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const draftFile = (root: string, id: string): string => {
  if (!SAFE_ID.test(id)) throw new ClaimRefusal("No claim {id}.", { id });
  return join(root, "claims", "draft", `${id}.json`);
};
const readRecord = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
const readDraft = (root: string, id: string): StagedDraft =>
  readRecord(draftFile(root, id)) as unknown as StagedDraft;

/** The text and the limits of a claim, as the person typed them. */
export interface ClaimWords {
  readonly text: string;
  readonly scope?: string | undefined;
  /** What would show that it is false, in the words of the person. */
  readonly falseIf?: string | undefined;
}
type Words = { text: string; scope?: string; falsifiableBy?: readonly string[] };
const trimmed = ({ text, scope, falseIf }: ClaimWords): Words => {
  const words = text.trim();
  if (words === "") throw new ClaimRefusal("A claim needs a sentence.");
  const limits = scope?.trim() ?? "";
  const against = falseIf?.trim() ?? "";
  return {
    text: words,
    ...(limits === "" ? {} : { scope: limits }),
    ...(against === "" ? {} : { falsifiableBy: [against] }),
  };
};

/** What a claim says would show that it is false, as one text; undefined when it says nothing. */
export const falseIfOf = (stored: unknown): string | undefined =>
  Array.isArray(stored) && stored.length > 0 ? stored.join("; ") : undefined;

/** One record of the Claims page, made or changed. */
const commit = (
  ledger: FileLedger,
  by: ClaimActor,
  instrument: string,
  kind: "claim" | "check" | "artifact",
  record: Record<string, unknown> & { readonly id: string },
  base?: string,
  used: readonly EntityRef[] = [],
): Promise<string> =>
  commitRecords(
    ledger,
    by,
    {
      kind: kind === "check" ? "verification" : kind === "claim" ? "synthesis" : "computation",
      instrument,
    },
    [{ kind, record, base }],
    used,
  );

export async function openLedger(root: string): Promise<FileLedger> {
  const ledger = new FileLedger(root);
  await ledger.reindex();
  return ledger;
}
const admitted = (ledger: FileLedger, id: string) => ledger.entityByRef("claim", id);

/** The next free `C-NNN`, over the ids every ledger of the project already uses. */
export function nextClaimId(taken: Iterable<string>): string {
  let last = 0;
  for (const id of taken) last = Math.max(last, Number(/^C-(\d+)$/.exec(id)?.[1] ?? 0));
  return `C-${String(last + 1).padStart(3, "0")}`;
}

/** A person's new claim: a draft with no evidence yet, which nobody can accept until it has some. */
export function writeDraft(root: string, id: string, words: ClaimWords, author: string): void {
  const file = draftFile(root, id);
  if (existsSync(file)) throw new ClaimRefusal("{id} already exists.", { id });
  // The library's ledger, if this is the first thing it keeps: without one nobody reads the draft.
  new FileLedger(root);
  mkdirSync(join(root, "claims", "draft"), { recursive: true });
  writeFileSync(
    file,
    bytesOf({
      draftVersion: 1,
      path: `claims/draft/${id}.json`,
      claim: { id, ...trimmed(words), questionIds: [] },
      author,
      problems: [],
    }),
  );
}

/** A figure or a table the person kept, as a ledger records it when a claim rests on it (ADR-0084). */
export interface OwnResult {
  /** The id of its reference in the project (`R-…`). */
  readonly id: string;
  readonly title: string;
  readonly type: "figure" | "table";
  /** The kept file, as a path of the project, and the hash of its bytes. The file is not copied into the ledger. */
  readonly file: string;
  readonly byteHash: string;
  /** What made it, in words: "fatigue-sn-fit.ipynb, cell 5", or "Figure 5, Wang and Li 2022". */
  readonly from?: string;
  /** Its numbers were read from a drawing (ADR-0082). */
  readonly estimate?: true;
  /** The reference of this library it was read from: when that one is retracted, the result falls with it. */
  readonly source?: string;
}

/** How the id of a theorem begins: an open problem has `P-`. */
export const PROOF_ID = "PR-";

/** A theorem of a Lean file of the project, as a ledger records it when a claim rests on it (ADR-0085). */
export interface OwnProof {
  /** `PR-` and the start of the hash of what it is, so the same theorem that says the same is the same record. */
  readonly id: string;
  /** Its name, as Lean has it. */
  readonly title: string;
  readonly type: "proof";
  readonly file: string;
  /** The hash of what it states, with the definitions behind it: another proof of the same is the same result. */
  readonly byteHash: string;
  readonly states: string;
  /** The definitions of its file that it is written with. */
  readonly terms: readonly string[];
  /** The version of Lean that accepted it. */
  readonly lean: string;
}

/** One number of a kept table, as a ledger records it when the person puts it in the text (ADR-0084 decision 7). */
export interface OwnValue {
  /** `V-` and the start of the hash of what the number is, so the same number is the same record. */
  readonly id: string;
  readonly title: string;
  readonly type: "value";
  /** As the text prints it, and as the table has it. */
  readonly value: string;
  readonly exact: string;
  /** What the table calls its row and its column; empty when it does not name them. Their places count from 1, under the header. */
  readonly row: string;
  readonly column: string;
  readonly rowAt: number;
  readonly columnAt: number;
  /** The reference of the table (`R-…`) and its title. */
  readonly result: string;
  readonly resultTitle: string;
  /** The kept file the number was read from, and the hash of its bytes. */
  readonly file: string;
  readonly byteHash: string;
  readonly from?: string;
  readonly estimate?: true;
  /** What its table says beside it (ADR-0095): the unit, how sure it is ("0.3", "2.1 %") and in what sense, and the cases. */
  readonly unit?: string;
  readonly uncertainty?: string;
  readonly spread?: "±" | "se" | "sd";
  readonly low?: string;
  readonly high?: string;
  readonly level?: string;
  readonly n?: string;
  /** The reference an estimate was read from, with its library ("thesis:S-0001"). */
  readonly source?: string;
}

/** Admits a result, or a number of one, once. Gives the hash of its record. */
async function admitArtifact(
  ledger: FileLedger,
  by: ClaimActor,
  instrument: string,
  record: { readonly id: string },
  used: readonly EntityRef[],
): Promise<string> {
  const { id } = record;
  if (!SAFE_ID.test(id)) throw new ClaimRefusal("No result {id}.", { id });
  return (
    ledger.entityByRef("artifact", id)?.byteHash ??
    (await commit(
      ledger,
      by,
      instrument,
      "artifact",
      { schemaVersion: 1, kind: "artifact", ...record },
      undefined,
      used,
    ))
  );
}

function admitOwnResult(
  ledger: FileLedger,
  { source, ...result }: (OwnResult | OwnProof) & { readonly source?: string },
  by: ClaimActor,
  instrument: string,
): Promise<string> {
  return admitArtifact(
    ledger,
    by,
    instrument,
    result,
    source !== undefined && ledger.entityByRef("source", source) !== undefined
      ? [{ kind: "source", id: source }]
      : [],
  );
}

/** Whether a ledger has admitted this result or this number. A folder without a ledger is left as it is. */
export async function holdsArtifact(root: string, id: string): Promise<boolean> {
  if (!existsSync(join(root, "ledger", "journal"))) return false;
  return (await openLedger(root)).entityByRef("artifact", id) !== undefined;
}

/** Admits one number of a result, and the result before it when it is not there: the number is made from it. */
export async function admitValue(
  root: string,
  result: OwnResult,
  value: OwnValue,
  by: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  await admitOwnResult(ledger, result, by, "manuscript");
  const revision = await admitArtifact(ledger, by, "manuscript", value, [
    { kind: "artifact", id: result.id },
  ]);
  const file = join(root, "artifacts", `${value.id}.json`);
  if (!existsSync(file) || sha256Hex(readFileSync(file, "utf8")) !== revision)
    throw new ClaimRefusal(
      "That number was already in your library, and its record was changed outside the application.",
    );
}

/** Admits a result, once, and gives the evidence it is: the record of the ledger that names the kept file. */
export async function admitResult(
  root: string,
  result: OwnResult | OwnProof,
  by: ClaimActor,
): Promise<Omit<NewEvidence, "relation">> {
  const { id } = result;
  const revision = await admitOwnResult(await openLedger(root), result, by, "claims-page");
  return {
    target: { kind: "artifact", id },
    locator: {
      assetId: revision,
      selectors: [{ type: "FragmentSelector", conformsTo: FRAGMENT_SPEC.json, value: "/byteHash" }],
    },
  };
}

/** Evidence as a person picks it: how it bears on the claim, the record it is in and the address of the passage. */
export type NewEvidence = Omit<EvidenceLinkRecord, "id" | "claimId">;

/**
 * Adds evidence to a claim, all of it or none. `look` is the mechanical check of a passage. A draft keeps the evidence
 * whatever the check found, and says it; a claim in the record takes it only when every passage was found, in one
 * transaction with the checks.
 */
export async function addEvidence(
  root: string,
  claimId: string,
  evidence: readonly NewEvidence[],
  look: (link: CheckableLink) => Promise<CheckRecord>,
  by: ClaimActor,
): Promise<void> {
  if (evidence.length === 0) return;
  const ledger = await openLedger(root);
  const isDraft = admitted(ledger, claimId) === undefined;
  if (isDraft && !existsSync(draftFile(root, claimId)))
    throw new ClaimRefusal("No claim {claim}.", { claim: claimId });
  const place = ({ target, locator }: Record<string, unknown>) => revisionHash({ target, locator });
  const taken = new Set((await linksOf(root, claimId)).map(({ link }) => place(link)));
  const entries: DraftEvidence[] = [];
  for (const one of evidence) {
    const { kind, id } = one.target;
    const revision = ledger.entityByRef(kind, id)?.byteHash;
    if (revision === undefined)
      throw new ClaimRefusal("The library has no reference {id}.", { id });
    const link: EvidenceLinkRecord = { id: `E-${randomUUID()}`, claimId, ...one };
    if (taken.has(place({ ...link })))
      throw kind !== "artifact"
        ? new ClaimRefusal("That passage is already evidence of {claim}.", { claim: claimId })
        : id.startsWith(PROOF_ID)
          ? new ClaimRefusal("That proof is already evidence of {claim}.", { claim: claimId })
          : new ClaimRefusal("That result is already evidence of {claim}.", { claim: claimId });
    taken.add(place({ ...link }));
    const subject = linkRevision(link);
    const target = { ...one.target, revision };
    const locatorCheck = await look({ link: { ...link }, subject, inputs: [target] });
    if (!isDraft && locatorCheck.outcome !== "pass")
      throw kind === "artifact"
        ? new ClaimRefusal(
            "An accepted claim takes only results that are as they were kept: {reason}",
            { reason: locatorCheck.reason },
          )
        : passageRefused(locatorCheck.reason);
    entries.push({ evidence: link, subject, target, locatorCheck });
  }
  if (isDraft) {
    const draft = readDraft(root, claimId);
    const held = draftEvidence(draft);
    // A draft the agent staged always has evidence: one with none is the person's own.
    const author = draft.author ?? (held.length === 0 ? by.actor : undefined);
    writeFileSync(
      draftFile(root, claimId),
      bytesOf({
        ...withDraftEvidence(draft, [...held, ...entries]),
        ...(author === undefined ? {} : { author }),
      }),
    );
    return;
  }
  const result = await new DraftClaims(ledger).admitEvidence(claimId, entries, {
    transactionId: `tx-${randomUUID()}`,
    ts: by.now.toISOString(),
    agent: { id: by.actor },
  });
  if (!result.accepted) throw refusedBy(result.problems);
}

/** Why an accepted claim does not take that passage, and what the person can do. */
function passageRefused(reason: string): ClaimRefusal {
  if (reason === LOCATOR_REASONS.nowhere)
    return new ClaimRefusal(
      "An accepted claim takes only passages that are found in their source, and these words were not found in the text of the page. Mark a part of them without formulas or symbols.",
    );
  if (reason === LOCATOR_REASONS.ambiguous)
    return new ClaimRefusal(
      "An accepted claim takes only passages that are found in their source, and these words are in more than one place. Mark a longer part.",
    );
  if (reason === LOCATOR_REASONS.elsewhere)
    return new ClaimRefusal(
      "An accepted claim takes only passages that are found in their source, and these words are in another place of it. Mark them there.",
    );
  return new ClaimRefusal(
    "An accepted claim takes only passages that are found in their source, and this one could not be looked for.",
  );
}

/** Takes a piece of evidence out of a draft. The evidence of an accepted claim is part of the record. */
export async function removeEvidence(root: string, claimId: string, id: string): Promise<void> {
  const ledger = await openLedger(root);
  if (admitted(ledger, claimId) !== undefined)
    throw new ClaimRefusal("The evidence of an accepted claim stays in the record.");
  if (!existsSync(draftFile(root, claimId)))
    throw new ClaimRefusal("No claim {claim}.", { claim: claimId });
  const draft = readDraft(root, claimId);
  const held = draftEvidence(draft);
  const kept = held.filter(({ evidence }) => evidence.id !== id);
  if (kept.length === held.length)
    throw new ClaimRefusal("{claim} has no evidence {id}.", { claim: claimId, id });
  writeFileSync(draftFile(root, claimId), bytesOf(withDraftEvidence(draft, kept)));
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
    if (!existsSync(file)) throw new ClaimRefusal("No claim {id}.", { id });
    const draft = readRecord(file);
    const {
      scope: _scope,
      falsifiableBy: _false,
      ...claim
    } = draft.claim as Record<string, unknown>;
    writeFileSync(file, bytesOf({ ...draft, claim: { ...claim, ...next } }));
    return;
  }
  const live = readFileSync(join(root, entity.path), "utf8");
  if (sha256Hex(live) !== entity.byteHash)
    throw new ClaimRefusal("{id} was changed outside the application: settle that first.", { id });
  const { scope, falsifiableBy, canonicalHash, ...record } = JSON.parse(live) as Record<
    string,
    unknown
  > & {
    id: string;
  };
  if (
    record.text === next.text &&
    scope === next.scope &&
    falseIfOf(falsifiableBy) === falseIfOf(next.falsifiableBy)
  )
    return;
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
  if (draft === undefined) throw new ClaimRefusal("No draft {id}.", { id });
  const evidence = draftEvidence(draft);
  const first = evidence[0]?.locatorCheck;
  if (first === undefined)
    throw new ClaimRefusal("A claim needs a passage that was found before it can be accepted.");
  if (evidence.some(({ locatorCheck }) => locatorCheck?.outcome !== "pass"))
    throw new ClaimRefusal(
      "Every passage of a claim has to be found before it can be accepted: remove the one that was not.",
    );
  const result = await drafts.promote(id, first, {
    transactionId: `tx-${randomUUID()}`,
    ts: by.now.toISOString(),
    agent: { id: by.actor },
  });
  if (!result.accepted) throw refusedBy(result.problems);
  rmSync(draftFile(root, id), { force: true });
  // What was compared with other words was compared by nobody.
  for (const { evidence: link, compared } of evidence)
    if (compared !== undefined && compared.words === wordsHash(draft.claim))
      await compareEvidence(root, id, link.id, compared, {
        actor: compared.by,
        now: new Date(compared.at),
      });
}

/** What a comparison says and does not: the proof is checked apart, by Lean. */
export const COMPARED = { id: "statement-compared", version: "1" };

/**
 * The person read a theorem beside the claim, and says whether it states the same (ADR-0085 decision 6). With a draft it is
 * kept in its file; on an accepted claim it is a check of the evidence, which another version of the claim makes old.
 */
export async function compareEvidence(
  root: string,
  claimId: string,
  id: string,
  { outcome, reason }: Pick<Compared, "outcome" | "reason">,
  by: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  const claim = admitted(ledger, claimId);
  if (claim === undefined) {
    const draft = readDraft(root, claimId);
    const held = draftEvidence(draft);
    if (!held.some(({ evidence }) => evidence.id === id))
      throw new ClaimRefusal("{claim} has no evidence {id}.", { claim: claimId, id });
    const compared: Compared = {
      outcome,
      reason,
      by: by.actor,
      at: by.now.toISOString(),
      words: wordsHash(draft.claim),
    };
    writeFileSync(
      draftFile(root, claimId),
      bytesOf(
        withDraftEvidence(
          draft,
          held.map((one) => (one.evidence.id === id ? { ...one, compared } : one)),
        ),
      ),
    );
    return;
  }
  const link = (await linksOf(root, claimId)).find((one) => one.link.id === id);
  if (link === undefined)
    throw new ClaimRefusal("{claim} has no evidence {id}.", { claim: claimId, id });
  await commit(ledger, by, "claims-page", "check", {
    schemaVersion: 1,
    kind: "check",
    id: `K-${randomUUID()}`,
    dimension: "semantic-support",
    subject: link.subject,
    inputs: [{ kind: "claim", id: claimId, revision: claim.byteHash }, ...link.inputs],
    procedure: COMPARED,
    performedBy: { id: by.actor, exposure: "exposed" },
    outcome,
    reason,
    limitations: ["Lean accepts the proof or does not: that is another check."],
  });
}

export function discardDraft(root: string, id: string): void {
  const file = draftFile(root, id);
  if (!existsSync(file)) throw new ClaimRefusal("No draft {id}.", { id });
  rmSync(file);
  // The next claim may take the id, and it starts with no comments.
  removeComments(root, id);
}

/** The check a person made themselves, on the claim as it is now; or the one a model made and the person let in, with its name. */
export async function recordCheck(
  root: string,
  id: string,
  check: {
    readonly dimension: CheckDimension;
    readonly outcome: CheckOutcome;
    readonly reason: string;
    readonly limitations: readonly string[];
    readonly model?: string;
  },
  by: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  const entity = admitted(ledger, id);
  if (entity === undefined)
    throw new ClaimRefusal("A draft has to be accepted before a check can be recorded on it.");
  await commit(ledger, by, "claims-page", "check", {
    schemaVersion: 1,
    kind: "check",
    id: `K-${randomUUID()}`,
    dimension: check.dimension,
    subject: { kind: "claim", id, revision: entity.byteHash },
    inputs: [],
    procedure: {
      id: check.model === undefined ? "person-judgment" : "agent-judgment",
      version: "1",
    },
    performedBy:
      check.model === undefined
        ? { id: by.actor, exposure: "exposed" }
        : { id: check.model, model: check.model, exposure: "exposed" },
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
  const entities = ledger.indexedEntities();
  if (admitted(ledger, id) === undefined) {
    if (!existsSync(draftFile(root, id))) return [];
    // A passage is looked for in the reference as it is now: one that was edited since is no longer the one staged.
    return draftEvidence(readDraft(root, id)).map(({ evidence, subject, target }) => {
      const now = ledger.entityByRef(target.kind, target.id);
      return {
        link: { ...evidence },
        subject,
        inputs: [{ ...target, revision: now?.byteHash ?? target.revision }],
      };
    });
  }
  return entities.flatMap((entity) => {
    if (entity.kind !== "evidence-link") return [];
    const live = readFileSync(join(root, entity.path), "utf8");
    if (sha256Hex(live) !== entity.byteHash) return [];
    const link = JSON.parse(live) as Record<string, unknown> & { id: string };
    if (link.claimId !== id) return [];
    const target = link.target as { kind?: string; id?: string } | undefined;
    const source = ledger.entityByRef(target?.kind ?? "", target?.id ?? "");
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
    const draft = readDraft(root, claimId);
    const looked = draftEvidence(draft).map((one) =>
      one.evidence.id !== check.subject.id
        ? one
        : { ...one, target: check.inputs[0] ?? one.target, locatorCheck: check },
    );
    writeFileSync(draftFile(root, claimId), bytesOf(withDraftEvidence(draft, looked)));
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
  if (!SAFE_ID.test(id)) throw new ClaimRefusal("No claim {id}.", { id });
  const ledger = await openLedger(root);
  const damage = (await damagedClaims(ledger)).find((one) => one.id === id);
  if (damage === undefined) throw new ClaimRefusal("{id} matches what was recorded.", { id });
  if (keep && damage.current === undefined)
    throw new ClaimRefusal("There is no changed text to keep.");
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
  { actor, now }: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  const result = await ledger.retractSource(sourceId, { reason, agent: actor, now });
  if (!result.accepted) throw refusedBy(result.problems);
}
