import { useLingui } from "@lingui/react/macro";
import type { ProofPlace } from "../../route";
import type { IconName } from "../../ui/Icon";
import { proofOf } from "../../ui/theorems";

/** A passage by its words, a passage by what was noted on it, a figure or a table the person kept (ADR-0084), or a theorem (ADR-0085). */
export type EvidenceKind = "passage" | "note" | "result" | "proof";

/** What the ledger takes of what was chosen. */
export const TAKEN: Readonly<
  Record<EvidenceKind, (key: string) => { note?: string; result?: string; proof?: ProofPlace }>
> = {
  passage: (note) => ({ note }),
  note: (note) => ({ note }),
  result: (result) => ({ result }),
  proof: (key) => ({ proof: proofOf(key) }),
};

/** How each kind of evidence is offered and named: a new one is a line here. */
export function useEvidenceKinds() {
  const { t } = useLingui();
  const offers: Record<EvidenceKind, { icon: IconName; label: string }> = {
    passage: { icon: "quote", label: t`From a passage…` },
    note: { icon: "pencil", label: t`From a note…` },
    result: { icon: "image", label: t`From a result…` },
    proof: { icon: "check-circle", label: t`From a proof…` },
  };
  return {
    offers,
    /** What the person made: their result or their proof. */
    own: (kind: "result" | "proof", name: string) =>
      kind === "proof" ? t`Your proof: ${name}` : t`Your result: ${name}`,
  };
}
/** The same with where it comes from: "Your proof: slope_neg, proofs/basquin.lean". */
export const placed = (words: string, from: string | undefined): string =>
  [words, from].filter(Boolean).join(", ");
