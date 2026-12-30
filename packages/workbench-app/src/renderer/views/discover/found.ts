import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
import { sayPlain } from "../../bridge/refusal.ts";
import { i18n } from "../../i18n/language.ts";
import type { DiscoverShown } from "../../route";
import type {
  CitationsView,
  Expansion,
  Found,
  Hidden,
  Run,
  RunResult,
  Saved,
  Search,
  Session,
} from "./types";

/** What is on the page after a search, whatever made it (ADR-0074 decision 3). */
export interface FoundSet {
  readonly works: readonly Found[];
  /** Not listed: the DOI they came with does not exist. */
  readonly hidden: readonly Hidden[];
  readonly sources: readonly SourceRow[];
  /** What the numbers do not say by themselves. */
  readonly notes: readonly string[];
}
/** One line of "What each source gave". */
export interface SourceRow {
  readonly id: string;
  /** Works of the list this source has. */
  readonly kept?: number;
  /** What the source says it has in all. */
  readonly total?: number;
  readonly read: string;
  readonly answered: boolean;
}
/** One of the searches as it was sent, numbered over all the runs of an agent's search. */
export interface SentQuery {
  readonly runId: string;
  /** Its number in its own run, from 1. */
  readonly n: number;
  readonly query: string;
  readonly providers: readonly string[];
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly cites?: readonly string[];
}

const number = (n: number) => n.toLocaleString(i18n.locale);
type Coverage = Run["queries"][number]["coverage"][number];
const ANSWERED: ReadonlySet<string> = new Set(["ok", "budget_exhausted"]);

/** Why a source gave nothing, in words. */
function whyNot({ status, detail }: { status: string; detail?: string | undefined }): string {
  switch (status) {
    case "rate_limited":
      return i18n._(msg`Did not answer: it limited the requests`);
    case "inactive_no_key":
      return i18n._(msg`Not asked: it needs a key`);
    case "unsupported_query":
      return i18n._(msg`Not asked: it cannot run this search`);
    case "offline":
      return i18n._(msg`Not asked: there is no network access`);
    default:
      return detail === undefined
        ? i18n._(msg`Did not answer`)
        : i18n._(msg`Did not answer: ${{ detail: sayPlain(detail) }}`);
  }
}
/** How much of what a source has was read. */
function howMuch(read: number, total: number | undefined): string {
  if (total === undefined) return i18n._(msg`${{ read: number(read) }} were read`);
  return read < total
    ? i18n._(msg`The first ${{ read: number(read) }} were read`)
    : i18n._(msg`All were read`);
}
const sum = (values: readonly (number | undefined)[]) =>
  values.reduce<number>((all, value) => all + (value ?? 0), 0);

export const queriesOf = (runs: readonly Run[]): SentQuery[] =>
  runs.flatMap((run) =>
    run.queries.map(({ query, providers, yearFrom, yearTo, cites }, i) => ({
      runId: run.id,
      n: i + 1,
      query,
      providers,
      ...(yearFrom === undefined ? {} : { yearFrom }),
      ...(yearTo === undefined ? {} : { yearTo }),
      ...(cites === undefined ? {} : { cites }),
    })),
  );

function sourceRows(coverage: readonly Coverage[], works: readonly Found[]): SourceRow[] {
  return [...new Set(coverage.map(({ provider }) => provider))].map((id) => {
    const asked = coverage.filter(({ provider }) => provider === id);
    const answers = asked.filter(({ status }) => ANSWERED.has(status));
    const missed = asked.find(({ status }) => !ANSWERED.has(status));
    if (answers.length === 0)
      return { id, answered: false, read: whyNot(missed ?? { status: "failed" }) };
    // A total is said only when every answer states one: the sum of some would be a wrong number.
    const total = answers.every((answer) => answer.total !== undefined)
      ? sum(answers.map((answer) => answer.total))
      : undefined;
    const much = howMuch(sum(answers.map((answer) => answer.kept ?? answer.returned)), total);
    // Few works, or none, from a connection nobody tried says nothing of what the source has (ADR-0008).
    const read = answers.some(({ liveCheck }) => liveCheck?.status === "not_verified_live")
      ? `${much}. ${i18n._(msg`This connection was never tried with a real key: it may miss works`)}`
      : much;
    const failed = asked.length - answers.length;
    return {
      id,
      answered: true,
      kept: works.filter((work) => work.foundBy.some(({ provider }) => provider === id)).length,
      ...(total === undefined ? {} : { total }),
      read:
        missed === undefined
          ? read
          : `${read}. ${i18n._(msg`${{ failed }} of ${{ searches: asked.length }} searches:`)} ${whyNot(missed)}`,
    };
  });
}

