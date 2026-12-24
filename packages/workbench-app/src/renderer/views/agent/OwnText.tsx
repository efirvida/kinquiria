import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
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
  let from = 0;
  const say = (to: number) => {
    const text = item.text.slice(from, to).trim();
    if (text !== "") body.push(<MarkdownText key={from} text={text} />);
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
