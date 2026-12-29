import { useLingui } from "@lingui/react/macro";
import { useRequest } from "../bridge/bridge";
import type { ProofPlace } from "../route";

/** A theorem in a list: its name is only its own inside its file. */
export const proofKey = ({ path, name }: ProofPlace): string => JSON.stringify([path, name]);
export const proofOf = (key: string): ProofPlace => {
  const [path, name] = JSON.parse(key) as [string, string];
  return { path, name };
};

/** The theorems Lean accepted, as their files are now, for a window that chooses one. */
export function useTheorems() {
  const { t } = useLingui();
  const { data, loading, error } = useRequest("proofs.list", {});
  return {
    rows: (data?.theorems ?? []).map((theorem) => ({
      ...theorem,
      key: proofKey(theorem),
      meta: theorem.path,
    })),
    search: t`Search your theorems`,
    empty: t`No proofs yet. A theorem of a Lean file is here once Lean has checked it.`,
    loading,
    error,
  };
}
