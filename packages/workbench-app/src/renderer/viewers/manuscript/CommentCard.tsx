import { Trans, useLingui } from "@lingui/react/macro";
import { useImperativeHandle, useState } from "react";
import { noteHref } from "../../route";
import { useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { relativeTime } from "../../ui/relativeTime";
import { KIND_NAMES } from "./commentKinds";
import { initialsOf } from "./people";
import { Card, type CardActs, Failure } from "./ReviewCard";
import { When } from "./SuggestionCard";
import type { CommentItem, Review } from "./useReview";
import { asksAgent, Writing } from "./Writing";

export interface CommentCardHandle {
  reply(): void;
}

/** What somebody said of some words of the text, and the answers. */
export function CommentCard({
  item,
  review,
  acts,
  handle,
  onSay,
  onAsk,
  onPlace,
}: {
  item: CommentItem;
  review: Review;
  acts: CardActs;
  handle(card: CommentCardHandle | null): void;
  /** What was just done, for the status bar. */
  onSay(text: string): void;
  /** An answer mentions the agent. */
  onAsk(item: CommentItem, text: string): void;
  onPlace(item: CommentItem): void;
}) {
  const { t, i18n } = useLingui();
  const [answer, setAnswer] = useState<string>();
  const { id, comment, at } = item;
  const { people } = review;
  const hasModel = useHasModel();
  const { resolved, printed, note } = comment;
  const noPlace = at === undefined;
  /** A note of a PDF whose words were not found has lost nothing: it has a page and no place yet. */
  const lost = noPlace && comment.anchor.exact !== "";
  const { page = 0, on } = printed ?? {};
  const onPage = on === undefined ? t`page ${page}` : t`page ${page}, on ${on}`;
  const busy = review.busy === id;
  const name = comment.byYou ? t`You` : comment.by;
  const reply = () => setAnswer((now) => now ?? "");
  useImperativeHandle(handle, () => ({ reply }));
  const send = async () => {
    const text = answer?.trim();
    if (!text || busy) return;
    if (!(await review.reply(id, text))) return;
    setAnswer(undefined);
    if (asksAgent(text)) onAsk(item, text);
  };
  const resolve = async () => {
    if (await review.resolve(id, true)) onSay(t`Resolved. It is still in Show, Resolved.`);
  };
  const waitsForAgent =
    hasModel && resolved === undefined && asksAgent((comment.answers.at(-1) ?? comment).text);
  return (
    <Card
      id={id}
      acts={acts}
      className={`comment rv ${people.colour(comment)}${noPlace ? " is-orphaned" : ""}`}
      current={review.current === id}
      label={lost ? t`Comment by ${name}, its place was lost` : t`Comment by ${name}`}
      onKey={(event) => {
        if (resolved !== undefined || note !== undefined) return false;
        if (event.key === "Enter" && event.ctrlKey && !review.copy) void resolve();
        else if (event.key.toLowerCase() === "r" && !event.ctrlKey && !event.altKey) reply();
        else return false;
        return true;
      }}
    >
      <header className="comment-head">
        <span className="avatar avatar-sm" aria-hidden="true">
          {initialsOf(comment.by)}
        </span>
        <span className="who">{name}</span>
        {comment.kind !== "comment" && (
          <span className="tag">{i18n._(KIND_NAMES[comment.kind])}</span>
        )}
        {lost && (
          <span className="orphan-flag">
            <Icon name="link-off" />
            <Trans>Lost its place</Trans>
          </span>
        )}
        {note !== undefined && (
          <span className="chip">
            <Icon name="lock" />
            <Trans>Only you</Trans>
          </span>
        )}
        {at !== undefined ? (
          <When line={at.line} page={printed?.page} />
        ) : (
          <span className="when">{lost ? relativeTime(comment.at) : onPage}</span>
        )}
      </header>
      {comment.words !== "" && <blockquote className="quote">{comment.words}</blockquote>}
      <div className="thread">
        <div className="thread-item">
          {(printed?.struck || comment.text === "") && (
            <p className="meta">
              {printed?.struck ? <Trans>Struck out</Trans> : <Trans>Marked, with no words</Trans>}
            </p>
          )}
          {comment.text !== "" && <p>{comment.text}</p>}
        </div>
        {comment.answers.map((one) => (
          <div className="thread-item" key={one.id}>
            <p>
              <span className={`who ${people.colour(one)}`} style={{ color: "var(--tc)" }}>
                {one.byYou ? t`You` : one.by}
              </span>{" "}
              {one.text}
            </p>
          </div>
        ))}
      </div>
      {lost && resolved === undefined && (
        <p className="rv-check">
          <Icon name="info" />
          <span>
            <Trans>The text was changed and these words are no longer in it.</Trans>
          </span>
        </p>
      )}
      {waitsForAgent && (
        <p className="rv-check">
          <Icon name="sparkle" className="ico-agent" />
          <span>
            <Trans>The agent was asked. Its answer comes here as a suggestion.</Trans>
          </span>
        </p>
      )}
      {item.failure !== undefined && <Failure text={item.failure} />}
      {answer !== undefined && (
        <Writing
          className=" ms-reply"
          rows={2}
          text={answer}
          onText={setAnswer}
          names={people.names}
          label={t`Your answer`}
          placeholder={
            hasModel ? t`Write an answer. @ mentions a person or the agent.` : t`Write an answer.`
          }
          onSend={() => void send()}
          onCancel={() => setAnswer(undefined)}
        />
      )}
      <div className="card-actions">
        {resolved !== undefined ? (
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => void review.resolve(id, false)}
          >
            <Trans>Open again</Trans>
          </button>
        ) : (
          <>
            {noPlace ? (
              <button className="btn btn-sm" type="button" onClick={() => onPlace(item)}>
                <Trans>Choose its place…</Trans>
              </button>
            ) : note !== undefined ? null : (
              <button
                className="btn btn-sm"
                type="button"
                disabled={busy}
                onClick={() => (answer === undefined ? reply() : void send())}
              >
                <Trans>Reply</Trans>
              </button>
            )}
            {note !== undefined && (
              <a className="btn btn-sm btn-ghost" href={noteHref(note)}>
                <Trans>Open in Notes</Trans>
              </a>
            )}
            {!review.copy && note === undefined && (
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                disabled={busy}
                onClick={() => void resolve()}
              >
                <Trans>Resolve</Trans>
              </button>
            )}
            {answer !== undefined && <span className="meta">Ctrl+Enter</span>}
          </>
        )}
      </div>
    </Card>
  );
}
