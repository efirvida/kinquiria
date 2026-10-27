import { Icon } from "../../ui/Icon";
import { SessionState } from "./SessionState";
import { KIND_WORDS, type Kind, kindIcon, type Session } from "./types";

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
        if (group.length === 0) return null;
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
            <ul className="sess-list" aria-label={label}>
              {group.map((session) => (
                <li key={session.id}>
                  <button
                    className="sess"
                    type="button"
                    aria-current={session.id === selected}
                    onClick={() => onSelect(session.id)}
                  >
                    <Icon name={icon} />
                    <span className="sess-title">{session.title}</span>
                    <span className="sess-sub">
                      {session.kind === "literature" && session.run !== undefined ? (
                        <span>{`${session.run.queries} queries · ${session.run.found} found · ${session.run.screened} screened`}</span>
                      ) : (
                        <SessionState state={session.state} />
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}
