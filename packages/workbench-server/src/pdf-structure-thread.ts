/**
 * The bundled reader of PDF structure on a thread of its own. It decodes every picture of the file to know where it is,
 * which takes seconds of work: on the server's thread, every other answer of the application would wait for it.
 */
import { Worker } from "node:worker_threads";
import type { PdfStructureProvider, PdfStructureResult } from "@kinquiria/library";

/** What the thread answers: the result with its bytes as they cross between threads, or why there is none. */
export type ThreadAnswer =
  | { readonly result: PdfStructureResult; readonly bytes?: Uint8Array }
  | { readonly error: string };

function onThread(pdf: Buffer): Promise<PdfStructureResult> {
  return new Promise((resolve, reject) => {
    const thread = new Worker(new URL("./pdf-structure-worker.js", import.meta.url), {
      workerData: new Uint8Array(pdf),
      // What pdf.js says of the canvas it does not find is not for the person's terminal.
      stderr: true,
      stdout: true,
    });
    thread.unref();
    thread.once("message", (answer: ThreadAnswer) => {
      void thread.terminate();
      if ("error" in answer) reject(new Error(answer.error));
      else if (answer.result.status === "ok" && answer.bytes !== undefined)
        resolve({
          ...answer.result,
          raw: { ...answer.result.raw, bytes: Buffer.from(answer.bytes) },
        });
      else resolve(answer.result);
    });
    thread.once("error", reject);
    thread.once("exit", (code) => reject(new Error(`the reading of the PDF stopped (${code})`)));
  });
}

/** `provider`, the bundled one, with its structure read on a thread. */
export const apart = (provider: PdfStructureProvider): PdfStructureProvider => ({
  id: provider.id,
  version: provider.version,
  availability: () => provider.availability(),
  structure: (pdf) => onThread(pdf),
});
