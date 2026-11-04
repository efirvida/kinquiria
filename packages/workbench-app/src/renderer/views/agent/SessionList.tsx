import { Icon } from "../../ui/Icon";
import { counted } from "./citations";
import { SessionSub } from "./SessionState";
import { KIND_WORDS, type Kind, kindIcon, type Session } from "./types";
import { sessionWhen } from "./when";

const KINDS: readonly Kind[] = ["research", "literature", "code"];

/** The sessions, grouped by kind. The kind is a group and an icon, never a colour. */
export function SessionList({
  sessions,
  selected,
  onSelect,
}: {
  sessions: readonly Session[];
  selected: string | undefined;
  onSelect(id: string): void;
}) {
  return (
    <>
      {KINDS.map((kind) => {
        const group = sessions.filter((session) => session.kind === kind);
        const label =
          kind === "literature" ? KIND_WORDS[kind].group : `${KIND_WORDS[kind].group} sessions`;
        const icon = kindIcon(kind);
        return (
          <div className="panel-section" key={kind}>
            <div className="section-label">
              <Icon name={icon} size="sm" />
              {KIND_WORDS[kind].group}
              <span className="count">{group.length}</span>
            </div>
            <div className="sess-list" role="listbox" aria-label={label}>
              {group.map((session) => (
                <button
                  key={session.id}
                  className="sess"
                  type="button"
                  role="option"
                  aria-selected={session.id === selected}
                  onClick={() => onSelect(session.id)}
                >
                  <Icon name={icon} />
                  <span className="sess-title">{session.title}</span>
                  <span className="sess-when">{sessionWhen(session.createdAt)}</span>
                  <span className="sess-sub">
                    {session.kind === "literature" && session.run !== undefined ? (
                      <span>{`${session.run.queries} queries · ${session.run.found} found · ${session.run.screened} screened`}</span>
                    ) : session.grounded !== undefined ? (
                      <>
                        {session.state === "working" && <SessionSub state={session.state} />}
                        <span>{`grounded · ${counted(session.grounded.cited, "source", "sources")} cited`}</span>
                      </>
                    ) : (
                      <SessionSub state={session.state} />
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
