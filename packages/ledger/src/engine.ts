/**
 * The M1 filesystem ledger engine — the recoverable write protocol of
 * ARCHITECTURE.md §11.3 and ADR-0002, on the supported local filesystem.
 *
 * Storage layout, all paths relative to the ledger root:
 *
 *   entities/<path>                     current content, one file per change path
 *   ledger/events.jsonl                 append-only history, one event per line
 *   ledger/journal/<tx>.prepare.json    durable phase records (the journal)
 *   ledger/journal/<tx>.commit.json
 *   ledger/staging/<tx>/<path>          staged bytes, durable before publish
 *   ledger/snapshots/<tx>/<n>-<name>    prior bytes retained for recovery
 *   ledger/revisions/<aa>/<hash>.json   exact admitted revision bytes, by hash
 *   ledger/index/watermark.json         last committed transaction (index hint)
 *
 * The protocol, in order:
 *   1. Validate the envelope and the transaction; verify declared base hashes
 *      against the live bytes. Any mismatch is a conflict: nothing is written.
 *   2. Stage the new bytes and snapshot the prior bytes; write the prepare
 *      record and make it durable. From here the operation can always be
 *      finished or diagnosed from retained material.
 *   3. Publish each entity file by atomic rename from staging.
 *   4. Append the event line to events.jsonl and make it durable.
 *   5. Write the commit record. Only a durable commit admits the revision.
 *
 * Retries with the same transactionId are idempotent: a committed transaction
 * replays as accepted without writing; a prepared one is completed from
 * staging; a replay with different content is a conflict, never a choice.
 *
 * Multi-file atomicity is NOT assumed: interruption between steps is a
 * recovery scenario (T3), not a silent success.
 */

import { createHash } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
  ALL_CHECK_OUTCOMES,
  ALL_ENTITY_KINDS,
  type CheckDimension,
  type CheckOutcome,
  type CheckRecord,
  type EntityRef,
  type LedgerEvent,
  type RevisionRef,
  validateCheck,
  validateEvent,
} from "@gentle-science/core";
import { isClaimDraft } from "./drafts.js";
import type {
  CheckCoverage,
  CheckResult,
  DriftReport,
  ImpactResult,
  LineageNode,
  RecoveryReport,
} from "./index.js";
import {
  CANONICALIZATION_VERSION,
  canonicalJson,
  type FileChange,
  revisionHash,
  type TransactionRecord,
  validateRevisionRecord,
  validateTransactionRecord,
} from "./transactions.js";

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

/** sha256 of a UTF-8 string, `sha256:`-prefixed. */
export function sha256Hex(bytes: string): string {
  return `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}`;
}

/** Result of an admission attempt. Problems are human-readable, path-qualified. */
export interface AdmissionResult {
  readonly accepted: boolean;
  readonly problems: readonly string[];
  readonly transactionId?: string;
}

/** The durable index hint. A projection, never an authority. */
export interface Watermark {
  readonly lastTransactionId?: string;
  readonly committedTransactions: number;
  readonly eventCount: number;
  readonly updatedAt: string;
}

interface CommitTransactionInput {
  readonly transaction: TransactionRecord;
  readonly event: unknown;
  /** Exact new bytes per change path. */
  readonly contents: Readonly<Record<string, string>>;
}

/** Steps of the protocol, in execution order. Used to name interruption points. */
type ProtocolStep = "stage" | "prepare" | "publish" | "event" | "commit";

/** The durable prepare record: intent + retained material, enough to finish or diagnose. */
interface PreparedRecord {
  readonly transaction: TransactionRecord;
  readonly staged: Record<string, string>;
  readonly snapshotManifest?: readonly string[];
  readonly event?: unknown;
}

/** One entity as the derived index holds it: the last ADMITTED revision, never drifted live bytes. */
export interface IndexedEntity {
  readonly path: string;
  readonly kind: string;
  readonly id: string;
  readonly canonicalHash: string;
  readonly byteHash: string;
  readonly lastTransactionId: string;
}

interface IndexState {
  readonly entities: ReadonlyMap<string, IndexedEntity>;
  readonly events: readonly LedgerEvent[];
  readonly builtAt: string;
}

export class FileLedger {
  private indexState: IndexState | undefined;

  /** Reusable entity kinds this ledger stores (the `Ledger` contract). */
  readonly entityKinds = ALL_ENTITY_KINDS;

  /** Outcomes the ledger recognises, for capability adapter agreement checks. */
  readonly outcomes = ALL_CHECK_OUTCOMES;

  readonly root: string;

  constructor(root: string) {
    this.root = root;
    for (const dir of [
      "ledger/journal",
      "ledger/staging",
      "ledger/snapshots",
      "ledger/revisions",
      "ledger/index",
    ]) {
      mkdirSync(join(root, dir), { recursive: true });
    }
  }

  // ------------------------------------------------------------------ paths

  private journalPath(txId: string, phase: string): string {
    return join(this.root, "ledger/journal", `${txId}.${phase}.json`);
  }

  private stagingDir(txId: string): string {
    return join(this.root, "ledger/staging", txId);
  }

  private snapshotDir(txId: string): string {
    return join(this.root, "ledger/snapshots", txId);
  }

  private eventsPath(): string {
    return join(this.root, "ledger/events.jsonl");
  }

  private watermarkPath(): string {
    return join(this.root, "ledger/index/watermark.json");
  }

  private entityPath(path: string): string {
    return join(this.root, path);
  }

  // -------------------------------------------------------------- utilities

