/**
 * What running the calculations again says, as evidence of a review (ADR-0079 decision 5.2). They run in a copy of the
 * project; what they give is compared with what was kept, with what a notebook shows and with the files that they write.
 */
import type { Evidence } from "@kinquiria/core";
import type { Again, RunAgain } from "./results-check.js";

type Fact = Omit<Evidence, "id">;

/** What a review asks to be run: the calculation it is about, or those that made the results it rests on. */
export interface ToRun {
  readonly analyses: readonly string[];
  readonly kept: readonly string[];
  /** A script or a notebook that repeats a case whose result is known. */
  readonly knownCase?: string;
}

export const RUN_AGAIN = "The calculation gives the same result when it is run again";
export const runsToItsEnd = (path: string): string => `${path} runs to its end`;
export const knownCaseOf = (path: string): string =>
  `${path} repeats a case whose result is known, and it comes out`;

/** Characters of what a script printed that a reviewer reads. */
const MOST_PRINTED = 1500;
const seconds = (run: RunAgain): string =>
  run.seconds < 10 ? `${run.seconds.toFixed(1)} s` : `${Math.round(run.seconds)} s`;
const percent = (share: number): string => `${Number((share * 100).toPrecision(2))} %`;
const nameList = (all: readonly string[]): string =>
  `${all.slice(0, 5).join(", ")}${all.length > 5 ? ` and ${all.length - 5} more` : ""}`;

const howOther = ({ name, outcome, changed, values, most }: Again): string =>
  outcome === "absent"
    ? `${name} did not come out`
    : changed === undefined || values === undefined
      ? `${name} is another`
      : `${name}: ${changed} of ${values} values are others${most === undefined ? "" : `, by ${percent(most)} at most`}`;

/** Why a run says nothing, or nothing when it does. */
function silent(run: RunAgain, minutes: number): string | undefined {
  if (run.state === "missing") return `${run.path} is not in the project now.`;
  if (run.state === "stopped") return `${run.path} had not ended after ${minutes} minutes.`;
  return undefined;
}
const failure = (run: RunAgain): string =>
  `${run.path} was run again, whole and in a clean session, and ended with an error${run.cell === undefined ? "" : ` in cell ${run.cell}`}: ${run.error ?? "it did not end"}`;

/** Whether the results of one run are those there were. A picture or a line of text that is another proves nothing alone. */
function same(run: RunAgain): Fact {
  const what = RUN_AGAIN;
  const kind = "reproduction" as const;
  if (run.state === "failed") return { kind, what, how: failure(run), outcome: "failed" };
  const ran = `${run.path} was run again, whole and in a clean session, in ${seconds(run)}`;
  const equal = run.results.filter(({ outcome }) => outcome === "same");
  const others = run.results.filter(({ outcome }) => outcome !== "same");
  const wrong = others.filter(
    ({ type, outcome, changed }) =>
      type === "table" || (type === "text" ? changed !== undefined : outcome === "absent"),
  );
  const names = (list: readonly Again[]) => nameList([...new Set(list.map(({ name }) => name))]);
  const said = equal.length === 0 ? "" : ` The same: ${names(equal)}.`;
  if (wrong.length > 0)
    return {
      kind,
      what,
      how: `${ran}. Not the same: ${wrong.slice(0, 5).map(howOther).join("; ")}.${said}`,
      outcome: "failed",
    };
  const drawn =
    others.length === 0
      ? ""
      : ` Not compared by their numbers, and not identical: ${names(others)}.`;
  const text = run.printed ?? "";
  const printed =
    text === ""
      ? ""
      : ` It printed: “${text.slice(0, MOST_PRINTED)}${text.length > MOST_PRINTED ? "…" : ""}”`;
  return equal.length === 0
    ? {
        kind,
        what,
        how: `${ran}, and it keeps no numbers to compare.${drawn}${printed}`,
        outcome: "not_checked",
      }
    : { kind, what, how: `${ran}.${said}${drawn}`, outcome: "passed" };
}

export interface RanAgain {
  readonly runs: readonly RunAgain[];
  readonly reason?: string;
  readonly minutes: number;
  /** The revisions the reviewers read, by path: another one that ran is not what they judge. */
  readonly frozen: ReadonlyMap<string, string>;
  /** The code of the known case compares something by itself. */
  readonly compares: boolean;
}

/** The evidence with what the runs said in the place of what was still to be run. */
export function withRuns(
  evidence: readonly Evidence[],
  asked: ToRun,
  ran: RanAgain,
): readonly Evidence[] {
  const own = ran.runs.filter(({ path }) => path !== asked.knownCase || isAsked(asked, path));
  const known = ran.runs.find(({ path }) => path === asked.knownCase);
  const other = (run: RunAgain) => {
    const read = ran.frozen.get(run.path);
    return read !== undefined && run.revision !== undefined && read !== run.revision
      ? `${run.path} changed after the reviewers' copy was made, so what ran is not what they read.`
      : undefined;
  };
  const facts: Fact[] = [];
  for (const run of own) {
    const no = silent(run, ran.minutes) ?? other(run);
    facts.push(
      no === undefined
        ? same(run)
        : { kind: "reproduction", what: RUN_AGAIN, how: no, outcome: "not_checked" },
    );
    if (no === undefined)
      facts.push({
        kind: "execution",
        what: runsToItsEnd(run.path),
        how:
          run.state === "ok"
            ? `This version was run whole in a clean session, in ${seconds(run)}.`
            : failure(run),
        outcome: run.state === "ok" ? "passed" : "failed",
      });
  }
  if (own.length === 0 && (asked.analyses.length > 0 || asked.kept.length > 0))
    facts.push({
      kind: "reproduction",
      what: RUN_AGAIN,
      how: ran.reason ?? "No analysis of the project made what it rests on, so nothing was run.",
      outcome: "not_checked",
    });
  if (asked.knownCase !== undefined) {
    const no = known === undefined ? ran.reason : (silent(known, ran.minutes) ?? other(known));
    facts.push({
      kind: "known_case",
      what: knownCaseOf(asked.knownCase),
      how:
        known === undefined || no !== undefined
          ? (no ?? "It was not run.")
          : known.state === "failed"
            ? failure(known)
            : ran.compares
              ? `It was run in ${seconds(known)} and ended without an error. What it compares, and how near it has to be, is in its code.`
              : "It ran to its end, and its code compares nothing: it has no assertion that could fail.",
      outcome:
        known === undefined || no !== undefined
          ? "not_checked"
          : known.state === "failed"
            ? "failed"
            : ran.compares
              ? "passed"
              : "not_checked",
    });
  }
  // What a record of the ledger says stays beside it; what was not known gives its place.
  const left = evidence.filter(
    (one) =>
      !facts.some(
        ({ kind, what }) =>
          kind === one.kind &&
          (kind === "execution" ? what === one.what : one.outcome === "not_checked"),
      ),
  );
  return [...facts, ...left].map(({ kind, what, how, outcome }, index) => ({
    id: `e${index + 1}`,
    kind,
    what,
    how,
    outcome,
  }));
}
const isAsked = (asked: ToRun, path: string): boolean => asked.analyses.includes(path);

/** Code that stops when a number is not the expected one. */
export const comparesByItself = (code: string): boolean =>
  /\bassert\b|\bassert_\w+\s*\(|\braise\b|\bsys\.exit\s*\(/.test(code.replace(/#.*$/gm, ""));
