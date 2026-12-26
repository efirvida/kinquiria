/**
 * A validator for Jupyter notebooks, nbformat 4 (ADR-0013 decision 12). No dependency. It checks
 * what the Notebook view relies on: the file's shape, each cell's kind and source, and the kinds
 * of output a code cell holds. Unknown keys, at any level, are neither rejected nor dropped,
 * because the file must survive the app (D7). Problems come in file order.
 */

type Extra = { readonly [extra: string]: unknown };

export type NbOutput = Extra &
  (
    | { readonly output_type: "stream"; readonly name: "stdout" | "stderr"; readonly text: Text }
    | {
        readonly output_type: "execute_result";
        readonly execution_count: number | null;
        readonly data: Readonly<Record<string, unknown>>;
        readonly metadata: Readonly<Record<string, unknown>>;
      }
    | {
        readonly output_type: "display_data";
        readonly data: Readonly<Record<string, unknown>>;
        readonly metadata: Readonly<Record<string, unknown>>;
      }
    | {
        readonly output_type: "error";
        readonly ename: string;
        readonly evalue: string;
        readonly traceback: readonly string[];
      }
  );

type Text = string | readonly string[];

type CellBase = Extra & {
  readonly id?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly source: Text;
};
export type NbCell =
  | (CellBase & {
      readonly cell_type: "code";
      readonly outputs: readonly NbOutput[];
      readonly execution_count: number | null;
    })
  | (CellBase & { readonly cell_type: "markdown" | "raw" });

export type Notebook = Extra & {
  readonly nbformat: 4;
  readonly nbformat_minor?: number;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly cells: readonly NbCell[];
};

const CELL_TYPES = ["code", "markdown", "raw"];
const OUTPUT_TYPES = ["stream", "execute_result", "display_data", "error"];
const STREAMS = ["stdout", "stderr"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const oneOf = (values: readonly string[]) => `expected one of ${values.join(", ")}`;

type Check = (value: unknown) => string | undefined;
const string: Check = (v) => (typeof v === "string" ? undefined : "expected a string");
const nonEmpty: Check = (v) =>
  typeof v === "string" && v !== "" ? undefined : "expected a non-empty string";
const object: Check = (v) => (isRecord(v) ? undefined : "expected an object");
const text: Check = (v) =>
  typeof v === "string" || (Array.isArray(v) && v.every((line) => typeof line === "string"))
    ? undefined
    : "expected a string or an array of strings";
const count: Check = (v) =>
  v === null || Number.isSafeInteger(v) ? undefined : "expected an integer or null";
const strings: Check = (v) =>
  Array.isArray(v) && v.every((line) => typeof line === "string")
    ? undefined
    : "expected an array of strings";

type Fields = Readonly<Record<string, Check>>;

/** Check `value`'s known fields in the order given: required ones first, then optional ones. */
function fields(
  value: Record<string, unknown>,
  path: string,
  required: Fields,
  optional: Fields,
  problems: string[],
): void {
  for (const [key, check] of Object.entries(required)) {
    if (value[key] === undefined) problems.push(`${path}.${key}: required`);
    else {
      const problem = check(value[key]);
      if (problem !== undefined) problems.push(`${path}.${key}: ${problem}`);
    }
  }
  for (const [key, check] of Object.entries(optional)) {
    if (value[key] === undefined) continue;
    const problem = check(value[key]);
    if (problem !== undefined) problems.push(`${path}.${key}: ${problem}`);
  }
}

const OUTPUT_BY_TYPE: Readonly<Record<string, Fields>> = {
  stream: {
    name: (v) => (typeof v === "string" && STREAMS.includes(v) ? undefined : oneOf(STREAMS)),
    text,
  },
  execute_result: { execution_count: count, data: object, metadata: object },
  display_data: { data: object, metadata: object },
  error: { ename: string, evalue: string, traceback: strings },
};

/** Every problem with `value` as one cell output, in order. `path` names it in each problem. */
export function validateOutput(value: unknown, path = "output"): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return [`${path}: expected an object`];
  const kind = typeof value.output_type === "string" ? value.output_type : "";
  if (!OUTPUT_TYPES.includes(kind)) {
    problems.push(
      `${path}.output_type: ${value.output_type === undefined ? "required" : oneOf(OUTPUT_TYPES)}`,
    );
    return problems;
  }
  fields(value, path, OUTPUT_BY_TYPE[kind] ?? {}, {}, problems);
  return problems;
}

