/**
 * Writing to the research record from an agent session — the permission design.
 *
 * Two kinds of write, treated differently on purpose:
 *  - Changing the scientific record (promoting a draft claim into the ledger, retracting a source)
 *    needs a person: the tool shows what will change and waits for a confirmation, and without an
 *    interactive session it refuses. The agent can ask; it cannot decide.
 *  - Importing into the bibliographic library is additive, idempotent (a repeat adds no sources)
 *    and ambiguity stays pending (ADR-0005), so it needs no confirmation. It is attributed.
 * Every write carries the actor `agent:harness`. Nothing here reads a key or the network.
 */

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type CheckRecord, validateCheck } from "@kinquiria/core";
import {
  CANONICALIZATION_VERSION,
  DraftClaims,
  draftEvidence,
  FileLedger,
  revisionHash,
  sha256Hex,
} from "@kinquiria/ledger";
import {
  admitImport,
  bindConcept,
  type ImportFormat,
  ingest,
  loadCatalogState,
  loadLibraryState,
  type ProviderName,
} from "@kinquiria/library";
import { assertLedgerTree, workspacePath } from "./pdf.js";

export const WRITE_ACTOR = "agent:harness";

export interface ConfirmUi {
  readonly hasUI: boolean;
  confirm(title: string, message: string): Promise<boolean>;
}

export interface WriteContext {
  readonly ui: ConfirmUi;
  readonly now?: () => Date;
  readonly session?: string;
}

/** The ledger a request names, which must exist already. */
export function openLedger(workspace: string, ledgerRoot: string): FileLedger {
  const root = workspacePath(workspace, ledgerRoot);
  assertLedgerTree(workspace, root);
  if (!existsSync(join(root, "ledger/journal"))) throw new Error("an existing ledger is required");
  return new FileLedger(root);
}

function needPerson(ui: ConfirmUi, what: string): void {
  if (!ui.hasUI)
    throw new Error(`${what} needs a person to confirm it; this session has no interactive user`);
}

/** Record independent, revision-bound checks atomically, after one batch-wide confirmation. */
export async function recordChecks(
  request: {
    workspace: string;
    ledgerRoot: string;
    checks: readonly CheckRecord[];
  },
  context: WriteContext,
): Promise<{ status: "recorded" | "declined" | "rejected"; problems: readonly string[] }> {
  needPerson(context.ui, "recording checks");
  if (!Array.isArray(request.checks) || request.checks.length < 1 || request.checks.length > 160)
    throw new Error("checks batch must contain 1–160 records");
  const ids = new Set<string>();
  for (const check of request.checks) {
    const problems = validateCheck(check);
    if (problems.length) throw new Error(`invalid check: ${JSON.stringify(problems)}`);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(check.id) || ids.has(check.id))
      throw new Error("check id must be safe and unique in the batch");
    ids.add(check.id);
  }
  const ledger = openLedger(request.workspace, request.ledgerRoot);
  const summary = request.checks
    .map(
      (c) =>
        `${c.id}: ${c.subject.kind}/${c.subject.id}@${c.subject.revision} ${c.dimension}: ${c.outcome}\n${c.reason}\nReviewer: ${c.performedBy.id} (${c.performedBy.exposure})`,
    )
    .join("\n\n");
  if (!(await context.ui.confirm("Record these checks?", summary)))
    return { status: "declined", problems: [] };
  const records = request.checks.map((check) => {
    const record = { ...check, kind: "check" };
    return {
      path: `checks/${check.id}.json`,
      record,
      bytes: `${JSON.stringify(record, null, 2)}\n`,
    };
  });
  const transactionId = `checks-${randomUUID()}`;
  const ts = (context.now ?? (() => new Date()))().toISOString();
  const agent = { id: WRITE_ACTOR, ...(context.session ? { session: context.session } : {}) };
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId,
      phase: "commit",
      ts,
      author: agent,
      canonicalization: CANONICALIZATION_VERSION,
      baseRevisions: [],
      eventId: transactionId,
      changes: records.map((r) => ({
        path: r.path,
        operation: "create",
        newByteHash: sha256Hex(r.bytes),
        newCanonicalHash: revisionHash(r.record),
      })),
    },
    event: {
      schemaVersion: 1,
      id: transactionId,
      ts,
      type: "derivation",
      activity: { kind: "synthesis", instrument: "harness.record-checks", capabilityVersion: "1" },
      used: request.checks.flatMap((c) => [c.subject, ...c.inputs]),
      generated: request.checks.map((c) => ({ kind: "check", id: c.id })),
      agent,
      outcome: "success",
    },
    contents: Object.fromEntries(records.map((r) => [r.path, r.bytes])),
  });
  return { status: result.accepted ? "recorded" : "rejected", problems: result.problems };
}

