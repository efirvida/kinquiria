/**
 * The text of a scan, read when a person asks (ADR-0056, note of 2026-12-26). What was read is kept by the hash of the PDF: in
 * the library as a file derived from it, so the reference can be searched, or in the project when no library can take it. The
 * data of a language are fetched once, only with the person's word.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { writeWholeAsync } from "@kinquiria/core/write-file";
import {
  loadOcrEngine,
  OCR_DOUBT,
  type OcrEngine,
  type PdfOcr,
  parsePdfOcr,
  readScan,
  serializePdfOcr,
} from "@kinquiria/harness";
import { InvalidParams, refusal, safeMessage } from "./errors.js";
import { createDownloads, type Downloads, overrideFrom } from "./managed-tool.js";
import type { Events, Methods } from "./methods.js";
import {
  languageTag,
  SCAN_DATA,
  SCAN_LANGUAGES,
  type ScanLanguage,
  scanAsset,
} from "./scan-languages.js";

/** A test names here the file that stands for the data of any language (JSON, as `overrideFrom` takes it). */
export const SCAN_OVERRIDE_ENV = "KINQUIRIA_SCAN_DATA";

type Reading = Events["reader.scan.changed"];

/** The PDF that is open, and where a library keeps what is made from it. */
export interface ScannedPdf {
  readonly target: string;
  readonly byteHash: string;
  /** What the library already has of it. */
  stored(): Buffer | undefined;
  /** Keeps it in the library; `false` when no library can take it. */
  keep(bytes: Buffer, extractor: string): Promise<boolean>;
}

export interface ScanTextOptions {
  readonly projectDir: string;
  /** `<app data>/tools/ocr`. */
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The program that reads; a test passes its own. Default: the one liteparse brings. */
  readonly engine?: () => Promise<OcrEngine | undefined>;
  emit(reading: Reading): void;
}