/** The runs of one search as one list: an agent's search goes on in a second run, and a work is there once. */
export function foundByRuns(runs: readonly RunResult[]): FoundSet {
  const ids = new Set(runs.map(({ run }) => run.id));
  const works = new Map<string, Found>();
  const hidden = new Map<string, Hidden>();
  for (const result of runs) {
    for (const work of result.results)
      works.set(work.key, {
        ...work,
        // Another search may have found it too; what is said here is of this one.
        foundBy: work.foundBy.filter(({ runId }) => ids.has(runId)),
      });
    for (const work of result.hidden) hidden.set(work.doi, work);
  }
  const list = [...works.values()];
  const unverified = sum(runs.map(({ run }) => run.doiChecks?.unverified));
  return {
    works: list,
    hidden: [...hidden.values()],
    sources: sourceRows(
      runs.flatMap(({ run }) => run.queries.flatMap((query) => query.coverage)),
      list,
    ),
    notes: [
      i18n._(
        msg`Works that several sources have are counted once in the ${{ found: number(list.length) }}.`,
      ),
      ...(unverified === 0
        ? []
        : [i18n._(msg`The DOI registry did not answer about ${{ unverified }} of them.`)]),
    ],
  };
}

/** The query number of a work's finds, over all the searches of the list. */
export const queryNumbers = (work: Found, queries: readonly SentQuery[]): number[] => [
  ...new Set(
    work.foundBy
      .map(({ runId, query }) => queries.findIndex((q) => q.runId === runId && q.n === query) + 1)
      .filter((n) => n > 0),
  ),
];

/** A search that left no record, because no source could be asked: what each one said. */
export function foundBySearch({ perProvider, results, hidden }: Search): FoundSet {
  return {
    works: results,
    hidden,
    sources: perProvider.map(({ id, status, reason, count, kept, total }) =>
      status === "ok"
        ? {
            id,
            answered: true,
            kept: count ?? 0,
            ...(total === undefined ? {} : { total }),
            read: howMuch(kept ?? count ?? 0, total),
          }
        : { id, answered: false, read: whyNot({ status, detail: reason }) },
    ),
    notes: [],
  };
}

export function foundByExpansion(result: Methods["discover.expansion"]["result"]): FoundSet {
  const { expansion, candidates, hidden } = result;
  const { used, budget, stoppedBy, detail, seedsDropped = 0, frontierDropped = 0 } = expansion;
  const failed = stoppedBy === "offline" || stoppedBy === "error";
  return {
    works: candidates,
    hidden,
    sources: [
      {
        id: "openalex",
        answered: !failed,
        ...(failed ? {} : { kept: candidates.length }),
        read: failed
          ? whyNot({ status: stoppedBy === "offline" ? "offline" : "failed", detail })
          : stoppedBy === "budget"
            ? i18n._(msg`It stopped after the ${{ budget }} requests it was given`)
            : i18n._(msg`All were read, in ${{ used }} requests`),
      },
    ],
    notes: [
      ...(seedsDropped === 0
        ? []
        : [i18n._(msg`${{ seedsDropped }} of your works were not asked about: too many at once.`)]),
      ...(frontierDropped === 0
        ? []
        : [i18n._(msg`${{ frontierDropped }} works were not followed to the next step.`)]),
    ],
  };
}

