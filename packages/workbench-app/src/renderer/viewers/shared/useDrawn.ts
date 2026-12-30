import { type RefObject, useEffect, useRef } from "react";
import { messageOf } from "../../bridge/refusal";
import type { HostApi } from "../types";

/** What a step of the wheel or a key brings a drawing near, unless its viewer says another. */
export const wheelNear = (near: number, down: number): number =>
  near ** (-Math.sign(down) * Math.min(3, Math.abs(down) / 100));

/** The wheel over a drawing. It is listened to here: React's own cannot keep the page from moving. `ready`: its canvas is there. */
export function useWheel(
  drawing: RefObject<HTMLElement | null>,
  onTurn: (event: WheelEvent) => void,
  ready = true,
): void {
  const latest = useRef(onTurn);
  latest.current = onTurn;
  useEffect(() => {
    const view = drawing.current;
    if (!ready || view === null) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      latest.current(event);
    };
    view.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => view.removeEventListener("wheel", onWheel, { capture: true });
  }, [drawing, ready]);
}

/** The keys of a drawing with Ctrl, wherever the keyboard is while its file is the one in front: "0" to see all of it. */
export function useCtrlKeys(host: HostApi, keys: Readonly<Record<string, () => void>>): void {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey || !host.isCurrent()) return;
      const run = latest.current[event.key];
      if (run === undefined) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [host]);
}

/** What is seen of a file, as a picture beside it, which is opened. Why it could not be, when it could not. */
export async function saveView(
  host: HostApi,
  path: string,
  png: string,
): Promise<string | undefined> {
  try {
    const { path: made } = await host.request("files.picture", { path, picture: png });
    host.openAt(made, 1);
    return undefined;
  } catch (error) {
    return messageOf(error);
  }
}
