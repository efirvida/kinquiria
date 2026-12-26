/**
 * The letter to the editor and the answer to the reviewers (ADR-0023, amendment of 2026-12-26): what the agent is given for each
 * is made here from the records, and what it writes comes back as the suggestion of a new file beside the manuscript.
 */
import { posix } from "node:path";
import type { ProposalQuotes } from "@kinquiria/core";
import { changedPassages } from "./changed-passages.js";
import type { DocumentService } from "./documents.js";
import { refusal } from "./errors.js";
import { isThere } from "./free-name.js";
import type { History } from "./history.js";
import { answerRequest, letterRequest } from "./letters-request.js";
import type { Methods } from "./methods.js";
import { quotesOf, type ReviewerPoint, reviewerPoints } from "./reviewer-points.js";
import type { SubmissionService } from "./submission.js";
import { languageName } from "./submission-statement.js";

type Params<M extends keyof Methods> = Methods[M]["params"];

/** Every point is quoted whole in the answer, so what does not fit in one answer is refused and never cut. */
const MOST_COMMENTS = 60_000;
/** The words of the rules or of a heading that speak of a statement on the use of AI. */
const ON_AI = /\b(?:AI|IA|LLMs?)\b|artificial intelligence|inteligencia artificial|language model/i;

export function createLetters(options: {
  readonly submission: Pick<SubmissionService, "about">;
  readonly history: Pick<History, "named" | "contentOf">;
  readonly documents: DocumentService;
  /** The language the manuscript is written in, as Settings says it. */
  readonly language: () => string;
  /** Sends `told` to the agent in a conversation, which shows `shown`; it throws when the agent cannot take it. */
  readonly tell: (sessionId: string, told: string, shown: string) => void;
}) {
  /** The answer each conversation was last asked for, to look for the points in what comes back. */
  const answering = new Map<string, { target: string; points: readonly ReviewerPoint[] }>();

  async function targetBeside(manuscript: string, name: string): Promise<string> {
    for (let number = 1; ; number++) {
      const file = `${number === 1 ? name : `${name}-${number}`}.md`;
      const path = posix.join(posix.dirname(manuscript), file);
      if (!(await isThere(options.documents, path))) return path;
    }
  }

  async function changesSince(id: string, texts: ReadonlyMap<string, string>) {
    const version = await options.history.named(id);
    if (version === undefined) throw refusal("not_found", "This version is not kept any more.");
    const passages = [];
    const notCompared = [];
    for (const [path, now] of texts) {
      const then = version.files.find((file) => file.path === path);
      if (then === undefined) notCompared.push(path);
      else {
        const before = (await options.history.contentOf(then.content)).toString("utf8");
        passages.push(...changedPassages(path, before, now));
      }
    }
    return { passages, notCompared };
  }

  return {
    async letter({ sessionId, path, text, journal, note }: Params<"submission.letter">) {
      const manuscript = await options.submission.about(path);
      const name = journal?.trim().toLowerCase();
      const rules = manuscript.rules.find((one) => one.name.trim().toLowerCase() === name);
      const wanted =
        rules?.statements.some((one) => ON_AI.test(one)) ||
        manuscript.sections.some((one) => ON_AI.test(one));
      const target = await targetBeside(manuscript.path, "cover-letter");
      const told = letterRequest({
        target,
        language: languageName(options.language(), "en"),
        manuscript,
        journal: journal?.trim(),
        rules,
        note: note?.trim(),
        statement: wanted ? manuscript.statement : undefined,
      });
      options.tell(sessionId, told, text);
      return { target };
    },

    async answer({ sessionId, path, text, comments, since }: Params<"submission.answer">) {
      if (comments.length > MOST_COMMENTS)
        throw refusal(
          "rejected",
          "The comments are too long to be answered at once. Give those of one reviewer at a time.",
        );
      const points = reviewerPoints(comments);
      if (points.length === 0) throw refusal("rejected", "There are no comments to answer.");
      const manuscript = await options.submission.about(path);
      const target = await targetBeside(manuscript.path, "answer-to-reviewers");
      const told = answerRequest({
        target,
        manuscript,
        points,
        since: since === undefined ? undefined : await changesSince(since, manuscript.texts),
      });
      options.tell(sessionId, told, text);
      answering.set(sessionId, { target, points });
      return { target };
    },

    /** Which points a new file does not quote, when it is the answer this conversation was asked for. */
    quotes(sessionId: string, path: string, content: string): ProposalQuotes | undefined {
      const asked = answering.get(sessionId);
      return asked?.target === path ? quotesOf(content, asked.points) : undefined;
    },
  };
}
