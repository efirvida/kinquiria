import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorDiagnostics } from "../../ui/TextEditor";
import type { HostApi } from "../types";
import {
  CHECK_DEBOUNCE_MS,
  diagnosticsOf,
  type Finding,
  type GrammarView,
  viewOf,
} from "./grammar";

/** The first check of a file does not wait for a pause in typing: there has been none. */
const FIRST_CHECK_MS = 150;

/**
 * The grammar and spelling of an open manuscript (M8b): the text the person has now (saved or not) is sent to the checker
 * after a pause in typing, and the answer says what to draw. It never blocks typing: the request is made away from the
 * keystroke, a newer text makes an older answer worthless (it is dropped when it arrives, and the server replaces the old check
 * with the new), and the findings of a text are shown only while that text is the one in the editor.
 */
export function useGrammar(
  host: HostApi,
  path: string,
  text: string | undefined,
  revision: string,
) {
  const [view, setView] = useState<GrammarView>({ kind: "checking" });
  const [again, setAgain] = useState(0);
  const latest = useRef({ text, view });
  latest.current = { text, view };
  const sent = useRef(0);
  const first = useRef(true);
  /** The person asked for a checker that had stopped to be started again. */
  const restart = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` re-asks for the same text after the dictionary or a rule changed; `revision` only names the request.
  useEffect(() => {
    if (text === undefined) return;
    // Without LTeX+ there is nothing to ask until the person installs it (which leaves this view).
    if (latest.current.view.kind === "not_installed") return;
    const mine = ++sent.current;
    const wait = first.current ? FIRST_CHECK_MS : CHECK_DEBOUNCE_MS;
    first.current = false;
    const timer = setTimeout(() => {
      const anew = restart.current;
      restart.current = false;
      host
        .request("manuscript.grammar.check", {
          path,
          text,
          revision: `${revision}.${mine}`,
          ...(anew ? { restart: true } : {}),
        })
        .then(
          (answer) => {
            if (mine !== sent.current) return;
            const next = viewOf(answer, text);
            if (next !== undefined) setView(next);
          },
          () => {
            if (mine === sent.current)
              setView({ kind: "unavailable", reason: "the server did not answer." });
          },
        );
    }, wait);
    return () => clearTimeout(timer);
  }, [host, path, text, again]);

  const act = useMemo(() => {
    // The text is checked again whether it was kept or not.
    const again = () => setAgain((n) => n + 1);
    return {
      addWord: (word: string) =>
        void host.request("manuscript.grammar.addWord", { word }).then(again, again),
      ignoreHere: (here: string) =>
        void host.request("manuscript.grammar.ignoreHere", { here }).then(again, again),
      ignoreRule: (rule: string) =>
        void host.request("manuscript.grammar.ignoreRule", { rule }).then(again, again),
    };
  }, [host]);

  /** What the editor draws: markers for the findings of the text it shows, and the quick fixes of Ctrl+. */
  const diagnostics = useMemo<EditorDiagnostics>(
    () => diagnosticsOf(view, act, () => latest.current.text ?? ""),
    [view, act],
  );
  /** The finding that holds `offset` in the text the editor shows now, if the findings are of that text. */
  const at = useCallback(
    (offset: number): Finding | undefined =>
      view.kind === "found" && view.text === latest.current.text
        ? view.findings.find((f) => offset >= f.from && offset <= f.to)
        : undefined,
    [view],
  );
  const startAgain = useCallback(() => {
    restart.current = true;
    first.current = true;
    setView({ kind: "checking" });
    setAgain((n) => n + 1);
  }, []);
  return { view, diagnostics, act, at, startAgain };
}