export interface PromoteRequest {
  readonly workspace: string;
  readonly ledgerRoot: string;
  readonly draftId: string;
}

/** Promote a staged draft claim into the ledger, using the draft's own passing mechanical locator check. */
export async function promoteDraft(
  request: PromoteRequest,
  context: WriteContext,
): Promise<{
  status: "promoted" | "declined" | "rejected";
  draftId: string;
  problems: readonly string[];
}> {
  needPerson(context.ui, "promoting a draft claim");
  const ledger = openLedger(request.workspace, request.ledgerRoot);
  const drafts = new DraftClaims(ledger);
  const draft = drafts.inspect(request.draftId);
  if (draft === undefined) throw new Error(`draft not found: ${request.draftId}`);
  const check = draft.locatorCheck;
  if (check === undefined)
    throw new Error(`draft ${request.draftId} has no mechanical locator check to promote on`);
  const summary = [
    `Claim ${draft.claim.id}: ${draft.claim.text}`,
    ...draftEvidence(draft).flatMap(({ evidence, locatorCheck }) => [
      `Evidence ${evidence.id} (${evidence.relation}) -> ${evidence.target.kind}/${evidence.target.id}`,
      locatorCheck === undefined
        ? "Its passage was not looked for"
        : `Check ${locatorCheck.id}, ${locatorCheck.dimension}: ${locatorCheck.outcome} (${locatorCheck.reason})`,
    ]),
    "Promoting records the claim, the link and this check in the ledger. It does not say the source supports the claim.",
  ].join("\n");
  if (!(await context.ui.confirm("Promote draft claim?", summary))) {
    return { status: "declined", draftId: request.draftId, problems: [] };
  }
  const result = await drafts.promote(request.draftId, check, {
    transactionId: `promote-${request.draftId}`,
    ts: (context.now ?? (() => new Date()))().toISOString(),
    agent: { id: WRITE_ACTOR, ...(context.session ? { session: context.session } : {}) },
  });
  return {
    status: result.accepted ? "promoted" : "rejected",
    draftId: request.draftId,
    problems: result.problems,
  };
}

export interface RetractRequest {
  readonly workspace: string;
  readonly ledgerRoot: string;
  readonly sourceId: string;
  readonly reason: string;
}

/** Record the withdrawal of a source. It changes no entity file; dependents become stale, not false. */
export async function retractSource(
  request: RetractRequest,
  context: WriteContext,
): Promise<{
  status: "retracted" | "declined" | "rejected";
  sourceId: string;
  problems: readonly string[];
}> {
  if (request.reason.trim() === "") throw new Error("a retraction needs a non-empty reason");
  needPerson(context.ui, "retracting a source");
  const ledger = openLedger(request.workspace, request.ledgerRoot);
  const impact = await ledger.impact(request.sourceId);
  const message = [
    `Retract source ${request.sourceId}`,
    `Reason: ${request.reason.trim()}`,
    `Needs reassessment afterwards: ${impact.affectedClaims.length} claims, ${impact.affectedArtifacts.length} artifacts, ${impact.affectedQuestions.length} questions.`,
    "Dependents are marked stale, not false.",
  ].join("\n");
  if (!(await context.ui.confirm("Retract source?", message))) {
    return { status: "declined", sourceId: request.sourceId, problems: [] };
  }
  const result = await ledger.retractSource(request.sourceId, {
    reason: request.reason.trim(),
    agent: WRITE_ACTOR,
  });
  return {
    status: result.accepted ? "retracted" : "rejected",
    sourceId: request.sourceId,
    problems: result.problems,
  };
}

export interface ImportRunRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  /** A discovery run saved with `discovery_search` (`savePath`), inside the workspace. */
  readonly runPath: string;
}

export interface ImportOutcome {
  readonly provider: string;
  readonly request: string;
  readonly accepted: boolean;
  readonly entries: number;
  readonly batches: number;
  readonly problems: readonly string[];
}

const FORMAT_OF_PROVIDER: Readonly<Record<string, ImportFormat>> = {
  arxiv: "provider-atom",
  pubmed: "provider-xml",
};

