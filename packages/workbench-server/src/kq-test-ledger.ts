/**
 * A ledger with admitted entities for the tests of `\kqvalue` (ADR-0068, M4e), committed through the real `FileLedger` as
 * a review would. Not a test file. The ledger package is read from its build, as `library-exclude.test.ts` does.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

interface LedgerModule {
  FileLedger: new (
    root: string,
  ) => { commitTransaction(request: object): Promise<{ accepted: boolean; problems: string[] }> };
  revisionHash(record: object): string;
  sha256Hex(text: string): string;
}
let held: Promise<LedgerModule> | undefined;
const ledgerModule = (): Promise<LedgerModule> =>
  (held ??= import(
    pathToFileURL(fileURLToPath(new URL("../../ledger/dist/index.js", import.meta.url))).href
  ) as Promise<LedgerModule>);

export interface Entity {
  readonly kind: string;
  readonly id: string;
  /** Folder under the ledger root, as the ledger lays entities out. */
  readonly dir: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

let transactions = 0;

/** The record and its path, as the writing package's tests lay a run out. */
export const run = (id: string, result: Readonly<Record<string, unknown>>): Entity => ({
  kind: "run",
  id,
  dir: "runs",
  fields: { result, nested: { a: [1] } },
});

/** Admits the entities in one transaction. Returns where each file is, to be tampered with. */
export async function admit(root: string, items: readonly Entity[]): Promise<Map<string, string>> {
  const { FileLedger, revisionHash, sha256Hex } = await ledgerModule();
  mkdirSync(join(root, "ledger"), { recursive: true });
  const files = items.map((item) => {
    const content: Record<string, unknown> = {
      schemaVersion: 1,
      kind: item.kind,
      id: item.id,
      ...item.fields,
    };
    content.canonicalHash = revisionHash(content);
    return {
      item,
      path: `${item.dir}/${item.id}.json`,
      bytes: `${JSON.stringify(content, null, 2)}\n`,
      content,
    };
  });
  const id = `tx-kq-${++transactions}`;
  const result = await new FileLedger(root).commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: id,
      phase: "commit",
      ts: "2026-12-08T12:00:00Z",
      author: { id: "test" },
      baseRevisions: [],
      changes: files.map((f) => ({
        path: f.path,
        operation: "create",
        newByteHash: sha256Hex(f.bytes),
        newCanonicalHash: revisionHash(JSON.parse(f.bytes) as Record<string, unknown>),
      })),
      canonicalization: "canonical-json.v1",
      eventId: `ev-${id}`,
    },
    event: {
      schemaVersion: 1,
      id: `ev-${id}`,
      ts: "2026-12-08T12:00:01Z",
      type: "derivation",
      activity: { kind: "synthesis", instrument: "test@0.1.0", capabilityVersion: "0.1.0" },
      used: [],
      generated: files.map((f) => ({ kind: f.item.kind, id: f.item.id })),
      agent: { id: "test" },
      outcome: "success",
    },
    contents: Object.fromEntries(files.map((f) => [f.path, f.bytes])),
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
  return new Map(files.map((f) => [f.item.id, join(root, f.path)]));
}

/** Changes an admitted entity's file on disk without the ledger: drift. */
export function tamper(file: string, change: (record: Record<string, unknown>) => void): void {
  const record = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  change(record);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
}
