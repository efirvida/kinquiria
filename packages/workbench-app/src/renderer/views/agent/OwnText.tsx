import { Trans } from "@lingui/react/macro";
import { Fragment, type ReactNode } from "react";
import { goReference, HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { CITE_PREFIX, MarkdownText } from "../../ui/Markdown";
import { sourceHref } from "./passage-href";
import { ClaimName, RecordCard } from "./RecordCard";
import type { AnswerText } from "./types";

type Origin = NonNullable<AnswerText["origins"]>[number];

/** The names of what it did not read; each one that is in the library opens it. */
function Unread({ origin: { name, sources } }: { origin: Origin }) {
  return (
    sources?.map(({ ref, name: one }, at) => (
      <Fragment key={ref}>
        {at > 0 && ", "}
        <a
          href={HREF.library}
          onClick={(event) => {
            event.preventDefault();
            goReference(ref);
          }}
        >
          {one}
        </a>
      </Fragment>
    )) ?? name
  );
}

/** Where the statements above it come from, or what is missing for them (agent.html). */
function OriginLine({ origin }: { origin: Origin }) {
  const { from, name } = origin;
  if (from === "web")
    return (
      <p className="ag-origin">
        <Icon name="compass" className="i-sm" />
        <Trans>From the web: {name}</Trans>
      </p>
    );
  if (from === "own")
    return (
      <p className="ag-origin is-own">
        <Icon name="alert" className="i-sm" />
        <Trans>General knowledge, not from a source</Trans>
      </p>
    );
  return (
    <p className="gap">
      <Icon name="alert" />
      <span>
        {from === "missing" ? (
          <Trans>
            <b>Not found in the project's sources:</b> {name}
          </Trans>
        ) : (
          <Trans>
            <b>The agent did not read:</b> <Unread origin={origin} />. What it says about this may
            be wrong.
          </Trans>
        )}
      </span>
    </p>
  );
}

/** What the text names inside its sentences, in order: the sources it cites and the claims. */
const namedIn = (item: AnswerText) =>
  [
    ...(item.cites ?? []).map((cite) => ({ at: cite.at, end: cite.end, cite, claim: undefined })),
    ...(item.records ?? [])
      .filter(({ card }) => card !== true)
      .map(({ at, end, id }) => ({ at, end, cite: undefined, claim: id })),
  ].sort((a, b) => a.at - b.at);

/** The text between two places, with each thing it names as the link that `cite` draws. */
function withNames(
  item: AnswerText,
  named: ReturnType<typeof namedIn>,
  from: number,
  to: number,
): string {
  let text = "";
  let at = from;
  named.forEach((found, n) => {
    if (found.at < from || found.end > to) return;
    text += `${item.text.slice(at, found.at)}[c](${CITE_PREFIX}${n})`;
    at = found.end;
  });
  return text + item.text.slice(at, to);
}

/**
 * What the agent says in a session that is not tied to chosen sources. Under a paragraph that does not rest on the
 * project, the page says where it comes from (ADR-0035); a record it names on a line of its own is drawn there (ADR-0091).
 */
export function OwnText({ item }: { item: AnswerText }) {
  const parts: ReactNode[] = [];
  let body: ReactNode[] = [];
  const flush = () => {
    if (body.length > 0)
      parts.push(
        <div className="msg-body" key={parts.length}>
          {body}
        </div>,
      );
    body = [];
  };
  const named = namedIn(item);
  const cite = (n: number | undefined): ReactNode => {
    const place = n === undefined ? undefined : named[n];
    if (place?.claim !== undefined) return <ClaimName id={place.claim} />;
    const found = place?.cite;
    if (found === undefined) return null;
    const name = item.text.slice(found.at, found.end);
    return found.ref === undefined ? (
      name
    ) : (
      <a className="cite" href={sourceHref(found.ref, found.page, found.quote)} title={found.quote}>
        {name}
      </a>
    );
  };
  let from = 0;
  const say = (to: number) => {
    const text = withNames(item, named, from, to).trim();
    if (text !== "") body.push(<MarkdownText key={from} text={text} cite={cite} />);
    from = to;
  };
  const cards = (item.records ?? []).filter(({ card }) => card === true);
  /** The text up to a place, with the cards that come before it. */
  const sayWithCards = (to: number, all = false) => {
    for (let card = cards[0]; card !== undefined && (all || card.at < to); card = cards[0]) {
      cards.shift();
      say(card.at);
      flush();
      parts.push(
        <RecordCard
          key={`card-${card.at}`}
          named={card}
          name={item.text.slice(card.at, card.end)}
        />,
      );
      from = card.end;
    }
    say(to);
  };
  for (const origin of item.origins ?? []) {
    sayWithCards(origin.at);
    const line = <OriginLine key={`${origin.at}-${body.length}`} origin={origin} />;
    if (origin.from === "web" || origin.from === "own") body.push(line);
    else {
      flush();
      parts.push(<OriginLine key={`gap-${parts.length}`} origin={origin} />);
    }
  }
  sayWithCards(item.text.length, true);
  flush();
  return parts;
}