  private writeDurable(path: string, bytes: string): void {
    const handle = openSync(path, "w");
    try {
      writeFileSync(handle, bytes, "utf8");
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    this.fsyncDirOf(path);
  }

  private fsyncDirOf(path: string): void {
    const dir = openSync(path.slice(0, path.lastIndexOf("/")) || ".", "r");
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
  }

  private readJsonIfExists(path: string): unknown {
    if (!existsSync(path)) return undefined;
    try {
      return JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return undefined; // a corrupt journal record is recovery material, not a crash
    }
  }

  /** The current watermark. Missing file means an empty index hint. */
  watermark(): Watermark {
    const stored = this.readJsonIfExists(this.watermarkPath()) as Watermark | undefined;
    return stored ?? { committedTransactions: 0, eventCount: 0, updatedAt: "" };
  }

  /** Snapshot files retained for a transaction, full paths, sorted. */
  listSnapshots(txId: string): readonly string[] {
    const dir = this.snapshotDir(txId);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .sort()
      .map((name) => join(dir, name));
  }

  /** Every event line currently in the journal. A drift scan does not resolve them. */
  eventLines(): readonly string[] {
    const path = this.eventsPath();
    if (!existsSync(path)) return [];
    return readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.length > 0);
  }

  private findEventLine(eventId: string): string | undefined {
    return this.eventLines().find((line) => {
      try {
        return (JSON.parse(line) as { id?: string }).id === eventId;
      } catch {
        return false;
      }
    });
  }

  // ------------------------------------------------------------- append-only

  /**
   * Append an event on its own: a single-line transaction with no entity
   * changes. Validates the envelope first; a duplicate id with identical
   * bytes replays idempotently, with different bytes it is a conflict.
   */
  async append(event: unknown): Promise<AdmissionResult> {
    const problems = validateEvent(event);
    if (problems.length > 0) {
      return { accepted: false, problems: problems.map((p) => `${p.path}: ${p.message}`) };
    }
    const parsed = event as LedgerEvent;
    const canonical = canonicalJson(parsed);
    const existing = this.findEventLine(parsed.id);
    if (existing !== undefined) {
      if (existing === canonical) {
        return { accepted: true, problems: [], transactionId: `event:${parsed.id}` };
      }
      return {
        accepted: false,
        problems: [`$.id: event ${parsed.id} already exists with different payload`],
      };
    }
    const txId = `event:${parsed.id}`;
    // Event-only transactions have no entity files to stage; the event line IS
    // the staged artifact. Prepare makes the intent durable, then append, then
    // commit — the same phases, proportionally.
    this.writeDurable(
      this.journalPath(txId, "prepare"),
      `${JSON.stringify({ transactionId: txId, phase: "prepare", eventId: parsed.id })}\n`,
    );
    this.appendEventLine(canonical);
    this.writeDurable(
      this.journalPath(txId, "commit"),
      `${JSON.stringify({ transactionId: txId, phase: "commit", eventId: parsed.id })}\n`,
    );
    return { accepted: true, problems: [], transactionId: txId };
  }

