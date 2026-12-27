/**
 * The plan of the study (ADR-0092): what the person wants to find out, expects and will measure, written before the data are
 * looked at and fixed with a date. One file of the project keeps every version as it was fixed, and what the person said of
 * each claim: which expectation it answers, or that it was found on the way. The record of a claim does not change for it,
 * and nothing here judges: it says what was fixed when, and what was kept before.
 */
import { readFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { isRecord } from "./common-schemas.js";
import { refusal } from "./errors.js";
import type { Methods } from "./methods.js";

type Written = Methods["plan.fix"]["params"]["plan"];
type Read = Methods["plan.read"]["result"];
export type ClaimPlan = NonNullable<Methods["ledger.claim"]["result"]["plan"]>;

interface Expectation {
  readonly id: string;
  readonly text: string;
}
interface Version extends Omit<Written, "expects"> {
  readonly at: string;
  readonly by: string;
  readonly reason?: string;
  /** The results that were kept by then. */
  readonly results: number;
  readonly expects: readonly Expectation[];
}
/** What a person said of a claim, and when. The last one counts, and the others stay. */
interface Mark {
  readonly claim: string;
  readonly at: string;
  readonly by: string;
  /** An expectation, or `found`; absent when the person took back what they had said. */
  readonly plan?: string;
}
interface Kept {
  readonly draft?: Written;
  readonly versions: readonly Version[];
  readonly marks: readonly Mark[];
}
export const FOUND = "found";
const ANSWERS = ["question", "measures", "analysis", "excludes", "wrong"] as const;

const tidy = (plan: Written): Written => ({
  question: plan.question.trim(),
  expects: [...new Set(plan.expects.map((one) => one.trim()).filter(Boolean))],
  measures: plan.measures.trim(),
  analysis: plan.analysis.trim(),
  excludes: plan.excludes.trim(),
  wrong: plan.wrong.trim(),
});

export type StudyPlan = ReturnType<typeof createStudyPlan>;
export function createStudyPlan(options: {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly person: () => string;
  /** When each figure and table of the person was kept. */
  readonly keptAt: () => readonly string[];
  readonly changed: () => void;
}) {
  const file = () => layoutPath(options.projectDir, "studyPlan");

  function load(): Kept {
    let text: string;
    try {
      text = readFileSync(file(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { versions: [], marks: [] };
      throw error;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = undefined;
    }
    // Damaged, it is not read as "there is no plan": what is written over cannot be brought back.
    if (!isRecord(value) || !Array.isArray(value.versions) || !Array.isArray(value.marks))
      throw refusal("rejected", "The file of the study plan cannot be read.");
    return value as unknown as Kept;
  }
  const store = (kept: Kept) => writeWhole(file(), jsonText({ format: 1, ...kept }));

  const markOf = ({ marks }: Kept, claim: string): string | undefined =>
    marks.findLast((one) => one.claim === claim)?.plan;
  /** An expectation, and when it was fixed first. */
  function expectation({ versions }: Kept, id: string) {
    for (const { at, expects } of versions) {
      const found = expects.find((one) => one.id === id);
      if (found !== undefined) return { ...found, since: at };
    }
    return undefined;
  }

  return {
    read(claims: readonly { readonly id: string; readonly text: string }[]): Read {
      const kept = load();
      const saying = (plan: string | undefined) =>
        claims.filter(({ id }) => markOf(kept, id) === plan).map(({ id, text }) => ({ id, text }));
      return {
        results: options.keptAt().length,
        versions: kept.versions
          .map(({ expects, by, ...one }, at) => ({
            ...one,
            by,
            version: at + 1,
            ...(by === options.person() ? { byYou: true as const } : {}),
            expects: expects.map((each) => ({ ...each, claims: saying(each.id) })),
          }))
          .reverse(),
        found: saying(FOUND),
        unsaid: saying(undefined),
        ...(kept.draft === undefined ? {} : { draft: kept.draft }),
      };
    },

    save({ plan }: Methods["plan.save"]["params"]): Record<string, never> {
      const kept = load();
      if (kept.versions.length > 0)
        throw refusal("rejected", "The plan was fixed: it changes with a new version.");
      store({ ...kept, draft: plan });
      return {};
    },

    fix({ plan, reason = "" }: Methods["plan.fix"]["params"]): Methods["plan.fix"]["result"] {
      const kept = load();
      const last = kept.versions.at(-1);
      const next = tidy(plan);
      if (next.question === "") throw refusal("rejected", "a plan needs its question");
      if (last !== undefined) {
        if (reason.trim() === "") throw refusal("rejected", "say why the plan changes");
        const same =
          ANSWERS.every((one) => next[one] === last[one]) &&
          JSON.stringify(next.expects) === JSON.stringify(last.expects.map(({ text }) => text));
        if (same) throw refusal("rejected", "nothing of the plan changed");
      }
      const known = new Map(
        kept.versions.flatMap(({ expects }) => expects.map(({ id, text }) => [text, id] as const)),
      );
      let count = new Set(known.values()).size;
      const at = options.now().toISOString();
      const version: Version = {
        ...next,
        at,
        by: options.person(),
        ...(last === undefined ? {} : { reason: reason.trim() }),
        results: options.keptAt().filter((one) => one <= at).length,
        expects: next.expects.map((text) => ({ id: known.get(text) ?? `E-${++count}`, text })),
      };
      store({ versions: [...kept.versions, version], marks: kept.marks });
      options.changed();
      return { version: kept.versions.length + 1 };
    },

    /** What the person said of each claim, for a list. */
    standings(): (claim: string) => "planned" | "found" | undefined {
      const kept = load();
      return (claim) => {
        const plan = markOf(kept, claim);
        return plan === undefined ? undefined : plan === FOUND ? "found" : "planned";
      };
    },
    /** `results`: when each result the claim rests on was kept. */
    of(claim: string, results: readonly string[]): ClaimPlan | undefined {
      const kept = load();
      const plan = markOf(kept, claim);
      if (plan === undefined) return undefined;
      if (plan === FOUND) return { is: "found" };
      const answered = expectation(kept, plan);
      return answered === undefined
        ? undefined
        : {
            is: "planned",
            expectation: answered.id,
            expects: answered.text,
            since: answered.since,
            ...(results.some((at) => at < answered.since) ? { late: true } : {}),
          };
    },
    /** Refuses an expectation the plan never had, before anything of the claim is written. */
    assertKnown(plan: string): void {
      const kept = load();
      if (kept.versions.length === 0)
        throw refusal("rejected", "the plan of the study is not fixed");
      if (plan !== "" && plan !== FOUND && expectation(kept, plan) === undefined)
        throw refusal("not_found", "the plan has no expectation {id}", { id: plan });
    },
    /** `plan`: an expectation, `found`, or empty to take back what was said. */
    mark(claim: string, plan: string): void {
      const kept = load();
      if ((markOf(kept, claim) ?? "") === plan) return;
      const said = { claim, at: options.now().toISOString(), by: options.person() };
      store({
        ...kept,
        marks: [...kept.marks, { ...said, ...(plan === "" ? {} : { plan }) }],
      });
    },
  };
}
