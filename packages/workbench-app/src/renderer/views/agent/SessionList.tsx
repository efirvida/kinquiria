import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { KeyboardEvent, ReactNode } from "react";
import { reviewHref } from "../../route";
import { Fold } from "../../ui/Fold";
import { rowTo } from "../../ui/roving";
import { sessionWhen } from "../../ui/when";
import { isUnderWay, type ReviewRow } from "./review/review-model";
import type { Session } from "./types";

/** What a row says under its title: that it waits for the person or works, else what it is about. */
function Under({ session }: { session: Session }): ReactNode {
  const found = session.run?.found;
  if (session.state === "needs_you" || session.state === "working")
    return (
      <span className="sess-run">
        <span className="adot" aria-hidden="true" />
        {session.state === "working" ? <Trans>Working</Trans> : <Trans>Waiting for you</Trans>}
      </span>
    );
  if (session.state === "error") return <Trans>It stopped with an error</Trans>;
  if (session.outside !== undefined) return <Trans>From its own window</Trans>;
  if (session.grounded !== undefined) return <Trans>Only from your sources</Trans>;
  return found === undefined ? null : <Trans>{found} found</Trans>;
}

/** What a review waits for, or what it left. */
function UnderReview({ review }: { review: ReviewRow }): ReactNode {
  const left = review.toAnswer ?? 0;
  const waits =
    review.step !== "answers" ? undefined : left === 0 ? (
      <Trans>Waiting for your answers</Trans>
    ) : (
      <Plural value={left} one="# concern to answer" other="# concerns to answer" />
    );
  if (waits !== undefined || isUnderWay(review.step))
    return (
      <span className="sess-run">
        <span className="adot" aria-hidden="true" />
        {waits ?? (review.running ? <Trans>Reading</Trans> : <Trans>Stopped before its end</Trans>)}
      </span>
    );
  if (review.step === "cancelled") return <Trans>Cancelled</Trans>;
  return review.open === undefined || review.open === 0 ? (
    <Trans>Nothing open</Trans>
  ) : (
    <Plural value={review.open} one="# concern open" other="# concerns open" />
  );
}

interface Row {
  readonly id: string;
  readonly title: string;
  readonly when: string;
  readonly under: ReactNode;
  readonly current: boolean;
  open(): void;
}

/** The conversations of the project and its reviews, the newest first, in one fold for each kind there is (agent-sidepanel.js). */
export function SessionList({
  sessions,
  reviews,
  selected,
  onSelect,
}: {
  sessions: readonly Session[];
  /** The newest first; one that is only being set up is not listed. */
  reviews: readonly ReviewRow[];
  /** The session or the review on screen. */
  selected: string | undefined;
  onSelect(id: string): void;
}) {
  const { t } = useLingui();
  const newest = [...sessions].reverse();
  const rowOf = (session: Session): Row => ({
    id: session.id,
    title: session.title,
    when: session.createdAt,
    under: <Under session={session} />,
    current: session.id === selected,
    open: () => onSelect(session.id),
  });
  // A session that an earlier version kept as one about code is a conversation like the others (ADR-0077).
  const groups = [
    {
      label: t`Research`,
      list: t`Research sessions`,
      rows: newest.filter((session) => session.kind !== "literature").map(rowOf),
    },
    {
      label: t`Literature searches`,
      list: t`Literature searches`,
      rows: newest.filter((session) => session.kind === "literature").map(rowOf),
    },
    {
      label: t`Reviews`,
      list: t`Reviews`,
      rows: reviews
        .filter(({ step }) => step !== "draft")
        .map(
          (review): Row => ({
            id: review.id,
            title: review.subject.title,
            when: review.updatedAt,
            under: <UnderReview review={review} />,
            current: review.id === selected,
            open: () => {
              window.location.hash = reviewHref(review.id);
            },
          }),
        ),
    },
  ].filter((group) => group.rows.length > 0);
  if (groups.length === 0)
    return (
      <p className="panel-empty">
        <Trans>Your conversations with the agent are listed here.</Trans>
      </p>
    );
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".sess")];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const to = at < 0 ? undefined : rowTo(event.key, at, rows.length);
    if (to === undefined) return;
    event.preventDefault();
    rows[to]?.focus();
  };
  return groups.map((group) => (
    <Fold
      key={group.list}
      className="panel-section is-folded sess-group"
      label={group.label}
      end={<span className="count">{group.rows.length}</span>}
      opened
    >
      <div className="sess-list" role="listbox" aria-label={group.list} onKeyDown={onKeyDown}>
        {group.rows.map((row) => (
          <button
            key={row.id}
            className="sess"
            type="button"
            role="option"
            aria-selected={row.current}
            title={row.title}
            onClick={row.open}
          >
            <span className="sess-title">{row.title}</span>
            <span className="sess-when">{sessionWhen(row.when)}</span>
            <span className="sess-sub">
              <span>{row.under}</span>
            </span>
          </button>
        ))}
      </div>
    </Fold>
  ));
}
