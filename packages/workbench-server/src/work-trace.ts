import { isRecord } from "./common-schemas.js";

/**
 * What each tool of the agent does, said once: the conversation speaks of it by `does` and `place`, and the trace of work
 * handed to a helper by `step`: what it did, and never who did it nor by which tool. The page puts it in the person's
 * language. A new tool is a line here.
 */
export const WORK_DOES = [
  "look",
  "search",
  "write",
  "write-there",
  "suggest",
  "run",
  "proof",
  "jobs",
  "send-job",
  "outside",
  "other",
] as const;
export const WORK_PLACES = [
  "library",
  "notes",
  "notebooks",
  "manuscript",
  "scripts",
  "proofs",
  "claims",
  "results",
  "files",
] as const;
export const WORK_DONE = [
  "read",
  "files",
  "libraries",
  "notes",
  "online",
  "ledger",
  "quotation",
  "change-cell",
  "change-script",
  "suggest",
  "run-cell",
  "run-script",
  "proof",
  "jobs",
  "send-job",
  "outside",
  "build",
] as const;
type Does = (typeof WORK_DOES)[number];
type Place = (typeof WORK_PLACES)[number];
type Step = (typeof WORK_DONE)[number];

interface ToolWork {
  readonly does: Does;
  /** Where it looks. */
  readonly place?: Place;
  /** What a helper did with it, when the trace of its work says so. */
  readonly step?: Step;
}
const look = (place: Place, step?: Step): ToolWork => ({
  does: "look",
  place,
  ...(step === undefined ? {} : { step }),
});
/** The first that fits. Those that end in an underscore are families: a tool that is new in one is taken for its kind. */
const TOOLS: readonly (readonly [RegExp, ToolWork])[] = [
  [/^(read|table_columns)$/, look("files", "read")],
  [/^script_read$/, look("scripts", "read")],
  [/^proof_read$/, look("proofs", "read")],
  [/^notebook_read$/, look("notebooks", "read")],
  [/^manuscript_(read|have|overview)$/, look("manuscript", "read")],
  [/^(grep|find|ls|files_search)$/, look("files", "files")],
  [/^(table_describe|project_describe)$/, look("files")],
  [/^kept_results$/, look("results")],
  [/^notebook_(edit|insert)$/, { does: "write", step: "change-cell" }],
  [/^script_edit$/, { does: "write", step: "change-script" }],
  [/^(write|edit)$/, { does: "write" }],
  [/^writing_build$/, { does: "write", step: "build" }],
  [/^manuscript_suggest$/, { does: "suggest", step: "suggest" }],
  [/^library_propose_/, { does: "suggest", step: "libraries" }],
  [/^(propose_change|[a-z]+_(suggest|propose)(_[a-z_]+)?)$/, { does: "suggest" }],
  [/^execute_cell$/, { does: "run", step: "run-cell" }],
  [/^run_(script|results_check)$/, { does: "run", step: "run-script" }],
  [/^(compute_execute|bash)$/, { does: "run" }],
  [/^proof_check$/, { does: "proof", step: "proof" }],
  [/^computers_read$/, { does: "jobs", step: "jobs" }],
  [/^connectors_/, { does: "outside", step: "outside" }],
  [/^folders_read$/, look("files", "read")],
  [/^folders_run$/, { does: "run", step: "run-script" }],
  [/^folders_copy$/, { does: "write" }],
  [/^folders_send$/, { does: "write-there" }],
  [/^computers_send$/, { does: "send-job", step: "send-job" }],
  [/^library_(accept|approve|bind|import|enrich|run)_/, { does: "write", step: "libraries" }],
  [/^(library_|reading_list$)/, look("library", "libraries")],
  [/^workspace_/, look("notes", "notes")],
  [/^(discover|discovery)_/, { does: "search", step: "online" }],
  [/^orcid_lookup$/, { does: "search" }],
  [/^ledger_(promote|retract)_/, { does: "write", step: "ledger" }],
  [/^(ledger_|study_plan$|deposit_package$)/, look("claims", "ledger")],
  [/^evidence_verify_locator$/, look("claims", "quotation")],
  [/^(claim_|evidence_|results_check$|scout_check_refs$)/, look("claims")],
];
export function workOf(tool: string, input?: unknown): ToolWork {
  const work = TOOLS.find(([test]) => test.test(tool))?.[1] ?? { does: "other" };
  // The tools that write a cell or a line do it in a folder of another computer too, when they are given one.
  const there = isRecord(input) && typeof input.folder === "string";
  return there && work.does === "write" && /^(notebook|script)_/.test(tool)
    ? { ...work, does: "write-there" }
    : work;
}

export interface WorkStep {
  readonly tool: string;
  readonly item?: string;
}

export interface WorkDone {
  readonly kind: Step;
  readonly count: number;
  /** The files it read, when they are few enough to be named. */
  readonly places?: readonly string[];
}
const NAMED_MAX = 5;

/** What was done, once for each kind; a file read twice counts once. */
export function workDone(steps: readonly WorkStep[]): WorkDone[] {
  return WORK_DONE.flatMap((kind): WorkDone[] => {
    const mine = steps.filter((step) => workOf(step.tool).step === kind);
    if (mine.length === 0) return [];
    if (kind !== "read") return [{ kind, count: mine.length }];
    const places = [...new Set(mine.flatMap((step) => step.item ?? []))];
    return [
      {
        kind,
        count: places.length || 1,
        ...(places.length > 0 && places.length <= NAMED_MAX ? { places } : {}),
      },
    ];
  });
}
