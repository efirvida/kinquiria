/**
 * The filesystem ledger engine — the recoverable write protocol of
 * ADR-0002, on the supported local filesystem.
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
 *   ledger/writer.lock                  present only while one writer runs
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
 *
 * One writer at a time (ADR-0002's serialized local writer): every write
 * takes `ledger/writer.lock` with an exclusive create and removes it when it
 * returns. A held lock refuses the write with nothing written; a lock left by
 * a dead process is reported, never taken over. Readers take no lock.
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
import { hostname } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, sep } from "node:path";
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
} from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";
import { touchTree } from "@kinquiria/core/tree-watch";
import { isClaimDraft } from "./drafts.js";
import type {
  CheckCoverage,
  CheckResult,
  DriftReport,
  ImpactResult,
  LineageNode,
  RecoveryReport,
  StaleItem,
  StaleResult,
} from "./index.js";
import { isProposalFile } from "./problems.js";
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

/** sha256 of a UTF-8 string or of raw bytes, `sha256:`-prefixed. */
export function sha256Hex(bytes: string | Buffer): string {
  const hash = createHash("sha256");
  if (typeof bytes === "string") hash.update(bytes, "utf8");
  else hash.update(bytes);
  return `sha256:${hash.digest("hex")}`;
}

/** Status of one check's evidence pointer in an export. */
export interface ExportedEvidence {
  readonly check: string;
  readonly path: string;
  readonly status: "copied" | "absent" | "refused" | "unresolved";
  readonly sha256?: string;
}