  private appendEventLine(line: string): void {
    const path = this.eventsPath();
    const handle = openSync(path, "a");
    try {
      writeFileSync(handle, `${line}\n`, "utf8");
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    this.fsyncDirOf(path);
  }

  // ------------------------------------------------------- write protocol

  /** Run one step of the protocol and stop there. For interruption tests only. */
  async commitTransactionUntil(
    input: CommitTransactionInput,
    stopAfter: Exclude<ProtocolStep, "commit">,
  ): Promise<AdmissionResult> {
    return this.run(input, stopAfter);
  }

  async commitTransaction(input: CommitTransactionInput): Promise<AdmissionResult> {
    return this.run(input, undefined);
  }

  private run(input: CommitTransactionInput, stopAfter?: ProtocolStep): AdmissionResult {
    const { transaction, event, contents } = input;
    const txId = transaction.transactionId;

    // ---- Idempotency gate (before anything else): the operation identity owns
    // the decision. A committed tx replays; a prepared one completes from
    // staging; different content under the same id is a conflict.
    if (existsSync(this.journalPath(txId, "commit"))) {
      return this.replayCommitted(txId, transaction, event);
    }
    const prepared = this.readJsonIfExists(this.journalPath(txId, "prepare")) as
      | PreparedRecord
      | undefined;
    if (prepared !== undefined && prepared.staged !== undefined) {
      // A replay of a prepared transaction: the caller must present the same
      // content, then the stepwise finish takes over.
      if (
        transaction.eventId === undefined ||
        (event as { id?: string }).id !== transaction.eventId
      ) {
        return {
          accepted: false,
          problems: ["$.eventId: retry must replay the same event envelope"],
        };
      }
      for (const [path, bytes] of Object.entries(prepared.staged)) {
        if (contents[path] === undefined || sha256Hex(contents[path]) !== sha256Hex(bytes)) {
          return {
            accepted: false,
            problems: [
              `$.changes: retained staging for ${path} diverges from the prepared manifest`,
            ],
          };
        }
      }
      return this.finishPrepared(txId, prepared);
    }

    // ---- 1. Validate and verify bases. Nothing has been written yet.
    const problems = this.validateInput(transaction, event, contents);
    if (problems.length > 0) return { accepted: false, problems };

    // ---- 2. Stage + snapshot + durable prepare.
    const staged: Record<string, string> = {};
    let snapshotIndex = 0;
    const snapshotManifest: string[] = [];
    mkdirSync(this.stagingDir(txId), { recursive: true });
    mkdirSync(this.snapshotDir(txId), { recursive: true });
    for (const change of transaction.changes) {
      const livePath = this.entityPath(change.path);
      if (change.operation !== "create" && existsSync(livePath)) {
        // Retain the exact prior bytes before replacing anything.
        const priorBytes = readFileSync(livePath, "utf8");
        const snapshotName = `${String(snapshotIndex).padStart(3, "0")}-${basename(change.path)}`;
        this.writeDurable(join(this.snapshotDir(txId), snapshotName), priorBytes);
        snapshotManifest.push(`${change.path} -> snapshots/${txId}/${snapshotName}`);
        snapshotIndex += 1;
      }
      if (change.operation !== "delete") {
        const bytes = contents[change.path];
        if (bytes === undefined) {
          return {
            accepted: false,
            problems: [`$.changes: no staged content provided for ${change.path}`],
          };
        }
        staged[change.path] = bytes;
        this.writeDurable(join(this.stagingDir(txId), basename(change.path)), bytes);
      }
    }
    this.writeDurable(
      this.journalPath(txId, "prepare"),
      `${JSON.stringify({ transaction, staged, snapshotManifest, event }, null, 2)}\n`,
    );
    if (stopAfter === "prepare") return { accepted: true, problems: [], transactionId: txId };

    // ---- 3..5. Publish, event, commit.
    return this.publishEventCommit(txId, transaction, event, staged, stopAfter);
  }

  private validateInput(
    transaction: TransactionRecord,
    event: unknown,
    contents: Readonly<Record<string, string>>,
  ): readonly string[] {
    const problems: string[] = [];
    if (transaction.canonicalization !== CANONICALIZATION_VERSION) {
      problems.push("$.canonicalization: unknown canonicalization rule");
    }
    for (const problem of validateTransactionRecord(transaction)) {
      problems.push(`${problem.path}: ${problem.message}`);
    }
    for (const problem of validateEvent(event)) {
      problems.push(`event ${problem.path}: ${problem.message}`);
    }
    if (
      transaction.eventId !== undefined &&
      (event as { id?: string })?.id !== transaction.eventId
    ) {
      problems.push("$.eventId: the transaction's event id does not match the event envelope");
    }
    for (const revision of transaction.baseRevisions) {
      for (const problem of validateRevisionRecord(revision)) {
        problems.push(`baseRevisions ${problem.path}: ${problem.message}`);
      }
    }
    if (problems.length > 0) return problems;

    // Verify declared bases against live bytes and staged bytes against hashes.
    for (const change of transaction.changes) {
      const livePath = this.entityPath(change.path);
      const liveExists = existsSync(livePath);
      if (change.operation === "create" && liveExists) {
        problems.push(`$.changes: create target already exists: ${change.path}`);
        continue;
      }
      if (change.operation !== "create" && !liveExists) {
        problems.push(`$.changes: target of ${change.operation} does not exist: ${change.path}`);
        continue;
      }
      if (change.baseByteHash !== undefined) {
        const liveHash = sha256Hex(readFileSync(livePath, "utf8"));
        if (liveHash !== change.baseByteHash) {
          problems.push(
            `$.changes: live bytes of ${change.path} diverge from the declared base (external edit or concurrent write)`,
          );
        }
      }
      if (change.operation !== "delete") {
        const bytes = contents[change.path];
        if (bytes !== undefined) {
          if (sha256Hex(bytes) !== change.newByteHash) {
            problems.push(`$.changes: staged bytes of ${change.path} do not match newByteHash`);
          } else {
            const contentHash = revisionHash(JSON.parse(bytes) as Record<string, unknown>);
            if (contentHash !== change.newCanonicalHash) {
              problems.push(
                `$.changes: staged content of ${change.path} does not match newCanonicalHash`,
              );
            }
          }
        }
      }
    }
    return problems;
  }

  private publishEventCommit(
    txId: string,
    transaction: TransactionRecord,
    event: unknown,
    staged: Readonly<Record<string, string>>,
    stopAfter?: ProtocolStep,
  ): AdmissionResult {
    // ---- 3. Publish by atomic rename.
    this.publishStaged(txId, transaction.changes, staged);

    // Retain the admitted revision bytes by hash (§11.3 revisions table).
    for (const [path, bytes] of Object.entries(staged)) {
      const hash = sha256Hex(bytes).slice("sha256:".length);
      const revisionFile = join(this.root, "ledger/revisions", hash.slice(0, 2), `${hash}.json`);
      mkdirSync(revisionFile.slice(0, revisionFile.lastIndexOf("/")), { recursive: true });
      if (!existsSync(revisionFile)) {
        copyFileSync(this.entityPath(path), revisionFile);
      }
    }

    if (stopAfter === "publish") return { accepted: true, problems: [], transactionId: txId };

    // ---- 4. Event line, durable, in canonical form so replays compare by bytes.
    const eventId = (event as { id: string }).id;
    if (this.findEventLine(eventId) === undefined) {
      this.appendEventLine(canonicalJson(event));
    }
    if (stopAfter === "event") return { accepted: true, problems: [], transactionId: txId };

    // ---- 5. Durable commit record: from here the revision is admitted.
    if (!existsSync(this.journalPath(txId, "commit"))) {
      this.writeDurable(
        this.journalPath(txId, "commit"),
        `${JSON.stringify({ transactionId: txId, phase: "commit", eventId })}\n`,
      );
      this.advanceWatermark(txId);
    }
    return { accepted: true, problems: [], transactionId: txId };
  }

  /**
   * Publish staged bytes step-idempotently: a change whose live bytes already
   * equal the staged bytes is skipped (it was published before the crash); a
   * change whose live bytes still equal the declared base is replaced; any
   * other live content is an external edit and a conflict, never overwritten.
   */
  private publishStaged(
    txId: string,
    changes: readonly FileChange[],
    _staged: Readonly<Record<string, string>>,
  ): readonly string[] {
    const problems: string[] = [];
    for (const change of changes) {
      const livePath = this.entityPath(change.path);
      if (change.operation === "delete") {
        if (existsSync(livePath)) rmSync(livePath);
        continue;
      }
      const liveExists = existsSync(livePath);
      if (liveExists && sha256Hex(readFileSync(livePath, "utf8")) === change.newByteHash) {
        continue; // already published
      }
      if (liveExists && change.baseByteHash !== undefined) {
        const liveHash = sha256Hex(readFileSync(livePath, "utf8"));
        if (liveHash !== change.baseByteHash) {
          problems.push(
            `live bytes of ${change.path} diverge from the declared base; conflict preserved, not overwritten`,
          );
          continue;
        }
      }
      if (!liveExists && change.operation === "replace") {
        problems.push(`cannot publish ${change.path}: the base file disappeared`);
        continue;
      }
      mkdirSync(livePath.slice(0, livePath.lastIndexOf("/")), { recursive: true });
      renameSync(join(this.stagingDir(txId), basename(change.path)), livePath);
    }
    this.fsyncDirOf(join(this.root, "ledger", "x").slice(0, -2));
    return problems;
  }

  /**
   * Finish a durably prepared transaction from its own retained material,
   * idempotently at every step. Called by recovery and by retries.
   */
  private finishPrepared(txId: string, prepared: PreparedRecord): AdmissionResult {
    const transaction = prepared.transaction;
    // Staged bytes must still match the manifest, when the staging file exists.
    for (const change of transaction.changes) {
      if (change.operation === "delete") continue;
      const stagedPath = join(this.stagingDir(txId), basename(change.path));
      const livePath = this.entityPath(change.path);
      const liveMatchesNew =
        existsSync(livePath) && sha256Hex(readFileSync(livePath, "utf8")) === change.newByteHash;
      if (existsSync(stagedPath)) {
        const stagedBytes = readFileSync(stagedPath, "utf8");
        if (stagedBytes !== prepared.staged[change.path]) {
          return {
            accepted: false,
            problems: [
              `$.changes: retained staging for ${change.path} diverges from the prepared manifest`,
            ],
          };
        }
      } else if (!liveMatchesNew) {
        return {
          accepted: false,
          problems: [
            `$.changes: staging for ${change.path} is gone and the live bytes do not match it`,
          ],
        };
      }
    }
    const problems = this.publishStaged(txId, transaction.changes, prepared.staged);
    if (problems.length > 0) {
      return { accepted: false, problems };
    }
    // Retain admitted revision bytes by hash.
    for (const [_path, bytes] of Object.entries(prepared.staged)) {
      const hash = sha256Hex(bytes).slice("sha256:".length);
      const revisionFile = join(this.root, "ledger/revisions", hash.slice(0, 2), `${hash}.json`);
      mkdirSync(revisionFile.slice(0, revisionFile.lastIndexOf("/")), { recursive: true });
      if (!existsSync(revisionFile)) {
        this.writeDurable(revisionFile, bytes);
      }
    }
    // Event line: exactly once. A different payload under the prepared id is a conflict.
    if (transaction.eventId !== undefined) {
      const existing = this.findEventLine(transaction.eventId);
      if (existing === undefined) {
        this.appendEventLine(canonicalJson(prepared.event as Record<string, unknown>));
      } else {
        const existingParsed = JSON.parse(existing) as Record<string, unknown>;
        if (canonicalJson(existingParsed) !== canonicalJson(prepared.event)) {
          return {
            accepted: false,
            problems: [`event ${transaction.eventId} already exists with a different payload`],
          };
        }
      }
    }
    if (!existsSync(this.journalPath(txId, "commit"))) {
      this.writeDurable(
        this.journalPath(txId, "commit"),
        `${JSON.stringify({ transactionId: txId, phase: "commit", eventId: transaction.eventId })}\n`,
      );
      this.advanceWatermark(txId);
    }
    return { accepted: true, problems: [], transactionId: txId };
  }

  /**
   * Recover one interrupted transaction. A committed transaction replays as
   * already-committed; a prepared one finishes from retained staging; orphan
   * staging with no prepare record is diagnostics, never admitted.
   */
  async recoverInterrupted(txId: string): Promise<RecoveryReport> {
    if (existsSync(this.journalPath(txId, "commit"))) {
      return { transactionId: txId, action: "already-committed", problems: [] };
    }
    const prepared = this.readJsonIfExists(this.journalPath(txId, "prepare")) as
      | PreparedRecord
      | undefined;
    if (prepared === undefined || prepared.staged === undefined) {
      return {
        transactionId: txId,
        action: "not-admitted",
        problems: ["no durable prepare record: staging is diagnostic only and was not admitted"],
      };
    }
    const result = this.finishPrepared(txId, prepared);
    if (result.accepted) {
      return { transactionId: txId, action: "completed", problems: result.problems };
    }
    return { transactionId: txId, action: "conflict-preserved", problems: result.problems };
  }

  /** Restore exact prior bytes retained by a transaction snapshot. */
  restoreFromSnapshot(
    txId: string,
    path: string,
  ): { restored: boolean; from?: string; problems: readonly string[] } {
    const prepared = this.readJsonIfExists(this.journalPath(txId, "prepare")) as
      | PreparedRecord
      | undefined;
    if (prepared === undefined || prepared.snapshotManifest === undefined) {
      return { restored: false, problems: [`no snapshot manifest retained for ${txId}`] };
    }
    for (const entry of prepared.snapshotManifest) {
      const [recordedPath, target] = entry.split(" -> ");
      if (recordedPath === path && target !== undefined) {
        const snapshotFile = join(this.root, "ledger", target);
        if (!existsSync(snapshotFile)) {
          return { restored: false, problems: [`snapshot bytes missing: ${target}`] };
        }
        const bytes = readFileSync(snapshotFile, "utf8");
        const livePath = this.entityPath(path);
        mkdirSync(livePath.slice(0, livePath.lastIndexOf("/")), { recursive: true });
        this.writeDurable(livePath, bytes);
        return { restored: true, from: target, problems: [] };
      }
    }
    return { restored: false, problems: [`no snapshot for ${path} in ${txId}`] };
  }

  /**
   * Isolate a truncated or corrupt tail of events.jsonl: the damaged bytes are
   * preserved in ledger/quarantine and the journal is repaired to its last
   * valid segment. A corrupt line in the middle is not a tail: it is refused
   * for explicit human recovery instead.
   */
  repairTruncatedTail(): {
    quarantinedLines: number;
    quarantinePath: string;
    problems: readonly string[];
  } {
    const path = this.eventsPath();
    if (!existsSync(path)) return { quarantinedLines: 0, quarantinePath: "", problems: [] };
    const raw = readFileSync(path, "utf8");
    const lines = raw.split("\n");
    // Find the contiguous invalid tail.
    let firstInvalid = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] as string;
      if (line.length === 0) continue;
      try {
        JSON.parse(line);
      } catch {
        firstInvalid = i;
        break;
      }
    }
    if (firstInvalid === -1) return { quarantinedLines: 0, quarantinePath: "", problems: [] };
    const valid = lines.slice(0, firstInvalid);
    const damaged = lines.slice(firstInvalid).filter((line) => line.length > 0);
    for (let i = firstInvalid + 1; i < lines.length; i += 1) {
      const line = lines[i] as string;
      if (line.length === 0) continue;
      try {
        JSON.parse(line);
        return {
          quarantinedLines: 0,
          quarantinePath: "",
          problems: [
            `corrupt event line in the middle of the journal (line ${i + 1}); explicit human recovery required`,
          ],
        };
      } catch {
        // part of the damaged tail
      }
    }
    mkdirSync(join(this.root, "ledger/quarantine"), { recursive: true });
    const quarantinePath = join(this.root, "ledger/quarantine", `events-tail-${Date.now()}.part`);
    this.writeDurable(quarantinePath, `${damaged.join("\n")}\n`);
    const handle = openSync(path, "w");
    try {
      writeFileSync(handle, valid.length > 0 ? `${valid.join("\n")}\n` : "", "utf8");
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    return { quarantinedLines: damaged.length, quarantinePath, problems: [] };
  }