export function foundByCitations(view: CitationsView): FoundSet {
  const { works, asOf, capped, failures, outsideYears, withoutDoi, stale, failedReason } = view;
  return {
    works,
    hidden: [],
    sources: view.providers.map(({ id, status, detail, read = 0, budget = 0 }) => {
      const answered = status === "read" || status === "out_of_budget";
      return {
        id,
        answered,
        ...(answered ? { kept: works.length } : {}),
        read:
          status === "read"
            ? i18n._(msg`Asked about ${{ read }} of your works`)
            : status === "out_of_budget"
              ? i18n._(msg`It stopped after the ${{ budget }} requests it was given`)
              : status === "not_asked"
                ? i18n._(msg`Not asked: ${{ detail: detail ?? "" }}`)
                : whyNot({ status: "failed", detail }),
      };
    }),
    notes: [
      ...(asOf === null
        ? []
        : [
            i18n._(
              msg`This is what was known on ${{ day: new Date(asOf).toLocaleDateString(i18n.locale, { day: "numeric", month: "long", year: "numeric" }) }}.`,
            ),
          ]),
      ...(stale
        ? [
            i18n._(
              msg`The last try failed, so this is the earlier answer: ${{ why: sayPlain(failedReason ?? "") }}`,
            ),
          ]
        : []),
      ...(withoutDoi === 0
        ? []
        : [i18n._(msg`${{ withoutDoi }} of your works have no DOI and were not asked about.`)]),
      ...(failures.length === 0
        ? []
        : [
            i18n._(
              msg`${{ failed: failures.length }} of your works could not be read: ${{ why: [...new Set(failures.map(({ reason }) => reason))].join("; ") }}`,
            ),
          ]),
      ...(capped === 0
        ? []
        : [
            i18n._(
              msg`${{ capped }} more that cite them are not listed: only the most cited ones of each work were read.`,
            ),
          ]),
      ...(outsideYears === 0
        ? []
        : [i18n._(msg`${{ outsideYears }} more are outside these years.`)]),
    ],
  };
}

// ---------- The state of a work ----------

export type Mark = "relevant" | "unclear" | "none" | "not";
export const markOf = ({ relevance }: Found): Mark =>
  relevance.verdict === undefined
    ? "none"
    : relevance.verdict === "not_relevant"
      ? "not"
      : relevance.verdict;
export type Verdict = NonNullable<Found["relevance"]["verdict"]>;
export type Show = "all" | Mark;
export const SHOWS: readonly Show[] = ["all", "relevant", "unclear", "none", "not"];
export const shownWorks = (works: readonly Found[], show: Show): readonly Found[] =>
  show === "all" ? works : works.filter((work) => markOf(work) === show);
/** What the main action adds: relevant works that no library of the project has. */
export const toAdd = (works: readonly Found[]): Found[] =>
  works.filter((work) => markOf(work) === "relevant" && work.library === null);

/** "A. Brandt et al. · 2023 · Int. J. Fatigue": up to two authors, then the first one and the rest. */
export function workMeta({ authors = [], year, venue }: Found): string {
  const [first] = authors;
  return [
    authors.length > 2
      ? i18n._(msg`${{ first }} et al.`)
      : authors.length > 0
        ? authors.join(", ")
        : undefined,
    year,
    venue,
  ]
    .filter(Boolean)
    .join(" · ");
}

// ---------- Your last searches ----------

