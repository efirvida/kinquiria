import { changesBetween } from "@kinquiria/formats";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { ofProject } from "../../ui/of-project";
import type { DocumentHandle, HostApi } from "../types";
import { lostToKeep, type OwnSuggestion, ownIn, rebase, toKeep } from "./suggesting";
import { type OnScreen, onScreen } from "./suggestion";
import type { Proposal } from "./types";

/** What is typed is kept after this pause. */
const PAUSE_MS = 600;
/** The manuscripts in which the person suggests, while the application is open. */
const suggestingIn = ofProject(new Set<string>());

export interface Suggesting {
  readonly on: boolean;
  readonly screen: OnScreen;
  /** What the person wrote could not be kept, in words. */
  readonly error: string | undefined;
  type(text: string): void;
  /** Keeps what was typed; done when it is kept. */
  flush(): Promise<void>;
  /** Resolves to whether the mode is now `on`. */
  turn(on: boolean): Promise<boolean>;
}

/**
 * "Suggest instead of editing": while it is on, what the person types is not in the file but kept as suggestions of theirs, and the
 * text on screen is the file with them in it.
 */
export function useSuggesting(
  host: HostApi,
  document: DocumentHandle,
  proposals: readonly Proposal[],
): Suggesting {
  const { path } = document;
  const base = document.text ?? "";
  const [on, setOn] = useState(() => suggestingIn.has(path));
  /** The text as it is being typed over this file text; absent while the suggestions that are kept say it all. */
  const [typed, setTyped] = useState<{ readonly base: string; readonly text: string }>();
  const [error, setError] = useState<string>();

  const kept = useMemo(
    () => onScreen(base, on ? ownIn(base, proposals) : []),
    [base, on, proposals],
  );
  const moved = useMemo(
    () =>
      typed === undefined || typed.base === base ? undefined : rebase(typed.base, typed.text, base),
    [typed, base],
  );
  const text = moved?.text ?? typed?.text;
  const screen = useMemo<OnScreen>(
    () =>
      !on || text === undefined || text === kept.shown
        ? kept
        : { base, shown: text, edits: changesBetween(base, text) },
    [on, text, base, kept],
  );

  const latest = useRef({ typed, base });
  latest.current = { typed, base };
  const tail = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<number>(undefined);
  const keep = useCallback(
    (lost: readonly OwnSuggestion[] = []): Promise<void> => {
      window.clearTimeout(timer.current);
      const run = async () => {
        const now = latest.current.typed;
        if (now === undefined && lost.length === 0) return;
        // The list as it is on disk: one made a moment ago is written over, not made again.
        const known = await host.request("manuscript.proposals", { path });
        const { suggestions, withdrawn } =
          now === undefined
            ? { suggestions: [], withdrawn: [] }
            : toKeep(now.base, now.text, known.proposals);
        const outOfDate = lostToKeep(lost, known.proposals);
        if (suggestions.length + withdrawn.length + outOfDate.length > 0)
          await host.request("manuscript.suggest", {
            path,
            suggestions: [...suggestions, ...outOfDate],
            withdrawn: [...withdrawn],
          });
        setError(undefined);
      };
      tail.current = tail.current.catch(() => undefined).then(run);
      return tail.current;
    },
    [host, path],
  );
  const failed = useCallback((failure: unknown) => setError(messageOf(failure)), []);

  // The file changed under what is being typed: it goes on over the new file, and what lost its words is kept out of date.
  useEffect(() => {
    if (moved === undefined) return;
    const next = { base, text: moved.text };
    latest.current.typed = next;
    setTyped(next);
    if (moved.lost.length > 0) keep(moved.lost).catch(failed);
  }, [moved, base, keep, failed]);
  // The suggestions that are kept make the same text: from here on they say it.
  useEffect(() => {
    if (typed !== undefined && typed.base === base && typed.text === kept.shown)
      setTyped(undefined);
  }, [typed, base, kept]);
  // Leaving the file a moment after typing loses nothing.
  useEffect(() => () => void keep().catch(() => undefined), [keep]);

  const type = useCallback(
    (next: string) => {
      setTyped({ base: latest.current.base, text: next });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => keep().catch(failed), PAUSE_MS);
    },
    [keep, failed],
  );
  const flush = useCallback(async () => {
    await keep();
  }, [keep]);
  const turn = useCallback(
    async (next: boolean): Promise<boolean> => {
      try {
        if (next) {
          // What was typed until now was meant for the file.
          const blocked = await host.files.saveAll([path]);
          // A file with a conflict says so by itself.
          if (blocked?.reason === "") return !next;
          if (blocked !== undefined) throw new Error(blocked.reason);
          suggestingIn.add(path);
        } else {
          await keep();
          suggestingIn.delete(path);
          setTyped(undefined);
        }
        setError(undefined);
        setOn(next);
        return next;
      } catch (failure) {
        failed(failure);
        return !next;
      }
    },
    [host, path, keep, failed],
  );
  return useMemo(
    () => ({ on, screen, error, type, flush, turn }),
    [on, screen, error, type, flush, turn],
  );
}
