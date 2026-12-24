/**
 * What the trace says of work handed to a helper: what it did, in words, and never who did it nor by which tool.
 */
export interface WorkStep {
  readonly tool: string;
  readonly item?: string;
}

/** Each kind of thing a helper does, once and many times. `named`: the places are said. */
const DONE: readonly {
  readonly tools: RegExp;
  readonly one: string;
  readonly many: (n: number) => string;
  readonly named?: true;
}[] = [
  {
    tools: /^(read|script_read|notebook_read|manuscript_read)$/,
    one: "Read",
    many: (n) => `Read ${n} files`,
    named: true,
  },
  {
    tools: /^(grep|find|ls)$/,
    one: "Looked through the project's files",
    many: (n) => `Looked through the project's files ${n} times`,
  },
  {
    tools: /^library_/,
    one: "Looked in your libraries",
    many: (n) => `Looked in your libraries ${n} times`,
  },
  {
    tools: /^workspace_/,
    one: "Looked in your notes",
    many: (n) => `Looked in your notes ${n} times`,
  },
  {
    tools: /^(discover|discovery)_/,
    one: "Searched online",
    many: (n) => `Searched online ${n} times`,
  },
  {
    tools: /^ledger_/,
    one: "Looked in the ledger",
    many: (n) => `Looked in the ledger ${n} times`,
  },
  {
    tools: /^evidence_verify_locator$/,
    one: "Checked a quotation",
    many: (n) => `Checked ${n} quotations`,
  },
  {
    tools: /^notebook_(edit|insert)$/,
    one: "Changed a notebook cell",
    many: (n) => `Changed notebook cells ${n} times`,
  },
  { tools: /^script_edit$/, one: "Changed a script", many: (n) => `Changed scripts ${n} times` },
  {
    tools: /^manuscript_suggest$/,
    one: "Suggested a change to the manuscript",
    many: (n) => `Suggested ${n} changes to the manuscript`,
  },
  {
    tools: /^execute_cell$/,
    one: "Ran a notebook cell",
    many: (n) => `Ran notebook cells ${n} times`,
  },
  { tools: /^run_script$/, one: "Ran a script", many: (n) => `Ran scripts ${n} times` },
  { tools: /^writing_build$/, one: "Built a draft", many: (n) => `Built ${n} drafts` },
];
const NAMED_MAX = 5;

/** "Read data/coupons.csv. Searched online 2 times. It was stopped."; nothing when there is nothing to say. */
export function workDetail(steps: readonly WorkStep[], reason?: string): string | undefined {
  const said = DONE.flatMap(({ tools, one, many, named }) => {
    const mine = steps.filter((step) => tools.test(step.tool));
    if (mine.length === 0) return [];
    if (named) {
      const places = [...new Set(mine.flatMap((step) => step.item ?? []))];
      if (places.length === 0) return [`${one} a file`];
      return [places.length <= NAMED_MAX ? `${one} ${places.join(", ")}` : many(places.length)];
    }
    return [mine.length === 1 ? one : many(mine.length)];
  });
  const text = [...said, ...(reason === undefined ? [] : [reason.replace(/\.$/, "")])]
    .map((line) => `${line}.`)
    .join(" ");
  return text === "" ? undefined : text;
}
