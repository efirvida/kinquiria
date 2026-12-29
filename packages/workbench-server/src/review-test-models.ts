/**
 * Models that stand in for a panel (ADR-0079) in the tests: they answer each part of a review in its shape, from what
 * they are told and nothing else. Not a test file: the server tests and the contract tests use the same ones.
 */
import type { AskModel } from "@kinquiria/harness";
import type { AgentOptions } from "./agent-setup.js";

export type Part = "report" | "second" | "judge" | "proposal" | "draft";
type Asked = Parameters<AskModel>[0] & { readonly part: Part };
/** An answer to send in the place of the usual one: a value of any shape, or an error to throw. */
export type Instead = (asked: Asked) => unknown;

const partOf = (system: string): Part =>
  system.startsWith("You are a referee")
    ? "report"
    : system.startsWith("You refereed")
      ? "second"
      : system.startsWith("Referees and the author")
        ? "judge"
        : system.startsWith("Propose the panel")
          ? "proposal"
          : "draft";
const idsIn = (text: string, from: string, to: string): string[] =>
  [...text.slice(text.indexOf(from), text.indexOf(to)).matchAll(/"id": "(r\d+-\d+)"/g)].map(
    (match) => match[1] as string,
  );

/** What a well-behaved model answers: each referee raises one major and one minor concern on the words `points`. */
function usual({ part, user }: Asked, points: string): unknown {
  if (part === "report") {
    const concern = (weight: string) => ({
      weight,
      title: `A ${weight} concern`,
      pointsAt: { kind: "passage", text: weight === "major" ? points : "words that are not there" },
      why: "It could change the conclusion.",
      settles: "Another measurement.",
    });
    return {
      claimed: "A longer life.",
      design: { holds: "partly", text: "One lot of adhesive." },
      analysis: { holds: "yes", text: "The fit is sound." },
      otherExplanations: "The lot.",
      missing: "An interval.",
      needed: "Add it.",
      concerns: [concern("major"), concern("minor")],
      cannotJudge: ["Whether it holds for other joints"],
    };
  }
  if (part === "second")
    return {
      decisions: idsIn(user, "## Concerns to decide", "## Your first report").map((concern) => ({
        concern,
        stance: concern === "r1-1" ? "not_resolved" : "resolved",
        reason: "The answer says so.",
      })),
    };
  if (part === "judge")
    return {
      judgments: idsIn(user, "## Disputed", "## Checks made").map((concern) => ({
        concern,
        position: "cannot_be_settled",
        reason: "Nothing given decides it.",
      })),
    };
  if (part === "proposal")
    return {
      specialities: ["Fatigue of adhesives", "Statistics of life data", "Metals"].map((name) => ({
        name,
        knows: `The field of ${name}`,
        asks: ["What does the lot change?"],
        reads: [],
      })),
    };
  return { answer: "It is a limitation: there is one lot." };
}

export interface StandIn {
  readonly agent: AgentOptions;
  readonly asked: Asked[];
  /** Sessions opened and not closed. */
  open: number;
}

/** `instead` answers in the place of the usual model when it returns something; it may wait on `signal`. */
export function standInModels(points: string, instead: Instead = () => undefined): StandIn {
  const asked: Asked[] = [];
  const standIn: StandIn = {
    asked,
    open: 0,
    agent: {
      createDriver: () => {
        throw new Error("a review holds no conversation");
      },
      openModels: async () => {
        standIn.open++;
        return {
          reaches: (provider) => provider !== "away",
          close: async () => {
            standIn.open--;
          },
          ask: async (request) => {
            const one: Asked = { ...request, part: partOf(request.system) };
            asked.push(one);
            const other = await instead(one);
            if (other instanceof Error) throw other;
            return { text: JSON.stringify(other ?? usual(one, points)), tokens: 100, cost: 0.01 };
          },
        };
      },
    },
  };
  return standIn;
}
