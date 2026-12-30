import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect } from "react";
import { useBridge } from "../bridge/bridge";
import type { Caret } from "../ui/TextEditor";

type Told = Methods["agent.looking"]["params"];
type Looking = Omit<Told, "view" | "part">;
type Part = NonNullable<Told["part"]>;

/** What the page on screen has open and selected; the view itself is the route's. */
let page: Looking = {};
/** Where in each thing that is on screen, by its path or its reference: with two files side by side there are two. */
const parts = new Map<string, Part>();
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

/** What shows a PDF, a notebook or a map says where in it the person is. */
export function useLookingIn(of: string | undefined, part: Part | undefined): void {
  const key = part === undefined ? undefined : JSON.stringify(part);
  useEffect(() => {
    if (of === undefined || key === undefined) return;
    parts.set(of, JSON.parse(key));
    for (const listener of listeners) listener();
    return () => {
      parts.delete(of);
      for (const listener of listeners) listener();
    };
  }, [of, key]);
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
        const part = parts.get(page.file?.path ?? page.ids?.[0] ?? "");
        const params = { view, ...page, ...(part === undefined ? {} : { part }) };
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
