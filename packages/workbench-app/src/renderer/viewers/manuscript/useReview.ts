import { useCallback, useEffect, useMemo, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import type { DocumentHandle, HostApi } from "../types";
import { inOrder, isWaiting, type Suggestion, suggestionOf } from "./suggestion";
import type { Proposal } from "./types";

/** After a decision no card is the chosen one, until the person chooses another. */
const NONE = "";

/** One line of the review: a suggestion that waits, or one just decided, which can be undone. */
export interface ReviewItem {
  readonly proposal: Proposal;
  readonly suggestion: Suggestion;
  readonly decided?: "accept" | "reject";
  /** What was asked did not happen, in words. */
  readonly failure?: string;
}

export interface Review {
  readonly items: readonly ReviewItem[];
  readonly waiting: number;
  readonly current: string | undefined;
  /** What was asked of a suggestion is under way. */
  readonly busy: string | undefined;
  readonly error: string | undefined;
  select(id: string): void;
  decide(id: string, decision: "accept" | "reject"): void;
  undo(id: string): void;
}

/**
 * The agent's suggestions for the open file and what the person does with them: one press decides, and a decision can be undone
 * (`manuscript.undoDecision`). They are read again when the file changes, by whoever, and when a proposal is made.
 */
export function useReview(host: HostApi, document: DocumentHandle): Review {
  const { path, revision, text } = document;
  const [proposals, setProposals] = useState<readonly Proposal[]>([]);
  const [error, setError] = useState<string>();
  const [again, setAgain] = useState(0);
  const [decided, setDecided] = useState<ReadonlyMap<string, "accept" | "reject">>(new Map());
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map());
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState<string>();
  // An agent proposes while the file is open: a proposal is a file of the project, and the server announces files that change.
  useEvent(
    "files.changed",
    useCallback(() => setAgain((n) => n + 1), []),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` and `again` are what make the list stale.
  useEffect(() => {
    let live = true;
    host.request("manuscript.proposals", { path }).then(
      (result) => {
        if (!live) return;
        setProposals(result.proposals);
        setError(undefined);
      },
      (failure: unknown) => live && setError(messageOf(failure)),
    );
    return () => {
      live = false;
    };
  }, [host, path, revision, again]);

  const items = useMemo(
    () =>
      inOrder(proposals.filter((one) => decided.has(one.id) || isWaiting(one))).map(
        (proposal): ReviewItem => {
          const decision = decided.get(proposal.id);
          const failure = failures.get(proposal.id);
          return {
            proposal,
            suggestion: suggestionOf(proposal, text ?? ""),
            ...(decision === undefined ? {} : { decided: decision }),
            ...(failure === undefined ? {} : { failure }),
          };
        },
      ),
    [proposals, decided, failures, text],
  );

  /** One request at a time about one suggestion; what is refused is said on its card. */
  const act = useCallback(
    async (id: string, run: () => Promise<void>) => {
      setBusy(id);
      setFailures((all) => new Map([...all].filter(([other]) => other !== id)));
      try {
        // What is being decided is a change of the file: the text on screen is in it first, so nothing typed is lost.
        const blocked = await host.files.saveAll([path]);
        if (blocked === undefined || blocked.reason !== "") {
          if (blocked !== undefined) throw new Error(blocked.reason);
          await run();
        }
      } catch (failure) {
        setFailures((all) => new Map(all).set(id, messageOf(failure)));
      } finally {
        setBusy(undefined);
        setAgain((n) => n + 1);
      }
    },
    [host, path],
  );
  const decide = useCallback(
    (id: string, decision: "accept" | "reject") =>
      void act(id, async () => {
        const { status } = await host.request("manuscript.decide", {
          proposalId: id,
          decision,
          confirmed: true,
        });
        // The file had changed: the list says so when it is read again.
        if (status === "stale") return;
        setDecided((all) => new Map(all).set(id, decision));
        setChosen(NONE);
      }),
    [act, host],
  );
  const undo = useCallback(
    (id: string) =>
      void act(id, async () => {
        const back = await host.request("manuscript.undoDecision", {
          proposalId: id,
          confirmed: true,
        });
        setDecided((all) => new Map([...all].filter(([other]) => other !== id)));
        setChosen(back.proposalId);
      }),
    [act, host],
  );
  // One object until something in it changes: the dock draws it, and is told of each new one.
  return useMemo(() => {
    const waiting = items.filter((item) => item.decided === undefined);
    return {
      items,
      waiting: waiting.length,
      current: chosen ?? waiting[0]?.proposal.id,
      busy,
      error,
      select: setChosen,
      decide,
      undo,
    };
  }, [items, chosen, busy, error, decide, undo]);
}
