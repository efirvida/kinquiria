import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { counted, scopeWords } from "./citations";
import { SessionPopover } from "./SessionPopover";
import type { GroundedSummary } from "./types";

/**
 * "Answers from · 2 libraries, notes": what a grounded session answers from, and the popover with the
 * libraries and the notes to tick (agent.html `#pop-scope`). Ticking changes the next search (`agent.session.setScope`).
 */
export function GroundedScope({
  sessionId,
  grounded,
  onProblem,
}: {
  sessionId: string;
  grounded: GroundedSummary;
  onProblem(message: string | undefined): void;
}) {
  const bridge = useBridge();
  const toggle = async (index: number) => {
    const next = grounded.items.map((item, at) => (at === index ? !item.selected : item.selected));
    try {
      await bridge.request("agent.session.setScope", {
        sessionId,
        libraries: grounded.items.flatMap((item, at) =>
          item.kind === "library" && next[at] ? [item.id] : [],
        ),
        notes: grounded.items.some((item, at) => item.kind === "notes" && next[at]),
      });
      onProblem(undefined);
    } catch (failure) {
      onProblem(messageOf(failure));
    }
  };
  return (
    <SessionPopover
      label="Sources the agent answers from"
      chip={
        <>
          <Icon name="book-open" />
          Answers from · <span className="on">{scopeWords(grounded)}</span>
        </>
      }
    >
      <h2>Answers come only from these</h2>
      <p className="pop-sub">
        The agent retrieves passages from what is ticked and cites each one. With nothing found, it
        says so.
      </p>
      <ul className="scope-list">
        {grounded.items.map((item, at) => (
          <li key={item.kind === "library" ? item.id : "notes"}>
            <label>
              <input type="checkbox" checked={item.selected} onChange={() => void toggle(at)} />
              <span className="grow">{item.label}</span>
              <span className="muted tnum">
                {item.kind === "library"
                  ? counted(item.sources, "source", "sources")
                  : counted(item.count, "note", "notes")}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {grounded.abstractOnly > 0 && (
        <div className="pop-note">
          <Icon name="info" />
          <span>
            {grounded.abstractOnly === 1
              ? "1 source has no full text; only its abstract is searched, and a passage from it says so."
              : `${grounded.abstractOnly} sources have no full text; only their abstract is searched, and a passage from one says so.`}
          </span>
        </div>
      )}
    </SessionPopover>
  );
}
