import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect } from "react";
import { useBridge } from "../bridge/bridge";
import type { Caret } from "../ui/TextEditor";

type Looking = Omit<Methods["agent.looking"]["params"], "view">;

/** What the page on screen has open and selected; the view itself is the route's. */
let page: Looking = {};
const listeners = new Set<() => void>();
const say = (next: Looking) => {
  page = next;
  for (const listener of listeners) listener();
};

/** A page says what it has open and selected while it is on screen, so that "this" means something to the agent (ADR-0014). */
export function useLooking(at: Looking | undefined): void {
  // Nothing: what this is in says it.
  const key = at === undefined ? undefined : JSON.stringify(at);
  useEffect(() => {
    if (key !== undefined) say(JSON.parse(key));
  }, [key]);
  const isTold = key !== undefined;
  useEffect(() => (isTold ? () => say({}) : undefined), [isTold]);
}

/** The open file, with what is selected in it or the line of the caret. */
export const placeIn = (path: string, caret: Caret | undefined) => ({
  path,
  ...(caret === undefined
    ? {}
    : caret.from !== undefined && caret.to !== undefined
      ? { from: caret.from, to: caret.to }
      : { from: { line: caret.line, column: caret.column } }),
});

/** Tells the server, once the person has stopped moving. The agent hears of it with the next message. */
export function useTellAgent(view: string): void {
  const bridge = useBridge();
  useEffect(() => {
    let waiting: ReturnType<typeof setTimeout> | undefined;
    let told: string | undefined;
    const tell = () => {
      clearTimeout(waiting);
      waiting = setTimeout(() => {
        const params = { view, ...page };
        const key = JSON.stringify(params);
        if (key === told) return;
        told = key;
        // The agent then answers without it, as it would with no page open.
        bridge.request("agent.looking", params).catch(() => undefined);
      }, 200);
    };
    tell();
    listeners.add(tell);
    return () => {
      clearTimeout(waiting);
      listeners.delete(tell);
    };
  }, [bridge, view]);
}
