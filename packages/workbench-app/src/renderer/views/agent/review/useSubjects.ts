import { useRequest } from "../../../bridge/bridge";
import type { Subject } from "./review-model";

const LONGEST = 72;

/** What can be reviewed: the claims, then the manuscripts. */
export function useSubjects(): readonly { readonly subject: Subject; readonly label: string }[] {
  const claims = useRequest("ledger.claims", {});
  const manuscripts = useRequest("manuscript.list", {});
  const short = (text: string) =>
    text.length > LONGEST ? `${text.slice(0, LONGEST).trimEnd()}…` : text;
  return [
    ...(claims.data?.claims ?? []).map(({ id, text }) => ({
      subject: { kind: "claim" as const, id },
      label: `${id}: ${short(text)}`,
    })),
    ...(manuscripts.data?.files ?? []).map(({ path }) => ({
      subject: { kind: "manuscript" as const, id: path },
      label: path,
    })),
  ];
}
