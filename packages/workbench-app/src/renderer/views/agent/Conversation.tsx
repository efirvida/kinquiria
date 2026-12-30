import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { noteHref } from "../../route";
import { copyText } from "../../ui/clipboard";
import { Icon, type IconName } from "../../ui/Icon";
import { clock } from "../../ui/when";
import { AttachedList } from "./Attach";
import type { NoteDraft } from "./answer-notes";
import { AskedFiles, askedFiles } from "./asked-files";
import { Composer } from "./Composer";
import { DialogCard } from "./DialogCard";
import {
  AnswerActions,
  CitedList,
  GapLines,
  type GroundedContext,
  GroundedText,
} from "./GroundedAnswer";
import { lookedInLibraries, MeaningOffer } from "./MeaningOffer";
import { type MadeNote, NoteFromAnswer } from "./NoteFromAnswer";
import { OwnText } from "./OwnText";
import { RunStateLabel } from "./SessionState";
import { Suggested } from "./Suggested";
import { SuggestedWorks } from "./SuggestedWorks";
import type {
  Answer,
  AnswerText,
  Citation,
  GroundedTurnItem,
  Item,
  MessageExtras,
  OpenDialog,
  Session,
} from "./types";
import { useAnswerSelection } from "./useAnswerSelection";
import { useFollowEnd } from "./useFollowEnd";
import { StepLines, TaskLine, type ToolItem, WorkLine } from "./WorkRows";

/** The icon of a tool row of a dock, chosen from the tool's name. */
function toolIcon(tool: string): IconName {
  if (/review|receipt/i.test(tool)) return "file-check";
  if (/claim|trace|check|verify/i.test(tool)) return "list-checks";
  if (/write|edit|patch|create|propose/i.test(tool)) return "pencil";
  if (/run|bash|exec|test|shell|terminal|python/i.test(tool)) return "terminal";
  if (/library|retriev|passage|reference/i.test(tool)) return "library";
  return "search";
}

/** The caret goes to the box as it opens, once. */
const BEGIN = {};

type UserText = Extract<Item, { kind: "user_text" }>;

/** Going on another way: a message written again opens a new conversation from there. */
export interface Again {
  /** The other conversations, to name the one that this went on apart from. */
  readonly sessions: readonly Session[];
  /** The message that is being written again. */
  readonly editing: string | undefined;
  /** There is a model, and this kind of session can go on another way. */
  readonly can: boolean;
  readonly working: boolean;
  onEdit(itemId: string | undefined): void;
  onOpen(sessionId: string): void;
  onSend(itemId: string, text: string, extras: MessageExtras): Promise<boolean>;
}

