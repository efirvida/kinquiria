import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { CITE_PREFIX, MarkdownText } from "../../ui/Markdown";
import { sourceHref } from "./passage-href";
import type { AnswerText } from "./types";

type Origin = NonNullable<AnswerText["origins"]>[number];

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
            <b>Named but not read:</b> {name}
          </Trans>
        )}
      </span>
    </p>
  );
}

/** The text between two places, with each source it names as the link `cite` draws. */
function withCites(item: AnswerText, from: number, to: number): string {
  let text = "";
  let at = from;
  item.cites?.forEach((found, n) => {
    if (found.at < from || found.end > to) return;
    text += `${item.text.slice(at, found.at)}[c](${CITE_PREFIX}${n})`;
    at = found.end;
  });
  return text + item.text.slice(at, to);
}

/**
 * What the agent says in a session that is not tied to chosen sources. Under a paragraph that does not rest on the
 * project, the page says where it comes from (ADR-0035).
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
  const cite = (n: number | undefined): ReactNode => {
    const found = n === undefined ? undefined : item.cites?.[n];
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
    const text = withCites(item, from, to).trim();
    if (text !== "") body.push(<MarkdownText key={from} text={text} cite={cite} />);
    from = to;
  };
  for (const origin of item.origins ?? []) {
    say(origin.at);
    const line = <OriginLine key={`${origin.at}-${body.length}`} origin={origin} />;
    if (origin.from === "web" || origin.from === "own") body.push(line);
    else {
      flush();
      parts.push(<OriginLine key={`gap-${parts.length}`} origin={origin} />);
    }
  }
  say(item.text.length);
  flush();
  return parts;
}
