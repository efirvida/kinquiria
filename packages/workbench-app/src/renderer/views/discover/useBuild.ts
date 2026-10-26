import { useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { type Expansion, fromQuery, type Group, type Term, typedQuery } from "./query";
import type { SearchState } from "./types";

/** Builder state stays alive across modes. Loading is transactional: an unreadable plan changes nothing. */
export function useBuild() {
  const bridge = useBridge();
  const providers = useRequest("discover.providers", {});
  const vocabulary = useRequest("discover.concepts", {});
  useEvent("library.changed", vocabulary.reload);
  const [groups, setGroups] = useState<readonly Group[]>([]);
  const [question, setQuestion] = useState("");
  const [expansion, setExpansion] = useState<Expansion>("concepts");
  const [yearFrom, setYearFrom] = useState(2015);
  const [yearTo, setYearTo] = useState(new Date().getFullYear());
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = useState<SearchState>({ state: "idle" });
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState<{ runId: string; n: number; total: number }>();
  const mine = useRef<
    | { groups: readonly Group[]; question: string; expansion: Expansion; from: number; to: number }
    | undefined
  >(undefined);
  const loadVersion = useRef(0);
  const concepts: Term[] = (vocabulary.data?.concepts ?? []).map((c) => ({
    name: c.name,
    labels: c.labels,
    conceptId: c.id,
  }));
  const all = providers.data?.providers ?? [];
  const selected = all.filter((p) => p.keyState !== "missing" && !left.has(p.id));
  let text = "";
  let syntax: string | undefined;
  try {
    text = typedQuery(groups, expansion);
  } catch (failure) {
    syntax = messageOf(failure);
  }
  const toggle = (id: string, on: boolean) =>
    setLeft((known) => {
      const next = new Set(known);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });
  const add = (term: Term) => {
    setError(undefined);
    setGroups((previous) => [...previous, { not: false, terms: [term] }]);
  };
  const remove = (row: number, index: number) => {
    setError(undefined);
    setGroups((previous) =>
      previous
        .map((g, n) => (n === row ? { ...g, terms: g.terms.filter((_, i) => i !== index) } : g))
        .filter((g) => g.terms.length),
    );
  };
  const run = async () => {
    if (!text || syntax || !selected.length || search.state === "running") return;
    setError(undefined);
    if (yearFrom > yearTo) {
      setError("The From year must not be after the To year.");
      return;
    }
    setSearch({ state: "running" });
    try {
      const parsed = await bridge.request("discover.parse", { text });
      if (!parsed.ok) {
        setError(
          `Syntax error${parsed.error.at === undefined ? "" : ` at position ${parsed.error.at + 1}`}: ${parsed.error.message.replace(/^invalid query: /, "")}`,
        );
        setSearch({ state: "idle" });
        return;
      }
      const result = await bridge.request("discover.search", {
        query: text,
        providers: selected.map((p) => p.id),
        yearFrom,
        yearTo,
        question,
        expansion,
      });
      setSearch({ state: "done", result });
    } catch (failure) {
      setSearch({ state: "failed", error: messageOf(failure) });
    }
  };
  const loadQuery = async (runId: string, n: number): Promise<boolean> => {
    const version = ++loadVersion.current;
    try {
      const { run } = await bridge.request("discover.run", { runId });
      const query = run.queries[n - 1];
      if (!query) throw new Error("This query is not in the run.");
      const parsed = await bridge.request("discover.parse", { text: query.query });
      if (!parsed.ok) throw new Error(parsed.error.message);
      const next = fromQuery(parsed.query, concepts);
      if (version !== loadVersion.current) return false;
      if (!loaded) mine.current = { groups, question, expansion, from: yearFrom, to: yearTo };
      setGroups(next);
      setExpansion("none"); // A plan's recorded text already contains its expanded labels.
      setQuestion(run.question ?? "");
      setYearFrom(query.yearFrom ?? yearFrom);
      setYearTo(query.yearTo ?? yearTo);
      setLoaded({ runId, n, total: run.queries.length });
      setError(undefined);
      return true;
    } catch (failure) {
      if (version === loadVersion.current) setError(messageOf(failure));
      return false;
    }
  };
  const discard = () => {
    ++loadVersion.current;
    if (mine.current) {
      setGroups(mine.current.groups);
      setQuestion(mine.current.question);
      setExpansion(mine.current.expansion);
      setYearFrom(mine.current.from);
      setYearTo(mine.current.to);
    }
    mine.current = undefined;
    setLoaded(undefined);
    setError(undefined);
  };
  return {
    groups,
    question,
    setQuestion,
    concepts,
    pending: vocabulary.data?.pending ?? 0,
    expansion,
    setExpansion,
    yearFrom,
    yearTo,
    setYearFrom,
    setYearTo,
    providers: all,
    selected,
    toggle,
    text,
    add,
    remove,
    canSearch: !!text && !syntax && selected.length > 0 && search.state !== "running",
    search,
    run,
    runSaved: async (id: string) => {
      setSearch({ state: "running" });
      try {
        const result = await bridge.request("discover.saved.run", { id });
        setSearch({ state: "done", result });
      } catch (failure) {
        setSearch({ state: "failed", error: messageOf(failure) });
      }
    },
    error: error ?? syntax ?? providers.error ?? vocabulary.error,
    loaded,
    loadQuery,
    discard,
  };
}
export type Build = ReturnType<typeof useBuild>;