/** Admit each payload through the library's ingestion path in consecutive batches of at most 25. */
export async function importRun(
  request: ImportRunRequest,
  context: Pick<WriteContext, "ui" | "now">,
): Promise<{ status: "imported" | "declined"; imports: readonly ImportOutcome[] }> {
  needPerson(context.ui, "importing a saved run into the library");
  const runFile = workspacePath(request.workspace, request.runPath);
  const libraryRoot = workspacePath(request.workspace, request.libraryRoot);
  let run: { payloads?: { provider?: unknown; request?: unknown; text?: unknown }[] };
  try {
    run = JSON.parse(readFileSync(runFile, "utf8"));
  } catch {
    throw new Error("not a saved discovery run: the file is not readable JSON");
  }
  if (!Array.isArray(run.payloads))
    throw new Error("not a saved discovery run: it has no payloads list");
  const now = context.now ?? (() => new Date());
  const imports: ImportOutcome[] = [];
  const parsed = run.payloads.map((payload) => {
    const provider = String(payload.provider ?? "");
    const text = typeof payload.text === "string" ? payload.text : "";
    const format = FORMAT_OF_PROVIDER[provider] ?? "provider-json";
    return {
      payload,
      provider,
      ingested: ingest(format, text, { provider: provider as ProviderName }),
    };
  });
  const total = parsed.reduce((sum, item) => sum + item.ingested.entries.length, 0);
  const confirmed = await context.ui.confirm(
    "Import this saved run into the library?",
    [
      `Admit ${total} ${total === 1 ? "entry" : "entries"} from the saved run ${request.runPath} into the library ${request.libraryRoot}.`,
      "Possible duplicates and entries without an identifier stay pending. This is recorded as agent:harness with your approval.",
    ].join("\n"),
  );
  if (!confirmed) return { status: "declined", imports: [] };
  for (const { payload, provider, ingested } of parsed) {
    let accepted = ingested.entries.length > 0;
    let batches = 0;
    const problems = [...ingested.problems];
    for (let offset = 0; offset < ingested.entries.length; offset += 25) {
      const next = loadCatalogState(libraryRoot).state.imports.length + 1;
      const outcome = await admitImport({
        root: libraryRoot,
        importId: `I-${String(next).padStart(4, "0")}`,
        format: ingested.format,
        adapterVersion: ingested.adapterVersion,
        payloadHash: ingested.payloadHash,
        entries: ingested.entries.slice(offset, offset + 25),
        state: loadLibraryState(libraryRoot),
        actor: { id: WRITE_ACTOR },
        ts: now().toISOString(),
      });
      batches += 1;
      accepted = accepted && outcome.accepted;
      problems.push(...outcome.problems);
    }
    imports.push({
      provider,
      request: String(payload.request ?? ""),
      accepted,
      entries: ingested.entries.length,
      batches,
      problems,
    });
  }
  return { status: "imported", imports };
}

export interface BindConceptRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly preferredLabel: string;
  readonly labelIds: readonly string[];
}

/**
 * Bind keyword labels into one concept after a person confirms. The only way an acronym and its
 * expansion become one concept. The approval is recorded as `human:confirmed-in-session`: Pi does
 * not say who answered the dialog, so that is all this can claim.
 */
export async function bindKeywordConcept(
  request: BindConceptRequest,
  context: WriteContext,
): Promise<{
  status: "bound" | "declined" | "rejected";
  conceptId?: string;
  problems: readonly string[];
}> {
  needPerson(context.ui, "binding keywords into a concept");
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const { state } = loadCatalogState(root);
  const shown = [...new Set(request.labelIds)].map((id) => {
    const label = state.keywordLabels.find((candidate) => candidate.id === id);
    return label === undefined ? `${id} (unknown)` : `${id}: ${label.label}`;
  });
  const message = [
    `Treat these keyword labels as one concept, "${request.preferredLabel}":`,
    ...shown.map((line) => `  ${line}`),
    "Queries that ask for concept expansion will then find all of them. This is recorded with your approval.",
  ].join("\n");
  if (!(await context.ui.confirm("Bind keywords into one concept?", message))) {
    return { status: "declined", problems: [] };
  }
  const result = await bindConcept({
    root,
    preferredLabel: request.preferredLabel,
    labelIds: request.labelIds,
    approvedBy: "human:confirmed-in-session",
    actor: { id: WRITE_ACTOR, ...(context.session ? { session: context.session } : {}) },
    ts: (context.now ?? (() => new Date()))().toISOString(),
  });
  return {
    status: result.accepted ? "bound" : "rejected",
    ...(result.conceptId ? { conceptId: result.conceptId } : {}),
    problems: result.problems,
  };
}
