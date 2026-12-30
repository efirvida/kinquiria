/** What the agent reads of the claims of the project: the same list and the same page the person sees. */
import type { ClaimCheck, ClaimPort } from "@kinquiria/harness";
import { claimFacts } from "./mentions.js";
import type { Methods } from "./methods.js";

const CHANGED = {
  retracted: "a source it rests on was retracted",
  newer: "a result it rests on was kept again and is not the same",
  data: "the data a result it rests on was made with changed since",
  lost: "a passage or a file it rests on was not found",
  proof:
    "a theorem it rests on changed: it is not proved as it is now, or it states something else",
} as const;

export function createClaimPort(ledger: {
  claims(): Promise<Methods["ledger.claims"]["result"]>;
  claim(id: string): Promise<Methods["ledger.claim"]["result"]>;
  waiting(): Promise<Methods["ledger.waiting"]["result"]>;
  checked?(check: ClaimCheck): Promise<void>;
}): ClaimPort {
  const { checked } = ledger;
  return {
    ...(checked === undefined ? {} : { check: checked }),
    async list() {
      const [{ claims }, waiting] = await Promise.all([ledger.claims(), ledger.waiting()]);
      const changed = new Map(waiting.claims.map(({ id, why }) => [id, why]));
      return claims.map(({ id, text, status }) => {
        const why = changed.get(id);
        return {
          id,
          text,
          status,
          ...(why === undefined ? {} : { lookAgain: why.map((one) => CHANGED[one]) }),
        };
      });
    },
    async read(id) {
      const why = (await ledger.waiting()).claims.find((one) => one.id === id)?.why;
      return {
        ...claimFacts(await ledger.claim(id)),
        ...(why === undefined ? {} : { lookAgain: why.map((one) => CHANGED[one]) }),
      };
    },
  };
}

/** The claim as it can be given to who is not shown every library: what comes from another one is said to be there, and no more. */
export function withoutHidden(
  claim: Methods["ledger.claim"]["result"],
  shows: (qualifiedRef: string) => boolean,
): Methods["ledger.claim"]["result"] {
  return {
    ...claim,
    evidence: claim.evidence.map((line) => {
      const { kind, ref } = line.target;
      if (kind !== "source" || (ref !== undefined && shows(ref))) return line;
      const { page: _page, quote: _quote, ...rest } = line;
      return {
        ...rest,
        target: {
          kind,
          id: "not shown",
          title: "A source of a library that the person does not show you",
        },
      };
    }),
  };
}
