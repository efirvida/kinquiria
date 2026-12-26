import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { AgentButton } from "../../ui/AgentModel";
import { copyText } from "../../ui/clipboard";
import { ProposalHead, SuggestionCheck, WordDiff } from "../../ui/Diff";
import { Icon } from "../../ui/Icon";
import { languageName } from "../../ui/language";
import { changesInWords, repeatsInWords } from "./invariants";
import { initialsOf } from "./people";
import { Card, type CardActs, Failure } from "./ReviewCard";
import { isSentence, isStale } from "./suggestion";
import type { Review, SuggestionItem } from "./useReview";
import { Writing } from "./Writing";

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

/** What the application checked of a suggestion of the agent, and what is wrong with one that cannot be accepted. */
export function SuggestionChecks({
  proposal,
  near,
}: {
  proposal: SuggestionItem["proposal"];
  /** The line where its words were changed, when that can be told. */
  near?: number | undefined;
}) {
  const { rationale, invariants, asked, blocked, repeats } = proposal;
  if (isStale(proposal))
    return (
      <SuggestionCheck icon="alert" warn>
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
      </SuggestionCheck>
    );
  // Words of a source block it also when the person asked for the rest of what it changes (ADR-0080 decision 6).
  const changes = [
    blocked && asked !== undefined ? "" : changesInWords(invariants ?? []),
    repeatsInWords(repeats ?? []),
  ]
    .filter((said) => said !== "")
    .join(", ");
  return (
    <>
      {rationale !== undefined && <SuggestionCheck icon="list-checks">{rationale}</SuggestionCheck>}
      {blocked ? (
        <SuggestionCheck icon="alert" warn>
          <Trans>
            <b>Blocked:</b> {changes}. Copy the words you want by hand.
          </Trans>
        </SuggestionCheck>
      ) : invariants === undefined ? null : invariants.length === 0 ? (
        <SuggestionCheck icon="check">
          <Trans>Checked: citations, numbers and formulas did not change.</Trans>
        </SuggestionCheck>
      ) : (
        <SuggestionCheck icon="check">
          <Trans>
            <b>You asked for this:</b> “{asked}”. Checked: {changes}, and nothing else of the
            citations, numbers and formulas.
          </Trans>
        </SuggestionCheck>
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
  const { t, i18n } = useLingui();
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
  const { change } = proposal;
  /** The person's paragraph in another language: the two texts, and not the words that differ, which are all of them. */
  const translated =
    proposal.language === undefined || change.type !== "replace"
      ? undefined
      : { into: languageName(proposal.language, i18n.locale), ...change };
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
                : translated
                  ? t`The agent suggests this paragraph in ${translated.into}`
                  : isSentence(suggestion)
                    ? t`The agent suggests a sentence`
                    : t`The agent suggests a change`
      }
    >
      <ProposalHead
        {...(person
          ? {
              who: (
                <span className="avatar avatar-sm" aria-hidden="true">
                  {initialsOf(by.name)}
                </span>
              ),
            }
          : {})}
        end={<When line={suggestion.at?.line ?? suggestion.near} />}
      >
        {own ? (
          <Trans>You suggest</Trans>
        ) : person ? (
          <Trans>{name} suggests</Trans>
        ) : translated ? (
          <Trans>The agent suggests, in {translated.into}</Trans>
        ) : (
          <Trans>The agent suggests</Trans>
        )}
      </ProposalHead>
      {translated ? (
        <div className="ms-pair">
          <div>
            <h4>
              <Trans>Your text</Trans>
            </h4>
            <p>{translated.quote}</p>
          </div>
          <div>
            <h4>{translated.into}</h4>
            <p lang={proposal.language}>{translated.replacement}</p>
          </div>
        </div>
      ) : (
        <WordDiff removed={suggestion.removed} added={suggestion.added} by={colour} />
      )}
      <SuggestionChecks proposal={proposal} near={suggestion.near} />
      {translated && !stale && !blocked && (
        <SuggestionCheck icon="info">
          <Trans>Your own text is kept beside it.</Trans>
        </SuggestionCheck>
      )}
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
        {!stale && !blocked && !review.copy && (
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
          <AgentButton className="btn btn-sm" disabled={busy} onClick={() => onAgain(item)}>
            <Trans>Suggest again</Trans>
          </AgentButton>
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
          {review.copy ? <Trans>Take back</Trans> : <Trans>Reject</Trans>}
        </button>
        {!stale && !blocked && !own && (
          <AgentButton
            className="btn btn-sm btn-ghost"
            data-act="discuss"
            aria-expanded={answer !== undefined || undefined}
            onClick={() => (answer === undefined ? setAnswer("") : send())}
          >
            <Trans>Discuss</Trans>
          </AgentButton>
        )}
        {answer !== undefined && <span className="meta">Ctrl+Enter</span>}
      </div>
    </Card>
  );
}

/** `page`: of the PDF a note was written on. */
export const When = ({ line, page }: { line: number | undefined; page?: number | undefined }) =>
  line === undefined ? null : (
    <span className="when">
      {page === undefined ? (
        <Trans>line {line}</Trans>
      ) : (
        <Trans>
          line {line}, page {page}
        </Trans>
      )}
    </span>
  );