function checkCell(value: unknown, path: string, ids: Set<string>, problems: string[]): void {
  if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
  const kind = typeof value.cell_type === "string" ? value.cell_type : "";
  if (!CELL_TYPES.includes(kind)) {
    problems.push(
      `${path}.cell_type: ${value.cell_type === undefined ? "required" : oneOf(CELL_TYPES)}`,
    );
    return;
  }
  fields(
    value,
    path,
    {
      source: text,
      ...(kind === "code" ? { outputs: () => undefined, execution_count: count } : {}),
    },
    { id: nonEmpty, metadata: object },
    problems,
  );
  if (typeof value.id === "string" && value.id !== "") {
    if (ids.has(value.id)) problems.push(`${path}.id: duplicate id ${value.id}`);
    ids.add(value.id);
  }
  if (kind !== "code" || value.outputs === undefined) return;
  if (!Array.isArray(value.outputs))
    return void problems.push(`${path}.outputs: expected an array`);
  value.outputs.forEach((output, index) => {
    problems.push(...validateOutput(output, `${path}.outputs[${index}]`));
  });
}

/** Every problem with `value` as a notebook, in file order. Empty means valid. */
export function validateNotebook(value: unknown): string[] {
  if (!isRecord(value)) return ["notebook: expected an object"];
  const problems: string[] = [];
  if (value.nbformat === undefined) problems.push("nbformat: required");
  else if (value.nbformat !== 4) problems.push("nbformat: expected 4");
  fields(value, "", { metadata: object }, {}, problems);
  if (value.cells === undefined) problems.push("cells: required");
  else if (!Array.isArray(value.cells)) problems.push("cells: expected an array");
  else {
    const ids = new Set<string>();
    value.cells.forEach((cell, index) => {
      checkCell(cell, `cells[${index}]`, ids, problems);
    });
  }
  return problems.map((problem) => problem.replace(/^\./, ""));
}

/** A number as Python writes it: `1e-07`, where JavaScript writes `1e-7`. */
function pythonNumber(_key: string, value: unknown): unknown {
  if (typeof value !== "number" || !/e-\d$/.test(String(value))) return value;
  const { rawJSON } = JSON as unknown as { rawJSON(text: string): unknown };
  return rawJSON(String(value).replace(/e-(\d)$/, "e-0$1"));
}

/**
 * The bytes a notebook is stored as: one-space indent and a trailing newline, as Jupyter writes it, so that a notebook saved
 * here and there differs only in what was changed.
 */
export const serializeNotebook = (notebook: unknown): string =>
  `${JSON.stringify(notebook, pythonNumber, 1)}\n`;

/** Parse and validate a notebook file's text. Throws an `Error` whose message is the first problem. */
export function parseNotebook(text: string): Notebook {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("notebook is not valid JSON");
  }
  const [first] = validateNotebook(value);
  if (first !== undefined) throw new Error(first);
  return value as Notebook;
}

/** A cell's source as one string; nbformat stores it as a string or as lines. */
export const sourceText = (cell: { readonly source: Text }): string =>
  typeof cell.source === "string" ? cell.source : cell.source.join("");

/** The notebook's language, from the kernelspec or else the language info. */
export function languageOf(notebook: Notebook): string | undefined {
  const { kernelspec, language_info: info } = notebook.metadata;
  const named = [
    isRecord(kernelspec) ? kernelspec.language : undefined,
    isRecord(info) ? info.name : undefined,
  ];
  return named.find((name): name is string => typeof name === "string" && name !== "");
}

/** A new notebook of one empty code cell named `cellId`, in Python 3 or for the kernel given. */
export const emptyNotebook = (
  cellId: string,
  kernel: { readonly name: string; readonly language: string; readonly label: string } = {
    name: "python3",
    language: "python",
    label: "Python 3",
  },
): Notebook => ({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: {
    // Jupyter writes R's name as R does.
    kernelspec: {
      display_name: kernel.label,
      language: kernel.language === "r" ? "R" : kernel.language,
      name: kernel.name,
    },
    language_info: { name: kernel.language === "r" ? "R" : kernel.language },
  },
  cells: [
    { cell_type: "code", id: cellId, metadata: {}, source: "", execution_count: null, outputs: [] },
  ],
});
