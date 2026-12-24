import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<PdfjsModule> | undefined;

/** pdf.js, loaded on first use and once for all: the library is large and most sessions never read a PDF. */
export function loadPdfjs(): Promise<PdfjsModule> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((lib) => {
    // pdf.js does not take Electron's utility process (where the desktop app's server runs) for Node, and then asks for
    // a worker file it cannot guess. Its own worker, loaded into this thread, is what it does in Node.
    lib.GlobalWorkerOptions.workerSrc ||= pathToFileURL(
      createRequire(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
    ).href;
    return lib;
  });
  return pdfjs;
}
