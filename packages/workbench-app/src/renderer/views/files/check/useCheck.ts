import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../../bridge/bridge";
import type { CheckView, SectionId } from "./words";

/** What the person has open in a check: kept while they are at the manuscript, so they come back to the same place. */
interface Place {
  /** The section that is open; `undefined` until the person chooses, and then the first with something to look at is. */
  readonly open?: SectionId | "statement" | "none" | undefined;
  /** The finding that is explained in the Details. */
  readonly picked?: string | undefined;
  /** Whether what was set aside is in the list. */
  readonly asides?: boolean | undefined;
  /** An earlier check, which is only read. */
  readonly earlier?: string | undefined;
}
const NEW: Place = {};

/** The finding that says something now of the item another one was about: an answer changes what is found, and not the item. */
const sameItem = (before: CheckView | undefined, after: CheckView, picked: string | undefined) => {
  const items = (view: CheckView | undefined) =>
    view?.check?.sections.find(({ id }) => id === "list")?.findings ?? [];
  const number = items(before).find(({ id }) => id === picked)?.values.number;
  return number === undefined
    ? picked
    : (items(after).find(({ values }) => values.number === number)?.id ?? picked);
};

type Action =
  | "submission.check"
  | "submission.look"
  | "submission.aside"
  | "submission.item"
  | "submission.statement";

/** The check of a manuscript: what the server says of it, what is being done, and the place of the person in it. */
export function useCheck(path: string | undefined) {
  const bridge = useBridge();
  const [views, setViews] = useState<Readonly<Record<string, CheckView>>>({});
  const [failure, setFailure] = useState<{ path: string; reason: string }>();
  const [busy, setBusy] = useState<Readonly<Record<string, Action>>>({});
  const [places, setPlaces] = useState<Readonly<Record<string, Place>>>({});
  const place = (path === undefined ? undefined : places[path]) ?? NEW;
  const { earlier } = place;
  /** Only the last question to the server is shown. */
  const asked = useRef(0);

  const read = useCallback(async () => {
    if (path === undefined) return;
    const mine = ++asked.current;
    try {
      const view = await bridge.request("submission.get", {
        path,
        ...(earlier === undefined ? {} : { check: earlier }),
      });
      if (mine !== asked.current) return;
      setViews((current) => ({ ...current, [path]: view }));
      setFailure(undefined);
    } catch (error) {
      if (mine === asked.current) setFailure({ path, reason: messageOf(error) });
    }
  }, [bridge, path, earlier]);
  useEffect(() => void read(), [read]);
  // The text may have changed, and so what is said of the check and of the statement.
  useEvent("files.changed", () => void read());
  useEvent("submission.changed", () => void read());
  useEvent("manuscript.review.changed", () => void read());

  const update = useCallback(
    (change: Place) => {
      if (path !== undefined)
        setPlaces((current) => ({ ...current, [path]: { ...current[path], ...change } }));
    },
    [path],
  );

  /** Does one thing with the check; whether it could be done. */
  const act = useCallback(
    async <M extends Action>(
      method: M,
      params: Omit<Parameters<typeof bridge.request<M>>[1], "path">,
    ): Promise<boolean> => {
      if (path === undefined) return false;
      const before = views[path];
      setBusy((current) => ({ ...current, [path]: method }));
      try {
        const view = (await bridge.request(method, { ...params, path } as never)) as CheckView;
        asked.current++;
        setViews((current) => ({ ...current, [path]: view }));
        setPlaces((current) => {
          const now = current[path] ?? NEW;
          const picked = sameItem(before, view, now.picked);
          return picked === now.picked ? current : { ...current, [path]: { ...now, picked } };
        });
        setFailure(undefined);
        return true;
      } catch (error) {
        setFailure({ path, reason: messageOf(error) });
        return false;
      } finally {
        setBusy(({ [path]: _done, ...current }) => current);
      }
    },
    [bridge, path, views],
  );

  return {
    path,
    view: path === undefined ? undefined : views[path],
    failure: failure?.path === path ? failure?.reason : undefined,
    fail: (reason: string) => path !== undefined && setFailure({ path, reason }),
    busy: path === undefined ? undefined : busy[path],
    place,
    update,
    act,
  };
}
export type CheckState = ReturnType<typeof useCheck>;
