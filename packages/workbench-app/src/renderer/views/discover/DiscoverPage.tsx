import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { usePerLibrary } from "../../bridge/usePerLibrary";
import {
  type DiscoverShown,
  discoverHref,
  discoverPlace,
  type FromProblem,
  goImport,
  resultsHref,
  takePendingBuild,
  takePendingProblem,
  takePendingQuestion,
  useHash,
} from "../../route";
import { useAgentConnected, useAgentModel, useHasModel } from "../../ui/AgentModel";
import { csvOf, fileStem, saveFile } from "../../ui/chart-export";
import type { MenuRow } from "../../ui/Menu";
import { Tabs } from "../../ui/Tabs";
import { LibraryChoice } from "../library/LibraryChoice";
import { isWritable, type Location, nameOf } from "../library/types";
import type { Vocabulary } from "../library/useVocabulary";
import { SayLine, SpeechProvider, useSay } from "../library/vocabulary-ui";
import { AgentTab } from "./AgentTab";
import { Notice } from "./controls";
import {
  type FoundSet,
  foundBySearch,
  linkedTitle,
  listRows,
  queriesOf,
  type Recent,
  recentSearches,
  runTitle,
  type SentQuery,
  type Verdict,
  yearsWords,
} from "./found";
import { ProgressStrip } from "./Progress";
import { take, typedQuery } from "./query";
import { Results } from "./Results";
import { type Direction, FIRST_OPTIONS, type Options, Start, type StartFrom } from "./Start";
import type { Found, Search } from "./types";
import { useBuild } from "./useBuild";
import { type Row, useOperation } from "./useOperation";
import { useSearchVocabulary } from "./useSearchVocabulary";
import { useShown } from "./useShown";
import { VocabularyDock } from "./VocabularyDock";
import { WorkDetails } from "./WorkDetails";

interface PageProps {
  path: readonly Location[];
  /** The library chosen in the side panel. */
  libraryId: string | null;
  everything: Vocabulary;
  /** Choosing a file with references: what it brings waits in Documents to review. */
  onImportFile(): void;
}

/** The search that is running, or that left no record because no source could be asked. */
interface Live {
  readonly title: string;
  readonly years: string | undefined;
  readonly query?: SentQuery;
  readonly result?: Search;
  /** It has no steps to show. */
  readonly plain?: boolean;
}
/** A search made of words, as it is asked. */
interface WordSearch {
  readonly query: string;
  readonly providers: readonly string[];
  readonly yearFrom?: number | undefined;
  readonly yearTo?: number | undefined;
  readonly cites?: readonly string[] | undefined;
}
interface WorksSearch {
  readonly libraryId: string;
  readonly direction: Direction;
  readonly steps: number;
  readonly requests: number;
  readonly problem?: FromProblem | undefined;
  readonly yearFrom?: number | undefined;
  readonly yearTo?: number | undefined;
}
const inYears = ({
  yearFrom,
  yearTo,
}: {
  yearFrom?: number | undefined;
  yearTo?: number | undefined;
}) => ({
  ...(yearFrom === undefined ? {} : { yearFrom }),
  ...(yearTo === undefined ? {} : { yearTo }),
});
/** The years of a kept search, for the form: what it did not limit is not limited, whatever the form had. */
const formYears = (search: { yearFrom?: number | undefined; yearTo?: number | undefined }) => ({
  yearFrom: search.yearFrom,
  yearTo: search.yearTo ?? new Date().getFullYear(),
});
const open = (shown: DiscoverShown) => {
  window.location.hash = resultsHref(shown);
};
const openPage = (page: StartFrom | "results") => {
  window.location.hash = discoverHref(page);
};
const onLivePage = () => {
  const place = discoverPlace(window.location.hash);
  return place?.page === "results" && place.shown === undefined;
};

/** Discover: one box to search and one list to decide (ADR-0074). */
export function DiscoverPage(props: PageProps) {
  return (
    <SpeechProvider>
      <Page {...props} />
    </SpeechProvider>
  );
}