/** What the person wrote. */
export function UserMessage({
  item,
  again,
}: {
  item: UserText;
  /** Without it the message cannot be written again here. */
  again?: Again | undefined;
}) {
  const { t } = useLingui();
  const from = again?.sessions.find(({ id }) => id === item.from);
  const pen = useRef<HTMLButtonElement>(null);
  const editing = again?.editing === item.id;
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) pen.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  if (again !== undefined && editing) {
    const given = (item.files ?? []).filter(({ path }) => path === undefined);
    const names = given.map(({ name }) => name).join(", ");
    return (
      <div className="msg msg-user">
        <div className="msg-head">
          <Icon name="comment" />
          <Trans>You</Trans>
          <When ts={item.ts} />
        </div>
        <Composer
          place="message"
          naming
          label={t`Write the message again`}
          begin={{
            text: item.text,
            files: (item.files ?? []).flatMap(({ name, path }) =>
              path === undefined ? [] : [{ name, path }],
            ),
          }}
          focus={BEGIN}
          onCancel={() => again.onEdit(undefined)}
          onSend={(text, extras) => again.onSend(item.id, text, extras)}
        />
        <p className="composer-hint">
          <Trans>
            It goes on in a new conversation from here. This one stays as it is, and so does what
            the agent changed in the project.
          </Trans>
          {names !== "" && (
            <>
              {" "}
              <Trans>Attach these files again if they are needed: {names}.</Trans>
            </>
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="msg msg-user">
      <div className="msg-head">
        <Icon name="comment" />
        <Trans>You</Trans>
        <When ts={item.ts} />
        {again?.can === true && (
          <button
            className="btn btn-ghost btn-icon btn-sm msg-edit"
            type="button"
            ref={pen}
            aria-label={t`Write this message again`}
            title={
              again.working
                ? t`It can be written again when the agent has finished.`
                : t`Write this message again`
            }
            disabled={again.working}
            onClick={() => again.onEdit(item.id)}
          >
            <Icon name="pencil" />
          </button>
        )}
      </div>
      <div className="msg-body">
        <p>{item.text}</p>
        <AttachedList files={item.files ?? []} />
        {from !== undefined && (
          <p className="ag-origin">
            <Icon name="git-branch" className="i-sm" />
            <span>
              <Trans>
                From here it goes on apart from{" "}
                <button className="ag-go" type="button" onClick={() => again?.onOpen(from.id)}>
                  {from.title}
                </button>
              </Trans>
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

/** The time beside "You" and "Agent". A message stored before times were recorded has none. */
function When({ ts }: { ts: string | undefined }) {
  const at = ts === undefined ? "" : clock(ts);
  return at === "" ? null : (
    <time className="when tnum" dateTime={ts}>
      {at}
    </time>
  );
}

/** One tool call of a dock whose mockup draws them one by one. */
function ToolRow({ item }: { item: ToolItem }) {
  const { t } = useLingui();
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
        <p>{item.summary !== "" ? item.summary : t`No details were reported.`}</p>
      </div>
    </details>
  );
}

type AgentPiece = Exclude<Item, { kind: "user_text" }>;

/** One turn of the agent: a single head, then its text and its rows in the order they came. */
export function AgentTurn({
  pieces,
  grounded,
  outside,
  lines = false,
  onCancel,
  after,
}: {
  pieces: readonly AgentPiece[];
  grounded?: GroundedContext | undefined;
  /** The other program that did it, when it was not the agent of the application. */
  outside?: string | undefined;
  /** Say the work in lines, the calls being their steps; without it a dock draws each call. */
  lines?: boolean;
  /** Stops the agent: offered beside what runs. */
  onCancel?: (() => void) | undefined;
  /** What can be done with the answer, under it. */
  after?: ReactNode;
}) {
  const parts: ReactNode[] = [];
  // What is offered to accept or reject comes after what was said, one card under another.
  const offers: ReactNode[] = [];
  let rows: AgentPiece[] = [];
  // A grounded turn ends with its citations, which the numbers in the text refer to.
  const ending = pieces.find((p): p is GroundedTurnItem => p.kind === "grounded_turn");
  const texts = pieces.filter((p): p is AnswerText => p.kind === "agent_text");
  const flush = () => {
    let calls: ToolItem[] = [];
    const say = () => {
      if (calls.length > 0)
        parts.push(
          lines ? (
            <StepLines
              key={`steps-${calls[0]?.id}`}
              tools={calls}
              grounded={grounded !== undefined}
              onCancel={onCancel}
            />
          ) : (
            calls.map((call) => <ToolRow key={call.id} item={call} />)
          ),
        );
      calls = [];
    };
    for (const row of rows)
      if (row.kind === "tool") calls.push(row);
      else if (row.kind === "work") {
        say();
        parts.push(<TaskLine key={row.id} item={row} onCancel={onCancel} />);
      }
    say();
    rows = [];
  };
  for (const piece of pieces) {
    if (piece.kind === "agent_text") {
      flush();
      parts.push(
        grounded !== undefined ? (
          <GroundedText key={piece.id} item={piece} citations={ending?.citations ?? []} />
        ) : (
          <OwnText key={piece.id} item={piece} />
        ),
      );
    } else if (piece.kind === "suggestion") {
      const { id, proposalId } = piece;
      offers.push(
        proposalId.startsWith("W-") ? (
          <SuggestedWorks key={id} proposalId={proposalId} />
        ) : (
          <Suggested key={id} proposalId={proposalId} />
        ),
      );
    } else if (piece.kind !== "grounded_turn") rows.push(piece);
  }
  flush();
  if (grounded !== undefined && ending !== undefined) {
    parts.push(
      <GapLines key="gaps" turn={ending} />,
      <CitedList key="cited" turn={ending} grounded={grounded} />,
      texts.length > 0 && (
        <AnswerActions key="actions" texts={texts} turn={ending} grounded={grounded} />
      ),
    );
  }
  return (
    <>
      <div className="msg msg-agent">
        <div className="msg-head">
          <Icon name={outside === undefined ? "sparkle" : "external"} />
          {outside ?? <Trans>Agent</Trans>}
          <When ts={pieces[0]?.ts} />
        </div>
        {parts}
        {after}
      </div>
      {offers.length > 0 && <div className="ag-flow">{offers}</div>}
    </>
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

/** The turns of a dock, in the order they came: a grounded session's as agent-dock-grounded.html, any other call by call. */
export function DockTurns({
  items,
  grounded,
}: {
  items: readonly Item[];
  grounded: GroundedContext | undefined;
}) {
  return groupTurns(items).map((turn) =>
    turn.kind === "user" ? (
      <UserMessage key={turn.item.id} item={turn.item} />
    ) : (
      <AgentTurn
        key={turn.pieces[0]?.id}
        pieces={turn.pieces}
        grounded={grounded}
        lines={grounded !== undefined}
      />
    ),
  );
}

/** What a person answered to the agent, in the place where it was asked. */
export interface Said {
  readonly key: string;
  readonly words: string;
  readonly allowed: boolean;
}

/**
 * The conversation of one session (agent.html). What is added is announced without reading all of it again. Streamed
 * text grows in place, because an item keeps its id.
 */
export function Conversation({
  items,
  dialogs,
  said,
  working,
  grounded,
  outside,
  after,
  asking,
  onAnswer,
  answering,
  onCancel,
  again,
}: {
  items: readonly Item[];
  dialogs: readonly OpenDialog[];
  said: readonly Said[];
  /** The agent works: what runs is drawn even before its first call. */
  working: boolean;
  /** A grounded session: the answers are drawn with their citations, and a note can be made from them. */
  grounded: { sessionId: string; onLook(): void } | undefined;
  /** The other program whose conversation this is. */
  outside?: string | undefined;
  /** What can be done with the last answer. */
  after?: ReactNode;
  /** A question of the page itself, drawn as the agent's are. */
  asking?: ReactNode;
  onAnswer(dialog: OpenDialog, answer: Answer): void;
  /** The question whose answer is on its way. */
  answering: string | undefined;
  /** Stops the agent; another program is stopped in its own window. */
  onCancel?: (() => void) | undefined;
  again: Again | undefined;
}) {
  const { t } = useLingui();
  const log = useRef<HTMLElement>(null);
  const [draft, setDraft] = useState<NoteDraft>();
  const [made, setMade] = useState<MadeNote>();
  useFollowEnd(log, [items, dialogs, said, asking !== undefined]);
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
          onNote: (next) => {
            setMade(undefined);
            setDraft(next);
          },
          onCopy: (text) => void copyText(text),
          onLook: working ? undefined : grounded.onLook,
        };
  const turns = groupTurns(items);
  const running = items.some(
    (item) => (item.kind === "tool" || item.kind === "work") && item.state === "running",
  );
  const last = items.at(-1);
  const ended = turns.at(-1);
  const byWords = !working && ended?.kind === "agent" && ended.pieces.some(lookedInLibraries);

  return (
    <section
      className="convo"
      aria-live="polite"
      aria-label={t`Conversation`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
      tabIndex={0}
      ref={log}
    >
      <div className="col">
        <AskedFiles value={askedFiles(dialogs)}>
          {turns.map((turn, at) =>
            turn.kind === "user" ? (
              <UserMessage key={turn.item.id} item={turn.item} again={again} />
            ) : (
              <AgentTurn
                key={turn.pieces[0]?.id}
                pieces={turn.pieces}
                grounded={context}
                outside={outside}
                lines
                onCancel={onCancel}
                after={at === turns.length - 1 && !working ? after : undefined}
              />
            ),
          )}
        </AskedFiles>
        {byWords && <MeaningOffer />}
        {working && !running && (
          <WorkLine
            icon="sparkle"
            words={t`Working`}
            state="running"
            since={last?.ts}
            onCancel={onCancel}
          >
            <li>
              <Trans>What the agent writes appears in this conversation.</Trans>
            </li>
          </WorkLine>
        )}
        {(said.length > 0 || dialogs.length > 0 || asking !== undefined) && (
          <div className="ag-flow">
            {said.map(({ key, words, allowed }) => (
              <p className="saved-line is-answer" role="status" key={key}>
                <Icon name={allowed ? "check-circle" : "minus-circle"} />
                <span>{words}</span>
              </p>
            ))}
            {dialogs.map((dialog) => (
              <DialogCard
                key={dialog.dialogId}
                dialog={dialog}
                busy={answering === dialog.dialogId}
                each={outside !== undefined}
                onAnswer={(answer) => onAnswer(dialog, answer)}
              />
            ))}
            {asking}
          </div>
        )}
        {grounded !== undefined && draft !== undefined && (
          <NoteFromAnswer
            key={`${draft.messageId}:${draft.text}`}
            sessionId={grounded.sessionId}
            draft={draft}
            onCancel={() => setDraft(undefined)}
            onMade={(note) => {
              setDraft(undefined);
              setMade(note);
            }}
          />
        )}
        {made !== undefined && (
          <p className="saved-line" role="status">
            <Icon name="check-circle" />
            <span>
              {made.existing ? <Trans>Already in Notes:</Trans> : <Trans>Added to Notes:</Trans>}{" "}
              <a className="cite" href={noteHref(made.path)}>
                {made.title}
              </a>
              {made.cited && <Trans>. Support not checked.</Trans>}
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
