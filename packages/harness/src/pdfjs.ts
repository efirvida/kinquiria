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

/** Matrix product `a · b` of two PDF 2×3 affine matrices. */
export function multiply(a: readonly number[], b: readonly number[]): number[] {
  const [a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0] = a;
  const [b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0] = b;
  return [
    a0 * b0 + a2 * b1,
    a1 * b0 + a3 * b1,
    a0 * b2 + a2 * b3,
    a1 * b2 + a3 * b3,
    a0 * b4 + a2 * b5 + a4,
    a1 * b4 + a3 * b5 + a5,
  ];
}