  /**
   * Rebuild the derived index from committed transactions and the event log.
   * Only committed state is indexed; prepared transactions, drifted live bytes
   * and unparseable events produce a bounded diagnosis, never a fictitious
   * history. The index is a projection: deleting it loses nothing.
   */
  async reindex(): Promise<{
    readonly entities: number;
    readonly events: number;
    readonly problems: readonly string[];
  }> {
    const problems: string[] = [];
    const entities = new Map<string, IndexedEntity>();
    let lastCommitted: string | undefined;

    // Committed transactions in real write order.
    interface PrepareEntry {
      txId: string;
      record: PreparedRecord;
      order: number;
    }
    const prepares: PrepareEntry[] = [];
    for (const name of readdirSync(join(this.root, "ledger/journal")).sort()) {
      if (!name.endsWith(".prepare.json")) continue;
      const fullPath = join(this.root, "ledger/journal", name);
      const record = this.readJsonIfExists(fullPath) as PreparedRecord | undefined;
      if (record === undefined || record.transaction === undefined) {
        problems.push(`unreadable prepare record: ${name}`);
        continue;
      }
      prepares.push({
        txId: name.replace(/\.prepare\.json$/, ""),
        record,
        order: statSync(fullPath).mtimeMs,
      });
    }
    prepares.sort((a, b) => a.order - b.order);

    for (const { txId, record } of prepares) {
      if (!existsSync(this.journalPath(txId, "commit"))) continue; // never index uncommitted state
      lastCommitted = txId;
      for (const changePath of record.transaction.changes) {
        if (changePath.operation === "delete") {
          entities.delete(changePath.path);
          continue;
        }
        // Entity identity comes from the admitted content, not from live bytes.
        const livePath = this.entityPath(changePath.path);
        let kind = "";
        let id = "";
        if (existsSync(livePath)) {
          try {
            const parsed = JSON.parse(readFileSync(livePath, "utf8")) as {
              kind?: string;
              id?: string;
            };
            kind = parsed.kind ?? "";
            id = parsed.id ?? "";
          } catch {
            problems.push(`entity file is not parseable JSON: ${changePath.path}`);
          }
        }
        if (kind === "" || id === "") {
          const base = record.transaction.baseRevisions.find(
            (rev) => rev.byteHash === changePath.newByteHash,
          );
          if (base !== undefined) {
            kind = kind || base.entity.kind;
            id = id || base.entity.id;
          }
        }
        entities.set(changePath.path, {
          path: changePath.path,
          kind,
          id,
          canonicalHash: changePath.newCanonicalHash ?? "",
          byteHash: changePath.newByteHash ?? "",
          lastTransactionId: txId,
        });
      }
    }

    // Events: index parseable, structurally valid lines with unique ids.
    const events: LedgerEvent[] = [];
    const seenIds = new Set<string>();
    const lines = this.eventLines();
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] as string;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        problems.push(`truncated or unparseable event line ${i + 1}; run repairTruncatedTail()`);
        continue;
      }
      const validation = validateEvent(parsed);
      if (validation.length > 0) {
        problems.push(`structurally invalid event at line ${i + 1}: ${validation[0]?.path}`);
        continue;
      }
      const event = parsed as LedgerEvent;
      if (seenIds.has(event.id)) {
        problems.push(
          `duplicate event id at line ${i + 1}: ${event.id}; conflicting payloads are surfaced by check()`,
        );
        continue;
      }
      seenIds.add(event.id);
      events.push(event);
    }

    // Drift findings are a bounded diagnosis on the index, not index content.
    const drift = await this.check();
    for (const finding of drift.drift) {
      problems.push(
        `${finding.kind} at ${finding.path}${finding.detail !== undefined ? `: ${finding.detail}` : ""}`,
      );
    }
    for (const conflict of drift.conflicts) {
      problems.push(`conflict: ${conflict}`);
    }

    this.indexState = { entities, events, builtAt: new Date().toISOString() };
    const current = this.watermark();
    if (lastCommitted !== undefined || events.length > 0) {
      this.writeDurable(
        this.watermarkPath(),
        `${JSON.stringify(
          {
            lastTransactionId: lastCommitted ?? current.lastTransactionId,
            committedTransactions: prepares.filter(({ txId }) =>
              existsSync(this.journalPath(txId, "commit")),
            ).length,
            eventCount: events.length,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        )}\n`,
      );
    }
    return { entities: entities.size, events: events.length, problems };
  }

  /** One entity from the derived index; undefined when not indexed yet or absent. */
  indexedEntity(path: string): IndexedEntity | undefined {
    return this.indexState?.entities.get(path);
  }

  /** All entities currently in the derived index. */
  indexedEntities(): readonly IndexedEntity[] {
    return [...(this.indexState?.entities.values() ?? [])];
  }

  /** All structurally valid, uniquely identified events currently indexed. */
  indexedEvents(): readonly LedgerEvent[] {
    return this.indexState?.events ?? [];
  }

  /**
   * Export a portable, self-describing package readable without any tool or
   * session (§11.3 portable copy, §12.2 readable output): current entity
   * files, the append-only event log, retained revisions, the journal and a
   * README + hashed manifest. The export is itself a working ledger: a fresh
   * FileLedger can reopen and reindex it.
   */
  async exportReadable(targetDir: string): Promise<{
    readonly entities: number;
    readonly events: number;
    readonly problems: readonly string[];
  }> {
    const problems: string[] = [];
    const { cpSync } = await import("node:fs");
    mkdirSync(targetDir, { recursive: true });

    // Entity files: every top-level directory that is not the ledger metadata.
    let entityCount = 0;
    for (const entry of readdirSync(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "ledger") continue;
      cpSync(join(this.root, entry.name), join(targetDir, entry.name), { recursive: true });
      entityCount += readdirSync(join(targetDir, entry.name)).filter((name) =>
        name.endsWith(".json"),
      ).length;
    }
    // Ledger metadata: events, revisions, journal, index hint.
    mkdirSync(join(targetDir, "ledger"), { recursive: true });
    for (const sub of ["events.jsonl", "revisions", "journal", "index"]) {
      const source = join(this.root, "ledger", sub);
      if (!existsSync(source)) {
        problems.push(`nothing to export for ledger/${sub}`);
        continue;
      }
      cpSync(source, join(targetDir, "ledger", sub), { recursive: true });
    }

    // README: how to read this without Pi.
    this.writeDurable(
      join(targetDir, "README.txt"),
      [
        "gentle-science research ledger — portable export",
        "",
        "This directory is a complete, tool-independent copy of a research ledger.",
        "",
        "Layout:",
        "  <kind-dir>/<ID>.json     current entity content (claims/, sources/, ...)",
        "  ledger/events.jsonl      append-only history: one JSON event per line, in order",
        "  ledger/journal/          durable phase records: <tx>.prepare.json / <tx>.commit.json",
        "  ledger/revisions/        exact admitted revision bytes, retained by content hash",
        "  ledger/index/watermark.json  last committed transaction (a hint, not an authority)",
        "  manifest.json            sha256 of every exported file, relative to this directory",
        "",
        "Invariants:",
        "  - events.jsonl is append-only. Corrections are new lines, never edits.",
        "  - The journal phases make every write recoverable: a prepare without a",
        "    commit is an interrupted operation, not an admitted one.",
        "  - ledger/index/ is a disposable projection. Any tool can rebuild state",
        "    from the entity files, the journal and events.jsonl alone.",
        "  - A committed transaction counts as admitted only when its commit record",
        "    exists AND its event line is present in events.jsonl.",
        "",
        "No session, model or runtime artifact is required to interpret any of this.",
        "",
      ].join("\n"),
    );

    // Manifest: hash every exported file, relative paths.
    const manifestFiles: Record<string, string> = {};
    const walk = (dir: string, rel: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
        if (entry.isDirectory()) walk(join(dir, entry.name), childRel);
        else if (entry.isFile())
          manifestFiles[childRel] = sha256Hex(readFileSync(join(dir, entry.name), "utf8"));
      }
    };
    walk(targetDir, "");
    this.writeDurable(
      join(targetDir, "manifest.json"),
      `${JSON.stringify({ exportedAt: new Date().toISOString(), sourceRoot: this.root, files: manifestFiles }, null, 2)}\n`,
    );
    return { entities: entityCount, events: this.eventLines().length, problems };
  }

  private async ensureIndexed(): Promise<void> {
    if (this.indexState === undefined) await this.reindex();
  }

  private entityContent(path: string): Record<string, unknown> | undefined {
    const livePath = this.entityPath(path);
    if (!existsSync(livePath)) return undefined;
    try {
      return JSON.parse(readFileSync(livePath, "utf8")) as Record<string, unknown>;
    } catch {
      return undefined;
    }
  }

  private entityByRef(kind: string, id: string): IndexedEntity | undefined {
    return this.indexedEntities().find((entity) => entity.kind === kind && entity.id === id);
  }

  /**
   * Current revision identity of an entity: the hash of its exact stored
   * bytes, which is what "the revision a check examined" pins.
   */
  private currentRevision(kind: string, id: string): string | undefined {
    const entity = this.entityByRef(kind, id);
    return entity?.byteHash;
  }

  /**
   * Checks recorded on a subject. With `revision`, only those applicable to
   * that exact subject revision with unchanged inputs (ADR-0001: a changed
   * input makes a check inapplicable, without deleting the historical result);
   * without it, the full history including stale results.
   */
  async checks(subject: EntityRef, revision?: string): Promise<readonly CheckRecord[]> {
    await this.ensureIndexed();
    const results: CheckRecord[] = [];
    for (const entity of this.indexedEntities()) {
      if (entity.kind !== "check") continue;
      const content = this.entityContent(entity.path);
      if (content === undefined) continue;
      const validation = validateCheck(content);
      if (validation.length > 0) continue; // invalid records are not silently served
      const record = content as unknown as CheckRecord;
      const matchesSubject =
        record.subject.kind === subject.kind && record.subject.id === subject.id;
      if (!matchesSubject) continue;
      if (revision !== undefined) {
        if (record.subject.revision !== revision) continue;
        // Every input must still be at the revision the check examined.
        const stillCurrent = record.inputs.every(
          (input) =>
            this.currentRevision(input.kind, input.id) === undefined ||
            this.currentRevision(input.kind, input.id) === input.revision,
        );
        if (!stillCurrent) continue;
      }
      results.push(record);
    }
    return results;
  }

  /** Walk the derivation chain behind a claim from the indexed events. */
  async lineage(claimId: string): Promise<readonly LineageNode[]> {
    await this.ensureIndexed();
    const nodes: LineageNode[] = [];
    const eventsProducing = this.indexedEvents().filter((event) =>
      event.generated.some((ref) => ref.kind === "claim" && ref.id === claimId),
    );
    for (const event of eventsProducing) {
      nodes.push({
        entity: { kind: "claim", id: claimId },
        producedBy: `${event.id} (${event.activity.instrument})`,
        used: [...event.used],
      });
    }
    nodes.push(...this.evidenceNodes(claimId));
    return nodes;
  }

  /**
   * One lineage node per admitted evidence link on the claim, by link id.
   * Like `checks()`, a record that cannot be served as valid is skipped, not
   * repaired: a link whose live bytes differ from the admitted revision is
   * drift, and `check()` is where it gets reported.
   */
  private evidenceNodes(claimId: string): LineageNode[] {
    const nodes: LineageNode[] = [];
    const links = this.indexedEntities()
      .filter((entity) => entity.kind === "evidence-link")
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const entity of links) {
      const livePath = this.entityPath(entity.path);
      if (!existsSync(livePath)) continue;
      if (sha256Hex(readFileSync(livePath, "utf8")) !== entity.byteHash) continue;
      const link = this.entityContent(entity.path);
      if (link === undefined || link.claimId !== claimId) continue;
      const target = link.target as { kind?: unknown; id?: unknown } | undefined;
      const locator = link.locator as { assetId?: unknown; selectors?: unknown } | undefined;
      const selectors = Array.isArray(locator?.selectors) ? (locator.selectors as unknown[]) : [];
      const qualifier = link.qualifier as { value?: unknown; by?: unknown } | undefined;
      const ref: EntityRef = { kind: "evidence-link", id: entity.id };
      const producer = this.indexedEvents().find((event) =>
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
  async impact(sourceId: string): Promise<ImpactResult> {
    await this.ensureIndexed();
    const affectedClaims = new Set<string>();
    const affectedArtifacts = new Set<string>();
    const affectedQuestions = new Set<string>();

    // Direct evidence links pointing at the source.
    for (const entity of this.indexedEntities()) {
      if (entity.kind !== "evidence-link") continue;
      const link = this.entityContent(entity.path) as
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
    for (const event of this.indexedEvents()) {
      const usedThisSource = event.used.some((ref) => ref.kind === "source" && ref.id === sourceId);
      if (!usedThisSource) continue;
      for (const ref of event.generated) {
        if (ref.kind === "artifact") affectedArtifacts.add(ref.id);
      }
    }
    // Questions inherit the claims' exposure.
    for (const claimId of affectedClaims) {
      const claimEntity = this.entityByRef("claim", claimId);
      const claim = claimEntity
        ? (this.entityContent(claimEntity.path) as { questionIds?: string[] } | undefined)
        : undefined;
      for (const questionId of claim?.questionIds ?? []) affectedQuestions.add(questionId);
    }
    return {
      affectedClaims: [...affectedClaims].sort(),
      affectedArtifacts: [...affectedArtifacts].sort(),
      affectedQuestions: [...affectedQuestions].sort(),
    };
  }

  /** Outcome counts for one dimension across a question's claims and links. */
  async checkCoverage(questionId: string, dimension: CheckDimension): Promise<CheckCoverage> {
    await this.ensureIndexed();
    const counts: Record<CheckOutcome, number> = { pass: 0, fail: 0, inconclusive: 0, not_run: 0 };
    const subjects: RevisionRef[] = [];
    for (const entity of this.indexedEntities()) {
      if (entity.kind !== "claim") continue;
      const claim = this.entityContent(entity.path) as { questionIds?: string[] } | undefined;
      if (!claim?.questionIds?.includes(questionId)) continue;
      const revision = this.currentRevision("claim", entity.id);
      if (revision !== undefined) subjects.push({ kind: "claim", id: entity.id, revision });
      // A claim's evidence links are subjects too.
      for (const linkEntity of this.indexedEntities()) {
        if (linkEntity.kind !== "evidence-link") continue;
        const link = this.entityContent(linkEntity.path) as { claimId?: string } | undefined;
        if (link?.claimId !== entity.id) continue;
        const linkRevision = this.currentRevision("evidence-link", linkEntity.id);
        if (linkRevision !== undefined) {
          subjects.push({ kind: "evidence-link", id: linkEntity.id, revision: linkRevision });
        }
      }
    }
    for (const subject of subjects) {
      const applicable = await this.checks(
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

  /**
   * Detect drift without resolving it (the `research check` contract).
   * Findings are compared against the LATEST committed state per path; the
   * report names the file, the entity and a human-readable detail.
   */
  async check(): Promise<CheckResult> {
    const drift: DriftReport[] = [];
    const conflicts: string[] = [];

    // Journal records: latest committed change per entity path.
    const prepares: { txId: string; record: PreparedRecord; order: number }[] = [];
    for (const name of readdirSync(join(this.root, "ledger/journal")).sort()) {
      if (!name.endsWith(".prepare.json")) continue;
      const fullPath = join(this.root, "ledger/journal", name);
      const record = this.readJsonIfExists(fullPath) as PreparedRecord | undefined;
      if (record === undefined || record.transaction === undefined) {
        drift.push({
          kind: "truncated-journal-line",
          path: `ledger/journal/${name}`,
          detail: "unreadable prepare record",
        });
        continue;
      }
      prepares.push({
        txId: name.replace(/\.prepare\.json$/, ""),
        record,
        order: statSync(fullPath).mtimeMs,
      });
    }
    prepares.sort((a, b) => a.order - b.order);

    const knownPaths = new Set<string>();
    const latestCommitted = new Map<string, FileChange>();
    for (const { txId, record } of prepares) {
      const committed = existsSync(this.journalPath(txId, "commit"));
      for (const change of record.transaction.changes) {
        knownPaths.add(change.path);
        if (committed) latestCommitted.set(change.path, change);
      }
      if (!committed) {
        drift.push({
          kind: "unadmitted-staging",
          path: `ledger/staging/${txId}`,
          detail: "prepared transaction without a durable commit; run recoverInterrupted",
        });
      } else if (
        record.transaction.eventId !== undefined &&
        this.findEventLine(record.transaction.eventId) === undefined
      ) {
        drift.push({
          kind: "missing-event",
          path: `ledger/journal/${txId}`,
          detail:
            "committed transaction has no event line in events.jsonl; the journal was modified or the event was lost",
        });
      }
    }

    for (const [path, change] of latestCommitted) {
      const livePath = this.entityPath(path);
      if (change.operation === "delete") {
        if (existsSync(livePath)) {
          drift.push({
            kind: "content-hash-mismatch",
            path,
            detail: "a deleted entity file reappeared",
          });
        }
        continue;
      }
      if (!existsSync(livePath)) {
        drift.push({
          kind: "missing-file",
          path,
          detail: "committed change has no live file; restore from snapshots or revisions",
        });
        continue;
      }
      const liveHash = sha256Hex(readFileSync(livePath, "utf8"));
      if (liveHash !== change.newByteHash) {
        drift.push({
          kind: "content-hash-mismatch",
          path,
          detail: `live bytes (${liveHash}) differ from the last admitted revision (${change.newByteHash}); both versions preserved`,
        });
      }
    }

    // Entity files the journal never touched: manual additions.
    for (const dirName of new Set([...knownPaths].map((p) => p.slice(0, p.indexOf("/"))))) {
      const dir = join(this.root, dirName);
      if (!existsSync(dir) || dirName === "") continue;
      for (const entry of readdirSync(dir, { recursive: true })) {
        const rel = `${dirName}/${entry}`;
        if (!rel.includes(".") || knownPaths.has(rel)) continue;
        // Intentional candidates are inspectable drafts, not unjournaled entities.
        // Admitted paths were checked above and never receive this exemption.
        if (/^claims\/draft\/[^/]+\.json$/.test(rel) && isClaimDraft(this.entityContent(rel)))
          continue;
        drift.push({
          kind: "entity-without-event",
          path: rel,
          detail: "entity file with no recorded transaction; import explicitly to admit it",
        });
      }
    }

    // Orphan staging directories with no prepare record.
    for (const entry of readdirSync(join(this.root, "ledger/staging"))) {
      if (prepares.some(({ txId }) => txId === entry)) continue;
      drift.push({
        kind: "unadmitted-staging",
        path: `ledger/staging/${entry}`,
        detail: "staging without a durable prepare record; never admitted",
      });
    }

    // Event log: parse, isolate truncated lines, detect conflicting ids.
    const byId = new Map<string, string[]>();
    const lines = this.eventLines();
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] as string;
      try {
        const parsed = JSON.parse(line) as { id?: string };
        if (parsed.id !== undefined) {
          const seen = byId.get(parsed.id) ?? [];
          seen.push(line);
          byId.set(parsed.id, seen);
        }
      } catch {
        drift.push({
          kind: "truncated-journal-line",
          path: `ledger/events.jsonl:${i + 1}`,
          detail: "unparseable event line; repairTruncatedTail isolates the tail",
        });
      }
    }
    for (const [id, variants] of byId) {
      if (variants.length > 1) {
        const distinct = new Set(variants.map((line) => canonicalJson(JSON.parse(line))));
        if (distinct.size > 1) {
          drift.push({
            kind: "event-id-conflict",
            path: `ledger/events.jsonl:${id}`,
            detail: "one event id with different payloads; both preserved, no silent resolution",
          });
          conflicts.push(`event ${id} has ${distinct.size} conflicting payloads`);
        }
      }
    }

    return { drift, conflicts };
  }
  /** A committed transaction replays as accepted, changing nothing. */
  private replayCommitted(
    txId: string,
    _transaction: TransactionRecord,
    event: unknown,
  ): AdmissionResult {
    const committed = this.readJsonIfExists(this.journalPath(txId, "commit")) as
      | { eventId?: string }
      | undefined;
    if (committed?.eventId !== (event as { id?: string }).id) {
      return {
        accepted: false,
        problems: [`$.transactionId: ${txId} is committed with a different event payload`],
      };
    }
    return { accepted: true, problems: [], transactionId: txId };
  }

  private advanceWatermark(txId: string): void {
    const current = this.watermark();
    const next: Watermark = {
      lastTransactionId: txId,
      committedTransactions: current.committedTransactions + 1,
      eventCount: this.eventLines().length,
      updatedAt: new Date().toISOString(),
    };
    this.writeDurable(this.watermarkPath(), `${JSON.stringify(next, null, 2)}\n`);
  }
}
