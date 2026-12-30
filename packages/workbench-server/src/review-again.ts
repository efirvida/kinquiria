/**
 * What running the calculations again says, as evidence of a review (ADR-0079 decision 5.2). They run in a copy of the
 * project; what they give is compared with what was kept, with what a notebook shows and with the files that they write.
 */
import { type Evidence, type Sentence, sayIt } from "@kinquiria/core";
import type { Again, RunAgain } from "./results-check.js";
import { asEvidence, type Fact, factSays, numbered } from "./review-facts.js";

/** What a review asks to be run: the calculation it is about, or those that made the results it rests on. */
export interface ToRun {
  readonly analyses: readonly string[];
  readonly kept: readonly string[];
  /** A script or a notebook that repeats a case whose result is known. */
  readonly knownCase?: string;
}

export const RUN_AGAIN = factSays("The calculation gives the same result when it is run again");
export const runsToItsEnd = (path: string) => factSays("{path} runs to its end", { path });
export const knownCaseOf = (path: string) =>
  factSays("{path} repeats a case whose result is known, and it comes out", { path });

/** Characters of what a script printed that a reviewer reads. */
const MOST_PRINTED = 1500;
const MOST_NAMED = 5;
const seconds = (run: RunAgain): string =>
  run.seconds < 10 ? run.seconds.toFixed(1) : `${Math.round(run.seconds)}`;
const names = (list: readonly Again[]): string => {
  const all = [...new Set(list.map(({ name }) => name))];
  return `${all.slice(0, MOST_NAMED).join(", ")}${all.length > MOST_NAMED ? ` (+${all.length - MOST_NAMED})` : ""}`;
};

const howOther = ({ name, outcome, changed, values, most }: Again): Sentence =>
  outcome === "absent"
    ? factSays("{name} did not come out.", { name })
    : changed === undefined || values === undefined
      ? factSays("{name} is another.", { name })
      : most === undefined
        ? factSays("{name}: {changed} of {values} values are others.", { name, changed, values })
        : factSays("{name}: {changed} of {values} values are others, by {most} % at most.", {
            name,
            changed,
            values,
            most: Number((most * 100).toPrecision(2)),
          });

/** Why a run says nothing, or nothing when it does. */
function silent(run: RunAgain, minutes: number): Sentence | undefined {
  const { path } = run;
  if (run.state === "missing") return factSays("{path} is not in the project now.", { path });
  if (run.state === "stopped")
    return factSays("{path} had not ended after {minutes} minutes.", { path, minutes });
  return undefined;
}
const failure = ({ path, cell, error }: RunAgain): readonly Sentence[] => [
  cell === undefined
    ? factSays("{path} was run again, whole and in a clean session, and ended with an error.", {
        path,
      })
    : factSays(
        "{path} was run again, whole and in a clean session, and ended with an error in cell {cell}.",
        { path, cell },
      ),
  ...(error === undefined ? [] : [factSays("The error: {error}", { error })]),
];

/** Whether the results of one run are those there were. A picture or a line of text that is another proves nothing alone. */
function same(run: RunAgain): Fact {
  const base = { kind: "reproduction" as const, what: RUN_AGAIN };
  if (run.state === "failed") return { ...base, how: failure(run), outcome: "failed" };
  const ran = factSays("{path} was run again, whole and in a clean session, in {seconds} s.", {
    path: run.path,
    seconds: seconds(run),
  });
  const equal = run.results.filter(({ outcome }) => outcome === "same");
  const others = run.results.filter(({ outcome }) => outcome !== "same");
  const wrong = others.filter(
    ({ type, outcome, changed }) =>
      type === "table" || (type === "text" ? changed !== undefined : outcome === "absent"),
  );
  const alike = equal.length === 0 ? [] : [factSays("The same: {names}.", { names: names(equal) })];
  if (wrong.length > 0)
    return {
      ...base,
      how: [ran, ...wrong.slice(0, MOST_NAMED).map(howOther), ...alike],
      outcome: "failed",
    };
  const drawn =
    others.length === 0
      ? []
      : [
          factSays("Not compared by their numbers, and not identical: {names}.", {
            names: names(others),
          }),
        ];
  if (equal.length > 0) return { ...base, how: [ran, ...alike, ...drawn], outcome: "passed" };
  const text = run.printed ?? "";
  return {
    ...base,
    how: [
      ran,
      factSays("It keeps no numbers to compare."),
      ...drawn,
      ...(text === ""
        ? []
        : [
            factSays("It printed: “{text}”", {
              text: `${text.slice(0, MOST_PRINTED)}${text.length > MOST_PRINTED ? "…" : ""}`,
            }),
          ]),
    ],
    outcome: "not_checked",
  };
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
      ? factSays(
          "{path} changed after the reviewers' copy was made, so what ran is not what they read.",
          { path: run.path },
        )
      : undefined;
  };
  const why =
    ran.reason === undefined
      ? undefined
      : factSays("It could not be run: {reason}", { reason: ran.reason });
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
            ? factSays("This version was run whole in a clean session, in {seconds} s.", {
                seconds: seconds(run),
              })
            : failure(run),
        outcome: run.state === "ok" ? "passed" : "failed",
      });
  }
  if (own.length === 0 && (asked.analyses.length > 0 || asked.kept.length > 0))
    facts.push({
      kind: "reproduction",
      what: RUN_AGAIN,
      how: why ?? factSays("No analysis of the project made what it rests on, so nothing was run."),
      outcome: "not_checked",
    });
  if (asked.knownCase !== undefined) {
    const no = known === undefined ? why : (silent(known, ran.minutes) ?? other(known));
    facts.push({
      kind: "known_case",
      what: knownCaseOf(asked.knownCase),
      how:
        known === undefined || no !== undefined
          ? (no ?? factSays("It was not run."))
          : known.state === "failed"
            ? failure(known)
            : ran.compares
              ? factSays(
                  "It was run in {seconds} s and ended without an error. What it compares, and how near it has to be, is in its code.",
                  { seconds: seconds(known) },
                )
              : factSays(
                  "It ran to its end, and its code compares nothing: it has no assertion that could fail.",
                ),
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
          (kind === "execution" ? sayIt(what) === one.what : one.outcome === "not_checked"),
      ),
  );
  return numbered([...facts.map(asEvidence), ...left]);
}
const isAsked = (asked: ToRun, path: string): boolean => asked.analyses.includes(path);

/** Code that stops when a number is not the expected one. */
export const comparesByItself = (code: string): boolean =>
  /\bassert\b|\bassert_\w+\s*\(|\braise\b|\bsys\.exit\s*\(/.test(code.replace(/#.*$/gm, ""));
