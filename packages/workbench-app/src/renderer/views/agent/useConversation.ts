import { useEffect, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { type Item, type OpenDialog, upsert } from "./types";

/**
 * The conversation of one session: the transcript the server holds, kept current by `agent.item`
 * events. A reloaded window starts from the transcript, which also carries the open dialogs.
 */
export function useConversation(sessionId: string): {
  items: readonly Item[];
  dialogs: readonly OpenDialog[];
  error: string | undefined;
  reload(): void;
} {
  const transcript = useRequest("agent.transcript", { sessionId });
  const [items, setItems] = useState<readonly Item[]>([]);
  const { data, error, reload } = transcript;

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

  return { items, dialogs: data?.dialogs ?? [], error, reload };
}
