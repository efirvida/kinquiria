/** The thread of `pdf-structure-thread.ts`: reads one PDF and answers once. */
import { parentPort, workerData } from "node:worker_threads";
import { lowFidelityProvider } from "@kinquiria/harness";
import type { ThreadAnswer } from "./pdf-structure-thread.js";

const say = (answer: ThreadAnswer) => parentPort?.postMessage(answer);
try {
  const result = await lowFidelityProvider.structure(Buffer.from(workerData as Uint8Array));
  say(result.status === "ok" ? { result, bytes: new Uint8Array(result.raw.bytes) } : { result });
} catch (error) {
  say({ error: error instanceof Error ? error.message : String(error) });
}