export interface Recent {
  readonly shown: DiscoverShown;
  readonly title: string;
  readonly ts: string;
  readonly found: number;
  readonly toDecide: number;
}
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** What a run is called: the question, or the search itself when a person wrote it. */
export const runTitle = (run: Run): string => oneLine(run.question ?? run.queries[0]?.query ?? "");
export function linkedTitle(
  direction: Expansion["direction"],
  library: string,
  problem?: string,
): string {
  if (problem !== undefined) {
    if (direction === "citations") return i18n._(msg`Works that cite those stating ${{ problem }}`);
    if (direction === "references") return i18n._(msg`Works cited by those stating ${{ problem }}`);
    return i18n._(msg`Works linked to those stating ${{ problem }}`);
  }
  if (direction === "citations") return i18n._(msg`Works that cite ${{ library }}`);
  if (direction === "references") return i18n._(msg`Works that ${{ library }} cites`);
  return i18n._(msg`Works that cite ${{ library }}, and works it cites`);
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((one) => b.includes(one));

/** Every search that was kept, the newest first. The runs of one agent session are one search. */
export function recentSearches(
  runs: readonly Run[],
  sessions: readonly Session[],
  expansions: readonly Expansion[],
  citations: readonly CitationsView[],
  libraryName: (id: string | undefined) => string,
  saved: readonly Saved[] = [],
): Recent[] {
  // A search that has a name is one row by that name, however many weeks it was looked at again.
  const named = (run: Run): Saved | undefined =>
    run.sessionId === undefined && run.queries.length === 1
      ? saved.find(
          ({ query, yearFrom, yearTo, providers }) =>
            run.queries[0]?.query === query &&
            sameSet(run.queries[0].providers, providers) &&
            run.queries[0]?.yearFrom === yearFrom &&
            run.queries[0]?.yearTo === yearTo,
        )
      : undefined;
  const last = new Map<string, Run>();
  for (const run of runs) {
    const one = named(run);
    if (one === undefined) continue;
    // What its row says is of the run that it opens.
    const opens = runs.find(({ id }) => id === one.lastRunId);
    if (opens !== undefined) last.set(one.id, opens);
    else if (run.ts > (last.get(one.id)?.ts ?? "")) last.set(one.id, run);
  }
  const bySession = new Map<string, Run[]>();
  for (const run of runs)
    if (run.sessionId !== undefined)
      bySession.set(run.sessionId, [...(bySession.get(run.sessionId) ?? []), run]);
  const all: Recent[] = [
    ...runs
      .filter((run) => run.sessionId === undefined && named(run) === undefined)
      .map((run) => ({
        shown: { kind: "run" as const, id: run.id },
        title: runTitle(run),
        ts: run.ts,
        found: run.found,
        toDecide: run.notAssessed,
      })),
    ...[...last].map(([id, run]) => ({
      shown: { kind: "saved" as const, id },
      title: saved.find((one) => one.id === id)?.name ?? runTitle(run),
      ts: run.ts,
      found: run.found,
      toDecide: run.notAssessed,
    })),
    ...[...bySession].map(([id, of]) => {
      const newest = of.reduce((a, b) => (a.ts > b.ts ? a : b));
      // The session counts a work of two of its runs once; without it the larger run is the honest least.
      const held = sessions.find((session) => session.id === id)?.run;
      return {
        shown: { kind: "session" as const, id },
        title: runTitle(newest),
        ts: newest.ts,
        found: held?.found ?? Math.max(...of.map((run) => run.found)),
        toDecide:
          held === undefined
            ? Math.max(...of.map((run) => run.notAssessed))
            : held.found - held.screened,
      };
    }),
    ...expansions.map((expansion) => ({
      shown: { kind: "expansion" as const, id: expansion.id },
      title: linkedTitle(
        expansion.direction,
        libraryName(expansion.libraryId),
        expansion.about?.problem,
      ),
      ts: expansion.ts,
      found: expansion.candidates,
      toDecide: expansion.undecided,
    })),
    ...citations.flatMap((view) =>
      view.asOf === null
        ? []
        : [
            {
              shown: { kind: "citations" as const, id: view.libraryId },
              title: linkedTitle("citations", libraryName(view.libraryId)),
              ts: view.asOf,
              found: view.works.length,
              toDecide: view.works.filter((work) => markOf(work) === "none").length,
            },
          ],
    ),
  ];
  return all.sort((a, b) => b.ts.localeCompare(a.ts));
}

/** "today", "yesterday", "19 Dec", and the year when it is another one. */
export function dayWords(ts: string, now: Date): string {
  const at = new Date(ts);
  const midnight = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  if (days === 0 || days === -1)
    return new Intl.RelativeTimeFormat(i18n.locale, { numeric: "auto" }).format(days, "day");
  const parts = new Intl.DateTimeFormat(i18n.locale, { day: "numeric", month: "short" });
  const day = at.getDate();
  const month = parts.formatToParts(at).find((part) => part.type === "month")?.value ?? "";
  return at.getFullYear() === now.getFullYear()
    ? `${day} ${month}`
    : `${day} ${month} ${at.getFullYear()}`;
}
export function yearsWords(from: number | undefined, to: number | undefined): string | undefined {
  if (from === undefined && to === undefined) return undefined;
  if (to === undefined) return i18n._(msg`from ${{ from }}`);
  return from === undefined ? i18n._(msg`until ${{ to }}`) : `${from}–${to}`;
}

/** The list as a table for another program: what each work is, and what was decided. */
export function listRows(works: readonly Found[]): {
  head: readonly string[];
  rows: readonly (readonly string[])[];
} {
  return {
    head: [
      "title",
      "authors",
      "year",
      "venue",
      "doi",
      "arxiv",
      "verdict",
      "decided_by",
      "reason",
      "library",
    ],
    rows: works.map((work) => [
      work.title ?? "",
      (work.authors ?? []).join("; "),
      work.year ?? "",
      work.venue ?? "",
      work.doi ?? "",
      work.arxiv ?? "",
      work.relevance.verdict ?? "not_assessed",
      work.relevance.by === "none" ? "" : work.relevance.by,
      work.relevance.reason ?? "",
      work.library?.libraryId ?? "",
    ]),
  };
}