/** Result of an admission attempt. Problems are human-readable, path-qualified. */
export interface AdmissionResult {
  readonly accepted: boolean;
  readonly problems: readonly string[];
  readonly transactionId?: string;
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

/** The durable index hint. A projection, never an authority. */
export interface Watermark {
  readonly lastTransactionId?: string;
  readonly committedTransactions: number;
  readonly eventCount: number;
  /**
   * `ts` of the event of the last committed transaction ("" when none). A pure
   * function of the log, not a wall-clock stamp, so a rebuilt hint is
   * byte-identical to the one it replaces.
   */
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

interface PrepareEntry {
  readonly txId: string;
  readonly record: PreparedRecord;
}

interface EventPrepare {
  readonly transactionId: string;
  readonly phase: "prepare";
  readonly eventId: string;
}

interface IndexState {
  readonly entities: ReadonlyMap<string, IndexedEntity>;
  /** `<kind>/<id>` to the one record a reference to it means. */
  readonly byRef: ReadonlyMap<string, IndexedEntity>;
  readonly events: readonly LedgerEvent[];
  readonly builtAt: string;
}

/** The admitted transactions of a ledger at one moment, in order. */
export interface AdmittedHistory {
  readonly accepted: readonly PrepareEntry[];
}

/** What Windows does not let a name have, and the mark that says that one was changed. */
const NOT_IN_NAMES = /[%<>:"/\\|?*]/g;
/** An id as the name of a file on every system: "event:E-1" is "event%3AE-1". */
const fileNameOf = (id: string): string =>
  id.replace(NOT_IN_NAMES, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
/** The id a file is named after; the names of before are the id itself. */
const idOfFileName = (name: string): string =>
  name.replace(/%([0-9A-F]{2})/g, (_, code) => String.fromCharCode(Number.parseInt(code, 16)));

export class FileLedger {
  private indexState: IndexState | undefined;
  /** The history the index was made from. Kept by a read-only ledger only: it is one read of the ledger, and not two. */
  private indexedHistory: ReturnType<FileLedger["reconciledHistory"]> | undefined;

  /** Reusable entity kinds this ledger stores (the `Ledger` contract). */
  readonly entityKinds = ALL_ENTITY_KINDS;

  /** Outcomes the ledger recognises, for capability adapter agreement checks. */
  readonly outcomes = ALL_CHECK_OUTCOMES;

  readonly root: string;

  /**
   * A ledger opened only to be read: no folder is created and `reindex()` keeps its index in memory without writing the
   * watermark hint. It is for a process that does not own the ledger (a manuscript build reading values while the agent
   * or `research build` may be committing): the hint is rewritten without the writer lock and not atomically, so a reader
   * that wrote it could overwrite a writer's newer one or leave a short file under a concurrent `watermark()`. Any call
   * that writes (a commit, a recovery, an export) is not for a read-only ledger.
   */
  readonly readOnly: boolean;

  constructor(root: string, options: { readonly readOnly?: boolean } = {}) {
    this.root = root;
    this.readOnly = options.readOnly === true;
    if (this.readOnly) return;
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
    return this.namedAfter(txId, "ledger/journal", `.${phase}.json`);
  }

  private stagingDir(txId: string): string {
    return this.namedAfter(txId, "ledger/staging");
  }

  private snapshotDir(txId: string): string {
    return this.namedAfter(txId, "ledger/snapshots");
  }

  /** The file of a transaction in `folder`. Records of before were named with the id as it is, and stay where they are. */
  private namedAfter(txId: string, folder: string, ending = ""): string {
    const path = join(this.root, folder, `${fileNameOf(txId)}${ending}`);
    const before = join(this.root, folder, `${txId}${ending}`);
    return path !== before && !existsSync(path) && existsSync(before) ? before : path;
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
    // What a reader keeps of this record ends here, and not when the system says that a file changed.
    touchTree(this.root);
  }

  private fsyncDirOf(path: string): void {
    // Windows has no way to ask it of a folder: its file system writes the change of name in its own journal.
    if (process.platform === "win32") return;
    const dir = openSync(dirname(path), "r");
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

  private lockPath(): string {
    return join(this.root, "ledger/writer.lock");
  }

  /**
   * Run one write under the exclusive writer lock. The lock is an exclusive
   * create of `ledger/writer.lock` naming this process; it is removed when the
   * write returns or throws. If another lock exists, `refuse` builds the
   * result from one problem that names the holder, and nothing is written.
   */
  private withWriterLock<T>(write: () => T, refuse: (problem: string) => T): T {
    const path = this.lockPath();
    let handle: number;
    try {
      handle = openSync(path, "wx");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      return refuse(this.describeLockHolder());
    }
    try {
      try {
        writeFileSync(
          handle,
          `${JSON.stringify({ pid: process.pid, hostname: hostname(), acquiredAt: new Date().toISOString() })}\n`,
          "utf8",
        );
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
      return write();
    } finally {
      rmSync(path, { force: true });
    }
  }

  /** Why a held lock refuses this write. Liveness is only judged on this host. */
  private describeLockHolder(): string {
    const holder = this.readJsonIfExists(this.lockPath()) as
      | { pid?: unknown; hostname?: unknown; acquiredAt?: unknown }
      | undefined;
    if (typeof holder?.pid !== "number" || typeof holder.hostname !== "string") {
      return "unreadable writer lock at ledger/writer.lock; nothing was written. A writer may be starting: retry, or remove the file once no writer runs";
    }
    const since = typeof holder.acquiredAt === "string" ? `, since ${holder.acquiredAt}` : "";
    if (holder.hostname !== hostname()) {
      return `writer lock held by pid ${holder.pid} on host ${holder.hostname}${since}; its liveness cannot be checked from here and nothing was written`;
    }
    let alive = true;
    try {
      process.kill(holder.pid, 0);
    } catch (error) {
      alive = (error as NodeJS.ErrnoException).code === "EPERM";
    }
    return alive
      ? `another writer (pid ${holder.pid}${since}) holds ledger/writer.lock; nothing was written, retry after it finishes`
      : `stale writer lock: pid ${holder.pid} on this host is not running${since}; nothing was written. Confirm no writer runs, remove ledger/writer.lock, then run recoverInterrupted for any pending transaction`;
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
    return this.withWriterLock(
      () => this.appendUnlocked(event),
      (problem) => ({ accepted: false, problems: [problem] }),
    );
  }

  private appendUnlocked(event: unknown): AdmissionResult {
    const problems = validateEvent(event);
    if (problems.length > 0) {
      return { accepted: false, problems: problems.map((p) => `${p.path}: ${p.message}`) };
    }
    const parsed = event as LedgerEvent;
    const canonical = canonicalJson(parsed);
    const txId = `event:${parsed.id}`;
    const existing = this.eventVariants(parsed.id);
    if (existing.some((line) => line !== canonical)) {
      return {
        accepted: false,
        problems: [`$.id: event ${parsed.id} already exists with different payload`],
      };
    }
    if (existing.length > 0) {
      // Legacy log-only events need no invented prepare. If append did leave
      // an intent, however, success must finish that same operation.
      const prepared = this.readJsonIfExists(this.journalPath(txId, "prepare"));
      if (this.isEventPrepare(prepared, txId) && !existsSync(this.journalPath(txId, "commit"))) {
        this.commitEventOnly(prepared);
      }
      return { accepted: true, problems: [], transactionId: txId };
    }
    // Event-only transactions have no entity files to stage; the event line IS
    // the staged artifact. Prepare makes the intent durable, then append, then
    // commit — the same phases, proportionally.
    this.writeDurable(
      this.journalPath(txId, "prepare"),
      `${JSON.stringify({ transactionId: txId, phase: "prepare", eventId: parsed.id })}\n`,
    );
    this.appendEventLine(canonical);
    this.commitEventOnly({ transactionId: txId, phase: "prepare", eventId: parsed.id });
    return { accepted: true, problems: [], transactionId: txId };
  }

  private eventVariants(id: string): readonly string[] {
    return this.eventLines().flatMap((line) => {
      try {
        const event = JSON.parse(line) as LedgerEvent;
        return event.id === id ? [canonicalJson(event)] : [];
      } catch {
        return [];
      }
    });
  }

  private isEventPrepare(value: unknown, txId: string): value is EventPrepare {
    const record = value as Partial<EventPrepare> | undefined;
    return (
      record?.phase === "prepare" &&
      record.transactionId === txId &&
      typeof record.eventId === "string" &&
      txId === `event:${record.eventId}`
    );
  }

  private commitEventOnly(prepared: EventPrepare): void {
    this.writeDurable(
      this.journalPath(prepared.transactionId, "commit"),
      `${JSON.stringify({ transactionId: prepared.transactionId, phase: "commit", eventId: prepared.eventId })}\n`,
    );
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
    touchTree(this.root);
  }

  // ------------------------------------------------------- write protocol

  /** Run one step of the protocol and stop there. For interruption tests only. */
  async commitTransactionUntil(
    input: CommitTransactionInput,
    stopAfter: Exclude<ProtocolStep, "commit">,
  ): Promise<AdmissionResult> {
    return this.withWriterLock(
      () => this.run(input, stopAfter),
      (problem) => ({ accepted: false, problems: [problem] }),
    );
  }

  async commitTransaction(input: CommitTransactionInput): Promise<AdmissionResult> {
    return this.withWriterLock(
      () => this.run(input, undefined),
      (problem) => ({ accepted: false, problems: [problem] }),
    );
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
        snapshotManifest.push(
          `${change.path} -> snapshots/${basename(this.snapshotDir(txId))}/${snapshotName}`,
        );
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
    phase: "fresh" | "retained" | "history" = "fresh",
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
      const alreadyPublished =
        phase === "history" ||
        (phase === "retained" &&
          (change.operation === "delete"
            ? !liveExists
            : liveExists && sha256Hex(readFileSync(livePath, "utf8")) === change.newByteHash));
      if (!alreadyPublished && change.operation === "create" && liveExists) {
        problems.push(`$.changes: create target already exists: ${change.path}`);
        continue;
      }
      if (!alreadyPublished && change.operation !== "create" && !liveExists) {
        problems.push(`$.changes: target of ${change.operation} does not exist: ${change.path}`);
        continue;
      }
      if (!alreadyPublished && change.baseByteHash !== undefined) {
        const liveHash = sha256Hex(readFileSync(livePath, "utf8"));
        if (liveHash !== change.baseByteHash) {
          problems.push(
            `$.changes: live bytes of ${change.path} diverge from the declared base (external edit or concurrent write)`,
          );
        }
      }
      if (change.operation !== "delete") {
        const bytes = contents[change.path];
        if (bytes === undefined) {
          problems.push(`$.changes: no staged content provided for ${change.path}`);
        } else {
          if (sha256Hex(bytes) !== change.newByteHash) {
            problems.push(`$.changes: staged bytes of ${change.path} do not match newByteHash`);
          } else {
            try {
              const contentHash = revisionHash(JSON.parse(bytes) as Record<string, unknown>);
              if (contentHash !== change.newCanonicalHash) {
                problems.push(
                  `$.changes: staged content of ${change.path} does not match newCanonicalHash`,
                );
              }
            } catch {
              problems.push(`$.changes: staged content of ${change.path} is not parseable JSON`);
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
      mkdirSync(dirname(revisionFile), { recursive: true });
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
      this.advanceWatermark(txId, eventId);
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
    try {
      this.publishChanges(txId, changes, problems);
    } finally {
      // Readers that cache what is on disk (the library catalog) must see this change at once.
      touchTree(this.root);
    }
    this.fsyncDirOf(join(this.root, "ledger", "x").slice(0, -2));
    return problems;
  }

  private publishChanges(txId: string, changes: readonly FileChange[], problems: string[]): void {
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
      mkdirSync(dirname(livePath), { recursive: true });
      renameSync(join(this.stagingDir(txId), basename(change.path)), livePath);
    }
  }

  /**
   * Finish a durably prepared transaction from its own retained material,
   * idempotently at every step. Called by recovery and by retries.
   */
  private finishPrepared(txId: string, prepared: PreparedRecord): AdmissionResult {
    const transaction = prepared.transaction;
    const validation = this.validateInput(transaction, prepared.event, prepared.staged, "retained");
    if (validation.length > 0) return { accepted: false, problems: validation };
    if (
      transaction.eventId !== undefined &&
      this.eventVariants(transaction.eventId).some((line) => line !== canonicalJson(prepared.event))
    ) {
      return {
        accepted: false,
        problems: [`event ${transaction.eventId} already exists with a different payload`],
      };
    }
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
      mkdirSync(dirname(revisionFile), { recursive: true });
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
      this.advanceWatermark(txId, transaction.eventId);
    }
    return { accepted: true, problems: [], transactionId: txId };
  }

  /**
   * Recover one interrupted transaction. A committed transaction replays as
   * already-committed; a prepared one finishes from retained staging; orphan
   * staging with no prepare record is diagnostics, never admitted.
   */
  async recoverInterrupted(txId: string): Promise<RecoveryReport> {
    return this.withWriterLock(
      () => this.recoverUnlocked(txId),
      (problem) => ({ transactionId: txId, action: "not-admitted", problems: [problem] }),
    );
  }

  private recoverUnlocked(txId: string): RecoveryReport {
    if (existsSync(this.journalPath(txId, "commit"))) {
      return { transactionId: txId, action: "already-committed", problems: [] };
    }
    const prepared = this.readJsonIfExists(this.journalPath(txId, "prepare")) as
      | PreparedRecord
      | undefined;
    if (this.isEventPrepare(prepared, txId)) {
      const variants = this.eventVariants(prepared.eventId);
      if (
        variants.length > 0 &&
        new Set(variants).size === 1 &&
        validateEvent(JSON.parse(variants[0] as string)).length === 0
      ) {
        this.commitEventOnly(prepared);
        return { transactionId: txId, action: "completed", problems: [] };
      }
      return {
        transactionId: txId,
        action: "not-admitted",
        problems: [
          "event-only prepare has no unique valid completion payload; retry or reconcile explicitly",
        ],
      };
    }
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
    const recorded = this.recordConflict(txId, prepared, result.problems);
    return {
      transactionId: txId,
      action: "conflict-preserved",
      problems: [...result.problems, ...recorded],
    };
  }

  /**
   * Record a preserved conflict as a `conflict` event (OQ1: both sides stay,
   * one human decision is surfaced). The event names the entities the pending
   * transaction touched; it admits nothing and resolves nothing. A repeated
   * recovery of the same transaction does not record it twice. Returns the
   * problems that kept the record from being written, if any.
   */
  private recordConflict(
    txId: string,
    prepared: PreparedRecord,
    problems: readonly string[],
  ): readonly string[] {
    const id = `conflict:${txId}`;
    if (this.eventVariants(id).length > 0) return [];
    const refs = new Map<string, EntityRef>();
    const intended = prepared.event as Partial<LedgerEvent> | undefined;
    for (const ref of [...(intended?.used ?? []), ...(intended?.generated ?? [])]) {
      refs.set(`${ref.kind}/${ref.id}`, { kind: ref.kind, id: ref.id });
    }
    for (const bytes of Object.values(prepared.staged)) {
      try {
        const { kind, id: entityId } = JSON.parse(bytes) as { kind?: string; id?: string };
        if (ALL_ENTITY_KINDS.includes(kind as never) && typeof entityId === "string") {
          refs.set(`${kind}/${entityId}`, { kind, id: entityId } as EntityRef);
        }
      } catch {
        // unparseable staged bytes are part of the conflict, not a reference
      }
    }
    const result = this.appendUnlocked({
      schemaVersion: 1,
      id,
      ts: new Date().toISOString(),
      type: "conflict",
      activity: {
        kind: "verification",
        instrument: "ledger.recoverInterrupted@1",
        capabilityVersion: "1",
      },
      used: [...refs.values()],
      generated: [],
      agent: { id: "ledger" },
      outcome: "blocked",
      note: `transaction ${txId} preserved in conflict, not admitted: ${problems.join("; ")}. Retained: ledger/journal/${fileNameOf(txId)}.prepare.json and ledger/staging/${fileNameOf(txId)}/; live files untouched.`,
    });
    return result.accepted
      ? []
      : result.problems.map((problem) => `conflict event not recorded: ${problem}`);
  }

  /** Restore exact prior bytes retained by a transaction snapshot. */
  restoreFromSnapshot(
    txId: string,
    path: string,
  ): { restored: boolean; from?: string; problems: readonly string[] } {
    return this.withWriterLock(
      () => this.restoreUnlocked(txId, path),
      (problem) => ({ restored: false, problems: [problem] }),
    );
  }

  private restoreUnlocked(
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
        mkdirSync(dirname(livePath), { recursive: true });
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
    return this.withWriterLock(
      () => this.repairUnlocked(),
      (problem) => ({ quarantinedLines: 0, quarantinePath: "", problems: [problem] }),
    );
  }

  private repairUnlocked(): {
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
   * One read-only reconciliation for check and rebuild. Hash dependencies order
   * revisions; event position breaks ties only between independent operations.
   * Neither filesystem metadata nor wall-clock timestamps select a branch.
   */
  private reconciledHistory(): {
    all: PrepareEntry[];
    accepted: PrepareEntry[];
    events: LedgerEvent[];
    drift: DriftReport[];
    conflicts: string[];
  } {
    const drift: DriftReport[] = [];
    const conflicts: string[] = [];
    const all: PrepareEntry[] = [];
    const byId = new Map<string, LedgerEvent[]>();
    for (const [i, line] of this.eventLines().entries()) {
      try {
        const event = JSON.parse(line) as LedgerEvent;
        if (validateEvent(event).length > 0) {
          conflicts.push(`structurally invalid event at line ${i + 1}`);
          continue;
        }
        const variants = byId.get(event.id) ?? [];
        variants.push(event);
        byId.set(event.id, variants);
      } catch {
        // check() supplies the path-qualified truncated-line diagnosis.
      }
    }
    const blockedEvents = new Set<string>();
    for (const [id, variants] of byId) {
      if (new Set(variants.map(canonicalJson)).size > 1) blockedEvents.add(id);
    }
    const blocked = new Set<string>();
    const eventOwners = new Map<string, string[]>();
    const eventOnly = new Set<string>();
    for (const name of readdirSync(join(this.root, "ledger/journal")).sort()) {
      if (!name.endsWith(".prepare.json")) continue;
      const txId = idOfFileName(name.replace(/\.prepare\.json$/, ""));
      const value = this.readJsonIfExists(join(this.root, "ledger/journal", name));
      const eventPrepare = this.isEventPrepare(value, txId);
      const record = value as PreparedRecord | undefined;
      if (
        !eventPrepare &&
        (record === undefined ||
          validateTransactionRecord(record.transaction).length > 0 ||
          record.staged === undefined)
      ) {
        drift.push({
          kind: "truncated-journal-line",
          path: `ledger/journal/${name}`,
          detail: "unreadable prepare record",
        });
        continue;
      }
      const eventId = eventPrepare
        ? value.eventId
        : ((record as PreparedRecord).transaction.eventId ??
          (record?.event as LedgerEvent | undefined)?.id);
      if (eventId !== undefined) {
        const owners = eventOwners.get(eventId) ?? [];
        owners.push(txId);
        eventOwners.set(eventId, owners);
      }
      if (eventPrepare) eventOnly.add(txId);
      else all.push({ txId, record: record as PreparedRecord });
      const commit = this.readJsonIfExists(this.journalPath(txId, "commit")) as
        | { transactionId?: string; phase?: string; eventId?: string }
        | undefined;
      if (commit === undefined) {
        blocked.add(txId);
        drift.push({
          kind: "unadmitted-staging",
          path: `ledger/staging/${txId}`,
          detail: "prepared transaction without a durable commit; run recoverInterrupted",
        });
        continue;
      }
      const variants = eventId === undefined ? [] : (byId.get(eventId) ?? []);
      if (eventId !== undefined && variants.length === 0) {
        blocked.add(txId);
        drift.push({
          kind: "missing-event",
          path: `ledger/journal/${txId}`,
          detail:
            "committed transaction has no event line in events.jsonl; the journal was modified or the event was lost",
        });
      }
      if (
        commit.transactionId !== txId ||
        commit.phase !== "commit" ||
        commit.eventId !== eventId ||
        (!eventPrepare && (record as PreparedRecord).transaction.transactionId !== txId) ||
        (eventId !== undefined && blockedEvents.has(eventId)) ||
        (!eventPrepare &&
          variants.some((event) => canonicalJson(event) !== canonicalJson(record?.event)))
      ) {
        blocked.add(txId);
        conflicts.push(`transaction ${txId} has conflicting intent/completion records`);
      }
      if (!eventPrepare) {
        const prepared = record as PreparedRecord;
        const problems = this.validateInput(
          prepared.transaction,
          prepared.event,
          prepared.staged,
          "history",
        );
        if (problems.length > 0) {
          blocked.add(txId);
          conflicts.push(`transaction ${txId}: ${problems.join("; ")}`);
        }
      }
    }
    for (const [id, owners] of eventOwners) {
      if (owners.length > 1) {
        for (const txId of owners) blocked.add(txId);
        conflicts.push(`event ${id} is claimed by multiple transactions`);
      }
    }
    const eventOrder = new Map([...byId.keys()].map((id, at) => [id, at]));
    const position = (entry: PrepareEntry): number =>
      eventOrder.get((entry.record.event as LedgerEvent).id) ?? -1;
    all.sort((a, b) => position(a) - position(b) || a.txId.localeCompare(b.txId));
    // Who made which bytes, who touched and who deleted each path, all in log order: every question below is about one
    // path or one hash, and a ledger is read far more often than it grows.
    const order = new Map(all.map((entry, at) => [entry, at]));
    const before = (other: PrepareEntry, entry: PrepareEntry): boolean =>
      (order.get(other) ?? -1) < (order.get(entry) ?? -1);
    const made = new Map<string, PrepareEntry[]>();
    const madeAt = new Map<string, PrepareEntry[]>();
    const touched = new Map<string, PrepareEntry[]>();
    const deleted = new Map<string, PrepareEntry[]>();
    const place = (path: string, hash: string): string => canonicalJson([path, hash]);
    const note = (index: Map<string, PrepareEntry[]>, key: string, entry: PrepareEntry): void => {
      const held = index.get(key);
      if (held === undefined) index.set(key, [entry]);
      else if (held.at(-1) !== entry) held.push(entry);
    };
    for (const entry of all)
      for (const change of entry.record.transaction.changes) {
        note(touched, change.path, entry);
        if (change.operation === "delete") note(deleted, change.path, entry);
        if (change.newByteHash === undefined) continue;
        note(made, change.newByteHash, entry);
        note(madeAt, place(change.path, change.newByteHash), entry);
      }
    /** The other entries that produced the bytes a change starts from. */
    const producersOf = (
      change: { readonly path: string; readonly baseByteHash?: string | undefined },
      entry: PrepareEntry,
    ): PrepareEntry[] =>
      change.baseByteHash === undefined
        ? []
        : (madeAt.get(place(change.path, change.baseByteHash)) ?? []).filter(
            (other) => other !== entry,
          );
    // True when `entry` consumes, directly or through base hashes, bytes that
    // `ancestor` produced. The producer of a base is the nearest earlier one,
    // else any later one (the log order may be permuted).
    const buildsOn = (
      entry: PrepareEntry,
      ancestor: PrepareEntry,
      seen = new Set<string>(),
    ): boolean => {
      if (seen.has(entry.txId)) return false;
      seen.add(entry.txId);
      return entry.record.transaction.changes.some((change) => {
        const producers = producersOf(change, entry);
        const earlier = producers.filter((other) => before(other, entry));
        const bases = earlier.length > 0 ? [earlier.at(-1) as PrepareEntry] : producers;
        return bases.some((base) => base === ancestor || buildsOn(base, ancestor, seen));
      });
    };
    const dependencies = new Map<string, Set<string>>();
    const consumers = new Map<string, string[]>();
    for (const entry of all) {
      const parents = new Set<string>();
      for (const change of entry.record.transaction.changes) {
        const earlier = (other: PrepareEntry): boolean => before(other, entry);
        // A later return to these bytes is a new occurrence, not the
        // producer of an earlier external base.
        const producers = producersOf(change, entry);
        // The hash dependency decides, not log position: when no earlier
        // producer exists, a later one that does not itself build on this
        // entry is the base (the log order was permuted).
        const producer =
          producers.findLast(earlier) ?? producers.find((other) => !buildsOn(other, entry));
        if (producer !== undefined) parents.add(producer.txId);
        const prior = touched.get(change.path)?.findLast(earlier);
        // A delete that builds on this create's own bytes is the end of its
        // chain, not an earlier lifecycle, whatever the log position says.
        const deletion = deleted
          .get(change.path)
          ?.findLast((other) => earlier(other) && !buildsOn(other, entry));
        if (change.operation === "create" && deletion !== undefined) parents.add(deletion.txId);
        // An explicitly imported external base may have no historical hash.
        // Its durable event position follows earlier operations on that path.
        if (change.operation !== "create" && producer === undefined && prior !== undefined) {
          parents.add(prior.txId);
        }
        // Recreating after a durable delete, or returning to older bytes,
        // starts a new base occurrence. Competing consumers of the SAME
        // occurrence are alternatives, not a timestamp-selected sequence.
        const base =
          change.operation === "create"
            ? deletion?.txId
            : change.operation === "delete" && change.baseByteHash === undefined
              ? prior?.txId
              : producer?.txId;
        const key = canonicalJson([change.path, change.operation, change.baseByteHash, base]);
        const siblings = consumers.get(key) ?? [];
        siblings.push(entry.txId);
        consumers.set(key, siblings);
      }
      // Revision records can also bind inputs from another path. Older
      // callers sometimes list the new revision itself; that is not a parent.
      for (const revision of entry.record.transaction.baseRevisions) {
        if (
          entry.record.transaction.changes.some(
            (change) => change.newByteHash === revision.byteHash,
          )
        )
          continue;
        const producers = (made.get(revision.byteHash) ?? []).filter((other) => other !== entry);
        const producer = producers.findLast((other) => before(other, entry)) ?? producers[0];
        if (producer !== undefined) parents.add(producer.txId);
      }
      dependencies.set(entry.txId, parents);
    }
    for (const siblings of consumers.values()) {
      if (siblings.length < 2) continue;
      for (const txId of siblings) blocked.add(txId);
      conflicts.push(`conflicting revision branches: ${siblings.join(", ")}`);
    }
    const accepted: PrepareEntry[] = [];
    const admitted = new Set<string>();
    let remaining = all.filter(({ txId }) => !blocked.has(txId));
    while (remaining.length > 0) {
      const entry = remaining.find(({ txId }) =>
        [...(dependencies.get(txId) ?? [])].every((id) => admitted.has(id)),
      );
      if (entry === undefined) break;
      accepted.push(entry);
      admitted.add(entry.txId);
      remaining = remaining.filter(({ txId }) => !admitted.has(txId));
    }
    for (const { txId } of remaining) {
      conflicts.push(`transaction ${txId} has unresolved revision dependencies`);
    }
    for (const [id, owners] of eventOwners) {
      if (owners.some((txId) => (eventOnly.has(txId) ? blocked.has(txId) : !admitted.has(txId)))) {
        blockedEvents.add(id);
      }
    }
    const events = [...byId.entries()].flatMap(([id, variants]) =>
      blockedEvents.has(id) ? [] : [variants[0] as LedgerEvent],
    );
    return { all, accepted, events, drift, conflicts };
  }

  /**
   * Rebuild the derived index from committed transactions and the event log.
   * Only committed state is indexed; prepared transactions, drifted live bytes
   * and unparseable events produce a bounded diagnosis, never a fictitious
   * history. The index is a projection: deleting it loses nothing.
   * `diagnose: false` leaves out the comparison with the live files, which reads every one of them and only adds to
   * `problems`: what is indexed is the same.
   */
  async reindex(options: { readonly diagnose?: boolean } = {}): Promise<{
    readonly entities: number;
    readonly events: number;
    readonly problems: readonly string[];
  }> {
    const problems: string[] = [];
    const entities = new Map<string, IndexedEntity>();
    let lastCommitted: string | undefined;

    const history = this.reconciledHistory();
    if (this.readOnly) this.indexedHistory = history;
    const prepares = history.accepted;
    for (const { txId, record } of prepares) {
      lastCommitted = txId;
      // One import makes thousands of records: what it says of each is looked up, not searched for. The first one counts.
      const { generated } = (record.event ?? {}) as Partial<LedgerEvent>;
      const kinds = new Map([...(generated ?? [])].reverse().map((ref) => [ref.id, ref.kind]));
      const bases = new Map(
        [...record.transaction.baseRevisions].reverse().map((rev) => [rev.byteHash, rev]),
      );
      for (const changePath of record.transaction.changes) {
        if (changePath.operation === "delete") {
          entities.delete(changePath.path);
          continue;
        }
        // Entity identity comes from the admitted content, not from live bytes.
        let kind = "";
        let id = "";
        const retained = record.staged[changePath.path];
        if (retained !== undefined) {
          try {
            const parsed = JSON.parse(retained) as {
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
          const base =
            changePath.newByteHash === undefined ? undefined : bases.get(changePath.newByteHash);
          if (base !== undefined) {
            kind = kind || base.entity.kind;
            id = id || base.entity.id;
          }
        }
        // A library record names no kind in its file: its event says what it made. Without this no claim could rest on a
        // reference of the library, which is the only source a person has.
        if (kind === "") {
          kind = kinds.get(id) ?? "";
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

    const events = history.events;

    // Drift findings are a bounded diagnosis on the index, not index content.
    const drift = options.diagnose === false ? { drift: [], conflicts: [] } : this.checkOf(history);
    for (const finding of drift.drift) {
      problems.push(
        `${finding.kind} at ${finding.path}${finding.detail !== undefined ? `: ${finding.detail}` : ""}`,
      );
    }
    for (const conflict of drift.conflicts) {
      problems.push(`conflict: ${conflict}`);
    }

    // The first record of an id is the one a reference means; the library's own records come after the ledger's.
    const byRef = new Map<string, IndexedEntity>();
    for (const entity of entities.values()) {
      const held = byRef.get(`${entity.kind}/${entity.id}`);
      if (
        held === undefined ||
        (held.path.startsWith("library/") && !entity.path.startsWith("library/"))
      )
        byRef.set(`${entity.kind}/${entity.id}`, entity);
    }
    this.indexState = { entities, byRef, events, builtAt: new Date().toISOString() };
    // Rewrite the hint only when it changes: reading a ledger (or an export) must not alter its bytes.
    const stored = this.watermark();
    const unchanged =
      stored.lastTransactionId === lastCommitted &&
      stored.committedTransactions === prepares.length &&
      stored.eventCount === events.length;
    if (
      !this.readOnly &&
      !unchanged &&
      (lastCommitted !== undefined || events.length > 0 || history.all.length > 0)
    ) {
      this.writeDurable(
        this.watermarkPath(),
        `${JSON.stringify(
          {
            lastTransactionId: lastCommitted,
            committedTransactions: prepares.length,
            eventCount: events.length,
            updatedAt: this.eventTimestamp(
              lastCommitted === undefined
                ? undefined
                : (prepares.at(-1)?.record.event as LedgerEvent | undefined)?.id,
            ),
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

  /**
   * Deterministic serialization of the derived index: canonical JSON with the
   * entities sorted by path (every IndexedEntity field) and the events sorted
   * by id. The index is a projection, so history order is not part of it (it
   * lives in events.jsonl). `builtAt` is excluded: it is a wall-clock stamp.
   * Empty before the first `reindex()`.
   */
  indexSnapshot(): string {
    const byKey = <T>(items: readonly T[], key: (item: T) => string): T[] =>
      [...items].sort((a, b) => {
        const left = key(a);
        const right = key(b);
        return left < right ? -1 : left > right ? 1 : 0;
      });
    return canonicalJson({
      entities: byKey(this.indexedEntities(), (entity) => entity.path),
      events: byKey(this.indexedEvents(), (event) => event.id),
    });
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
  async exportReadable(
    targetDir: string,
    options: { evidenceRoot?: string } = {},
  ): Promise<{
    readonly entities: number;
    readonly events: number;
    readonly problems: readonly string[];
    readonly evidence: readonly ExportedEvidence[];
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
    // Evidence files that checks point to (source PDFs are never copied).
    const evidence = await this.exportEvidence(targetDir, options.evidenceRoot, problems);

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
        "kinquiria research ledger — portable export",
        "",
        "This directory is a complete, tool-independent copy of a research ledger.",
        "",
        "Layout:",
        "  <kind-dir>/<ID>.json     current entity content (claims/, sources/, ...)",
        "  ledger/events.jsonl      append-only history: one JSON event per line, in order",
        "  ledger/journal/          durable phase records: <tx>.prepare.json / <tx>.commit.json",
        "  ledger/revisions/        exact admitted revision bytes, retained by content hash",
        "  ledger/index/watermark.json  last committed transaction (a hint, not an authority)",
        "  evidence/<path>          files that checks point to, when an evidence root was given",
        "                           (source PDFs are never included)",
        "  manifest.json            sha256 of every exported file, relative to this directory,",
        "                           and the status of every evidence pointer",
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
          manifestFiles[childRel] = sha256Hex(readFileSync(join(dir, entry.name)));
      }
    };
    walk(targetDir, "");
    this.writeDurable(
      join(targetDir, "manifest.json"),
      `${JSON.stringify({ exportedAt: new Date().toISOString(), sourceRoot: this.root, files: manifestFiles, evidence }, null, 2)}\n`,
    );
    return { entities: entityCount, events: this.eventLines().length, problems, evidence };
  }

  /** Copy each indexed check's `evidence` file under `<target>/evidence/`, recording a status per pointer. */
  private async exportEvidence(
    targetDir: string,
    evidenceRoot: string | undefined,
    problems: string[],
  ): Promise<ExportedEvidence[]> {
    await this.reindex();
    const pointers: { check: string; path: string }[] = [];
    for (const entity of this.indexedEntities()) {
      if (entity.kind !== "check") continue;
      const path = this.entityContent(entity.path)?.evidence;
      if (typeof path === "string") pointers.push({ check: entity.id, path });
    }
    pointers.sort((a, b) => a.check.localeCompare(b.check) || a.path.localeCompare(b.path));
    const evidenceDir = join(targetDir, "evidence");
    // An `evidence/` already copied from the ledger root is not ours to overwrite.
    const occupied = existsSync(evidenceDir);
    const results: ExportedEvidence[] = [];
    for (const { check, path } of pointers) {
      const entry = (status: ExportedEvidence["status"], sha256?: string): ExportedEvidence => ({
        check,
        path,
        status,
        ...(sha256 !== undefined ? { sha256 } : {}),
      });
      if (evidenceRoot === undefined) {
        results.push(entry("unresolved"));
        continue;
      }
      const rel = normalize(path);
      if (isAbsolute(path) || rel === ".." || rel.startsWith(`..${sep}`)) {
        problems.push(
          `evidence refused for check ${check}: ${path} is absolute or escapes the evidence root`,
        );
        results.push(entry("refused"));
        continue;
      }
      if (occupied) {
        problems.push(
          `evidence refused for check ${check}: ${path}; the ledger root already has an evidence/ directory`,
        );
        results.push(entry("refused"));
        continue;
      }
      const source = join(evidenceRoot, rel);
      if (!existsSync(source) || !statSync(source).isFile()) {
        problems.push(`evidence absent for check ${check}: ${path}`);
        results.push(entry("absent"));
        continue;
      }
      const bytes = readFileSync(source);
      const destination = join(evidenceDir, rel);
      mkdirSync(join(destination, ".."), { recursive: true });
      writeFileSync(destination, bytes);
      results.push(entry("copied", sha256Hex(bytes)));
    }
    return results;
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

  /** The record a reference means, as the last index has it. */
  entityByRef(kind: string, id: string): IndexedEntity | undefined {
    return this.indexState?.byRef.get(`${kind}/${id}`);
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
   * Every structurally valid check record of the ledger, in index order: the whole history, stale results included.
   * Invalid records are not silently served.
   */
  async allChecks(): Promise<readonly CheckRecord[]> {
    await this.ensureIndexed();
    const results: CheckRecord[] = [];
    for (const entity of this.indexedEntities()) {
      if (entity.kind !== "check") continue;
      const content = this.entityContent(entity.path);
      if (content === undefined || validateCheck(content).length > 0) continue;
      results.push(content as unknown as CheckRecord);
    }
    return results;
  }

  /** Every input of the check is still at the revision the check examined. */
  private inputsCurrent(check: CheckRecord): boolean {
    return check.inputs.every(
      (input) =>
        this.currentRevision(input.kind, input.id) === undefined ||
        this.currentRevision(input.kind, input.id) === input.revision,
    );
  }

  /**
   * Whether a check still applies: it examined the current revision of its subject and its inputs have not changed
   * since (ADR-0001: a changed input makes a check inapplicable, without deleting the historical result).
   */
  isApplicable(check: CheckRecord): boolean {
    return (
      this.currentRevision(check.subject.kind, check.subject.id) === check.subject.revision &&
      this.inputsCurrent(check)
    );
  }

  /**
   * The admitted transactions as they are now or, in a read-only ledger, as its index has them. Reading them verifies the whole journal, so a reader that asks about many
   * entities reads them once and hands them to `revisionsOf` and `findings`.
   */
  admittedHistory(): AdmittedHistory {
    return { accepted: (this.indexedHistory ?? this.reconciledHistory()).accepted };
  }

  /**
   * The byte hashes an entity file was admitted with, oldest first: its revisions, `r1`, `r2`, and so on. Read from the
   * admitted transactions, so a file edited behind the ledger's back adds none.
   */
  revisionsOf(
    path: string,
    history: AdmittedHistory = this.reconciledHistory(),
  ): readonly string[] {
    const hashes: string[] = [];
    for (const { record } of history.accepted)
      for (const change of record.transaction.changes)
        if (
          change.path === path &&
          change.operation !== "delete" &&
          change.newByteHash !== undefined
        )
          hashes.push(change.newByteHash);
    return hashes;
  }

  /**
   * Checks recorded on a subject. With `revision`, only those applicable to
   * that exact subject revision with unchanged inputs (ADR-0001: a changed
   * input makes a check inapplicable, without deleting the historical result);
   * without it, the full history including stale results.
   */
  async checks(subject: EntityRef, revision?: string): Promise<readonly CheckRecord[]> {
    const onSubject = (await this.allChecks()).filter(
      (record) => record.subject.kind === subject.kind && record.subject.id === subject.id,
    );
    if (revision === undefined) return onSubject;
    return onSubject.filter(
      (record) => record.subject.revision === revision && this.inputsCurrent(record),
    );
  }

  /**
   * Derive finding history from admitted transactions, without storing lifecycle
   * state. Byte-hash ancestry establishes revision order; neither hash sorting
   * nor timestamps do. A later failure is a new finding, not a retraction of an
   * earlier confirmation (checks do not carry issue identity).
   */
  async findings(
    subject: EntityRef,
    dimension?: CheckDimension,
    history: AdmittedHistory = this.reconciledHistory(),
  ): Promise<readonly FindingStatus[]> {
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

  /**
   * Withdraw a source: append one `retraction` event, `retraction:source:<id>`,
   * with the reason in its note. No entity file changes. Retracting again records
   * nothing new, whatever the reason. Staleness is read with `stale()`.
   */
  async retractSource(
    sourceId: string,
    input: { readonly reason: string; readonly agent: string; readonly now?: Date },
  ): Promise<AdmissionResult> {
    if (input.reason.trim() === "") {
      return { accepted: false, problems: ["reason: a retraction needs a non-empty reason"] };
    }
    const id = `retraction:source:${sourceId}`;
    if (this.eventVariants(id).length > 0) return { accepted: true, problems: [] };
    const result = await this.append({
      schemaVersion: 1,
      id,
      ts: (input.now ?? new Date()).toISOString(),
      type: "retraction",
      activity: {
        kind: "verification",
        instrument: "ledger.retractSource@1",
        capabilityVersion: "1",
      },
      used: [{ kind: "source", id: sourceId }],
      generated: [],
      agent: { id: input.agent },
      outcome: "success",
      note: input.reason,
    });
    return { accepted: result.accepted, problems: result.problems };
  }

  /**
   * Everything that needs reassessment because a retracted source sits upstream,
   * to a fixed point: claims linked to a retracted source or an affected artifact
   * or claim, artifacts generated from them, questions of affected claims. Each
   * item lists the retracted sources it traces to. Not a falsity verdict.
   */
  async stale(): Promise<StaleResult> {
    await this.ensureIndexed();
    const edges: [string, string][] = [];
    for (const entity of this.indexedEntities()) {
      const content = this.entityContent(entity.path) as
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
    for (const event of this.indexedEvents()) {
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
    return this.checkOf(this.reconciledHistory());
  }

  private checkOf(history: ReturnType<FileLedger["reconciledHistory"]>): CheckResult {
    const drift: DriftReport[] = [];
    const conflicts: string[] = [];

    drift.push(...history.drift);
    conflicts.push(...history.conflicts);
    const prepares = history.all;
    const knownPaths = new Set(
      prepares.flatMap(({ record }) => record.transaction.changes.map((change) => change.path)),
    );
    const latestCommitted = new Map<string, FileChange>();
    for (const { record } of history.accepted) {
      for (const change of record.transaction.changes) latestCommitted.set(change.path, change);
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
          ...(change.newByteHash ? { admittedByteHash: change.newByteHash } : {}),
        });
      }
    }

    // Entity files the journal never touched: manual additions.
    for (const dirName of new Set([...knownPaths].map((p) => p.slice(0, p.indexOf("/"))))) {
      const dir = join(this.root, dirName);
      if (!existsSync(dir) || dirName === "") continue;
      for (const entry of readdirSync(dir, { recursive: true })) {
        const rel = `${dirName}/${slashed(`${entry}`)}`;
        if (!rel.includes(".") || knownPaths.has(rel)) continue;
        // Intentional candidates are inspectable drafts, not unjournaled entities.
        // Admitted paths were checked above and never receive this exemption.
        if (/^claims\/draft\/[^/]+\.json$/.test(rel) && isClaimDraft(this.entityContent(rel)))
          continue;
        if (isProposalFile(rel)) continue;
        drift.push({
          kind: "entity-without-event",
          path: rel,
          detail: "entity file with no recorded transaction; import explicitly to admit it",
        });
      }
    }

    // Orphan staging directories with no prepare record.
    const prepared = new Set(prepares.map(({ txId }) => txId));
    for (const entry of readdirSync(join(this.root, "ledger/staging"))) {
      if (prepared.has(idOfFileName(entry))) continue;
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

  /** The `ts` of a logged event; "" when there is none. */
  private eventTimestamp(eventId: string | undefined): string {
    const line = eventId === undefined ? undefined : this.findEventLine(eventId);
    if (line === undefined) return "";
    try {
      return (JSON.parse(line) as { ts?: string }).ts ?? "";
    } catch {
      return "";
    }
  }

  private advanceWatermark(txId: string, eventId: string | undefined): void {
    const current = this.watermark();
    const next: Watermark = {
      lastTransactionId: txId,
      committedTransactions: current.committedTransactions + 1,
      eventCount: this.eventLines().length,
      updatedAt: this.eventTimestamp(eventId),
    };
    this.writeDurable(this.watermarkPath(), `${JSON.stringify(next, null, 2)}\n`);
  }
}
