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
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { type LedgerEvent, validateEvent } from "@gentle-science/core";
import {
  CANONICALIZATION_VERSION,
  canonicalJson,
  revisionHash,
  type TransactionRecord,
  validateRevisionRecord,
  validateTransactionRecord,
} from "./transactions.js";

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

export class FileLedger {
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

  private eventLines(): readonly string[] {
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
      | { staged?: Record<string, string> }
      | undefined;
    if (prepared !== undefined && prepared.staged !== undefined) {
      return this.completeFromStaging(txId, transaction, event, prepared);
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
      `${JSON.stringify({ transaction, staged, snapshotManifest }, null, 2)}\n`,
    );
    if (stopAfter === "prepare") return { accepted: true, problems: [], transactionId: txId };

    // ---- 3..5. Publish, event, commit.
    return this.publishEventCommit(txId, transaction, event, staged);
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
  ): AdmissionResult {
    // ---- 3. Publish by atomic rename.
    for (const change of transaction.changes) {
      const livePath = this.entityPath(change.path);
      mkdirSync(livePath.slice(0, livePath.lastIndexOf("/")), { recursive: true });
      if (change.operation === "delete") {
        rmSync(livePath);
      } else {
        renameSync(join(this.stagingDir(txId), basename(change.path)), livePath);
      }
    }
    this.fsyncDirOf(join(this.root, "ledger", "x").slice(0, -2));

    // Retain the admitted revision bytes by hash (§11.3 revisions table).
    for (const [path, bytes] of Object.entries(staged)) {
      const hash = sha256Hex(bytes).slice("sha256:".length);
      const revisionFile = join(this.root, "ledger/revisions", hash.slice(0, 2), `${hash}.json`);
      mkdirSync(revisionFile.slice(0, revisionFile.lastIndexOf("/")), { recursive: true });
      if (!existsSync(revisionFile)) {
        copyFileSync(this.entityPath(path), revisionFile);
      }
    }

    // ---- 4. Event line, durable, in canonical form so replays compare by bytes.
    this.appendEventLine(canonicalJson(event));

    // ---- 5. Durable commit record: from here the revision is admitted.
    this.writeDurable(
      this.journalPath(txId, "commit"),
      `${JSON.stringify({ transactionId: txId, phase: "commit", eventId: (event as { id: string }).id })}\n`,
    );
    this.advanceWatermark(txId);
    return { accepted: true, problems: [], transactionId: txId };
  }

  /** A prepared transaction is completed from its own retained staging. */
  private completeFromStaging(
    txId: string,
    transaction: TransactionRecord,
    event: unknown,
    prepared: { staged?: Record<string, string> },
  ): AdmissionResult {
    const staged = prepared.staged ?? {};
    if (
      transaction.eventId === undefined ||
      (event as { id?: string }).id !== transaction.eventId
    ) {
      return {
        accepted: false,
        problems: ["$.eventId: retry must replay the same event envelope"],
      };
    }
    for (const [path, bytes] of Object.entries(staged)) {
      const recorded = transaction.changes.find((change) => change.path === path);
      if (recorded === undefined || recorded.newByteHash !== sha256Hex(bytes)) {
        return {
          accepted: false,
          problems: [`$.changes: retained staging for ${path} diverges from the prepared manifest`],
        };
      }
    }
    return this.publishEventCommit(txId, transaction, event, staged);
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
