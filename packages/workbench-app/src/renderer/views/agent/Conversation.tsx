import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { noteHref } from "../../route";
import { copyText } from "../../ui/clipboard";
import { Icon, type IconName } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { unavailableBecause } from "../../ui/Unavailable";
import type { NoteDraft } from "./answer-notes";
import { DialogCard } from "./DialogCard";
import {
  AnswerActions,
  CitedList,
  GapLines,
  type GroundedContext,
  GroundedText,
} from "./GroundedAnswer";
import { type MadeNote, NoteFromAnswer } from "./NoteFromAnswer";
import { RunStateLabel } from "./SessionState";
import type { Answer, AnswerText, Citation, GroundedTurnItem, Item, OpenDialog } from "./types";
import { useAnswerSelection } from "./useAnswerSelection";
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
export function UserMessage({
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
        {timed && <When ts={item.ts} />}
      </div>
      <div className="msg-body">
        <p>{item.text}</p>
      </div>
    </div>
  );
}

/** The time beside "You" and "Agent" (local hh:mm). Items stored before times were recorded have none: drawn, honestly empty. */
function When({ ts }: { ts: string | undefined }) {
  const at = ts === undefined ? undefined : new Date(ts);
  if (at === undefined || Number.isNaN(at.getTime()))
    return (
      <span className="when" title={unavailableBecause("this message was stored without its time")}>
        –
      </span>
    );
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <time className="when tnum" dateTime={ts}>
      {pad(at.getHours())}:{pad(at.getMinutes())}
    </time>
  );
}

/** "1:52": a duration as the task row draws it. */
const clock = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/** Milliseconds since `ts`, counted again every second while `live`. */
function useElapsed(ts: string | undefined, live: boolean): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  if (ts === undefined || !live) return undefined;
  const from = new Date(ts).getTime();
  return Number.isNaN(from) ? undefined : now - from;
}

/** "0.2 s": how long a search took. */
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/**
 * One tool call. In a grounded session the row is in plain words (ADR-0029 decision 11): the whole line the server
 * wrote, the sentence under it, and how long it took; no tool name appears.
 */
function ToolRow({
  item,
  plain = false,
}: {
  item: Extract<Item, { kind: "tool" }>;
  plain?: boolean;
}) {
  return (
    <details className="trace">
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <Icon name={plain ? "library" : toolIcon(item.tool)} className="tool-ico" />
        <span className="trunc">
          {plain ? (
            item.summary
          ) : (
            <>
              <code>{item.tool}</code>
              {item.summary !== "" && ` · ${item.summary}`}
            </>
          )}
        </span>
        {plain && item.state === "done" && item.ms !== undefined ? (
          <span className="end tnum">{seconds(item.ms)}</span>
        ) : (
          <span className="end">
            <RunStateLabel state={item.state} />
          </span>
        )}
      </summary>
      <div className="detail">
        <p>
          {plain
            ? (item.detail ?? item.summary)
            : item.summary !== ""
              ? item.summary
              : "No details were reported."}
        </p>
      </div>
    </details>
  );
}

/**
 * Background work is a trace row like a tool: ink text, a bot. The mockups draw it running as "Literature search ·
 * background · 0:41" with its state, and finished as "Literature search" with how long it took ("1:52").
 */
function WorkRow({ item }: { item: Extract<Item, { kind: "work" }> }) {
  const running = item.state === "running";
  const elapsed = useElapsed(item.ts, running);
  return (
    <details className="trace is-subagent">
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <Icon name="bot" className="tool-ico" />
        <span className="trunc">
          {item.label}
          {running && (
            <>
              {" · background"}
              {elapsed !== undefined && (
                <>
                  {" · "}
                  <span className="tnum">{clock(elapsed)}</span>
                </>
              )}
            </>
          )}
        </span>
        {item.state === "done" ? (
          item.durationMs !== undefined ? (
            <span className="end tnum">{clock(item.durationMs)}</span>
          ) : (
            <span
              className="end tnum"
              title={unavailableBecause("this task was stored without its duration")}
            >
              –
            </span>
          )
        ) : (
          <span className="end">
            <RunStateLabel state={item.state} />
          </span>
        )}
      </summary>
      <div className="detail">
        <p>No details were reported.</p>
      </div>
    </details>
  );
}

type AgentPiece = Exclude<Item, { kind: "user_text" }>;

/** The label over the rows of a grounded turn (agent.html `.trace-label`). */
function FromYourSources() {
  return (
    <div className="trace-label">
      <Icon name="book-open" />
      From your sources
      <span className="rest">
        <Icon name="lock" /> read-only
      </span>
    </div>
  );
}

