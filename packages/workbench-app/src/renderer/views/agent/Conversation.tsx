import { useEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { DialogCard } from "./DialogCard";
import { RunStateLabel } from "./SessionState";
import type { Answer, Item, OpenDialog } from "./types";

export function TraceItem({ item }: { item: Item }) {
  switch (item.kind) {
    case "user_text":
      return (
        <div className="msg msg-user">
          <div className="msg-head">
            <Icon name="comment" />
            You
          </div>
          <div className="msg-body">
            <p>{item.text}</p>
          </div>
        </div>
      );
    case "agent_text":
      return (
        <div className="msg msg-agent">
          <div className="msg-head">
            <Icon name="sparkle" />
            Agent
          </div>
          <div className="msg-body">
            <p>{item.text}</p>
          </div>
        </div>
      );
    case "tool":
      return (
        <details className="trace">
          <summary>
            <Icon name="chevron-right" className="twisty" />
            <Icon name="search" className="tool-ico" />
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
    case "work":
      return (
        <div className="work-row">
          <Icon name="sparkle" />
          <span>{item.label} · background</span>
          <span className="end">
            <RunStateLabel state={item.state} />
          </span>
        </div>
      );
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
  const following = useRef(true);

  // Follow the end of the conversation unless the person scrolled up to read.
  useEffect(() => {
    const element = log.current;
    if (!element) return;
    const onScroll = () => {
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    };
    element.addEventListener("scroll", onScroll);
    return () => element.removeEventListener("scroll", onScroll);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the trace or the dialogs change
  useEffect(() => {
    const element = log.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [items, dialogs]);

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
        {items.map((item) => (
          <TraceItem key={item.id} item={item} />
        ))}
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
