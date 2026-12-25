/**
 * What the parts of a review hand back (ADR-0079): a referee's report, a second report, a judge's judgments, the
 * proposal of a panel and the draft of an answer. Each is declared once, as a JSON Schema that both tells the model the
 * shape and checks the answer. None has a field for a score, a vote or an accept: a value that brings one is refused.
 */
import type { ValidationProblem } from "./events.js";

export interface AnswerSchema {
  readonly type: "object" | "array" | "string";
  readonly description?: string;
  readonly properties?: Readonly<Record<string, AnswerSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: false;
  readonly items?: AnswerSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly maxLength?: number;
  readonly enum?: readonly string[];
}

const text = (description: string, maxLength = 1500): AnswerSchema => ({
  type: "string",
  description,
  maxLength,
});
const choice = (values: readonly string[], description: string): AnswerSchema => ({
  type: "string",
  enum: values,
  description,
});
const list = (items: AnswerSchema, maxItems: number, minItems = 0): AnswerSchema => ({
  type: "array",
  items,
  minItems,
  maxItems,
});
const shape = (
  properties: Readonly<Record<string, AnswerSchema>>,
  optional: readonly string[] = [],
): AnswerSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
  additionalProperties: false,
});

/** Problems of `value` against `schema`, every one of them; a required text may not be blank. */
export function answerProblems(
  value: unknown,
  schema: AnswerSchema,
  path = "$",
): ValidationProblem[] {
  const problem = (message: string): ValidationProblem[] => [{ path, message }];
  if (schema.type === "string") {
    if (typeof value !== "string" || value.trim() === "") return problem("must be a text");
    if (schema.enum && !schema.enum.includes(value))
      return problem(`must be one of ${schema.enum.join(", ")}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      return problem(`must have at most ${schema.maxLength} characters`);
    return [];
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return problem("must be a list");
    const wrong =
      value.length > (schema.maxItems ?? Number.POSITIVE_INFINITY)
        ? problem(`must have at most ${schema.maxItems} items`)
        : value.length < (schema.minItems ?? 0)
          ? problem(`must have at least ${schema.minItems} items`)
          : [];
    return [
      ...wrong,
      ...value.flatMap((item, i) =>
        answerProblems(item, schema.items as AnswerSchema, `${path}[${i}]`),
      ),
    ];
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return problem("must be an object");
  const given = value as Record<string, unknown>;
  const properties = schema.properties ?? {};
  return [
    ...(schema.required ?? [])
      .filter((key) => given[key] === undefined)
      .map((key) => ({ path: `${path}.${key}`, message: "is required" })),
    ...Object.entries(given).flatMap(([key, entry]) => {
      const child = Object.hasOwn(properties, key) ? properties[key] : undefined;
      if (child === undefined)
        return [{ path: `${path}.${key}`, message: "is not part of the answer" }];
      return entry === undefined ? [] : answerProblems(entry, child, `${path}.${key}`);
    }),
  ];
}

/**
 * `value` without the fields that `schema` does not have. A model that adds a note or an empty field of its own has
 * still written the report: what it added is not read, a score included, and the rest is not lost for it.
 */
export function withoutExtras(value: unknown, schema: AnswerSchema): unknown {
  if (Array.isArray(value) && schema.type === "array")
    return value.map((item) => withoutExtras(item, schema.items as AnswerSchema));
  if (typeof value !== "object" || value === null || schema.additionalProperties !== false)
    return value;
  const properties = schema.properties ?? {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => {
      const child = Object.hasOwn(properties, key) ? properties[key] : undefined;
      return child === undefined ? [] : [[key, withoutExtras(entry, child)]];
    }),
  );
}

// ---- a referee's report ------------------------------------------------------------------------------------

export const HOLDS = ["yes", "partly", "no", "cannot_tell"] as const;
export type Holds = (typeof HOLDS)[number];
export const CONCERN_WEIGHTS = ["major", "minor"] as const;
export const POINTER_KINDS = ["passage", "number", "figure"] as const;
/** Concerns one reviewer may raise: a referee chooses what matters. */
export const MAX_CONCERNS = 12;
/** How many are asked to be major. It is said to the reviewer; a report with one more is not thrown away for it. */
export const MAX_MAJOR = 6;

/** What a concern points at: the exact words, the number or the figure, as the subject writes it. */
export interface Pointer {
  readonly kind: (typeof POINTER_KINDS)[number];
  readonly text: string;
}
export interface RaisedConcern {
  readonly weight: (typeof CONCERN_WEIGHTS)[number];
  readonly title: string;
  readonly pointsAt: Pointer;
  readonly why: string;
  readonly settles: string;
}
export interface RefereeReport {
  readonly claimed: string;
  readonly design: { readonly holds: Holds; readonly text: string };
  readonly analysis: { readonly holds: Holds; readonly text: string };
  readonly otherExplanations: string;
  readonly missing: string;
  readonly needed: string;
  readonly concerns: readonly RaisedConcern[];
  readonly cannotJudge: readonly string[];
}

export const REFEREE_REPORT_SCHEMA: AnswerSchema = shape({
  claimed: text("What is claimed, and what is new in it"),
  design: shape({
    holds: choice(HOLDS, "Can the design answer the question?"),
    text: text("Why"),
  }),
  analysis: shape({
    holds: choice(HOLDS, "Do the data and the analysis support the conclusion?"),
    text: text("Why"),
  }),
  otherExplanations: text("Other explanations of the same result, or that you see none"),
  missing: text("What is missing, or that nothing is"),
  needed: text("What must be done before it can stand, or that nothing must"),
  concerns: list(
    shape({
      weight: choice(CONCERN_WEIGHTS, "major: the conclusion depends on it"),
      title: text("The concern in one line", 160),
      pointsAt: shape({
        kind: choice(POINTER_KINDS, "What it points at"),
        text: text("The exact words, number or figure name, copied from the material", 600),
      }),
      why: text("Why it matters", 800),
      settles: text("What would settle it", 500),
    }),
    MAX_CONCERNS,
  ),
  cannotJudge: list(text("Something you cannot judge, and why", 300), 8),
});

export function validateRefereeReport(value: unknown): readonly ValidationProblem[] {
  return answerProblems(value, REFEREE_REPORT_SCHEMA);
}

// ---- the second report -------------------------------------------------------------------------------------

export const STANCES = ["resolved", "not_resolved", "changed_my_mind"] as const;
export type Stance = (typeof STANCES)[number];
export interface SecondDecision {
  readonly concern: string;
  readonly stance: Stance;
  readonly reason: string;
}
export interface SecondReport {
  readonly decisions: readonly SecondDecision[];
}
export const SECOND_REPORT_SCHEMA: AnswerSchema = shape({
  decisions: list(
    shape({
      concern: text("The id of the concern", 40),
      stance: choice(
        STANCES,
        "resolved: the answer settles it. not_resolved: it stands. changed_my_mind: only for a concern you raised, you withdraw it",
      ),
      reason: text("The reason, from the answer or the evidence", 600),
    }),
    60,
    1,
  ),
});

const covers = (
  given: readonly { readonly concern: string }[],
  asked: readonly string[],
  path: string,
): ValidationProblem[] => [
  ...asked
    .filter((id) => given.filter((one) => one.concern === id).length !== 1)
    .map((id) => ({ path, message: `needs exactly one entry for ${id}` })),
  ...given
    .filter((one) => !asked.includes(one.concern))
    .map((one) => ({ path, message: `${one.concern} is not one of the concerns asked about` })),
];

/** A reviewer decides on every concern asked about, and withdraws only their own. */
export function validateSecondReport(
  value: unknown,
  asked: readonly { readonly id: string; readonly own: boolean }[],
): readonly ValidationProblem[] {
  const problems = answerProblems(value, SECOND_REPORT_SCHEMA);
  if (problems.length > 0) return problems;
  const { decisions } = value as SecondReport;
  const own = new Set(asked.filter((one) => one.own).map((one) => one.id));
  return [
    ...covers(
      decisions,
      asked.map((one) => one.id),
      "$.decisions",
    ),
    ...decisions.flatMap((one, i) =>
      one.stance === "changed_my_mind" && !own.has(one.concern)
        ? [
            {
              path: `$.decisions[${i}].stance`,
              message: "changed_my_mind is only for a concern this reviewer raised",
            },
          ]
        : [],
    ),
  ];
}

// ---- the judges --------------------------------------------------------------------------------------------

export const POSITIONS = ["concern_stands", "answer_supported", "cannot_be_settled"] as const;
export type Position = (typeof POSITIONS)[number];
export interface Judgment {
  readonly concern: string;
  readonly position: Position;
  readonly reason: string;
  /** The words of the evidence it rests on. */
  readonly quote?: string;
}
export interface JudgeAnswer {
  readonly judgments: readonly Judgment[];
}
export const JUDGE_ANSWER_SCHEMA: AnswerSchema = shape({
  judgments: list(
    shape(
      {
        concern: text("The id of the concern", 40),
        position: choice(POSITIONS, "Which position the evidence supports"),
        reason: text("Why, from the evidence; what would settle it when nothing does", 600),
        quote: text("The exact words of the material it rests on, when there are any", 600),
      },
      ["quote"],
    ),
    60,
    1,
  ),
});
export function validateJudgeAnswer(
  value: unknown,
  asked: readonly string[],
): readonly ValidationProblem[] {
  const problems = answerProblems(value, JUDGE_ANSWER_SCHEMA);
  return problems.length > 0
    ? problems
    : covers((value as JudgeAnswer).judgments, asked, "$.judgments");
}

// ---- the proposal of a panel, and the draft of an answer -----------------------------------------------------

export interface ProposedSpeciality {
  readonly name: string;
  readonly knows: string;
  readonly asks: readonly string[];
  readonly reads: readonly string[];
}
export interface PanelProposal {
  readonly specialities: readonly ProposedSpeciality[];
}
export const PANEL_PROPOSAL_SCHEMA: AnswerSchema = shape({
  specialities: list(
    shape({
      name: text("The speciality, in a few words", 80),
      knows: text("What this reviewer knows", 300),
      asks: list(text("A question this reviewer always asks", 200), 8, 1),
      reads: list(text("The id of a work of the library, from the list given", 200), 5),
    }),
    5,
    3,
  ),
});
export function validatePanelProposal(
  value: unknown,
  library: readonly string[],
): readonly ValidationProblem[] {
  const problems = answerProblems(value, PANEL_PROPOSAL_SCHEMA);
  if (problems.length > 0) return problems;
  return (value as PanelProposal).specialities.flatMap((one, i) =>
    one.reads
      .filter((ref) => !library.includes(ref))
      .map((ref) => ({
        path: `$.specialities[${i}].reads`,
        message: `${ref} is not in the list of works given`,
      })),
  );
}

export const ANSWER_DRAFT_SCHEMA: AnswerSchema = shape({
  answer: text("The draft of the author's answer to the concern", 2000),
});
export const validateAnswerDraft = (value: unknown): readonly ValidationProblem[] =>
  answerProblems(value, ANSWER_DRAFT_SCHEMA);
