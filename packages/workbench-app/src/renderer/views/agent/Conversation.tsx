import { type ReactNode, useRef } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { unavailableBecause } from "../../ui/Unavailable";
import { DialogCard } from "./DialogCard";
import { RunStateLabel } from "./SessionState";
import type { Answer, Item, OpenDialog } from "./types";
import { useFollowEnd } from "./useFollowEnd";

/** The icon of a tool row, chosen from the tool's name: agent.html draws one per kind of work. */
function toolIcon(tool: string): IconName {
  if (/review|receipt/i.test(tool)) return "file-check";
  if (/claim|trace|check|verify/i.test(tool)) return "list-checks";
  if (/write|edit|patch|create|propose/i.test(tool)) return "pencil";
  if (/run|bash|exec|test|shell|terminal|python/i.test(tool)) return "terminal";
  if (/library|retriev|passage|reference/i.test(tool)) return "library";
  return "search";
}

/** What the person wrote. */
function UserMessage({
  item,
  timed = false,
}: {
  item: Extract<Item, { kind: "user_text" }>;
  timed?: boolean;
}) {
  return (
    <div className="msg msg-user">
      <div className="msg-head">
        <Icon name="comment" />
        You
        {timed && <When />}
      </div>
      <div className="msg-body">
        <p>{item.text}</p>
      </div>
    </div>
  );
}

/** Messages carry no time yet: the mockup's time is drawn, honestly empty. */
function When() {
  return (
    <span className="when" title={unavailableBecause("messages carry no time yet")}>
      –
    </span>
  );
}

function ToolRow({ item }: { item: Extract<Item, { kind: "tool" }> }) {
  return (
    <details className="trace">
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <Icon name={toolIcon(item.tool)} className="tool-ico" />
        <span className="trunc">
          <code>{item.tool}</code>
          {item.summary !== "" && ` · ${item.summary}`}
        </span>
        <span className="end">
          <RunStateLabel state={item.state} />
        </span>
      </summary>
      <div className="detail">
        <p>{item.summary !== "" ? item.summary : "No details were reported."}</p>
      </div>
    </details>
  );
}

/** Background work is a trace row like a tool: ink text, a bot, its state at the end. */
function WorkRow({ item }: { item: Extract<Item, { kind: "work" }> }) {
  return (
    <details className="trace is-subagent">
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <Icon name="bot" className="tool-ico" />
        <span className="trunc">{item.label} · background</span>
        <span className="end">
          <RunStateLabel state={item.state} />
        </span>
      </summary>
      <div className="detail">
        <p>No details were reported.</p>
      </div>
    </details>
  );
}

type AgentPiece = Exclude<Item, { kind: "user_text" }>;

/** One turn of the agent: a single head, then its text and its rows in the order they came. */
function AgentTurn({ pieces, timed = false }: { pieces: readonly AgentPiece[]; timed?: boolean }) {
  const parts: ReactNode[] = [];
  let rows: AgentPiece[] = [];
  const flush = () => {
    if (rows.length === 0) return;
    parts.push(
      <div className="stack-6" key={`rows-${rows[0]?.id}`}>
        {rows.map((row) =>
          row.kind === "tool" ? (
            <ToolRow key={row.id} item={row} />
          ) : row.kind === "work" ? (
            <WorkRow key={row.id} item={row} />
          ) : null,
        )}
      </div>,
    );
    rows = [];
  };
  for (const piece of pieces) {
    if (piece.kind === "agent_text") {
      flush();
      parts.push(
        <div className="msg-body" key={piece.id}>
          <MarkdownText text={piece.text} />
        </div>,
      );
    } else rows.push(piece);
  }
  flush();
  return (
    <div className="msg msg-agent">
      <div className="msg-head">
        <Icon name="sparkle" />
        Agent
        {timed && <When />}
      </div>
      {parts}
    </div>
  );
}

/** Consecutive agent pieces make one turn; a message of the person ends it. */
export function groupTurns(
  items: readonly Item[],
): (
  | { kind: "user"; item: Extract<Item, { kind: "user_text" }> }
  | { kind: "agent"; pieces: AgentPiece[] }
)[] {
  const turns: ReturnType<typeof groupTurns> = [];
  for (const item of items) {
    if (item.kind === "user_text") turns.push({ kind: "user", item });
    else {
      const last = turns[turns.length - 1];
      if (last?.kind === "agent") last.pieces.push(item);
      else turns.push({ kind: "agent", pieces: [item] });
    }
  }
  return turns;
}

/** One trace element on its own (the dock shows it row by row). */
export function TraceItem({ item }: { item: Item }) {
  switch (item.kind) {
    case "user_text":
      return <UserMessage item={item} />;
    case "tool":
      return <ToolRow item={item} />;
    case "work":
      return <WorkRow item={item} />;
    case "agent_text":
      return <AgentTurn pieces={[item]} />;
  }
}

/**
 * The trace of one session. It is a polite live log: a screen reader announces what is added and
 * does not read the whole log again. Streamed text grows in place, because an item keeps its id.
 */
export function Conversation({
  items,
  dialogs,
  busy,
  onAnswer,
}: {
  items: readonly Item[];
  dialogs: readonly OpenDialog[];
  busy: boolean;
  onAnswer(dialogId: string, answer: Answer): void;
}) {
  const log = useRef<HTMLDivElement>(null);
  useFollowEnd(log, [items, dialogs]);

  return (
    <div
      className="convo"
      role="log"
      aria-live="polite"
      aria-label="Conversation"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
      tabIndex={0}
      ref={log}
    >
      <div className="col">
        {items.length === 0 && dialogs.length === 0 && (
          <p className="empty">Write to the agent below to start.</p>
        )}
        {groupTurns(items).map((turn) =>
          turn.kind === "user" ? (
            <UserMessage key={turn.item.id} item={turn.item} timed />
          ) : (
            <AgentTurn key={turn.pieces[0]?.id} pieces={turn.pieces} timed />
          ),
        )}
        {dialogs.map((dialog) => (
          <DialogCard
            key={dialog.dialogId}
            dialog={dialog}
            busy={busy}
            onAnswer={(answer) => onAnswer(dialog.dialogId, answer)}
          />
        ))}
      </div>
    </div>
  );
}
