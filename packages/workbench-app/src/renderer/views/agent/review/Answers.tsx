import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBridge } from "../../../bridge/bridge";
import { listOf } from "../../../i18n/list";
import { AgentButton } from "../../../ui/AgentModel";
import { Icon } from "../../../ui/Icon";
import {
  DetailsFold,
  EvidenceFold,
  MinorFold,
  PointsAt,
  ReportsFold,
  Said,
  usePeople,
} from "./pieces";
import { type Concern, type Review, type Round } from "./review-model";
import { together } from "./together";

type Answer = Round["answers"][number];
const SAVE_AFTER = 700;

/** A major concern, or several that say the same, with the box where the person answers. */
function ConcernToAnswer({
  group,
  round,
  name,
  answer,
  opened,
  busy,
  onChange,
  onDraft,
  onApart,
}: {
  group: readonly [Concern, ...Concern[]];
  round: Round;
  name(id: string): string;
  answer: Answer | undefined;
  opened: boolean;
  busy: boolean;
  onChange(next: Omit<Answer, "concern">): void;
  onDraft(): void;
  onApart(): void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(opened);
  const box = useRef<HTMLTextAreaElement>(null);
  const [concern] = group;
  const by = listOf(group.map(({ raisedBy }) => name(raisedBy)));
  const text = answer?.text ?? "";
  const answered = text.trim() !== "";
  const limitation = t`We accept it, and the discussion now names it as a limitation.`;
  return (
    <details
      className="rp-concern"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <Icon name="chevron-right" size="sm" className="twisty" />
        <span className="grow">
          <b>{concern.title}</b>
          <span className="meta">{by}</span>
        </span>
        <span className={`st st-sm ${answered ? "is-on" : "rp-todo"}`}>
          {answered && <Icon name="check" />}
          {answered ? t`Answered` : t`Needs your answer`}
        </span>
      </summary>
      <div className="rp-body">
        <PointsAt concern={concern} round={round} />
        <Said group={group} name={name} settles />
        <label className="field-label" htmlFor={`rp-a-${concern.id}`}>
          {t`Your answer`}
        </label>
        <textarea
          className="textarea"
          id={`rp-a-${concern.id}`}
          rows={3}
          ref={box}
          placeholder={t`Answer with a result, a change in the text, or say that it is a limitation.`}
          value={text}
          onChange={(event) =>
            // Other words are no longer the words that accept it.
            onChange({ text: event.target.value })
          }
        />
        <div className="msg-actions">
          <AgentButton
            className="btn btn-sm"
            disabled={busy}
            onClick={() => {
              box.current?.focus();
              onDraft();
            }}
          >
            <Icon name="sparkle" />
            {t`Draft an answer`}
          </AgentButton>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => {
              box.current?.focus();
              onChange({ text: limitation, accepted: true });
            }}
          >
            {t`It is a limitation`}
          </button>
          {group.length > 1 && (
            <button className="btn btn-ghost btn-sm" type="button" onClick={onApart}>
              {t`Answer each one apart`}
            </button>
          )}
        </div>
      </div>
    </details>
  );
}

