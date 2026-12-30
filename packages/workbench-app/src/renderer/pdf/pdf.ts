/**
 * pdf.js behind the bridge (ADR-0056 decision 5). The bytes come from `reader.read` in chunks: a small
 * PDF is read whole, a large one is served to pdf.js by ranges so a page is fetched when it is needed.
 */
import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { linesOf } from "./anchor";
import type { ReaderTarget } from "./target";

type Pdfjs = typeof import("pdfjs-dist");

/** At or below this size a PDF is read whole; above it pdf.js asks for ranges. */
export const WHOLE_FILE_LIMIT = 8 * 1024 * 1024;
const CHUNK = 4 * 1024 * 1024;
const FIRST_RANGE = 1024 * 1024;

let loading: Promise<Pdfjs> | undefined;

/** pdf.js and its worker, loaded the first time a PDF is opened. */
export function loadPdfjs(): Promise<Pdfjs> {
  loading ??= (async () => {
    const pdfjs = await import("pdfjs-dist");
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  })();
  return loading;
}

export const fromBase64 = (data: string): Uint8Array => {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

type Asking = Pick<WorkbenchBridge, "request">;
type Opened = Methods["reader.open"]["result"];

export interface OpenedPdf extends Opened {
  readonly doc: PDFDocumentProxy;
  readonly pages: number;
}

/** Read `length` bytes from `offset`, in as many requests as the server's chunk size needs. */
async function readRange(
  bridge: Asking,
  handle: string,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let done = 0;
  while (done < length) {
    const chunk = await bridge.request("reader.read", {
      handle,
      offset: offset + done,
      length: Math.min(CHUNK, length - done),
    });
    if (chunk.length === 0) break;
    parts.push(fromBase64(chunk.data));
    done += chunk.length;
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const dataUrl = (folder: string) => new URL(`pdfjs/${folder}/`, document.baseURI).href;

const found = (bridge: Asking, target: ReaderTarget): Promise<Opened> =>
  bridge.request(
    "reader.open",
    "ref" in target
      ? {
          qualifiedRef: target.ref,
          ...(target.byteHash === undefined ? {} : { byteHash: target.byteHash }),
        }
      : { path: target.path },
  );

/** One thread for the readings of a file: a thread takes longer to start than most pages to read. */
const reading = (worker: InstanceType<Pdfjs["PDFWorker"]>) => ({
  worker,
  standardFontDataUrl: dataUrl("standard_fonts"),
  cMapUrl: dataUrl("cmaps"),
  cMapPacked: true,
  // The CSP allows no WebAssembly compilation, and nothing is fetched from outside the app.
  isEvalSupported: false,
  useWorkerFetch: window.location.protocol.startsWith("http"),
});

/** The words of a PDF line by line, as they stand on its pages, with an empty line where there is a wider space. */
export async function linesOfPdf(data: Uint8Array): Promise<string> {
  const pdfjs = await loadPdfjs();
  const worker = new pdfjs.PDFWorker();
  try {
    const doc = await pdfjs.getDocument({ ...reading(worker), data }).promise;
    let text = "";
    for (let number = 1; number <= doc.numPages; number++) {
      const { items } = await (await doc.getPage(number)).getTextContent();
      text += `${text === "" ? "" : "\n"}${linesOf(items.filter((item) => "str" in item))}`;
    }
    return text;
  } finally {
    worker.destroy();
  }
}

export async function openPdf(bridge: Asking, target: ReaderTarget): Promise<OpenedPdf> {
  // pdf.js loads while the server finds the file.
  const [pdfjs, opened] = await Promise.all([loadPdfjs(), found(bridge, target)]);
  const worker = new pdfjs.PDFWorker();
  const common = reading(worker);
  /** Each reading of the file takes its own bytes. */
  const read = async (more: { disableFontFace?: boolean; useSystemFonts?: boolean } = {}) => {
    const source = await sourceOf(pdfjs, bridge, opened);
    return pdfjs.getDocument({ ...common, ...source, ...more }).promise;
  };
  const doc = await read().catch((error: unknown) => {
    worker.destroy();
    throw error;
  });
  let outlines: Promise<PDFDocumentProxy> | undefined;
  readings.set(doc, {
    outlines: () => {
      // The fonts of the system stay as in the first reading, so that both give the same items.
      outlines ??= read({ disableFontFace: true, useSystemFonts: true });
      return outlines;
    },
    release: async () => {
      const other = await outlines?.catch(() => undefined);
      await Promise.allSettled([doc.loadingTask.destroy(), other?.loadingTask.destroy()]);
      worker.destroy();
    },
  });
  return { ...opened, doc, pages: doc.numPages };
}

/** What pdf.js reads the file from: its bytes, or a way to ask for them. */
async function sourceOf(
  pdfjs: Pdfjs,
  bridge: Asking,
  opened: Opened,
): Promise<
  Exclude<
    Parameters<Pdfjs["getDocument"]>[0],
    string | URL | ArrayBuffer | ArrayBufferView | undefined
  >
> {
  if (opened.bytes <= WHOLE_FILE_LIMIT) {
    return { data: await readRange(bridge, opened.handle, 0, opened.bytes) };
  }
  const first = await readRange(bridge, opened.handle, 0, Math.min(FIRST_RANGE, opened.bytes));
  const transport = new pdfjs.PDFDataRangeTransport(opened.bytes, first);
  transport.requestDataRange = (begin: number, end: number) => {
    void readRange(bridge, opened.handle, begin, Math.min(end, opened.bytes) - begin).then(
      (chunk) => transport.onDataRange(begin, chunk),
      () => transport.abort(),
    );
  };
  return {
    range: transport,
    disableAutoFetch: true,
    disableStream: true,
    rangeChunkSize: FIRST_RANGE,
  };
}

interface Readings {
  outlines(): Promise<PDFDocumentProxy>;
  release(): Promise<void>;
}
const readings = new WeakMap<PDFDocumentProxy, Readings>();

/**
 * The same file read again, with the letters of its fonts as outlines: pdf.js gives them only for a whole document, and one
 * drawn with outlines is slower and less sharp than with fonts. It is opened when a page first needs it, and most files never do.
 */
export function outlinesOf(doc: PDFDocumentProxy): Promise<PDFDocumentProxy> {
  return readings.get(doc)?.outlines() ?? Promise.reject(new Error("the document is not open"));
}

/** Lets go of a document, and of the other reading of its file. */
export function releasePdf(doc: PDFDocumentProxy): void {
  void readings.get(doc)?.release();
  readings.delete(doc);
}
