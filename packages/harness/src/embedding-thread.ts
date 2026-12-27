/**
 * The embedding processor on a thread of its own. The runtime computes on the thread that asks: on the server's, every
 * other answer of the application waited for each batch while a library was prepared for search.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  createTransformersEmbedder,
  type EmbedderAvailability,
  type TransformersEmbedder,
  type TransformersEmbedderOptions,
} from "./embedding-provider.js";

export type ThreadOptions = Omit<TransformersEmbedderOptions, "load">;
/** What the thread is asked, and what it answers under the same number. */
export type ThreadQuestion = {
  readonly id: number;
} & (
  | { readonly ask: "passages"; readonly texts: string[]; readonly titles?: readonly string[] }
  | { readonly ask: "queries"; readonly texts: string[] }
  | { readonly ask: "availability" }
);
export type ThreadReply = { readonly id: number } & (
  | { readonly vectors: Float32Array[] }
  | { readonly availability: EmbedderAvailability }
  | { readonly error: string }
);

interface Waiting {
  resolve(reply: ThreadReply): void;
  reject(error: Error): void;
}

/** `createTransformersEmbedder` with the work done on one thread, opened at the first text and kept. */
export function createThreadedEmbedder(
  options: ThreadOptions,
  script: URL = new URL("./embedding-worker.js", import.meta.url),
): TransformersEmbedder {
  // Never loads the runtime here: it says what the model is, and why it cannot be used when it is not on the disk.
  const described = createTransformersEmbedder(options);
  const waiting = new Map<number, Waiting>();
  let thread: Worker | undefined;
  let count = 0;

  const open = (): Worker => {
    if (thread !== undefined) return thread;
    const started = new Worker(script, { workerData: options });
    const lost = (error: Error) => {
      if (thread !== started) return;
      thread = undefined;
      const left = [...waiting.values()];
      waiting.clear();
      for (const one of left) one.reject(error);
    };
    started.on("message", (reply: ThreadReply) => {
      const one = waiting.get(reply.id);
      waiting.delete(reply.id);
      // An idle thread does not keep the program open.
      if (waiting.size === 0) started.unref();
      if ("error" in reply) one?.reject(new Error(reply.error));
      else one?.resolve(reply);
    });
    started.on("error", (error) => lost(error instanceof Error ? error : new Error(String(error))));
    started.on("exit", (code) => lost(new Error(`the embedding thread stopped (${code})`)));
    thread = started;
    return started;
  };
  type Question = ThreadQuestion extends infer Q
    ? Q extends unknown
      ? Omit<Q, "id">
      : never
    : never;
  const ask = (question: Question): Promise<ThreadReply> =>
    new Promise((resolve, reject) => {
      const id = ++count;
      const to = open();
      waiting.set(id, { resolve, reject });
      to.ref();
      to.postMessage({ ...question, id });
    });
  const embed = async (question: Question): Promise<Float32Array[]> => {
    const reply = await ask(question);
    if (!("vectors" in reply)) throw new Error("the embedding thread gave no vectors");
    return reply.vectors;
  };

  return {
    id: described.id,
    model: described.model,
    dimension: described.dimension,
    embedPassages: (texts, titles) =>
      embed({ ask: "passages", texts, ...(titles === undefined ? {} : { titles }) }),
    embedQueries: (texts) => embed({ ask: "queries", texts }),
    async availability() {
      if (
        options.allowDownload !== true &&
        !existsSync(join(options.cacheDir, described.model, "config.json"))
      )
        return described.availability();
      try {
        const reply = await ask({ ask: "availability" });
        return "availability" in reply
          ? reply.availability
          : { available: false, reason: "the embedding thread gave no answer" };
      } catch (error) {
        return { available: false, reason: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}