function Page({ path, libraryId, everything, onImportFile }: PageProps) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say, fail } = useSay();
  const place = discoverPlace(useHash()) ?? { page: "question" as const };
  // A keyword, a term or a theme that asks for its literature opens the builder with itself in it.
  const [asked] = useState(takePendingBuild);
  const [said] = useState(takePendingQuestion);
  const [problem, setProblem] = useState(takePendingProblem);
  const operations = useOperation();

  const providersRead = useRequest("discover.providers", {});
  const providers = providersRead.data?.providers ?? [];
  const nameOfSource = (id: string) => providers.find((item) => item.id === id)?.name ?? id;
  const agent = useAgentModel();
  const hasModel = useHasModel();
  const runsRead = useRequest("discover.runs", {});
  const sessionsRead = useRequest("agent.sessions", useAgentConnected() ? {} : null);
  const expansionsRead = useRequest("discover.expansions", {});
  const savedRead = useRequest("discover.saved.list", {});
  const again = () => {
    runsRead.reload();
    sessionsRead.reload();
    expansionsRead.reload();
    savedRead.reload();
  };
  useEvent("discover.changed", again);
  useEvent("agent.state", again);
  const views = usePerLibrary("discover.citations", path).read;
  const libraryName = (id: string | undefined) => {
    const location = path.find((item) => item.id === id);
    return location === undefined ? (id ?? t`your library`) : nameOf(location);
  };
  const runs = runsRead.data?.runs ?? [];
  const sessions = sessionsRead.data?.sessions ?? [];
  const recent = recentSearches(
    runs,
    sessions,
    expansionsRead.data?.expansions ?? [],
    [...views.values()],
    libraryName,
    savedRead.data?.saved,
  );

  // ---------- A new search ----------
  const [options, setOptions] = useState<Options>(() => ({
    ...FIRST_OPTIONS(new Date().getFullYear()),
    ...(said === undefined ? {} : { question: said }),
  }));
  const change = (next: Partial<Options>) => {
    operations.clear();
    setOptions((now) => ({ ...now, ...next }));
  };
  const lastQuestion = runs
    .filter((run) => run.origin === "agent" && run.question !== undefined)
    .sort((a, b) => b.ts.localeCompare(a.ts))[0]?.question;
  // The last question is there to go on from, until the person writes one.
  const [wrote, setWrote] = useState(said !== undefined);
  const question = wrote ? options.question : (lastQuestion ?? options.question);
  const [chosenLibrary, setChosenLibrary] = useState(problem?.libraryId);
  const libraries = path.filter(({ status }) => status === "ok" || status === "unnamed");
  const library =
    libraries.find(({ id }) => id === (chosenLibrary ?? libraryId)) ??
    libraries.find(isWritable) ??
    libraries[0];
  const view = library === undefined ? undefined : views.get(library.id);
  const [building, setBuilding] = useState(place.page === "build");
  useEffect(() => {
    if (place.page === "build") setBuilding(true);
  }, [place.page]);
  const vocabulary = useSearchVocabulary(path, everything, building);
  const build = useBuild(vocabulary, asked);
  const sources = providers.filter(
    ({ id, keyState }) => keyState !== "missing" && !options.without.has(id),
  );
  const noAgent = agent.state === "blocked" ? agent.why : undefined;

  const [live, setLive] = useState<Live>();
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);
  /** The session the person started from what is on the page: assessing a list, or one work again. */
  const [helping, setHelping] = useState<string>();

  const begin = (next: Live) => {
    setError(undefined);
    setLive(next);
    openPage("results");
  };
  /** Runs a search on the results page; where it ends depends on what came of it. */
  const running = async <T,>(
    next: Live,
    from: StartFrom,
    call: () => Promise<{ value?: T; ended?: "cancelled" | "refused" }>,
    done: (value: T) => DiscoverShown | undefined,
  ) => {
    if (operations.running) {
      setError(t`A search is running. Wait for it, or cancel it.`);
      return;
    }
    begin(next);
    try {
      const { value, ended } = await call();
      // Refused: nothing was started, and what was asked is still in its form.
      if (ended === "refused") openPage(from);
      if (value === undefined) return;
      const shown = done(value);
      if (shown === undefined) return;
      setLive(undefined);
      again();
      if (onLivePage()) open(shown);
    } catch (failure) {
      setError(messageOf(failure));
      if (onLivePage()) openPage(from);
    }
  };
  const asking = (ids: readonly string[], each: number): Row[] =>
    ids.map((id) => ({
      id,
      name: nameOfSource(id),
      state: "asking",
      returned: 0,
      asked: each,
    }));
  const searchWords = (search: WordSearch, title: string, savedId?: string) =>
    running<Search>(
      {
        title,
        years: yearsWords(search.yearFrom, search.yearTo),
        query: {
          runId: "",
          n: 1,
          query: search.query,
          providers: search.providers,
          ...inYears(search),
        },
      },
      "build",
      () =>
        operations.run(
          {
            kind: savedId === undefined ? "search" : "saved",
            title: t`${plural(search.providers.length, { one: "Searching # source", other: "Searching # sources" })}`,
            over: t`Search cancelled`,
            sub: t`Up to ${options.each} works from each source`,
            rows: asking(search.providers, options.each),
          },
          (searchId) =>
            savedId === undefined
              ? bridge.request("discover.search", {
                  query: search.query,
                  providers: [...search.providers],
                  ...inYears(search),
                  ...(search.cites === undefined ? {} : { cites: [...search.cites] }),
                  // The synonyms are already in the words: the server must not add those the person unticked.
                  expansion: "none",
                  limit: options.each,
                  searchId,
                })
              : bridge.request("discover.saved.run", { id: savedId, searchId }),
        ),
      (result) => {
        if (result.runId !== undefined) return { kind: "run", id: result.runId };
        setLive((now) => now && { ...now, result });
        return undefined;
      },
    );
  const searchWorks = (search: WorksSearch) => {
    const title = linkedTitle(search.direction, libraryName(search.libraryId), search.problem?.id);
    const years = yearsWords(search.yearFrom, search.yearTo);
    // Who cites them, one step away, is kept for each library: it also says which of the works each one cites.
    if (search.problem === undefined && search.direction === "citations" && search.steps === 1)
      return running(
        { title, years, plain: true },
        "works",
        async () => ({
          value: await bridge.request("discover.citations.refresh", {
            libraryId: search.libraryId,
            ...inYears(search),
            budget: search.requests,
          }),
        }),
        () => ({ kind: "citations", id: search.libraryId }),
      );
    const steps = search.steps;
    return running(
      { title, years },
      "works",
      () =>
        operations.run(
          {
            kind: "expand",
            title: t`Following the references of your works`,
            over: t`Search cancelled`,
            sub: t`${plural(steps, { one: "# step", other: "# steps" })}`,
            rows: [
              { name: t`Requests used`, state: "asking", returned: 0, asked: search.requests },
              { name: t`Works read`, state: "asking", returned: 0 },
            ],
          },
          (searchId) =>
            bridge.request("discover.expand", {
              libraryId: search.libraryId,
              direction: search.direction,
              depth: search.steps,
              budget: search.requests,
              ...inYears(search),
              ...(search.problem === undefined ? {} : { problem: search.problem.id }),
              searchId,
            }),
        ),
      ({ expansion }) => ({ kind: "expansion", id: expansion.id }),
    );
  };
  const ask = async (params: Parameters<typeof bridge.request<"discover.ask">>[1]) => {
    setStarting(true);
    setError(undefined);
    try {
      const { sessionId } = await bridge.request("discover.ask", params);
      setLive(undefined);
      setDock("agent");
      sessionsRead.reload();
      open({ kind: "session", id: sessionId });
    } catch (failure) {
      if (refusalOf(failure).code === "agent_unavailable") agent.reload();
      setError(messageOf(failure));
    } finally {
      setStarting(false);
    }
  };
  const from: StartFrom = place.page === "results" ? "question" : place.page;
  const years = {
    ...(options.yearFrom === undefined ? {} : { yearFrom: options.yearFrom }),
    yearTo: options.yearTo,
  };
  const blockedWords = {
    "no-grant": t`There is no network access here.`,
    "no-key": t`OpenAlex answers this only with a key: add it in Settings, Sources.`,
    "no-doi": t`None of these works has a DOI.`,
  };
  const cannotSearch = ((): string | undefined => {
    if (options.yearFrom !== undefined && options.yearFrom > options.yearTo)
      return t`The first year is after the last one.`;
    if (from === "works") {
      if (library === undefined) return t`The project has no library that can be read.`;
      const why = view?.blocked;
      // Requests used up last time are not a reason: the person says here how many may be sent.
      return why === undefined || why === "budget" ? undefined : blockedWords[why];
    }
    if (from === "question" && noAgent !== undefined) return noAgent;
    if (providers.length > 0 && sources.length === 0) return t`Choose at least one source.`;
    if (from === "question") return question.trim() === "" ? "" : undefined;
    return build.empty || build.bad ? "" : undefined;
  })();
  const start = () => {
    const ids = sources.map(({ id }) => id);
    if (from === "works" && library !== undefined)
      void searchWorks({
        libraryId: library.id,
        direction: options.direction,
        steps: options.steps,
        requests: options.requests,
        problem,
        ...years,
      });
    else if (from === "build")
      void searchWords(
        { query: build.text, providers: ids, cites: build.cites, ...years },
        build.text.replace(/\s+/g, " "),
      );
    else
      void ask({
        question: question.trim(),
        ...years,
        providers: ids,
        concepts: true,
        limit: options.each,
        ...(options.reads > 0 ? { screenLimit: options.reads } : {}),
        ...(options.include.trim() === "" ? {} : { include: options.include.trim() }),
        ...(options.exclude.trim() === "" ? {} : { exclude: options.exclude.trim() }),
      });
  };
  // What each source cannot do with this search, in the words of the mockup (providers.ts, providers-more.ts).
  const why: Readonly<Record<string, string>> = {
    openalex: t`it cannot mix fields in one concept, or leave out by field`,
    crossref: t`it takes only words joined by “and”`,
    semanticscholar: t`it cannot search in one field`,
  };
  const refusing = sources
    .filter(({ id }) => build.unsupported?.[id] !== undefined)
    .map(({ id, name }) => `${name} (${why[id] ?? t`it cannot run a search like this one`})`)
    .join("; ");
  const saying =
    build.failure ??
    (build.bad
      ? t`This cannot be read yet: look for a missing quote, bracket or word.`
      : [
          build.empty
            ? t`Add a word to search for.`
            : build.unsupported !== undefined &&
              (refusing === ""
                ? t`Every source chosen can run this search.`
                : t`Not asked with this search: ${refusing}.`),
          build.nested && t`This search runs as written. It is too nested to show as rows.`,
          build.mixed && t`“and” is applied before “or”.`,
        ]
          .filter(Boolean)
          .join(" "));

  // ---------- What is shown ----------
  const named = place.page === "results" ? place.shown : undefined;
  // With none named, the one that runs now; or the last there was.
  const wanted =
    named ?? (place.page === "results" && live === undefined ? recent[0]?.shown : undefined);
  const saved =
    wanted?.kind === "saved"
      ? savedRead.data?.saved.find((item) => item.id === wanted.id)
      : undefined;
  const target = ((): DiscoverShown | undefined => {
    if (place.page !== "results") return undefined;
    if (wanted === undefined) return undefined;
    const runId = wanted.kind === "saved" ? saved?.lastRunId : wanted.id;
    if (wanted.kind !== "run" && wanted.kind !== "saved") return wanted;
    // A run of an agent's search is shown with the others of that search.
    const session = runs.find((run) => run.id === runId)?.sessionId;
    if (session !== undefined) return { kind: "session", id: session };
    return runId === undefined ? undefined : { kind: "run", id: runId };
  })();
  const shownRuns =
    target?.kind === "run"
      ? runs.filter((run) => run.id === target.id)
      : target?.kind === "session"
        ? runs.filter((run) => run.sessionId === target.id).sort((a, b) => a.ts.localeCompare(b.ts))
        : [];
  const shown = useShown(
    target,
    shownRuns.map((run) => run.id),
  );
  // A saved search that has never run has nothing to show: opening it runs it.
  const unrun = saved !== undefined && saved.lastRunId === undefined ? saved : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each saved search opened
  useEffect(() => {
    if (unrun !== undefined && !operations.running) void searchWords(unrun, unrun.name, unrun.id);
  }, [unrun?.id]);
  const session = sessions.find((item) => target?.kind === "session" && item.id === target.id);
  const isLive = place.page === "results" && target === undefined && live !== undefined;
  const found: FoundSet | undefined = isLive
    ? live.result && foundBySearch(live.result)
    : shown.found;
  const queries = isLive ? (live.query ? [live.query] : []) : queriesOf(shownRuns);
  const newest = shownRuns.at(-1);
  const savedAs = savedRead.data?.saved.find(
    (item) => item.id === saved?.id || shownRuns.some((run) => run.id === item.lastRunId),
  );
  // The new works of a saved search are no news once the person leaves its list; they stay marked until it runs again.
  const unread = useRef(new Set<string>());
  if (savedAs !== undefined && !isLive)
    if ((savedAs.newCount ?? 0) + (savedAs.changedCount ?? 0) > 0) unread.current.add(savedAs.id);
    else unread.current.delete(savedAs.id);
  const onPage = savedAs?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: leaving the list of this search is the reason
  useEffect(
    () => () => {
      if (onPage !== undefined && unread.current.delete(onPage))
        bridge.request("discover.saved.seen", { id: onPage }).catch(() => undefined);
    },
    [onPage],
  );
  const { expansion, citations } = shown;
  const title = isLive
    ? live.title
    : (saved?.name ??
      (expansion !== undefined
        ? linkedTitle(
            expansion.direction,
            libraryName(expansion.libraryId),
            expansion.about?.problem,
          )
        : citations !== undefined
          ? linkedTitle("citations", libraryName(citations.libraryId))
          : newest === undefined
            ? (session?.title ?? "")
            : runTitle(newest)));
  const linked = expansion ?? citations;
  const about: FromProblem | undefined =
    expansion?.about === undefined || expansion.libraryId === undefined
      ? undefined
      : {
          id: expansion.about.problem,
          text: expansion.about.text,
          libraryId: expansion.libraryId,
        };
  const shownYears = isLive
    ? live.years
    : linked !== undefined
      ? yearsWords(linked.yearFrom, linked.yearTo)
      : yearsWords(queries[0]?.yearFrom, queries[0]?.yearTo);
  const [selected, setSelected] = useState<string>();
  const works = found?.works ?? [];
  const work = works.find((item) => item.key === selected) ?? works[0];
  const [dock, setDock] = useState<"details" | "agent">("details");
  const [criteria, setCriteria] = useState(false);
  // What was started from another list, and its criteria, are not of this one.
  const shownKey = target && `${target.kind}:${target.id}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another search is on the page
  useEffect(() => {
    setHelping(undefined);
    setCriteria(false);
  }, [shownKey]);

  const judge = (item: Found, verdict: Verdict) => {
    shown.judge(item.key, verdict).then(again, fail);
  };
  const edit = (query: SentQuery | undefined) => {
    if (query === undefined) {
      if (linked !== undefined)
        change({
          direction: expansion?.direction ?? "citations",
          steps: expansion?.depth ?? 1,
          requests: linked.budget,
          ...formYears(linked),
        });
      if (linked?.libraryId !== undefined) setChosenLibrary(linked.libraryId);
      setProblem(about);
      openPage("works");
      return;
    }
    const before = build.empty ? undefined : typedQuery(build.groups, build.expansion);
    const undo = build.load(query.query);
    const without = new Set(
      providers.map(({ id }) => id).filter((id) => !query.providers.includes(id)),
    );
    change({ without, ...formYears(query) });
    openPage("build");
    // The search the person was building is not lost to the one opened in its place.
    if (before !== undefined && before !== query.query)
      say(t`This search took the place of the one you were building.`, async () => undo());
  };
  // `#/discover/build-2`: the second search of the agent's last one.
  const asQuery = place.page === "build" ? place.query : undefined;
  const lastAgent = runs
    .filter((run) => run.origin === "agent")
    .sort((a, b) => b.ts.localeCompare(a.ts))[0];
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the run is known
  useEffect(() => {
    const query =
      asQuery === undefined ? undefined : queriesOf(lastAgent ? [lastAgent] : [])[asQuery - 1];
    if (query !== undefined && providers.length > 0) edit(query);
  }, [asQuery, lastAgent?.id, providers.length]);
  const rerun = async () => {
    const [query] = queries;
    if (savedAs !== undefined) {
      await searchWords(savedAs, savedAs.name, savedAs.id);
    } else if (target?.kind === "session") {
      const c = await bridge.request("discover.session", { sessionId: target.id });
      await ask({
        question: newest?.question ?? title,
        concepts: true,
        ...inYears(c),
        ...(c.providers === undefined ? {} : { providers: c.providers }),
        ...(c.include === undefined ? {} : { include: c.include }),
        ...(c.exclude === undefined ? {} : { exclude: c.exclude }),
        ...(c.screenLimit === undefined ? {} : { screenLimit: c.screenLimit }),
      });
    } else if (linked !== undefined && linked.libraryId !== undefined) {
      await searchWorks({
        libraryId: linked.libraryId,
        direction: expansion?.direction ?? "citations",
        steps: expansion?.depth ?? 1,
        requests: linked.budget,
        problem: about,
        ...inYears(linked),
      });
    } else if (query !== undefined) await searchWords(query, title);
  };
  const help = async (call: () => Promise<{ sessionId: string }>) => {
    try {
      const { sessionId } = await call();
      setHelping(sessionId);
      setDock("agent");
    } catch (failure) {
      fail(failure);
    }
  };
  const helpQuestion = expansion?.about?.question ?? newest?.question ?? lastQuestion;
  const cannotAsk =
    helpQuestion === undefined
      ? t`The agent needs a question to judge by: search with one first`
      : undefined;
  const noList = works.length === 0 ? t`There is no list yet` : undefined;
  const more: readonly MenuRow[] = [
    {
      label: t`Run again`,
      icon: "refresh",
      ...(target?.kind === "session" && { agent: true }),
      ...(operations.running || starting
        ? { reason: t`A search is running. Wait for it, or cancel it.` }
        : { run: () => void rerun().catch(fail) }),
    },
    ...(hasModel || target?.kind === "session"
      ? [
          {
            label: t`What the agent looks for…`,
            icon: "sparkle" as const,
            ...(target?.kind === "session"
              ? {
                  run: () => {
                    setHelping(undefined);
                    setCriteria(true);
                    setDock("agent");
                  },
                }
              : { reason: t`No agent took part in this search` }),
          },
        ]
      : []),
    ...(expansion === undefined
      ? []
      : [
          {
            label: t`Ask the agent to assess them…`,
            icon: "sparkle" as const,
            agent: true as const,
            ...(cannotAsk === undefined
              ? {
                  run: () =>
                    void help(() =>
                      bridge.request("discover.screenExpansion", {
                        expansionId: expansion.id,
                        question: helpQuestion ?? "",
                      }),
                    ),
                }
              : { reason: cannotAsk }),
          },
        ]),
    "-",
    {
      label: t`Export the list…`,
      icon: "download",
      ...(noList === undefined
        ? {
            run: () =>
              saveFile(
                `${fileStem(title).slice(0, 60) || "search"}.csv`,
                csvOf([title, shownYears].filter(Boolean).join(" · "), listRows(works)),
                "text/csv",
              ),
          }
        : { reason: noList }),
    },
  ];
  const [adding, setAdding] = useState<readonly Found[]>();
  const cannotAdd = path.some(isWritable)
    ? undefined
    : t`No library of this project can be added to: add or create one in Libraries`;
  const add = async (list: readonly Found[], to: string) => {
    const name = libraryName(to);
    const problems: string[] = [];
    let added = 0;
    try {
      if (expansion !== undefined)
        for (const { key, title: of = key } of list)
          try {
            await bridge.request("discover.accept", {
              expansionId: expansion.id,
              key,
              libraryId: to,
            });
            added++;
          } catch (failure) {
            problems.push(`${of}: ${messageOf(failure)}`);
          }
      else {
        const result = await bridge.request("discover.import", {
          keys: list.map(({ key }) => key),
          libraryId: to,
        });
        added = result.imported.length;
        problems.push(...result.problems);
      }
      if (problems.length > 0) {
        const total = list.length;
        const reasons = problems.join(" · ");
        fail(new Error(t`${added} of ${total} added to ${name}. ${reasons}`));
      } else
        say(t`${plural(added, { one: "# work added to", other: "# works added to" })} ${name}.`);
    } catch (failure) {
      fail(failure);
    }
    setAdding(undefined);
    shown.reload();
    again();
  };
  const save = async (name: string, weekly: boolean) => {
    const [first] = queries;
    if (first === undefined || newest === undefined) return false;
    try {
      await bridge.request("discover.saved.save", {
        ...(savedAs === undefined ? {} : { id: savedAs.id }),
        name,
        weekly,
        // The searches of an agent are one when they are saved: what any of them finds.
        query:
          queries.length === 1
            ? first.query
            : queries.map(({ query }) => `(${query})`).join(" OR "),
        providers: [...new Set(queries.flatMap((query) => query.providers))],
        ...inYears(first),
        runId: newest.id,
      });
      say(t`Saved as ${name}. It is in the side panel, with your other searches.`);
      again();
      return true;
    } catch (failure) {
      fail(failure);
      return false;
    }
  };

  const strip = (
    <>
      <ProgressStrip operations={operations} />
      <Notice error={error ?? runsRead.error ?? providersRead.error} />
    </>
  );
  if (place.page !== "results")
    return (
      <>
        <main className="main lit-main" aria-label={t`Discover`}>
          <Start
            from={from}
            options={{ ...options, question }}
            opened={place.page === "question" && place.options === true}
            providers={providers}
            build={build}
            vocabulary={vocabulary}
            say={saying}
            library={library}
            libraries={libraries}
            view={view}
            problem={problem}
            bring={[
              {
                label: t`A file with references, or a PDF…`,
                icon: "file-text",
                run: onImportFile,
              },
              { label: t`A folder of PDFs…`, icon: "folder-open", run: () => goImport() },
            ]}
            recent={recent}
            cannotSearch={cannotSearch}
            busy={starting || operations.running}
            onChange={(next) => {
              if (next.question !== undefined) setWrote(true);
              change(next);
            }}
            onLibrary={setChosenLibrary}
            onNoProblem={() => setProblem(undefined)}
            onSearch={start}
            onOpen={(item: Recent) => {
              setLive((now) => (operations.running ? now : undefined));
              open(item.shown);
            }}
          >
            {strip}
          </Start>
          <SayLine />
        </main>
        {place.page === "build" && (
          <VocabularyDock
            vocabulary={vocabulary}
            onTake={(terms, how) => build.change(take(build.groups, terms, how))}
          />
        )}
      </>
    );

  const working = session?.state === "working" || session?.state === "needs_you";
  const sessionId = helping ?? (target?.kind === "session" ? target.id : undefined);
  const told = work?.title ?? "";
  return (
    <>
      <main className="main lit-main" aria-label={t`Discover`}>
        <Results
          key={shownKey ?? "live"}
          title={title}
          years={shownYears}
          queries={queries}
          found={found}
          loading={shown.refreshing || operations.running}
          selected={work?.key}
          nameOf={nameOfSource}
          more={more}
          saveName={savedAs?.name ?? (title.length > 80 ? `${title.slice(0, 79)}…` : title)}
          watch={
            savedAs && {
              weekly: savedAs.weekly === true,
              checkedAt: savedAs.checkedAt,
              failure: savedAs.failure,
              since: savedAs.newSince,
              keys: new Set(savedAs.newKeys),
              changed: new Set(savedAs.changedKeys),
            }
          }
          cannotSave={
            linked !== undefined
              ? t`Only a search made of words can be saved. This one is kept in Your last searches.`
              : newest === undefined
                ? t`There is no search to save yet`
                : undefined
          }
          cannotAdd={cannotAdd}
          onBack={() => openPage(linked !== undefined ? "works" : "question")}
          onEdit={edit}
          onSave={save}
          onSelect={(key) => {
            setSelected(key);
            if (helping === undefined) setDock("details");
          }}
          onJudge={judge}
          onAdd={setAdding}
        >
          {isLive && strip}
          <Notice error={shown.error} />
          {(shown.refreshing || (isLive && live.plain === true && error === undefined)) && (
            <p className="empty" role="status">
              <Trans>Asking who cites your works…</Trans>
            </p>
          )}
          {target?.kind === "session" && shownRuns.length === 0 && session !== undefined && (
            <p className="empty" role="status">
              {working ? (
                <Trans>
                  The agent is writing the searches. The works appear here as they come.
                </Trans>
              ) : (
                <Trans>The agent ended without a search. Its conversation says why.</Trans>
              )}
            </p>
          )}
          {target === undefined &&
            !isLive &&
            runsRead.data !== undefined &&
            unrun === undefined && (
              <p className="empty">
                <Trans>There is no search here yet.</Trans>
              </p>
            )}
        </Results>
        <SayLine />
      </main>
      <aside className="dock" aria-label={t`Dock`} id="dock">
        <Tabs<"details" | "agent">
          prefix=""
          label={t`Dock panels`}
          tabs={[
            { id: "details", label: t`Details`, icon: "file-text" },
            { id: "agent", label: t`Agent`, icon: "sparkle" },
          ]}
          selected={dock}
          onSelect={setDock}
        />
        <div
          className="dock-body"
          role="tabpanel"
          id="panel-details"
          aria-labelledby="tab-details"
          hidden={dock !== "details"}
        >
          <div className="dock-scroll">
            {work === undefined ? (
              <p className="meta">
                <Trans>The work you select in the list is shown here.</Trans>
              </p>
            ) : (
              <WorkDetails
                key={work.key}
                work={work}
                queries={queries}
                nameOf={nameOfSource}
                busy={adding !== undefined}
                cannotAdd={cannotAdd}
                cannotAsk={cannotAsk}
                onJudge={(verdict) => judge(work, verdict)}
                onAdd={() => setAdding([work])}
                onReassess={() =>
                  void help(() =>
                    bridge.request("discover.reassess", {
                      key: work.key,
                      question: helpQuestion ?? "",
                    }),
                  )
                }
              />
            )}
          </div>
        </div>
        <div
          className="dock-body"
          role="tabpanel"
          id="panel-agent"
          aria-labelledby="tab-agent"
          hidden={dock !== "agent"}
        >
          <AgentTab
            sessionId={sessionId}
            runs={shown.runs}
            criteriaOpen={criteria}
            about={
              work === undefined
                ? undefined
                : // What the agent is told is for it, not for the person: it is not translated.
                  { shown: told, told: `About the work "${told}" (${work.doi ?? work.key}):` }
            }
            nameOf={nameOfSource}
          />
        </div>
      </aside>
      {adding !== undefined && (
        <LibraryChoice
          path={path}
          start={libraryId ?? path.find(isWritable)?.id}
          note={
            <Trans>
              Each one becomes a reference in the library you choose. Nothing else is added.
            </Trans>
          }
          onAdd={(to) => add(adding, to)}
          onCancel={() => setAdding(undefined)}
        >
          <ul className="lit-adding" aria-label={t`Works to add`}>
            {adding.map((item) => (
              <li key={item.key}>{item.title ?? item.doi ?? item.key}</li>
            ))}
          </ul>
        </LibraryChoice>
      )}
    </>
  );
}
