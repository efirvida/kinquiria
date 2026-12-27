import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useMemo } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";

export type ClaimRow = Methods["ledger.claims"]["result"]["claims"][number];

/**
 * The claims of the project by id, for the chips of a note, the cards of a map and the list to choose one from. The first
 * answer checks the whole record, over a second in a large library with nothing else answered meanwhile, so a page that has
 * its own things to show first says when they are here (`after`).
 */
export function useClaims(after = true): ReadonlyMap<string, ClaimRow> {
  const { data, reload } = useRequest("ledger.claims", after ? {} : null);
  useEvent("ledger.changed", reload);
  return useMemo(() => new Map((data?.claims ?? []).map((claim) => [claim.id, claim])), [data]);
}