/** One turn of the agent: a single head, then its text and its rows in the order they came. */
export function AgentTurn({
  pieces,
  timed = false,
  grounded,
}: {
  pieces: readonly AgentPiece[];
  timed?: boolean;
  grounded?: GroundedContext;
}) {
  const parts: ReactNode[] = [];
  let rows: AgentPiece[] = [];
  // A grounded turn ends with its citations, which the numbers in the text refer to.
  const ending = pieces.find((p): p is GroundedTurnItem => p.kind === "grounded_turn");
  const texts = pieces.filter((p): p is AnswerText => p.kind === "agent_text");
  const flush = () => {
    if (rows.length === 0) return;
    parts.push(
      <div className="stack-6" key={`rows-${rows[0]?.id}`}>
        {grounded !== undefined && <FromYourSources />}
        {rows.map((row) =>
          row.kind === "tool" ? (
            <ToolRow key={row.id} item={row} plain={grounded !== undefined} />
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
        grounded !== undefined ? (
          <GroundedText
            key={piece.id}
            item={piece}
            citations={ending?.citations ?? []}
            grounded={grounded}
          />
        ) : (
          <div className="msg-body" key={piece.id}>
            <MarkdownText text={piece.text} />
          </div>
        ),
      );
    } else if (piece.kind !== "grounded_turn") rows.push(piece);
  }
  flush();
  if (grounded !== undefined && ending !== undefined) {
    const last = texts.at(-1);
    parts.push(
      <GapLines key="gaps" turn={ending} />,
      last !== undefined && (
        <CitedList key="cited" turn={ending} messageId={last.id} grounded={grounded} />
      ),
      texts.length > 0 && grounded.onNote !== undefined && (
        <AnswerActions key="actions" texts={texts} turn={ending} grounded={grounded} />
      ),
    );
  }
  return (
    <div className="msg msg-agent">
      <div className="msg-head">
        <Icon name="sparkle" />
        Agent
        {timed && <When ts={pieces[0]?.ts} />}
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

/**
 * What a dock draws of a grounded turn (agent-dock-grounded.html): the turn as the session page draws it, with no
 * selection and no way to make a note (ADR-0029 amendment 13). The citation opens the source in the Reader.
 */
export const DOCK_GROUNDED: GroundedContext = {
  selection: undefined,
  onNote: undefined,
  onCopy: () => undefined,
};

/** The turns of a dock, in the order they came: a grounded session's as agent-dock-grounded.html, any other row by row. */
export function DockTurns({ items, grounded }: { items: readonly Item[]; grounded: boolean }) {
  // discover.html, library.html and the other docks draw the time beside "You" and "Agent"; agent-dock-grounded.html does not.
  return groupTurns(items).map((turn) =>
    turn.kind === "user" ? (
      <UserMessage key={turn.item.id} item={turn.item} timed={!grounded} />
    ) : (
      <AgentTurn
        key={turn.pieces[0]?.id}
        pieces={turn.pieces}
        timed={!grounded}
        {...(grounded ? { grounded: DOCK_GROUNDED } : {})}
      />
    ),
  );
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
    case "grounded_turn":
      return null;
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
  grounded,
}: {
  items: readonly Item[];
  dialogs: readonly OpenDialog[];
  busy: boolean;
  onAnswer(dialogId: string, answer: Answer): void;
  /** A grounded session: the answers are drawn with their citations, and a note can be made from them. */
  grounded?: { sessionId: string; notes: string };
}) {
  const log = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<NoteDraft>();
  const [made, setMade] = useState<MadeNote>();
  useFollowEnd(log, [items, dialogs, draft, made]);
  /** The citations of the turn an answer belongs to: the `grounded_turn` after it, before the next message of the person. */
  const citationsOf = useCallback(
    (messageId: string): readonly Citation[] => {
      const at = items.findIndex((item) => item.id === messageId);
      for (let i = at + 1; at >= 0 && i < items.length; i++) {
        const item = items[i];
        if (item?.kind === "user_text") break;
        if (item?.kind === "grounded_turn") return item.citations;
      }
      return [];
    },
    [items],
  );
  const selection = useAnswerSelection(log, citationsOf, grounded !== undefined);
  const context: GroundedContext | undefined =
    grounded === undefined
      ? undefined
      : {
          selection,
          onNote: setDraft,
          onCopy: (text) => void copyText(text),
        };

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
            <AgentTurn
              key={turn.pieces[0]?.id}
              pieces={turn.pieces}
              timed
              {...(context === undefined ? {} : { grounded: context })}
            />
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
        {grounded !== undefined && draft !== undefined && (
          <NoteFromAnswer
            key={`${draft.messageId}:${draft.text}`}
            sessionId={grounded.sessionId}
            draft={draft}
            notes={grounded.notes}
            onCancel={() => setDraft(undefined)}
            onMade={(note) => {
              setDraft(undefined);
              setMade(note);
            }}
          />
        )}
        {grounded !== undefined && made !== undefined && (
          <p className="saved-line" role="status">
            <Icon name="check-circle" />
            <span>
              {made.existing ? "Already made: " : "Created "}
              <a className="cite" href={noteHref(made.path)}>
                {made.title}
              </a>{" "}
              in {grounded.notes}.
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
