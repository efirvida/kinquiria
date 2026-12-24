/**
 * pdf.js behind the bridge (ADR-0056 decision 5). The bytes come from `reader.read` in chunks: a small
 * PDF is read whole, a large one is served to pdf.js by ranges so a page is fetched when it is needed.
 */
import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import type { PDFDocumentProxy } from "pdfjs-dist";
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

export async function openPdf(bridge: Asking, target: ReaderTarget): Promise<OpenedPdf> {
  // pdf.js loads while the server finds the file.
  const [pdfjs, opened] = await Promise.all([loadPdfjs(), found(bridge, target)]);
  const common = {
    standardFontDataUrl: dataUrl("standard_fonts"),
    cMapUrl: dataUrl("cmaps"),
    cMapPacked: true,
    // The CSP allows no WebAssembly compilation, and nothing is fetched from outside the app.
    isEvalSupported: false,
    useWorkerFetch: window.location.protocol.startsWith("http"),
  };
  let source: Parameters<Pdfjs["getDocument"]>[0];
  if (opened.bytes <= WHOLE_FILE_LIMIT) {
    source = { ...common, data: await readRange(bridge, opened.handle, 0, opened.bytes) };
  } else {
    const first = await readRange(bridge, opened.handle, 0, Math.min(FIRST_RANGE, opened.bytes));
    const transport = new pdfjs.PDFDataRangeTransport(opened.bytes, first);
    transport.requestDataRange = (begin: number, end: number) => {
      void readRange(bridge, opened.handle, begin, Math.min(end, opened.bytes) - begin).then(
        (chunk) => transport.onDataRange(begin, chunk),
        () => transport.abort(),
      );
    };
    source = {
      ...common,
      range: transport,
      disableAutoFetch: true,
      disableStream: true,
      rangeChunkSize: FIRST_RANGE,
    };
  }
  const doc = await pdfjs.getDocument(source).promise;
  return { ...opened, doc, pages: doc.numPages };
}
