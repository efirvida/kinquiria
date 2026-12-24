import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { Menu, type MenuPoint } from "../../ui/Menu";
import { isStale, type Suggestion } from "./suggestion";
import type { Review, ReviewItem } from "./useReview";

/** The words that go struck through, and the words that come after them. */
const Diff = ({ suggestion: { removed, added } }: { suggestion: Suggestion }) => (
  <div className="diff">
    {removed.trim() !== "" && (
      <>
        <del className="tc by-agent">{removed.trim()}</del>{" "}
      </>
    )}
    {added.trim() !== "" && <ins className="tc by-agent">{added.trim()}</ins>}
  </div>
);

/** What was just decided, and the way back. */
function Done({ item, review }: { item: ReviewItem; review: Review }) {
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
          disabled={review.busy === item.proposal.id}
          onClick={() => review.undo(item.proposal.id)}
        >
          <Trans>Undo</Trans>
        </button>
      </p>
      {item.failure !== undefined && <Failure text={item.failure} />}
    </>
  );
}

const Failure = ({ text }: { text: string }) => (
  <p className="rv-check is-warn" role="alert">
    <Icon name="alert" />
    <span>{text}</span>
  </p>
);

/** The Review tab of the dock (files-manuscript.html #review): the agent's suggestions for the open file, decided with one press. */
export function ReviewPanel({ review, onGo }: { review: Review; onGo(item: ReviewItem): void }) {
  const { t } = useLingui();
  const list = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ item: ReviewItem; at: MenuPoint; opener: HTMLElement }>();
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    if (event.target !== event.currentTarget) return;
    const cards = [...(list.current?.querySelectorAll<HTMLElement>(".rv") ?? [])];
    const at = cards.indexOf(event.currentTarget);
    if (event.key === "Enter") review.select(id);
    else if (event.key === "ArrowDown") cards[at + 1]?.focus();
    else if (event.key === "ArrowUp") cards[at - 1]?.focus();
    else return;
    event.preventDefault();
  };
  return (
    <div style={{ display: "contents" }} ref={list}>
      {review.error !== undefined && <Failure text={review.error} />}
      {review.items.map((item) => {
        const { proposal, suggestion } = item;
        const { id } = proposal;
        if (item.decided !== undefined) return <Done key={id} item={item} review={review} />;
        const stale = isStale(proposal);
        const current = id === review.current;
        const line = suggestion.at?.line;
        const busy = review.busy === id;
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: Enter does the same (`onKeyDown`).
          <article
            key={id}
            className={current ? "proposal rv is-current" : "proposal rv"}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a card is chosen with the keyboard, as the mockup draws it.
            tabIndex={0}
            aria-current={current || undefined}
            aria-label={
              stale
                ? t`A suggestion of the agent for an older text`
                : suggestion.removed.trim() === ""
                  ? t`The agent suggests a sentence`
                  : t`The agent suggests a change`
            }
            onClick={() => review.select(id)}
            onKeyDown={(event) => onKeyDown(event, id)}
            onContextMenu={(event) => {
              event.preventDefault();
              review.select(id);
              setMenu({
                item,
                at: { x: event.clientX, y: event.clientY },
                opener: event.currentTarget,
              });
            }}
          >
            <div className="proposal-head">
              <Icon name="sparkle" className="ico-agent" />
              <span className="label">
                <Trans>The agent suggests</Trans>
              </span>
              {line !== undefined && (
                <span className="when">
                  <Trans>line {line}</Trans>
                </span>
              )}
            </div>
            <Diff suggestion={suggestion} />
            {proposal.rationale !== undefined && !stale && (
              <p className="rv-check">
                <Icon name="list-checks" />
                <span>{proposal.rationale}</span>
              </p>
            )}
            {stale && (
              <p className="rv-check is-warn">
                <Icon name="alert" />
                <span>
                  <Trans>
                    <b>Out of date:</b> the file changed after this suggestion, so it cannot be
                    accepted as it is.
                  </Trans>
                </span>
              </p>
            )}
            {item.failure !== undefined && <Failure text={item.failure} />}
            <div className="card-actions">
              {!stale && (
                <button
                  className="btn btn-sm btn-primary"
                  type="button"
                  disabled={busy}
                  onClick={() => review.decide(id, "accept")}
                >
                  <Trans>Accept</Trans>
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
            </div>
          </article>
        );
      })}
      {menu && (
        <Menu
          label={t`Review`}
          at={menu.at}
          rows={[
            ...(isStale(menu.item.proposal)
              ? []
              : [
                  {
                    label: t`Accept`,
                    run: () => review.decide(menu.item.proposal.id, "accept"),
                  },
                ]),
            { label: t`Reject`, run: () => review.decide(menu.item.proposal.id, "reject") },
            {
              label: t`Go to its place`,
              ...(menu.item.suggestion.at === undefined
                ? { reason: t`Its words are not in the text any more.` }
                : { run: () => onGo(menu.item) }),
            },
            {
              label: t`Copy the text`,
              run: () => void copyText(menu.item.suggestion.added.trim()),
            },
          ]}
          onClose={(refocus) => {
            const { opener } = menu;
            setMenu(undefined);
            if (refocus) opener.focus();
          }}
        />
      )}
    </div>
  );
}

/** A sentence the agent adds, drawn between two lines of the text and in no line of the file (files-manuscript.html `.ms-ghost`). */
export function Ghost({ item, review }: { item: ReviewItem; review: Review }) {
  const { t } = useLingui();
  const { id } = item.proposal;
  const line = item.suggestion.at?.line ?? 0;
  const busy = review.busy === id;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the suggestion as a group.
    <div
      className="ms-ghost"
      role="group"
      aria-label={t`The agent suggests a sentence after line ${line}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: its buttons are drawn when it has the focus, so the keyboard reaches it first.
      tabIndex={0}
      onFocus={() => review.select(id)}
    >
      <p className="ms-ghost-head">
        <Icon name="sparkle" className="ico-agent" />
        <span>
          <Trans>The agent suggests</Trans>
        </span>
        <span className="card-actions">
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={busy}
            onClick={() => review.decide(id, "accept")}
          >
            <Trans>Accept</Trans>
          </button>
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => review.decide(id, "reject")}
          >
            <Trans>Reject</Trans>
          </button>
        </span>
      </p>
      <p className="ms-ghost-text">{item.suggestion.added.trim()}</p>
    </div>
  );
}
