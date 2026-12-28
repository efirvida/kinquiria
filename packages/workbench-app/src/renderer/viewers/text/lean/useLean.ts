import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useEvent } from "../../../bridge/bridge";
import type { Caret, EditorDiagnostics } from "../../../ui/TextEditor";
import type { DocumentHandle, TextHost } from "../../types";
import { type LeanGoals, type LeanRead, nameStart, placeOf } from "./lean";

/** The first reading waits for nothing; the next, for a pause in typing. */
const FIRST_MS = 100;
const PAUSE_MS = 400;
const CARET_MS = 120;

type Read = Extract<LeanRead, { state: "read" }>;

/**
 * What Lean says of an open file: it reads the text the person has now, saved or not, and says what is left to prove at the
 * caret. What it said of a text that has changed since stays on screen until it says something of the new one.
 */
export function useLean(host: TextHost, document: DocumentHandle, text: string) {
  const { path } = document;
  /** What is known, and of which text. */
  const [known, setKnown] = useState<{ text: string; read: Read }>();
  /** Why nothing is known. */
  const [without, setWithout] = useState<Exclude<LeanRead, Read>>();
  const [goals, setGoals] = useState<{ line: number; answer: LeanGoals }>();
  const [caret, setCaret] = useState<{ line: number; column: number }>({ line: 1, column: 1 });
  const [checking, setChecking] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [again, setAgain] = useState(0);
  const sent = useRef(0);
  const asked = useRef(0);
  const restart = useRef(false);
  const latest = useRef(text);
  latest.current = text;

  const reread = useCallback(() => setAgain((n) => n + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` asks again about the same text.
  useEffect(() => {
    const mine = ++sent.current;
    const timer = setTimeout(
      () => {
        const anew = restart.current;
        restart.current = false;
        host
          .request("proofs.read", { path, text, ...(anew ? { restart: true as const } : {}) })
          .then(
            (answer) => {
              if (mine !== sent.current || answer.state === "superseded") return;
              if (answer.state !== "read") return setWithout(answer);
              setWithout(undefined);
              setKnown({ text, read: answer });
            },
            (error: unknown) => {
              if (mine === sent.current)
                setWithout({ state: "unavailable", reason: messageOf(error) });
            },
          );
      },
      mine === 1 ? FIRST_MS : PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [host, path, text, again]);

  const silent = without !== undefined;
  const { line, column } = caret;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` asks again about the same place.
  useEffect(() => {
    if (silent) return;
    const mine = ++asked.current;
    const timer = setTimeout(() => {
      host.request("proofs.goals", { path, text, line, column }).then(
        (answer) => {
          if (mine === asked.current && answer.state !== "superseded") setGoals({ line, answer });
        },
        () => undefined,
      );
    }, CARET_MS);
    return () => clearTimeout(timer);
  }, [host, path, text, line, column, silent, again]);

  useEvent("proofs.changed", (event) => {
    if (event.path !== path) return;
    setChecking(event.state === "checking");
    if (event.state !== "checking") reread();
  });

  const act = useMemo(
    () => ({
      allow: () => host.request("proofs.allow", {}).then(reread, reread),
      restart: () => {
        restart.current = true;
        reread();
      },
      stop: () => host.request("proofs.check.stop", { path }).then(undefined, () => undefined),
      moved: (at: Caret | undefined) => {
        if (at) setCaret({ line: at.line, column: at.column });
      },
    }),
    [host, path, reread],
  );
  /** The check is of what is saved, so what is not is saved first. */
  const check = async () => {
    setRefused(undefined);
    try {
      if (document.dirty) await document.save();
      setChecking(true);
      await host.request("proofs.check", { path });
    } catch (error) {
      setChecking(false);
      setRefused(messageOf(error));
    }
  };

  const current = known !== undefined && known.text === text ? known.read : undefined;
  const diagnostics = useMemo<EditorDiagnostics>(
    () => ({
      markers: (current?.messages ?? [])
        .filter(({ severity }) => severity !== "information")
        .map(({ from, to, text: message, severity }) => ({
          from,
          to,
          message,
          source: "Lean",
          ...(severity === "error" ? { error: true } : {}),
        })),
      fixes: () => [],
    }),
    [current],
  );
  const complete = useCallback(
    async (source: string, cursor: number) => {
      const answer = await host.request("proofs.complete", {
        path,
        text: source,
        ...placeOf(source, cursor),
      });
      return answer.state === "read"
        ? { from: nameStart(source.slice(0, cursor)), items: answer.items }
        : undefined;
    },
    [host, path],
  );
  const about = useCallback(
    (method: "proofs.hover" | "proofs.definition", offset: number) =>
      host.request(method, {
        path,
        text: latest.current,
        ...placeOf(latest.current, offset),
      }),
    [host, path],
  );
  return {
    read: known?.read,
    current,
    without,
    goals,
    caret,
    checking,
    refused,
    act,
    check,
    diagnostics,
    complete,
    about,
  };
}
export type Lean = ReturnType<typeof useLean>;
