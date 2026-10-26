/**
 * A strict validator for JSON Canvas 1.0 (jsoncanvas.org), the file format of a map (ADR-0013
 * decision 8). No dependency. It only reads: unknown keys, at any level, are neither rejected nor
 * dropped, because the file must survive the app (D7). Problems come in file order, nodes then
 * edges, so the first one is the first one a person would find.
 */

export type CanvasNode = {
  readonly id: string;
  readonly type: "text" | "file" | "link" | "group";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color?: string;
  readonly [extra: string]: unknown;
};

export type CanvasEdge = {
  readonly id: string;
  readonly fromNode: string;
  readonly toNode: string;
  readonly fromSide?: string;
  readonly fromEnd?: string;
  readonly toSide?: string;
  readonly toEnd?: string;
  readonly color?: string;
  readonly label?: string;
  readonly [extra: string]: unknown;
};

export type Canvas = {
  readonly nodes?: readonly CanvasNode[];
  readonly edges?: readonly CanvasEdge[];
  readonly [extra: string]: unknown;
};

const NODE_TYPES = ["text", "file", "link", "group"];
const SIDES = ["top", "right", "bottom", "left"];
const ENDS = ["none", "arrow"];
const BACKGROUND_STYLES = ["cover", "ratio", "repeat"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const oneOf = (values: readonly string[]) => `expected one of ${values.join(", ")}`;

type Check = (value: unknown) => string | undefined;
const string: Check = (v) => (typeof v === "string" ? undefined : "expected a string");
const nonEmpty: Check = (v) =>
  typeof v === "string" && v !== "" ? undefined : "expected a non-empty string";
const integer: Check = (v) => (Number.isSafeInteger(v) ? undefined : "expected an integer");
const choice =
  (values: readonly string[]): Check =>
  (v) =>
    typeof v === "string" && values.includes(v) ? undefined : oneOf(values);
const color: Check = (v) =>
  typeof v === "string" && /^([1-6]|#[0-9a-fA-F]{6})$/.test(v)
    ? undefined
    : "expected a preset 1-6 or #RRGGBB";
const subpath: Check = (v) =>
  typeof v !== "string" ? "expected a string" : v.startsWith("#") ? undefined : "must start with #";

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

const NODE_REQUIRED: Fields = {
  id: nonEmpty,
  type: choice(NODE_TYPES),
  x: integer,
  y: integer,
  width: integer,
  height: integer,
};
const NODE_BY_TYPE: Readonly<Record<string, { required: Fields; optional: Fields }>> = {
  text: { required: { text: string }, optional: {} },
  file: { required: { file: nonEmpty }, optional: { subpath } },
  link: { required: { url: nonEmpty }, optional: {} },
  group: {
    required: {},
    optional: { label: string, background: nonEmpty, backgroundStyle: choice(BACKGROUND_STYLES) },
  },
};
const EDGE_REQUIRED: Fields = { id: nonEmpty, fromNode: nonEmpty, toNode: nonEmpty };
const EDGE_OPTIONAL: Fields = {
  fromSide: choice(SIDES),
  fromEnd: choice(ENDS),
  toSide: choice(SIDES),
  toEnd: choice(ENDS),
  color,
  label: string,
};

function checkNode(value: unknown, path: string, ids: Set<string>, problems: string[]): void {
  if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
  // `type` first, so a node of an unknown type is told so before its other fields are judged.
  const kind = NODE_BY_TYPE[typeof value.type === "string" ? value.type : ""];
  fields(value, path, NODE_REQUIRED, { color, ...kind?.optional }, problems);
  if (kind !== undefined) fields(value, path, kind.required, {}, problems);
  if (typeof value.id === "string" && value.id !== "") {
    if (ids.has(value.id)) problems.push(`${path}.id: duplicate id ${value.id}`);
    ids.add(value.id);
  }
}

function checkEdge(
  value: unknown,
  path: string,
  nodeIds: ReadonlySet<string>,
  ids: Set<string>,
  problems: string[],
): void {
  if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
  fields(value, path, EDGE_REQUIRED, EDGE_OPTIONAL, problems);
  if (typeof value.id === "string" && value.id !== "") {
    if (ids.has(value.id)) problems.push(`${path}.id: duplicate id ${value.id}`);
    ids.add(value.id);
  }
  for (const end of ["fromNode", "toNode"] as const) {
    const target = value[end];
    if (typeof target === "string" && target !== "" && !nodeIds.has(target))
      problems.push(`${path}.${end}: no node ${target}`);
  }
}

/** Every problem with `value` as a canvas, in file order. Empty means valid. */
export function validateCanvas(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ["canvas: expected an object"];
  const nodeIds = new Set<string>();
  const { nodes, edges } = value;
  if (nodes !== undefined) {
    if (!Array.isArray(nodes)) problems.push("nodes: expected an array");
    else
      nodes.forEach((node, i) => {
        checkNode(node, `nodes[${i}]`, nodeIds, problems);
      });
  }
  if (edges !== undefined) {
    if (!Array.isArray(edges)) problems.push("edges: expected an array");
    else {
      const edgeIds = new Set<string>();
      edges.forEach((edge, i) => {
        checkEdge(edge, `edges[${i}]`, nodeIds, edgeIds, problems);
      });
    }
  }
  return problems;
}

export const emptyCanvas = (): Canvas => ({ nodes: [], edges: [] });

/** The bytes a canvas is stored as: tab-indented like Obsidian writes it, one trailing newline. */
export const serializeCanvas = (canvas: unknown): string =>
  `${JSON.stringify(canvas, null, "\t")}\n`;

/** Parse and validate a canvas file's text. Throws an `Error` whose message is the first problem. */
export function parseCanvas(text: string): Canvas {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("canvas is not valid JSON");
  }
  const [first] = validateCanvas(value);
  if (first !== undefined) throw new Error(first);
  return value as Canvas;
}
