import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBridge } from "../../../bridge/bridge";
import { AgentButton } from "../../../ui/AgentModel";
import { Icon } from "../../../ui/Icon";
import { DetailsFold, EvidenceFold, MinorFold, PointsAt, ReportsFold, usePeople } from "./pieces";
import type { Concern, Review, Round } from "./review-model";

type Answer = Round["answers"][number];
const SAVE_AFTER = 700;

/** One major concern, with the box where the person answers it. */
function ConcernToAnswer({
  concern,
  round,
  by,
  answer,
  opened,
  busy,
  onChange,
  onDraft,
}: {
  concern: Concern;
  round: Round;
  by: string;
  answer: Answer | undefined;
  opened: boolean;
  busy: boolean;
  onChange(next: Answer): void;
  onDraft(): void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(opened);
  const box = useRef<HTMLTextAreaElement>(null);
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
        <p>{concern.why}</p>
        <p>
          <Trans>
            <b>What would settle it:</b> {concern.settles}
          </Trans>
        </p>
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
            onChange({ concern: concern.id, text: event.target.value })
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
              onChange({ concern: concern.id, text: limitation, accepted: true });
            }}
          >
            {t`It is a limitation`}
          </button>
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
  const keep = (next: Answer, after: number) => {
    const now = new Map(shown.current).set(next.concern, next);
    shown.current = now;
    unsaved.current = now;
    setAnswers(now);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(), after);
  };
  const draft = async (concern: string) => {
    setDrafting(true);
    await act(async () => {
      const { text } = await bridge.request("reviews.answers.draft", { id, concern });
      // What the person had written stays over it.
      const own = shown.current.get(concern)?.text.trim() ?? "";
      keep({ concern, text: own === "" ? text : `${own}\n\n${text}` }, 0);
    });
    setDrafting(false);
  };
  const empty = major.filter((one) => (answers.get(one.id)?.text.trim() ?? "") === "");
  const left = empty.length;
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
      </p>
      <fieldset className="rp-concerns" aria-label={t`Major concerns`}>
        {major.map((concern) => (
          <ConcernToAnswer
            key={concern.id}
            concern={concern}
            round={round}
            by={name(concern.raisedBy)}
            answer={answers.get(concern.id)}
            opened={concern.id === empty[0]?.id}
            busy={drafting || sending}
            onChange={(next) => keep(next, next.accepted === true ? 0 : SAVE_AFTER)}
            onDraft={() => void draft(concern.id)}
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
              : t`${left} of ${all} without an answer. They will be sent as not answered.`}
        </span>
      </div>
      <MinorFold concerns={round.concerns} />
      <EvidenceFold round={round} opened={false} />
      <ReportsFold review={review} />
      <DetailsFold review={review} />
    </>
  );
}
