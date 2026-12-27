/**
 * The agent's door to the check of the kept results (ADR-0043 as amended): what came out when the analyses ran again from the
 * beginning, beside what the person kept. Reading it changes nothing; a new run asks the person first.
 */
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface CheckedAnalysisRead {
  readonly path: string;
  /** `missing`: the project no longer has it. `skipped`: the check was stopped before. */
  readonly state: "waiting" | "running" | "ok" | "failed" | "missing" | "skipped";
  readonly error?: string;
  /** The cell of the error, from 1. */
  readonly cell?: number;
  readonly results: readonly {
    readonly id: string;
    readonly title: string;
    readonly type: "figure" | "table";
    readonly outcome?: "same" | "different" | "absent";
    /** Of a table: how many values it has, how many differ, and by how much at most, as a fraction of what was kept. */
    readonly values?: number;
    readonly changed?: number;
    readonly most?: number;
    readonly otherVersions?: true;
    /** The rows of a table that differ, with what each value was; the first ones. */
    readonly rows?: readonly (readonly string[])[];
    readonly columns?: readonly string[];
  }[];
}
export interface ResultsCheckRead {
  /** What a run would run now, in order. */
  readonly analyses: readonly string[];
  readonly results: number;
  /** Why nothing can run now. */
  readonly unavailable?: string;
  readonly last?: {
    readonly at: string;
    readonly state: "running" | "done" | "stopped" | "closed" | "failed";
    readonly environment?: string;
    readonly problem?: string;
    readonly analyses: readonly CheckedAnalysisRead[];
  };
}
export interface ResultsCheckPort {
  read(): Promise<ResultsCheckRead>;
  /** Runs everything and waits for the end; the signal stops it. */
  run(signal: AbortSignal | undefined): Promise<ResultsCheckRead>;
}

/** What the person is asked: these analyses run again. */
export interface AnalysesPermission {
  readonly kind: "analyses";
  readonly analyses: readonly string[];
}

const none = { type: "object", properties: {}, additionalProperties: false } as const;

/** The end of a check in one answer: how many came out the same, and each one that did not. */
function told({ last, ...now }: ResultsCheckRead) {
  if (last === undefined) return { ...now, status: "never_run" };
  const all = last.analyses.flatMap(({ path, results }) =>
    results.map((one) => ({ analysis: path, ...one })),
  );
  return {
    ...now,
    status: last.state,
    at: last.at,
    ...(last.environment === undefined ? {} : { environment: last.environment }),
    ...(last.problem === undefined ? {} : { problem: last.problem }),
    same: all.filter(({ outcome }) => outcome === "same").map(({ id }) => id),
    different: all.filter(({ outcome }) => outcome === "different"),
    absent: all.filter(({ outcome }) => outcome === "absent"),
    notCompared: all.filter(({ outcome }) => outcome === undefined).map(({ id }) => id),
    // One that ran well says nothing here.
    problems: last.analyses.flatMap(({ path, state, error, cell }) =>
      state === "ok"
        ? []
        : [
            {
              analysis: path,
              state,
              ...(error === undefined ? {} : { error }),
              ...(cell === undefined ? {} : { cell }),
            },
          ],
    ),
  };
}

export const resultsCheckTools = (port: ResultsCheckPort): readonly NotebookTool[] => [
  {
    name: "results_check",
    label: "Read the last run of everything",
    description:
      "Read how the last run of all the analyses went: whether each kept figure and table comes out again from the beginning as it was kept. `same` came out equal; `different` came out with other values (`changed` of `values`, `most` is the largest change as a fraction, `rows` show it as kept -> now); `absent` did not come out; `problems` are the analyses that failed, with the error. `otherVersions` means that it was kept with other versions of the packages. It runs nothing. The person sees all of it in Analysis, Run again and compare.",
    parameters: none,
    execute: async () => toolResult(told(await port.read())),
  },
  {
    name: "run_results_check",
    label: "Run everything again and compare",
    description:
      "Run from the beginning, in a copy of the project, every script and notebook that made a kept figure or table, and compare what comes out with what was kept. The person is asked first. No file, notebook or console of the project changes, and neither do the kept results. It can take as long as all the analyses together: use it when the person asks whether the results can be reproduced, or after a change to data or code that they rest on, and not to see one script's output. Answers as results_check does. A difference is not yet an error: look for its cause in the script (a random draw with no seed, data that changed, other versions) before you say what it means.",
    parameters: none,
    async execute(_params, context) {
      const now = await port.read();
      if (now.analyses.length === 0)
        return toolResult({
          status: "nothing_to_run",
          reason: "no kept figure or table was made by a script or a notebook of the project",
        });
      if (now.unavailable !== undefined)
        return toolResult({ status: "kernel_unavailable", reason: now.unavailable });
      if (now.last?.state === "running")
        return toolResult({
          status: "running",
          reason: "a run of everything is under way already",
        });
      const ui = context?.ui;
      if (ui?.hasUI !== true || ui.permit === undefined)
        return toolResult({ status: "unavailable", reason: "there is no person to ask" });
      const allowed = await ui.permit(
        "Run the analyses again?",
        `In a copy of the project: ${now.analyses.join(", ")}`,
        { kind: "analyses", analyses: now.analyses },
      );
      if (!allowed) return toolResult({ status: "declined" });
      return toolResult(told(await port.run(context?.signal)));
    },
  },
];

/** Only a run is more than reading. */
export const RESULTS_CHECK_READ_ONLY: ReadonlySet<string> = new Set(["results_check"]);
