import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { changesInWords } from "./invariants";
import { initialsOf } from "./people";
import { Card, type CardActs, Failure } from "./ReviewCard";
import { isSentence, isStale, type Suggestion } from "./suggestion";
import type { Review, SuggestionItem } from "./useReview";
import { Writing } from "./Writing";

/** The words that go struck through, and the words that come after them. */
const Diff = ({ suggestion: { removed, added }, by }: { suggestion: Suggestion; by: string }) => (
  <div className="diff">
    {removed.trim() !== "" && (
      <>
        <del className={`tc ${by}`}>{removed.trim()}</del>{" "}
      </>
    )}
    {added.trim() !== "" && <ins className={`tc ${by}`}>{added.trim()}</ins>}
  </div>
);

/** What was just decided, and the way back. */
export function Done({ item, review }: { item: SuggestionItem; review: Review }) {
  const undo = useRef<HTMLButtonElement>(null);
  // The card that had the focus is gone: its place in the list keeps it.
  useEffect(() => {
    if (document.activeElement === document.body) undo.current?.focus();
  }, []);
  const accepted = item.decided === "accept";
  return (
    <>
      <p className="rv-done" role="status">
        <Icon name={accepted ? "check" : "x"} />
        <span>
          {accepted ? (
            <Trans>Accepted. It is in the text now.</Trans>
          ) : (
            <Trans>Rejected. The text did not change.</Trans>
          )}
        </span>
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          ref={undo}
          disabled={review.busy === item.id}
          onClick={() => review.undo(item.id)}
        >
          <Trans>Undo</Trans>
        </button>
      </p>
      {item.failure !== undefined && <Failure text={item.failure} />}
    </>
  );
}

const Check = ({
  icon,
  warn = false,
  children,
}: {
  icon: "check" | "list-checks" | "alert";
  warn?: boolean;
  children: ReactNode;
}) => (
  <p className={warn ? "rv-check is-warn" : "rv-check"}>
    <Icon name={icon} />
    <span>{children}</span>
  </p>
);

/** What the application checked of a suggestion of the agent, and what is wrong with one that cannot be accepted. */
function Checks({ item: { proposal, suggestion } }: { item: SuggestionItem }) {
  const { rationale, invariants, asked, blocked } = proposal;
  const { near } = suggestion;
  if (isStale(proposal))
    return (
      <Check icon="alert" warn>
        {near === undefined ? (
          <Trans>
            <b>Out of date:</b> the text changed after this suggestion, so it cannot be accepted as
            it is.
          </Trans>
        ) : (
          <Trans>
            <b>Out of date:</b> line {near} changed after this suggestion, so it cannot be accepted
            as it is.
          </Trans>
        )}
      </Check>
    );
  const changes = changesInWords(invariants ?? []);
  return (
    <>
      {rationale !== undefined && <Check icon="list-checks">{rationale}</Check>}
      {blocked ? (
        <Check icon="alert" warn>
          <Trans>
            <b>Blocked:</b> {changes}. Copy the words you want by hand.
          </Trans>
        </Check>
      ) : invariants === undefined ? null : invariants.length === 0 ? (
        <Check icon="check">
          <Trans>Checked: citations, numbers and formulas did not change.</Trans>
        </Check>
      ) : (
        <Check icon="check">
          <Trans>
            <b>You asked for this:</b> “{asked}”. Checked: {changes}, and nothing else of the
            citations, numbers and formulas.
          </Trans>
        </Check>
      )}
    </>
  );
}

/** A suggestion of the agent or of a person that waits for a decision, or that cannot have one. */
export function SuggestionCard({
  item,
  review,
  acts,
  onDiscuss,
  onAgain,
}: {
  item: SuggestionItem;
  review: Review;
  acts: CardActs;
  /** The person says what to change, and the agent answers with a new suggestion. */
  onDiscuss(item: SuggestionItem, text: string): void;
  onAgain(item: SuggestionItem): void;
}) {
  const { t } = useLingui();
  const [answer, setAnswer] = useState<string>();
  const { id, proposal, suggestion } = item;
  const { by, blocked } = proposal;
  const person = by.kind === "person";
  const own = by.byYou === true;
  const stale = isStale(proposal);
  const colour = person ? review.people.colour({ by: by.name, byYou: by.byYou }) : "by-agent";
  const busy = review.busy === id;
  const send = () => {
    if (!answer?.trim()) return;
    onDiscuss(item, answer.trim());
    setAnswer(undefined);
  };
  const { name } = by;
  return (
    <Card
      id={id}
      acts={acts}
      className={person ? `proposal rv is-person ${colour}` : "proposal rv"}
      current={review.current === id}
      label={
        own
          ? t`You suggest a change`
          : person
            ? t`${name} suggests a change`
            : blocked
              ? t`A blocked suggestion of the agent`
              : stale
                ? t`A suggestion of the agent for an older text`
                : isSentence(suggestion)
                  ? t`The agent suggests a sentence`
                  : t`The agent suggests a change`
      }
    >
      <div className="proposal-head">
        {person ? (
          <span className="avatar avatar-sm" aria-hidden="true">
            {initialsOf(by.name)}
          </span>
        ) : (
          <Icon name="sparkle" className="ico-agent" />
        )}
        <span className="label">
          {own ? (
            <Trans>You suggest</Trans>
          ) : person ? (
            <Trans>{name} suggests</Trans>
          ) : (
            <Trans>The agent suggests</Trans>
          )}
        </span>
        <When line={suggestion.at?.line ?? suggestion.near} />
      </div>
      <Diff suggestion={suggestion} by={colour} />
      <Checks item={item} />
      {item.failure !== undefined && <Failure text={item.failure} />}
      {answer !== undefined && (
        <Writing
          className=" ms-reply"
          rows={2}
          text={answer}
          onText={setAnswer}
          label={t`Your answer`}
          placeholder={t`Say what to change. The agent answers with a new suggestion.`}
          onSend={send}
          onCancel={() => setAnswer(undefined)}
        />
      )}
      <div className="card-actions">
        {!stale && !blocked && (
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={busy}
            onClick={() => review.decide(id, "accept")}
          >
            <Trans>Accept</Trans>
          </button>
        )}
        {stale && !person && (
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => onAgain(item)}
          >
            <Trans>Suggest again</Trans>
          </button>
        )}
        {(blocked || (stale && person)) && (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => void copyText(suggestion.added.trim())}
          >
            <Trans>Copy the text</Trans>
          </button>
        )}
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy}
          onClick={() => review.decide(id, "reject")}
        >
          <Trans>Reject</Trans>
        </button>
        {!stale && !blocked && !own && (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            data-act="discuss"
            aria-expanded={answer !== undefined || undefined}
            onClick={() => (answer === undefined ? setAnswer("") : send())}
          >
            <Trans>Discuss</Trans>
          </button>
        )}
        {answer !== undefined && <span className="meta">Ctrl+Enter</span>}
      </div>
    </Card>
  );
}

export const When = ({ line }: { line: number | undefined }) =>
  line === undefined ? null : (
    <span className="when">
      <Trans>line {line}</Trans>
    </span>
  );
