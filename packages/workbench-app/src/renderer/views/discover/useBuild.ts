import { useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import type { BuildTerm } from "../../route";
import { keywordChoices } from "../library/ReferenceEditor";
import type { Location } from "../library/types";
import { useVocabulary } from "../library/useVocabulary";
import {
  addTerm,
  type Candidates,
  type Expansion,
  flipJoin,
  fromQuery,
  type Group,
  removeTerm,
  type Term,
  toggleNot,
  typedQuery,
} from "./query";
import type { SearchState } from "./types";
import { ASKED_PER_PROVIDER, type Operations, type Row } from "./useOperation";

const asking = (id: string, name: string): Row => ({
  id,
  name,
  state: "asking",
  returned: 0,
  asked: ASKED_PER_PROVIDER,
});
const searching = (n: number) => `Searching ${n} provider${n === 1 ? "" : "s"}`;

/** Builder state stays alive across modes. Loading is transactional: an unreadable plan changes nothing. */
export function useBuild(
  path: readonly Location[],
  operations: Operations,
  libraryId?: string,
  active = false,
  /** What another page asked to search with: each one is a concept of the search. */
  asked: readonly BuildTerm[] = [],
) {
  const bridge = useBridge();
  const providers = useRequest("discover.providers", {});
  const [groups, setGroups] = useState<readonly Group[]>(() =>
    asked.map((term) => ({ join: "AND", not: false, terms: [term] })),
  );
  const [expansion, setExpansion] = useState<Expansion>("concepts");
  const [yearFrom, setYearFrom] = useState(2015);
  const [yearTo, setYearTo] = useState(new Date().getFullYear());
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = useState<SearchState>({ state: "idle" });
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState<{ runId: string; n: number; total: number }>();
  const mine = useRef<
    { groups: readonly Group[]; expansion: Expansion; from: number; to: number } | undefined
  >(undefined);
  const loadVersion = useRef(0);
  // The field's kinds are read once the person is on this tab: the library's keywords and preferred terms the way the
  // reference editor reads them, its themes, and its authors. Each kind that cannot be read says why.
  const [wanted, setWanted] = useState(false);
  const keyword = useVocabulary(path, wanted ? libraryId : undefined);
  const taxonomy = useRequest("taxonomy.get", wanted && libraryId ? { libraryId } : null);
  const authors = useRequest("library.bibliometrics", wanted && libraryId ? { libraryId } : null);
  const proposals = useRequest(
    "vocabulary.proposals.list",
    wanted && libraryId ? { libraryId } : null,
  );
  const choices = useMemo(
    () => keywordChoices(keyword.index, keyword.concepts, keyword.provenance),
    [keyword.index, keyword.concepts, keyword.provenance],
  );
  const preferred = choices.filter((c) => c.term === true);
  /** What a theme searches: the printed spellings of its keywords, and every form of the preferred terms it includes. */
  const spellings = new Map(
    (keyword.index?.groups ?? []).map((g) => [g.normalForm, g.labels.map((l) => l.label)]),
  );
  const formsOf = new Map(preferred.map((c) => [c.form, [c.form, ...(c.variants ?? [])]]));
  const candidates: Candidates = {
    concept: preferred,
    keyword: choices.filter((c) => c.term !== true),
    theme: (taxonomy.data?.themes ?? [])
      .map((t) => ({
        form: t.label,
        count: t.counts.confirmed,
        members: [
          ...new Set(
            t.includeForms.flatMap((f) =>
              f.kind === "concept"
                ? (formsOf.get(f.label) ?? [f.label])
                : (spellings.get(f.entry) ?? [f.label]),
            ),
          ),
        ],
      }))
      .filter((t) => t.members.length > 0),
    author: (authors.data?.byAuthor.rows ?? []).map((a) => ({
      form: a.label ?? a.key,
      count: a.count,
    })),
  };
  /** The preferred terms, to recognise a plan's words as concepts. */
  const concepts: Term[] = candidates.concept.map((c) => ({
    name: c.form,
    kind: "concept" as const,
    labels: c.variants ?? [],
  }));
  /** Kinds the library could not give, with the reason in words. */
  const unavailableKinds = wanted
    ? ([
        (keyword.error ?? keyword.conceptsError) &&
          `Keywords and preferred terms are unavailable: ${keyword.error ?? keyword.conceptsError}`,
        taxonomy.error && `Themes are unavailable: ${taxonomy.error}`,
        authors.error && `Authors are unavailable: ${authors.error}`,
        !libraryId && "Keywords, themes and authors are unavailable: no library accepts imports.",
      ].filter(Boolean) as string[])
    : [];
  const [target, setTarget] = useState<number>();
  useEffect(() => {
    if (active) setWanted(true);
  }, [active]);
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
    setGroups((previous) => addTerm(previous, term, target));
    setTarget(undefined);
  };
  const remove = (row: number, index: number) => {
    setError(undefined);
    setTarget(undefined);
    setGroups((previous) => removeTerm(previous, row, index));
  };
  const toggleLeaveOut = (row: number, index: number) => {
    setError(undefined);
    setTarget(undefined);
    setGroups((previous) => toggleNot(previous, row, index));
  };
  const flip = (row: number) => setGroups((previous) => flipJoin(previous, row));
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
      const { value } = await operations.run(
        {
          kind: "search",
          title: searching(selected.length),
          over: "Search cancelled",
          sub: `Up to ${ASKED_PER_PROVIDER} works from each provider`,
          rows: selected.map((p) => asking(p.id, p.name)),
        },
        (searchId) =>
          bridge.request("discover.search", {
            query: text,
            providers: selected.map((p) => p.id),
            yearFrom,
            yearTo,
            expansion,
            limit: ASKED_PER_PROVIDER,
            searchId,
          }),
      );
      // Cancelled or refused as busy: nothing was recorded, and the strip says so.
      setSearch(value ? { state: "done", result: value } : { state: "idle" });
    } catch (failure) {
      setSearch({ state: "failed", error: messageOf(failure) });
    }
  };
  const loadQuery = async (runId: string, n: number): Promise<boolean> => {
    const version = ++loadVersion.current;
    setWanted(true);
    try {
      const { run } = await bridge.request("discover.run", { runId });
      const query = run.queries[n - 1];
      if (!query) throw new Error("This query is not in the run.");
      const parsed = await bridge.request("discover.parse", { text: query.query });
      if (!parsed.ok) throw new Error(parsed.error.message);
      const next = fromQuery(parsed.query, concepts);
      if (version !== loadVersion.current) return false;
      if (!loaded) mine.current = { groups, expansion, from: yearFrom, to: yearTo };
      setGroups(next);
      setTarget(undefined);
      setExpansion("none"); // A plan's recorded text already contains its expanded labels.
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
      setExpansion(mine.current.expansion);
      setYearFrom(mine.current.from);
      setYearTo(mine.current.to);
    }
    mine.current = undefined;
    setTarget(undefined);
    setLoaded(undefined);
    setError(undefined);
  };
  return {
    groups,
    concepts,
    pending: proposals.data?.counts.pending ?? 0,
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
    toggleLeaveOut,
    flip,
    target: target !== undefined && groups[target] && !groups[target].not ? target : undefined,
    setTarget,
    candidates,
    unavailableKinds,
    canSearch: !!text && !syntax && selected.length > 0,
    search,
    run,
    runSaved: async (id: string) => {
      setSearch({ state: "running" });
      try {
        const { saved } = await bridge.request("discover.saved.list", {});
        const search = saved.find((item) => item.id === id);
        if (!search) throw new Error("This saved search no longer exists.");
        const names = new Map(all.map((p) => [p.id, p.name]));
        const { value } = await operations.run(
          {
            kind: "saved",
            title: `Re-running “${search.name}”`,
            over: "Saved search cancelled",
            sub: `Saved search · up to ${ASKED_PER_PROVIDER} per provider`,
            rows: search.providers.map((provider) =>
              asking(provider, names.get(provider) ?? provider),
            ),
          },
          (searchId) => bridge.request("discover.saved.run", { id, searchId }),
        );
        setSearch(value ? { state: "done", result: value } : { state: "idle" });
      } catch (failure) {
        setSearch({ state: "failed", error: messageOf(failure) });
      }
    },
    error: error ?? syntax ?? providers.error,
    loaded,
    loadQuery,
    discard,
  };
}
export type Build = ReturnType<typeof useBuild>;
