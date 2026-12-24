import { useLingui } from "@lingui/react/macro";
import type { Relation } from "./ledger-model";

/** What each way of bearing on a claim is called. */
export function useRelationNames(): Readonly<Record<Relation, string>> {
  const { t } = useLingui();
  return { supports: t`For`, refutes: t`Against`, mentions: t`Only mentions it` };
}
