/** The thread of `embedding-thread.ts`: holds the model and answers one question after another. */
import { parentPort, workerData } from "node:worker_threads";
import { createTransformersEmbedder, errorText } from "./embedding-provider.js";
import type { ThreadOptions, ThreadQuestion, ThreadReply } from "./embedding-thread.js";

const embedder = createTransformersEmbedder(workerData as ThreadOptions);
const answer = async (question: ThreadQuestion): Promise<ThreadReply> => {
  const { id } = question;
  try {
    if (question.ask === "availability") return { id, availability: await embedder.availability() };
    const vectors =
      question.ask === "passages"
        ? await embedder.embedPassages(question.texts, question.titles)
        : await embedder.embedQueries(question.texts);
    return { id, vectors };
  } catch (error) {
    return { id, error: errorText(error) };
  }
};
let turn: Promise<void> = Promise.resolve();
parentPort?.on("message", (question: ThreadQuestion) => {
  turn = turn.then(async () => parentPort?.postMessage(await answer(question)));
});
