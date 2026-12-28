/**
 * What the trace says of work handed to a helper: what it did, and never who did it nor by which tool. The page puts it
 * in the person's language.
 */
export interface WorkStep {
  readonly tool: string;
  readonly item?: string;
}

/** Each kind of thing a helper does, by the tools that do it. */
const KINDS = {
  read: /^(read|table_columns|script_read|proof_read|notebook_read|manuscript_read|manuscript_have)$/,
  files: /^(grep|find|ls)$/,
  libraries: /^(library_|reading_list$)/,
  notes: /^workspace_/,
  online: /^(discover|discovery)_/,
  ledger: /^(ledger_|study_plan$|deposit_package$)/,
  quotation: /^evidence_verify_locator$/,
  "change-cell": /^notebook_(edit|insert)$/,
  "change-script": /^script_edit$/,
  suggest: /^manuscript_suggest$/,
  "run-cell": /^execute_cell$/,
  "run-script": /^run_(script|results_check)$/,
  proof: /^proof_check$/,
  jobs: /^computers_read$/,
  "send-job": /^computers_send$/,
  build: /^writing_build$/,
} as const;
export const WORK_DONE = Object.keys(KINDS) as (keyof typeof KINDS)[];

export interface WorkDone {
  readonly kind: keyof typeof KINDS;
  readonly count: number;
  /** The files it read, when they are few enough to be named. */
  readonly places?: readonly string[];
}
const NAMED_MAX = 5;

/** What was done, once for each kind; a file read twice counts once. */
export function workDone(steps: readonly WorkStep[]): WorkDone[] {
  return WORK_DONE.flatMap((kind): WorkDone[] => {
    const mine = steps.filter((step) => KINDS[kind].test(step.tool));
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
