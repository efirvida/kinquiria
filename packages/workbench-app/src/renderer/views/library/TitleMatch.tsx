import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { authorsText } from "./library-import";
import { providerName } from "./types";

/** A work a source found by a title, and what it has in common with what the person has. */
export interface FoundWork {
  readonly title: string;
  readonly doi: string;
  readonly authors?: readonly string[] | undefined;
  readonly year?: string | undefined;
  readonly venue?: string | undefined;
  /** Absent when one of the two does not say. */
  readonly sameTitle?: boolean | undefined;
  readonly sameAuthor?: boolean | undefined;
  readonly sameYear?: boolean | undefined;
}

const lineOf = ({ authors, year, venue }: FoundWork) =>
  [authorsText(authors), year, venue].filter((part) => (part ?? "") !== "").join(" · ");

/** What is the same, then what is not: "Same title and author. The year is another." */
function useLikeness() {
  const { t } = useLingui();
  return ({ sameTitle: title, sameAuthor: author, sameYear: year }: FoundWork): string => {
    const same = title
      ? author
        ? year
          ? t`Same title, author and year.`
          : t`Same title and author.`
        : year
          ? t`Same title and year.`
          : t`Same title.`
      : author
        ? year
          ? t`Same author and year.`
          : t`Same author.`
        : year
          ? t`Same year.`
          : "";
    return [
      same,
      title === false && t`The title is alike, not the same.`,
      author === false && t`The author is another.`,
      year === false && t`The year is another.`,
    ]
      .filter((part) => part !== false && part !== "")
      .join(" ");
  };
}

/** Sends an answer once, and says why it was refused. */
function useAnswer(answer: (doi: string | undefined) => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  return {
    busy,
    failed: failed !== undefined && (
      <p className="lb-prop-text" role="alert">
        {failed}
      </p>
    ),
    say: async (doi: string | undefined) => {
      setBusy(true);
      setFailed(undefined);
      try {
        await answer(doi);
      } catch (failure) {
        setFailed(messageOf(failure));
      }
      setBusy(false);
    },
  };
}

function Card({
  name,
  head,
  when,
  children,
}: {
  name: string;
  head: string;
  when?: string;
  children: ReactNode;
}) {
  return (
    <article className="proposal lb-app-proposal" aria-label={name}>
      <div className="proposal-head">
        <Icon name="help-circle" />
        <span className="label">{head}</span>
        {when !== undefined && <span className="when">{when}</span>}
      </div>
      {children}
    </article>
  );
}

/** One work found by its title (imports-inbox.html `#match`, library.html `#doi`): it is this one, or it is not. */
export function TitleMatch({
  work,
  by,
  when,
  readOnly = false,
  onAnswer,
}: {
  work: FoundWork;
  /** Who found it. */
  by: string;
  when?: string;
  readOnly?: boolean;
  /** The DOI of the work, or nothing when it is not this one. */
  onAnswer(doi: string | undefined): Promise<unknown>;
}) {
  const { t } = useLingui();
  const likeness = useLikeness();
  const { busy, failed, say } = useAnswer(onAnswer);
  const who = providerName(by);
  return (
    <Card
      name={t`Title match`}
      head={t`Is it this work?`}
      {...(when === undefined ? {} : { when })}
    >
      <p className="lb-found-t">
        <b>{work.title}</b>
      </p>
      <p className="meta">
        {lineOf(work)}
        <br />
        {work.doi}
      </p>
      <p className="lb-prop-text">
        {likeness(work)} {t`Found by ${who}.`}
        {readOnly && ` ${t`This library is read-only: the decision is made where it is kept.`}`}
      </p>
      <div className="card-actions">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={busy || readOnly}
          onClick={() => void say(work.doi)}
        >
          <Icon name="check" />
          <Trans>Accept</Trans>
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy || readOnly}
          onClick={() => void say(undefined)}
        >
          <Trans>Reject</Trans>
        </button>
      </div>
      {failed}
    </Card>
  );
}

/** Several works a file could be (folder-import.html): one of them, or none, and the file stays as a work of its own. */
export function WhichWork({
  works,
  onAnswer,
}: {
  works: readonly FoundWork[];
  /** The DOI of the work, or nothing when it is none of them. */
  onAnswer(doi: string | undefined): Promise<unknown>;
}) {
  const { t } = useLingui();
  const { busy, failed, say } = useAnswer(onAnswer);
  return (
    <Card name={t`Which work is it?`} head={t`Which work is it?`}>
      <ul className="cands" aria-label={t`Works that could be this file`}>
        {works.map((work) => (
          <li key={work.doi}>
            <b>{work.title}</b>
            <p className="meta">
              {lineOf(work)}
              <br />
              {work.doi}
            </p>
            <button
              className="btn btn-sm cand-pick"
              type="button"
              disabled={busy}
              onClick={() => void say(work.doi)}
            >
              <Trans>It is this one</Trans>
            </button>
          </li>
        ))}
      </ul>
      <button
        className="btn btn-sm btn-ghost"
        type="button"
        disabled={busy}
        onClick={() => void say(undefined)}
      >
        <Trans>Neither: keep it as a new work</Trans>
      </button>
      {failed}
    </Card>
  );
}
