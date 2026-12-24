import { Trans, useLingui } from "@lingui/react/macro";
import type { KeyboardEvent, ReactNode } from "react";
import { Fold } from "../../ui/Fold";
import type { Session } from "./types";
import { sessionWhen } from "./when";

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
  if (session.grounded !== undefined) return <Trans>Only from your sources</Trans>;
  return found === undefined ? null : <Trans>{found} found</Trans>;
}

/** The conversations of the project, the newest first, in one fold for each kind there is (agent-sidepanel.js). */
export function SessionList({
  sessions,
  selected,
  onSelect,
}: {
  sessions: readonly Session[];
  selected: string | undefined;
  onSelect(id: string): void;
}) {
  const { t } = useLingui();
  const newest = [...sessions].reverse();
  // A session that an earlier version kept as one about code is a conversation like the others (ADR-0077).
  const groups = [
    {
      label: t`Research`,
      list: t`Research sessions`,
      rows: newest.filter((session) => session.kind !== "literature"),
    },
    {
      label: t`Literature searches`,
      list: t`Literature searches`,
      rows: newest.filter((session) => session.kind === "literature"),
    },
  ].filter((group) => group.rows.length > 0);
  if (groups.length === 0)
    return (
      <p className="panel-empty">
        <Trans>Your conversations with the agent are listed here.</Trans>
      </p>
    );
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".sess")];
    const next = rows[rows.indexOf(document.activeElement as HTMLElement) + step];
    if (step === 0 || next === undefined) return;
    event.preventDefault();
    next.focus();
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
        {group.rows.map((session) => (
          <button
            key={session.id}
            className="sess"
            type="button"
            role="option"
            aria-selected={session.id === selected}
            title={session.title}
            onClick={() => onSelect(session.id)}
          >
            <span className="sess-title">{session.title}</span>
            <span className="sess-when">{sessionWhen(session.createdAt)}</span>
            <span className="sess-sub">
              <span>
                <Under session={session} />
              </span>
            </span>
          </button>
        ))}
      </div>
    </Fold>
  ));
}
