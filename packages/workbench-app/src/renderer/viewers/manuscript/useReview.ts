import { placesIn, type TextAnchor } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import type { DocumentHandle, HostApi } from "../types";
import { type People, peopleOf } from "./people";
import {
  inOrder,
  isWaiting,
  type Place,
  placeOnScreen,
  type Suggestion,
  suggestionOf,
  type Translation,
  translationsOf,
} from "./suggestion";
import type { Comment, Proposal } from "./types";
import type { Suggesting } from "./useSuggesting";

/** After a decision no card is the chosen one, until the person chooses another. */
const NONE = "";

/** A suggestion that waits, or one just decided, which can be undone. */
export interface SuggestionItem {
  readonly id: string;
  readonly proposal: Proposal;
  readonly suggestion: Suggestion;
  readonly decided?: "accept" | "reject";
  /** What was asked did not happen, in words. */
  readonly failure?: string;
}
export interface CommentItem {
  readonly id: string;
  readonly comment: Comment;
  /** Absent: it lost its place. */
  readonly at?: Place;
  readonly failure?: string;
}

export interface ReviewData {
  readonly proposals: readonly Proposal[];
  readonly comments: readonly Comment[];
  readonly you: string;
  /** The person has not said how they sign. */
  readonly unsigned: boolean;
  readonly error: string | undefined;
  reload(): void;
}

