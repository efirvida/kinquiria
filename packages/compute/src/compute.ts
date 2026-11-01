/**
 * Remote-compute contract (ARCHITECTURE.md §15.5, OQ9, M5). A Run is submitted
 * only inside an explicit Grant, lives on disk with an external handle, and is
 * reconciled against the backend, so it survives a dead session. The backend is
 * an interface: no real provider is bundled and none has been exercised.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { revisionHash } from "@kinquiria/ledger";
import {
  type EnvironmentDescriptor,
  type EnvironmentSnapshot,
  environmentRefusal,
} from "./environment.js";
import type { IsolationPosture } from "./isolation.js";

export type RunState = "blocked" | "queued" | "running" | "done" | "failed" | "cancelled";
const TERMINAL: readonly RunState[] = ["blocked", "done", "failed", "cancelled"];
const isTerminal = (s: RunState) => TERMINAL.includes(s);

/** What the owner explicitly allowed. Secrets are granted by name; values never enter a Run. */
export interface Grant {
  readonly id: string;
  readonly backend: string;
  readonly operations: readonly ("submit" | "cancel" | "collect")[];
  readonly maxCost: number;
  readonly maxWallSeconds: number;
  readonly readPaths: readonly string[];
  readonly writePaths?: readonly string[];
  readonly networkHosts?: readonly string[];
  readonly network: boolean;
  readonly secrets: readonly string[];
  /** Same unit as the injected clock. */
  readonly expiresAt: number;
}

export interface RunSpec {
  readonly command: string;
  readonly cwd?: string;
  readonly writes?: readonly string[];
  readonly networkHosts?: readonly string[];
  readonly envDigest?: string;
  readonly inputs?: Readonly<Record<string, string>>;
  /** Hash of the exact code executed (§15.6). */
  readonly codeHash: string;
  readonly reads: readonly string[];
  readonly network: boolean;
  readonly secrets: readonly string[];
  readonly estimatedCost: number;
  readonly wallSeconds: number;
  /** Declared scientific environment; `kind: "none"` is an explicit host-only fact (ADR-0042). */
  readonly environment: EnvironmentDescriptor;
  /** Verified snapshot of `environment`, checked against it at submit. */
  readonly environmentSnapshot: EnvironmentSnapshot;
}

export interface RunRecord extends RunSpec {
  readonly id: string;
  readonly state: RunState;
  readonly backend: string;
  readonly grantId?: string;
  readonly handle?: string;
  /** Cost held against the grant while the Run is active. */
  readonly reserved: number;
  readonly actualCost?: number;
  readonly outputs?: Readonly<Record<string, string>>;
  readonly failure?: string;
  readonly blockedReason?: string;
  readonly isolation?: IsolationPosture;
  readonly history: readonly { readonly state: RunState; readonly at: number }[];
}

export interface RemoteStatus {
  readonly state: "queued" | "running" | "done" | "failed" | "cancelled" | "unknown";
  readonly outputs?: Readonly<Record<string, string>>;
  readonly cost?: number;
  readonly failure?: string;
  readonly isolation?: IsolationPosture;
}

export interface ComputeBackend {
  readonly id: string;
  submit(spec: RunSpec): Promise<string>;
  poll(handle: string): Promise<RemoteStatus>;
  cancel(handle: string): Promise<void>;
}

/** One readable JSON file per Run; writes are atomic (temp file + rename). */
export class RunStore {
  constructor(readonly root: string) {
    mkdirSync(root, { recursive: true });
  }
  list(): RunRecord[] {
    return readdirSync(this.root)
      .filter((n) => /^R-\d+$/.test(n))
      .sort()
      .map((n) => JSON.parse(readFileSync(join(this.root, n, "run.json"), "utf8")) as RunRecord);
  }
  nextId(): string {
    return `R-${String(this.list().length + 1).padStart(4, "0")}`;
  }
  save(run: RunRecord): void {
    const d = join(this.root, run.id);
    mkdirSync(d, { recursive: true });
    const tmp = join(d, "run.json.tmp");
    writeFileSync(tmp, `${JSON.stringify(run, null, 2)}\n`);
    renameSync(tmp, join(d, "run.json"));
  }
}

export interface ComputeOptions {
  readonly store: RunStore;
  readonly backend: ComputeBackend;
  readonly grants: readonly Grant[];
  readonly clock: () => number;
}

export class ComputeService {
  constructor(private readonly o: ComputeOptions) {}

  private grantFor(run: { backend: string; grantId?: string }): Grant | undefined {
    return this.o.grants.find((g) =>
      run.grantId ? g.id === run.grantId : g.backend === run.backend,
    );
  }

  /** Cost held or spent: reservation while active, actual cost once terminal. */
  spent(grantId: string): number {
    return this.o.store
      .list()
      .filter((r) => r.grantId === grantId)
      .reduce((n, r) => n + (isTerminal(r.state) ? (r.actualCost ?? 0) : r.reserved), 0);
  }

  private refusal(spec: RunSpec, g: Grant | undefined): string | undefined {
    if (!g) return "no grant for backend";
    if (this.o.clock() >= g.expiresAt) return "grant expired";
    if (!g.operations.includes("submit")) return "operation submit not granted";
    if (spec.network && !g.network) return "network not granted";
    const host = spec.networkHosts?.find((h) => !g.networkHosts?.includes(h));
    if (host) return `network host not granted: ${host}`;
    const write = spec.writes?.find((p) => !g.writePaths?.includes(p));
    if (write) return `write-path not granted: ${write}`;
    const path = spec.reads.find((p) => !g.readPaths.includes(p));
    if (path) return `read-path not granted: ${path}`;
    const secret = spec.secrets.find((s) => !g.secrets.includes(s));
    if (secret) return `secret not granted: ${secret}`;
    if (spec.wallSeconds > g.maxWallSeconds) return "wall-time exceeds grant";
    if (this.spent(g.id) + spec.estimatedCost > g.maxCost) return "cost exceeds grant remaining";
    return undefined;
  }

