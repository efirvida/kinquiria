import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CheckDimension, EntityKind } from "@gentle-science/core";
import { FileLedger } from "@gentle-science/ledger";
import { assertLedgerTree, workspacePath } from "./pdf.js";

export const LEDGER_QUERIES = ["lineage", "impact", "stale", "drift", "findings"] as const;
export type LedgerQuery = (typeof LEDGER_QUERIES)[number];

export interface LedgerQueryRequest {
  readonly workspace: string;
  readonly ledgerRoot: string;
  /** Claim id for `lineage`, source id for `impact`, subject id for `findings`; unused by `stale` and `drift`. */
  readonly id?: string;
  /** Subject kind for `findings`; a claim when omitted. */
  readonly kind?: EntityKind;
  /** Restricts `findings` to one check dimension. */
  readonly dimension?: CheckDimension;
}

/** Cap on list sizes returned to the model; the rest is counted, not sent. */
export const LEDGER_RESULT_LIMIT = 200;

function capped<T>(items: readonly T[]): { items: readonly T[]; omitted: number } {
  return {
    items: items.slice(0, LEDGER_RESULT_LIMIT),
    omitted: Math.max(0, items.length - LEDGER_RESULT_LIMIT),
  };
}

function requireId(request: LedgerQueryRequest, what: string): string {
  if (request.id === undefined || request.id === "") throw new Error(`id is required: ${what}`);
  return request.id;
}

/**
 * Read-only queries over an existing ledger for the agent. Both path boundaries are validated
 * before `FileLedger` is constructed, because its constructor creates directories.
 */
export async function queryLedger(
  query: LedgerQuery,
  request: LedgerQueryRequest,
): Promise<unknown> {
  const root = workspacePath(request.workspace, request.ledgerRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "ledger/journal"))) throw new Error("an existing ledger is required");
  const ledger = new FileLedger(root);
  switch (query) {
    case "lineage": {
      const { items, omitted } = capped(await ledger.lineage(requireId(request, "a claim id")));
      return { nodes: items, omitted };
    }
    case "impact":
      return ledger.impact(requireId(request, "a source id"));
    case "stale":
      return ledger.stale();
    case "drift":
      return ledger.check();
    case "findings": {
      const subject = { kind: request.kind ?? "claim", id: requireId(request, "a subject id") };
      const { items, omitted } = capped(await ledger.findings(subject, request.dimension));
      return { findings: items, omitted };
    }
  }
}
