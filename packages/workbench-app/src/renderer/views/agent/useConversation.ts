import { useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { type Answer, type Item, type OpenDialog, upsert } from "./types";

/**
 * The conversation of one session: the transcript the server holds, kept current by `agent.item`
 * events. A reloaded window starts from the transcript, which also carries the open dialogs.
 */
export function useConversation(sessionId: string): {
  items: readonly Item[];
  dialogs: readonly OpenDialog[];
  error: string | undefined;
  /** The question whose answer is on its way: it cannot be answered twice. */
  answering: string | undefined;
  /** Answers a question, which goes away as soon as the answer is taken. */
  answer(dialogId: string, answer: Answer): Promise<void>;
  reload(): void;
} {
  const bridge = useBridge();
  const transcript = useRequest("agent.transcript", { sessionId });
  const [items, setItems] = useState<readonly Item[]>([]);
  const [answering, setAnswering] = useState<string>();
  const [answered, setAnswered] = useState<readonly string[]>([]);
  const { data, error, reload } = transcript;

  const answer = async (dialogId: string, given: Answer) => {
    setAnswering(dialogId);
    try {
      await bridge.request("agent.dialog.answer", { sessionId, dialogId, answer: given });
      setAnswered((before) => [...before, dialogId]);
    } finally {
      setAnswering(undefined);
      reload();
    }
  };

  useEffect(() => {
    if (data) setItems(data.items);
  }, [data]);

  useEvent("agent.item", (event) => {
    if (event.sessionId === sessionId) setItems((current) => upsert(current, event.item));
  });
  // A dialog opening and a state change are the moments the transcript is worth asking for again.
  useEvent("agent.dialog", (event) => {
    if (event.sessionId === sessionId) reload();
  });
  useEvent("agent.state", (event) => {
    if (event.sessionId === sessionId) reload();
  });

  const dialogs = (data?.dialogs ?? []).filter(({ dialogId }) => !answered.includes(dialogId));
  return { items, dialogs, error, answering, answer, reload };
}