  /** Never throws for a policy refusal: `blocked` is a recorded outcome. Never polls. */
  async submit(spec: RunSpec): Promise<RunRecord> {
    const { store, backend, clock } = this.o;
    const g = this.grantFor({ backend: backend.id });
    const blockedReason =
      this.refusal(spec, g) ?? environmentRefusal(spec.environment, spec.environmentSnapshot);
    const base = {
      ...spec,
      id: store.nextId(),
      backend: backend.id,
      ...(g ? { grantId: g.id } : {}),
    };
    if (blockedReason) {
      const run: RunRecord = {
        ...base,
        state: "blocked",
        reserved: 0,
        blockedReason,
        history: [{ state: "blocked", at: clock() }],
      };
      store.save(run);
      return run;
    }
    // Persist intent before the remote call so a crash never loses a started job's record.
    const pending: RunRecord = {
      ...base,
      state: "queued",
      reserved: spec.estimatedCost,
      history: [{ state: "queued", at: clock() }],
    };
    store.save(pending);
    const handle = await backend.submit(spec);
    const run = { ...pending, handle };
    store.save(run);
    return run;
  }

  /** Reconcile every active Run with the backend. Terminal Runs are never touched. */
  async refresh(): Promise<RunRecord[]> {
    const { store, backend, clock } = this.o;
    for (const run of store.list()) {
      if (isTerminal(run.state)) continue;
      if (!run.handle) {
        // Intent was saved but the remote call never returned: the job may or may not exist remotely.
        store.save(this.move(run, "failed", { failure: "submit_interrupted", reserved: 0 }));
        continue;
      }
      const g = this.grantFor(run);
      if (!g || clock() >= g.expiresAt) {
        await backend.cancel(run.handle);
        store.save(this.move(run, "cancelled", { failure: "grant_expired", reserved: 0 }));
        continue;
      }
      const s = await backend.poll(run.handle);
      const isolation = s.isolation ? { isolation: s.isolation } : {};
      if (s.state === "unknown") {
        store.save(
          this.move(run, "failed", { failure: "handle_unknown", reserved: 0, ...isolation }),
        );
      } else if (s.state === "done" || s.state === "failed" || s.state === "cancelled") {
        store.save(
          this.move(run, s.state, {
            reserved: 0,
            ...(s.cost !== undefined ? { actualCost: s.cost } : {}),
            ...(s.outputs ? { outputs: s.outputs } : {}),
            ...(s.failure ? { failure: s.failure } : {}),
            ...isolation,
          }),
        );
      } else if (s.state !== run.state) {
        store.save(this.move(run, s.state, isolation));
      }
    }
    return store.list();
  }

  /** Releasing resources is never refused by a grant. Idempotent on terminal Runs. */
  async cancel(runId: string): Promise<RunRecord> {
    const run = this.o.store.list().find((r) => r.id === runId);
    if (!run) throw new Error(`unknown run ${runId}`);
    if (isTerminal(run.state)) return run;
    if (run.handle) await this.o.backend.cancel(run.handle);
    const next = this.move(run, "cancelled", { reserved: 0 });
    this.o.store.save(next);
    return next;
  }

  private move(run: RunRecord, state: RunState, patch: Partial<RunRecord>): RunRecord {
    return {
      ...run,
      ...patch,
      state,
      history: [...run.history, { state, at: this.o.clock() }],
    };
  }
}

/**
 * Deterministic in-memory stand-in for a remote provider. It proves the
 * contract (handles, reconciliation, cancellation); it says nothing about any
 * real provider's behaviour.
 */
export class SimulatedBackend implements ComputeBackend {
  readonly id: string;
  submitted = 0;
  readonly cancelled: string[] = [];
  private readonly jobs = new Map<string, RemoteStatus>();

  constructor(o: { id: string; clock: () => number }) {
    this.id = o.id;
  }
  async submit(_spec: RunSpec): Promise<string> {
    const handle = `${this.id}-job-${++this.submitted}`;
    this.jobs.set(handle, { state: "queued" });
    return handle;
  }
  async poll(handle: string): Promise<RemoteStatus> {
    return this.jobs.get(handle) ?? { state: "unknown" };
  }
  async cancel(handle: string): Promise<void> {
    this.cancelled.push(handle);
    if (this.jobs.has(handle)) this.jobs.set(handle, { state: "cancelled" });
  }
  /** Test control: move a remote job. */
  advance(handle: string, state: RemoteStatus["state"], extra: Omit<RemoteStatus, "state">): void {
    this.jobs.set(handle, { state, ...extra });
  }
  /** Test control: the provider lost the job. */
  forget(handle: string): void {
    this.jobs.delete(handle);
  }
}

/** A Run as a ledger `run` entity file (commit it in a transaction to make it visible to `buildHandoff`). */
export function toRunEntity(run: RunRecord): {
  path: string;
  bytes: string;
  ref: { kind: "run"; id: string };
} {
  const { history: _history, ...rest } = run;
  const content: Record<string, unknown> = { schemaVersion: 1, kind: "run", ...rest };
  content.canonicalHash = revisionHash(content);
  return {
    path: `runs/${run.id}.json`,
    bytes: `${JSON.stringify(content, null, 2)}\n`,
    ref: { kind: "run", id: run.id },
  };
}