export function createScanText(options: ScanTextOptions) {
  const { home } = options;
  const folder = join(options.projectDir, ".kinquiria", "reader", "scans");
  const engine = options.engine ?? loadOcrEngine;
  const downloads = new Map<ScanLanguage, Downloads<"ocr">>();
  const running = new Map<
    string,
    { reading: Reading; readonly controller: AbortController; done: Promise<void> }
  >();
  /** The last one that was looked at: its pages are asked for one by one. */
  let held: { byteHash: string; ocr: PdfOcr } | undefined;

  const dataOf = (language: ScanLanguage) => join(home, `${language}.traineddata`);
  const installed = (language: ScanLanguage) => existsSync(dataOf(language));
  const fileOf = (byteHash: string) => join(folder, `${byteHash.replace("sha256:", "")}.json`);

  function downloadOf(language: ScanLanguage): Downloads<"ocr"> {
    const known = downloads.get(language);
    if (known !== undefined) return known;
    const made = createDownloads({
      tool: "ocr",
      label: SCAN_DATA,
      idPrefix: `O-${language}`,
      home,
      platform: process.platform,
      arch: process.arch,
      asset:
        overrideFrom(options.env, SCAN_OVERRIDE_ENV, `${language}.traineddata`) ??
        scanAsset(language),
      install: ({ archivePath }) => rename(archivePath, dataOf(language)),
      emit: ({ progress }) => {
        for (const entry of running.values())
          if (entry.reading.state === "downloading" && progress !== undefined)
            publish(entry, { done: progress.done, total: progress.total });
      },
    });
    downloads.set(language, made);
    return made;
  }

  function publish(entry: { reading: Reading }, change: Partial<Reading>) {
    entry.reading = { ...entry.reading, ...change };
    options.emit(entry.reading);
  }

  async function find(pdf: ScannedPdf): Promise<PdfOcr | undefined> {
    if (held?.byteHash === pdf.byteHash) return held.ocr;
    const bytes = pdf.stored() ?? (await readFile(fileOf(pdf.byteHash)).catch(() => undefined));
    const ocr = bytes === undefined ? undefined : parsePdfOcr(bytes);
    if (ocr !== undefined) held = { byteHash: pdf.byteHash, ocr };
    return ocr;
  }

  async function run(pdf: ScannedPdf, language: ScanLanguage, program: OcrEngine) {
    const entry = running.get(pdf.byteHash);
    if (entry === undefined) return;
    const { signal } = entry.controller;
    try {
      if (!installed(language)) {
        const download = downloadOf(language);
        const { taskId } = download.download({ consent: true });
        const stop = () => download.cancel({ taskId });
        signal.addEventListener("abort", stop, { once: true });
        const task = await download.wait(taskId);
        signal.removeEventListener("abort", stop);
        signal.throwIfAborted();
        if (task.state !== "done")
          return publish(entry, { state: "failed", error: task.error ?? "the download failed" });
      }
      const ocr = await readScan(program, {
        file: pdf.target,
        language,
        data: home,
        dataName: SCAN_DATA,
        signal,
        progress: (done, total) => publish(entry, { state: "reading", done, total }),
      });
      if (!ocr.pages.some(({ lines }) => lines.length > 0))
        return publish(entry, { state: "failed", error: "No text was found on its pages." });
      const bytes = serializePdfOcr(ocr);
      if (!(await pdf.keep(bytes, `${ocr.engine}, ${ocr.data}, ${ocr.language}`))) {
        await mkdir(folder, { recursive: true });
        await writeWholeAsync(fileOf(pdf.byteHash), bytes.toString("utf8"));
      }
      held = { byteHash: pdf.byteHash, ocr };
      publish(entry, { state: "done" });
    } catch (error) {
      publish(
        entry,
        signal.aborted
          ? { state: "cancelled" }
          : { state: "failed", error: safeMessage(error, "the scan could not be read") },
      );
    } finally {
      running.delete(pdf.byteHash);
    }
  }

  return {
    wasRead: async (pdf: ScannedPdf) => (await find(pdf)) !== undefined,

    async status(pdf: ScannedPdf): Promise<Methods["reader.scan"]["result"]> {
      const ocr = await find(pdf);
      const lines = ocr?.pages.flatMap((page) => page.lines) ?? [];
      const now = running.get(pdf.byteHash)?.reading;
      return {
        languages: SCAN_LANGUAGES.map((code) => ({
          code,
          tag: languageTag(code),
          bytes: scanAsset(code).bytes,
          installed: installed(code),
        })),
        host: new URL(scanAsset("eng").url).hostname,
        available: (await engine()) !== undefined,
        ...(ocr === undefined
          ? {}
          : {
              read: {
                language: languageTag(ocr.language as ScanLanguage),
                engine: ocr.engine,
                data: ocr.data,
                lines: lines.length,
                doubtful: lines.filter(({ confidence }) => confidence < OCR_DOUBT).length,
              },
            }),
        ...(now === undefined ? {} : { reading: now }),
      };
    },

    /** Starts reading; the events say how it goes. The data of a language that is not here need the person's word. */
    async start(
      pdf: ScannedPdf,
      { language, download }: Pick<Methods["reader.scan.read"]["params"], "language" | "download">,
    ): Promise<Reading> {
      const known = running.get(pdf.byteHash);
      if (known !== undefined) return known.reading;
      const program = await engine();
      if (program === undefined)
        throw refusal("rejected", "a scan cannot be read on this computer");
      if (!installed(language) && download !== true)
        throw refusal("confirmation_required", "the data of this language are not here yet");
      const entry = {
        reading: {
          byteHash: pdf.byteHash,
          state: installed(language) ? ("reading" as const) : ("downloading" as const),
          done: 0,
          total: 0,
        } as Reading,
        controller: new AbortController(),
        done: Promise.resolve(),
      };
      running.set(pdf.byteHash, entry);
      publish(entry, {});
      entry.done = new Promise<void>((resolve) => setImmediate(resolve)).then(() =>
        run(pdf, language, program),
      );
      return entry.reading;
    },

    stop(byteHash: string): void {
      running.get(byteHash)?.controller.abort();
    },

    /** The lines that were read on one page. */
    async page(pdf: ScannedPdf, number: number): Promise<Methods["reader.scan.page"]["result"]> {
      const page = (await find(pdf))?.pages.find(({ page: own }) => own === number);
      if (page === undefined) throw new InvalidParams("params.page: no text was read there");
      const { width, height, lines } = page;
      return { width, height, lines: [...lines] };
    },

    async close(): Promise<void> {
      for (const entry of running.values()) entry.controller.abort();
      await Promise.all([...running.values()].map((entry) => entry.done));
      await Promise.all([...downloads.values()].map((download) => download.close()));
    },
  };
}
