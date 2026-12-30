import type { Methods } from "@kinquiria/workbench-server/protocol";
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
/** The places of each project that is open, so that who goes to another part of the application comes back to them. */
const PLACES = new WeakMap<object, ByPath<Place>>();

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

/** The check of a manuscript, as its tab shows it and as the Details explain it. */
export interface CheckState {
  readonly path: string;
  readonly view: CheckView | undefined;
  readonly failure: string | undefined;
  fail(reason: string): void;
  /** What is being done with it. */
  readonly busy: Action | undefined;
  readonly place: Place;
  update(change: Place): void;
  /** Does one thing with the check; whether it could be done. */
  act<M extends Action>(method: M, params: Omit<Methods[M]["params"], "path">): Promise<boolean>;
}

type ByPath<T> = Readonly<Record<string, T | undefined>>;

/**
 * The checks of the manuscripts: what the server says of each, what is being done, and the place of the person in it. Each
 * belongs to its tab, so the same check on both sides is one. `shown`: those on screen, which are kept up to date.
 */
export function useChecks(shown: readonly string[]): (path: string) => CheckState {
  const bridge = useBridge();
  const [views, setViews] = useState<ByPath<CheckView>>({});
  const [failures, setFailures] = useState<ByPath<string>>({});
  const [busy, setBusy] = useState<ByPath<Action>>({});
  const [places, setPlaces] = useState<ByPath<Place>>(() => PLACES.get(bridge) ?? {});
  useEffect(() => {
    PLACES.set(bridge, places);
  }, [bridge, places]);
  /** Only the last question to the server about each one is shown. */
  const asked = useRef<Record<string, number>>({});
  const next = useCallback((path: string): number => {
    asked.current[path] = (asked.current[path] ?? 0) + 1;
    return asked.current[path];
  }, []);

  const read = useCallback(
    async (path: string, earlier: string | undefined) => {
      const mine = next(path);
      const put =
        <T>(value: T) =>
        (current: ByPath<T>) =>
          mine === asked.current[path] ? { ...current, [path]: value } : current;
      try {
        const view = await bridge.request("submission.get", {
          path,
          ...(earlier === undefined ? {} : { check: earlier }),
        });
        setViews(put<CheckView | undefined>(view));
        setFailures(put<string | undefined>(undefined));
      } catch (error) {
        setFailures(put<string | undefined>(messageOf(error)));
      }
    },
    [bridge, next],
  );
  // Each is read when it comes on screen and when another of its checks is asked for; not when the one beside it changes.
  const wanted = JSON.stringify(
    [...new Set(shown)].map((path) => [path, places[path]?.earlier ?? null]),
  );
  const had = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const now = (JSON.parse(wanted) as [string, string | null][]).map(
      ([path, earlier]) => [JSON.stringify([path, earlier]), path, earlier ?? undefined] as const,
    );
    for (const [key, path, earlier] of now) if (!had.current.has(key)) void read(path, earlier);
    had.current = new Set(now.map(([key]) => key));
  }, [wanted, read]);
  // The text may have changed, and so what is said of the check and of the statement.
  const again = () => {
    for (const path of new Set(shown)) void read(path, places[path]?.earlier);
  };
  useEvent("files.changed", again);
  useEvent("submission.changed", again);
  useEvent("manuscript.review.changed", again);

  return (path) => {
    const put =
      <T>(value: T) =>
      (current: ByPath<T>) => ({ ...current, [path]: value });
    return {
      path,
      view: views[path],
      failure: failures[path],
      fail: (reason) => setFailures(put<string | undefined>(reason)),
      busy: busy[path],
      place: places[path] ?? NEW,
      update: (change) =>
        setPlaces((current) => ({ ...current, [path]: { ...current[path], ...change } })),
      act: async (method, params) => {
        const before = views[path];
        setBusy(put<Action | undefined>(method));
        try {
          const view = (await bridge.request(method, { ...params, path } as never)) as CheckView;
          next(path);
          setViews(put<CheckView | undefined>(view));
          setPlaces((current) => {
            const now = current[path] ?? NEW;
            const picked = sameItem(before, view, now.picked);
            return picked === now.picked ? current : { ...current, [path]: { ...now, picked } };
          });
          setFailures(put<string | undefined>(undefined));
          return true;
        } catch (error) {
          setFailures(put<string | undefined>(messageOf(error)));
          return false;
        } finally {
          setBusy(put<Action | undefined>(undefined));
        }
      },
    };
  };
}
