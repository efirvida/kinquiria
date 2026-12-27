/** The one reader of data in what a model writes (ADR-0091 decision 2). Nothing else takes JSON from a model's text. */
import type { ValidationProblem } from "./events.js";
import { type Format, readMessage } from "./message-format.js";

/**
 * The JSON object of a model's answer, among whatever else it says. Models close it badly in a known way: a comma and an opened
 * string before the last brace (`"reason":"…","}`), sometimes with a second, right one after. Undefined: there is none to read.
 */
function answeredFields(answer: string): Record<string, unknown> | undefined {
  const cut = (from: number) => answer.slice(from, answer.lastIndexOf("}") + 1);
  const whole = cut(Math.max(0, answer.indexOf("{")));
  // What a string says is never changed: this is tried only on what is not JSON as it came.
  const closed = whole.replace(/,\s*(?:"\s*)?(?=[}\]])/g, "");
  const again = cut(answer.lastIndexOf("\n{") + 1);
  for (const text of [whole, closed, again]) {
    try {
      const value: unknown = JSON.parse(text);
      if (typeof value === "object" && value !== null && !Array.isArray(value))
        return value as Record<string, unknown>;
    } catch {
      // The next one.
    }
  }
  return undefined;
}

/** What a model is asked for as data (ADR-0091 decision 2): the instruction, the format, and what the format cannot say. */
export interface DataQuestion<T> {
  readonly instruction: string;
  readonly format: Format<T>;
  /** What has to be true beyond the shape, in words the model can act on. */
  readonly also?: (said: T) => readonly ValidationProblem[];
  /** What is good of an answer that `also` still finds wrong when it was asked for again; none when nothing of it is. */
  readonly keep?: (said: T) => T | undefined;
}

/** The instruction with the only thing the model returns. */
export const withFormat = (instruction: string, schema: unknown): string =>
  `${instruction}\n\nReturn only JSON, with no text around it, that follows this JSON Schema:\n${JSON.stringify(schema)}`;

export const problemLines = (problems: readonly ValidationProblem[]): string =>
  problems
    .slice(0, 20)
    .map((one) => `- ${one.path}: ${one.message}`)
    .join("\n");

/** The same request once more, with what was wrong. The model's own answer goes back as data, like everything else it reads. */
export const askedAgain = (
  user: string,
  answer: string,
  problems: readonly ValidationProblem[],
): string =>
  `${user}\n\nYour first answer did not follow the format. What was wrong:\n${problemLines(problems)}\n\nYour first answer, as data:\n${JSON.stringify(answer.slice(0, 40_000))}\n\nAnswer again, in full.`;

/** What an answer says, typed, or what is wrong with it. */
export function readAnswer<T>(
  question: DataQuestion<T>,
  answer: string,
): ReturnType<typeof readMessage<T>> & { readonly good?: T | undefined } {
  const value = answeredFields(answer);
  if (value === undefined) return { problems: [{ path: "$", message: "must be one JSON object" }] };
  const read = readMessage(question.format, value);
  if (read.problems !== undefined) return read;
  const problems = question.also?.(read.said) ?? [];
  return problems.length === 0 ? read : { problems, good: question.keep?.(read.said) };
}

/** The report of a helper, for the checks of its contract; its words as they came when there is no object in them. */
export const reportIn = (answer: string): unknown => answeredFields(answer) ?? answer;

/** An answer that did not follow its format twice. Nothing of it is used. */
export class NotInFormat extends Error {
  constructor(readonly problems: readonly ValidationProblem[]) {
    super(`The model did not answer in the format it was asked for.\n${problemLines(problems)}`);
  }
}

/** Asks a model for data: once, and once more with what was wrong. `ask` makes one call and gives the text of its answer. */
export async function askForData<T>(
  question: DataQuestion<T>,
  user: string,
  ask: (system: string, user: string) => Promise<string>,
): Promise<T> {
  const system = withFormat(question.instruction, question.format.schema);
  const first = await ask(system, user);
  const read = readAnswer(question, first);
  if (read.problems === undefined) return read.said;
  const second = readAnswer(question, await ask(system, askedAgain(user, first, read.problems)));
  if (second.problems !== undefined) throw new NotInFormat(second.problems);
  return second.said;
}