/** What was suggested and said on a file, read again when somebody changes the file, a suggestion or a comment. */
export function useReviewData(host: HostApi, document: DocumentHandle): ReviewData {
  const { path, revision } = document;
  const [proposals, setProposals] = useState<readonly Proposal[]>([]);
  const [{ you, comments, unsigned = false }, setSaid] = useState<
    Methods["manuscript.comments"]["result"]
  >({
    you: "",
    comments: [],
  });
  const [error, setError] = useState<string>();
  const [again, setAgain] = useState(0);
  const reload = useCallback(() => setAgain((n) => n + 1), []);
  useEvent("files.changed", reload);
  useEvent("manuscript.review.changed", reload);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` and `again` are what make the lists stale.
  useEffect(() => {
    let live = true;
    Promise.all([
      host.request("manuscript.proposals", { path }),
      host.request("manuscript.comments", { path }),
    ]).then(
      ([suggested, said]) => {
        if (!live) return;
        setProposals(suggested.proposals);
        setSaid(said);
        setError(undefined);
      },
      (failure: unknown) => live && setError(messageOf(failure)),
    );
    return () => {
      live = false;
    };
  }, [host, path, revision, again]);
  return useMemo(
    () => ({ proposals, comments, you, unsigned, error, reload }),
    [proposals, comments, you, unsigned, error, reload],
  );
}

export interface Review {
  /** The ones that can be decided, then those out of date; one just decided keeps its place until the list is left. */
  readonly suggestions: readonly SuggestionItem[];
  readonly blocked: readonly SuggestionItem[];
  /** The open ones by their place, then those that lost it. */
  readonly comments: readonly CommentItem[];
  readonly resolved: readonly CommentItem[];
  readonly people: People;
  /** The passages put in another language, with what the person wrote. */
  readonly translations: readonly Translation[];
  /** What waits for the person: every open card that is not a note of their own. */
  readonly waiting: number;
  readonly current: string | undefined;
  /** They wrote for others to read, and have not said how they sign: it is asked once. */
  readonly signing: boolean;
  /** A comment of theirs was kept. */
  wrote(): void;
  signed(): void;
  /** What was asked of a card is under way. */
  readonly busy: string | undefined;
  readonly error: string | undefined;
  /** The text is a copy somebody sent: what is said of it goes back to them, and nothing is decided here. */
  readonly copy: boolean;
  select(id: string): void;
  decide(id: string, decision: "accept" | "reject"): void;
  undo(id: string): void;
  /** Takes away a suggestion that the agent is asked to make again. */
  replace(id: string): void;
  /** Each resolves to whether it was done; why not is said on the card. */
  reply(id: string, text: string): Promise<boolean>;
  resolve(id: string, resolved: boolean): Promise<boolean>;
  place(id: string, anchor: TextAnchor): Promise<boolean>;
  /** The comment, or one answer of it. */
  remove(item: CommentItem, answerId?: string): Promise<boolean>;
}

/** What waits for the person in the open file, where it is on screen, and what they do with it. */
export function useReview(
  host: HostApi,
  document: DocumentHandle,
  data: ReviewData,
  { screen, flush, error: notKept }: Suggesting,
  copy = false,
): Review {
  const { path } = document;
  const { proposals, comments, you, unsigned, reload } = data;
  const [signing, setSigning] = useState(false);
  const asked = useRef(false);
  const wrote = useCallback(() => {
    if (!unsigned || asked.current) return;
    asked.current = true;
    setSigning(true);
  }, [unsigned]);
  const [decided, setDecided] = useState<ReadonlyMap<string, "accept" | "reject">>(new Map());
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map());
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState<string>();

  const suggested = useMemo(
    () =>
      inOrder(proposals.filter((one) => decided.has(one.id) || isWaiting(one))).map(
        (proposal): SuggestionItem => {
          const { id } = proposal;
          const decision = decided.get(id);
          const failure = failures.get(id);
          return {
            id,
            proposal,
            suggestion: suggestionOf(proposal, screen),
            ...(decision === undefined ? {} : { decided: decision }),
            ...(failure === undefined ? {} : { failure }),
          };
        },
      ),
    [proposals, decided, failures, screen],
  );
  const said = useMemo(() => {
    const find = placesIn(screen.base);
    return comments
      .map((comment): CommentItem => {
        const place = find(comment.anchor);
        const failure = failures.get(comment.id);
        return {
          id: comment.id,
          comment,
          ...(place === undefined ? {} : { at: placeOnScreen(screen, place.from, place.to) }),
          ...(failure === undefined ? {} : { failure }),
        };
      })
      .sort((a, b) => (a.at?.from ?? Infinity) - (b.at?.from ?? Infinity) || 0);
  }, [comments, failures, screen]);
  const translations = useMemo(() => translationsOf(proposals, screen), [proposals, screen]);
  const people = useMemo(
    () =>
      peopleOf(you, [
        ...proposals.flatMap(({ by, ts }) =>
          by.kind === "person" ? [{ by: by.name, at: ts, byYou: by.byYou }] : [],
        ),
        ...comments.flatMap((comment) => [comment, ...comment.answers]),
      ]),
    [you, proposals, comments],
  );

  /** One request at a time about one card; what is refused is said on it. */
  const act = useCallback(
    async (id: string, run: () => Promise<unknown>): Promise<boolean> => {
      setBusy(id);
      setFailures((all) => new Map([...all].filter(([other]) => other !== id)));
      try {
        await run();
        return true;
      } catch (failure) {
        setFailures((all) => new Map(all).set(id, messageOf(failure)));
        return false;
      } finally {
        setBusy(undefined);
        reload();
      }
    },
    [reload],
  );
  /** What is decided is a change of the file: the text on screen is in it first, so nothing typed is lost. */
  const onFile = useCallback(
    (id: string, run: () => Promise<void>) =>
      void act(id, async () => {
        await flush();
        const blocked = await host.files.saveAll([path]);
        if (blocked === undefined) await run();
        // A file with a conflict says so by itself.
        else if (blocked.reason !== "") throw new Error(blocked.reason);
      }),
    [act, flush, host, path],
  );
  const decide = useCallback(
    (id: string, decision: "accept" | "reject") =>
      onFile(id, async () => {
        const { status } = await host.request("manuscript.decide", {
          proposalId: id,
          decision,
          confirmed: true,
        });
        // The text had changed: the list says so when it is read again.
        if (status === "stale") return;
        setDecided((all) => new Map(all).set(id, decision));
        setChosen(NONE);
      }),
    [onFile, host],
  );
  const undo = useCallback(
    (id: string) =>
      onFile(id, async () => {
        const back = await host.request("manuscript.undoDecision", {
          proposalId: id,
          confirmed: true,
        });
        setDecided((all) => new Map([...all].filter(([other]) => other !== id)));
        setChosen(back.proposalId);
      }),
    [onFile, host],
  );
  const comment = useMemo(
    () => ({
      replace: (id: string) =>
        void act(id, () =>
          host.request("manuscript.decide", {
            proposalId: id,
            decision: "reject",
            reason: "asked for again",
            confirmed: true,
          }),
        ),
      reply: async (id: string, text: string) => {
        const done = await act(id, () =>
          host.request("manuscript.comment.reply", { commentId: id, text }),
        );
        if (done) wrote();
        return done;
      },
      resolve: (id: string, resolved: boolean) =>
        act(id, () => host.request("manuscript.comment.resolve", { commentId: id, resolved })),
      place: (id: string, anchor: TextAnchor) =>
        act(id, () => host.request("manuscript.comment.place", { commentId: id, anchor })),
      remove: ({ id, comment: { note } }: CommentItem, answerId?: string) =>
        act(id, () =>
          note === undefined
            ? host.request("manuscript.comment.delete", {
                commentId: id,
                ...(answerId === undefined ? {} : { answerId }),
              })
            : host.request("notes.delete", { path: note }),
        ),
    }),
    [act, host, wrote],
  );
  // One object until something in it changes: the dock draws it, and is told of each new one.
  return useMemo(() => {
    const suggestions = suggested.filter(({ proposal }) => !proposal.blocked);
    const blocked = suggested.filter(
      ({ proposal, decided: done }) => proposal.blocked && done === undefined,
    );
    const open = said.filter((item) => item.comment.resolved === undefined);
    const undecided = suggestions.filter((item) => item.decided === undefined);
    return {
      suggestions,
      blocked,
      comments: open,
      resolved: said.filter((item) => item.comment.resolved !== undefined),
      people,
      signing,
      wrote,
      signed: () => {
        setSigning(false);
        reload();
      },
      translations,
      waiting:
        undecided.length +
        blocked.length +
        open.filter(({ comment: { note } }) => note === undefined).length,
      current: chosen ?? undecided[0]?.id ?? open[0]?.id,
      busy,
      error: notKept ?? data.error,
      copy,
      select: setChosen,
      decide,
      undo,
      ...comment,
    };
  }, [
    suggested,
    said,
    people,
    signing,
    wrote,
    reload,
    translations,
    chosen,
    busy,
    notKept,
    data.error,
    copy,
    decide,
    undo,
    comment,
  ]);
}
