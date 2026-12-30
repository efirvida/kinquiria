import { useEffect, useMemo, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import type { BuildTerm } from "../../route";
import { useDebounced } from "../../ui/useDebounced";
import {
  BLANK,
  citesOf,
  conceptOf,
  type Expansion,
  fromQuery,
  type Group,
  identify,
  mixesJoins,
  typedQuery,
} from "./query";
import type { Parsed } from "./types";
import type { SearchVocabulary } from "./useSearchVocabulary";

/**
 * A search written by hand (ADR-0074 decision 2): rows of alternatives, and the same search as text. Either one can be
 * edited; the text is read by the server, which also says what each source can take.
 */
export function useBuild(vocabulary: SearchVocabulary, asked: readonly BuildTerm[] | undefined) {
  const bridge = useBridge();
  const [groups, setGroups] = useState<readonly Group[]>(() =>
    asked === undefined || asked.length === 0 ? BLANK : conceptOf(asked),
  );
  const [synonyms, setSynonyms] = useState(true);
  // What the person wrote, until a row changes: it is kept as written, not as the rows would say it.
  const [typed, setTyped] = useState<string>();
  const [read, setRead] = useState<{ readonly text: string; readonly answer: Parsed }>();
  const [failure, setFailure] = useState<string>();
  const { lookup } = vocabulary;
  const known = useMemo(
    () =>
      groups.map((group) => ({
        ...group,
        terms: group.terms.map((term) => identify(term, lookup)),
      })),
    [groups, lookup],
  );
  const expansion: Expansion = synonyms ? "concepts" : "none";
  const text = typed ?? typedQuery(known, expansion);
  const settled = useDebounced(text, 200);
  const current = read?.text === text ? read.answer : undefined;
  useEffect(() => {
    if (settled.trim() === "") return;
    let mine = true;
    bridge.request("discover.parse", { text: settled }).then(
      (answer) => {
        if (!mine) return;
        setRead({ text: settled, answer });
        setFailure(undefined);
      },
      (error: unknown) => mine && setFailure(messageOf(error)),
    );
    return () => {
      mine = false;
    };
  }, [bridge, settled]);
  // A search that was written becomes rows when rows can say it.
  const written = typed !== undefined && current?.ok ? fromQuery(current.query) : undefined;
  const nested = typed !== undefined && current?.ok === true && written === undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new answer about the written text changes the rows
  useEffect(() => {
    if (written === undefined) return;
    setGroups(written);
    // The text has its words written out: the synonyms would be there twice.
    setSynonyms(false);
  }, [read]);
  const change = (next: readonly Group[]) => {
    setTyped(undefined);
    setGroups(next);
  };
  return {
    groups: known,
    change,
    synonyms,
    setSynonyms: (on: boolean) => {
      setTyped(undefined);
      setSynonyms(on);
    },
    expansion,
    text,
    /** What of the vocabulary it was made with; nothing while only the text says it. */
    cites: typed !== undefined && written === undefined ? [] : citesOf(known),
    write: (value: string) => setTyped(value),
    /** The text cannot be read: nothing can be searched yet. */
    bad: text.trim() !== "" && current?.ok === false,
    nested,
    empty: text.trim() === "",
    /** Why a source cannot run this search, by its id: what the server said last. Undefined until it has said. */
    unsupported: read?.answer.ok ? (read.answer.unsupported ?? {}) : undefined,
    mixed: !nested && mixesJoins(known),
    failure,
    /** Opens a search that was already sent. Returns what puts back the one that was here. */
    load: (query: string) => {
      const before = { groups, synonyms, typed };
      setTyped(query);
      setSynonyms(false);
      return () => {
        setGroups(before.groups);
        setSynonyms(before.synonyms);
        setTyped(before.typed);
      };
    },
  };
}
export type Build = ReturnType<typeof useBuild>;