/** The person answers the major concerns, with the agent's help and in their own name (reviewer-panel.html#answer). */
export function Answers({
  review,
  act,
}: {
  review: Review;
  act(work: () => Promise<unknown>): Promise<boolean>;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { name } = usePeople(review);
  const { id } = review;
  const round = review.rounds.at(-1) as Round;
  const major = round.concerns.filter(({ weight }) => weight === "major");
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(
    () => new Map(round.answers.map((one) => [one.concern, one])),
  );
  const [apart, setApart] = useState<ReadonlySet<string>>(new Set());
  const textOf = (concern: Concern) => answers.get(concern.id)?.text.trim() ?? "";
  // The ones that have different answers were answered one by one.
  const groups = together(major, review.subject.kind).flatMap((group) =>
    group.some((one) => apart.has(one.id) || textOf(one) !== textOf(group[0] as Concern))
      ? group.map((one) => [one])
      : [group],
  ) as [Concern, ...Concern[]][];
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  // What is written is kept as it is written: also when the person goes to another page.
  const unsaved = useRef<ReadonlyMap<string, Answer>>(undefined);
  const save = useCallback(() => {
    const now = unsaved.current;
    unsaved.current = undefined;
    if (now !== undefined)
      void act(() => bridge.request("reviews.answers.save", { id, answers: [...now.values()] }));
  }, [act, bridge, id]);
  const latest = useRef(save);
  latest.current = save;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const flush = () => {
      clearTimeout(timer.current);
      latest.current();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const shown = useRef(answers);
  /** Shows an answer and keeps it: at once, or a moment after the last key while the person types. */
  const keep = (group: readonly Concern[], next: Omit<Answer, "concern">, after: number) => {
    const now = new Map(shown.current);
    for (const { id: concern } of group) now.set(concern, { concern, ...next });
    shown.current = now;
    unsaved.current = now;
    setAnswers(now);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(), after);
  };
  const draft = async (group: readonly [Concern, ...Concern[]]) => {
    setDrafting(true);
    await act(async () => {
      const [concern, ...also] = group.map((one) => one.id) as [string, ...string[]];
      const { text } = await bridge.request("reviews.answers.draft", {
        id,
        concern,
        ...(also.length > 0 && { also }),
      });
      // What the person had written stays over it.
      const own = shown.current.get(concern)?.text.trim() ?? "";
      keep(group, { text: own === "" ? text : `${own}\n\n${text}` }, 0);
    });
    setDrafting(false);
  };
  const empty = groups.filter(([one]) => textOf(one) === "");
  const left = empty.length;
  const places = groups.length;
  const all = major.length;
  const minor = round.concerns.length - all;
  const reports = review.reports?.length ?? 0;
  return (
    <>
      <p>
        {round.number === 1 ? (
          <Trans>
            <Plural
              value={reports}
              one="The report is in:"
              _2="The two reports are in:"
              _3="The three reports are in:"
              _4="The four reports are in:"
              _5="The five reports are in:"
              other="The # reports are in:"
            />{" "}
            <b>
              <Plural value={all} one="# major concern" other="# major concerns" />
            </b>{" "}
            and <Plural value={minor} one="# minor one" other="# minor ones" />. Answer the major
            ones; each reviewer then reads your answer and the other reports.
          </Trans>
        ) : (
          <Trans>
            <b>
              <Plural
                value={all}
                one="# concern was still open."
                other="# concerns were still open."
              />
            </b>{" "}
            The reviewers see what changed since. Answer again; each reviewer then reads your
            answer.
          </Trans>
        )}
        {places < all && ` ${t`The ones that say the same are answered together.`}`}
      </p>
      <fieldset className="rp-concerns" aria-label={t`Major concerns`}>
        {groups.map((group) => (
          <ConcernToAnswer
            key={group[0].id}
            group={group}
            round={round}
            name={name}
            answer={answers.get(group[0].id)}
            opened={group[0].id === empty[0]?.[0].id}
            busy={drafting || sending}
            onChange={(next) => keep(group, next, next.accepted === true ? 0 : SAVE_AFTER)}
            onDraft={() => void draft(group)}
            onApart={() => setApart(new Set([...apart, ...group.map((one) => one.id)]))}
          />
        ))}
      </fieldset>
      <div className="msg-actions rp-end">
        <AgentButton
          className="btn btn-primary"
          id="rp-send"
          disabled={sending || drafting}
          onClick={async () => {
            clearTimeout(timer.current);
            unsaved.current = undefined;
            setSending(true);
            const sent = await act(() =>
              bridge.request("reviews.answers.send", { id, answers: [...answers.values()] }),
            );
            if (!sent) setSending(false);
          }}
        >
          {t`Send the answers`}
        </AgentButton>
        <span className="meta" id="rp-left" role="status">
          {drafting
            ? t`Drafting an answer…`
            : left === 0
              ? t`All of them have an answer.`
              : t`${left} of ${places} without an answer. They will be sent as not answered.`}
        </span>
      </div>
      <MinorFold concerns={round.concerns} />
      <EvidenceFold round={round} opened={false} />
      <ReportsFold review={review} />
      <DetailsFold review={review} />
    </>
  );
}
