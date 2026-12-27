/**
 * Fixtures for the real builds of the preprocessor's output (ADR-0068): the project's references as notes, kept
 * notebook outputs as the notebook keeps them, and the real tools of this computer. Not a test file.
 */

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { formatNote, layoutPath, type Reference } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { pdfjsTextExtractor } from "@kinquiria/harness";
import { findOnPath } from "./manuscript-build.js";
import type { Harness } from "./test-support.js";
import { withHarness } from "./test-support.js";

export const PATH = process.env.PATH;
export const have = (name: string) => findOnPath(name, PATH) !== undefined;
export const skip = have("pdflatex") ? undefined : "pdflatex is not on PATH";

export const dir = (h: Harness) => join(h.fixture.projectDir, "manuscript");
export const withTools = (run: (h: Harness) => Promise<void>) =>
  withHarness(run, { env: { PATH, HOME: process.env.HOME } });
export const textOf = async (pdf: string) => {
  const result = await pdfjsTextExtractor.extract(readFileSync(pdf));
  assert.ok("text" in result, "reason" in result ? result.reason : "");
  return result.text;
};

export const PAPER = (body: string, head = "") =>
  `\\documentclass{article}\n\\usepackage{graphicx}\n${head}\\input{kq-generated/references}\n\\begin{document}\n${body}\n\\end{document}\n`;

export function writeReference(h: Harness, reference: Reference, name: string): void {
  mkdirSync(layoutPath(h.fixture.projectDir, "notes"), { recursive: true });
  writeFileSync(
    layoutPath(h.fixture.projectDir, "notes", name),
    formatNote({ reference, body: "" }),
  );
}

/** A valid PNG of `size` by `size` grey pixels. */
export function png(size = 8, grey = 128): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 0; // grey
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size, grey)]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Where the record of a kept file is. */
function recordPath(h: Harness, file: string): string {
  mkdirSync(layoutPath(h.fixture.projectDir, "keptOutputRecords"), { recursive: true });
  return layoutPath(h.fixture.projectDir, "keptOutputRecords", `${file}.artifact.json`);
}

/** A kept output as the notebook keeps it (`.kinquiria/kept-outputs/files/<file>` and its sidecar) and the reference made from it. */
export function keepFigure(
  h: Harness,
  options: {
    id: string;
    file?: string;
    bytes?: Buffer;
    title?: string;
    sidecar?: boolean;
    createdAt?: string;
  },
): { path: string; bytes: Buffer } {
  const file = options.file ?? "fatigue-cell-3-output-1.png";
  const bytes = options.bytes ?? png();
  const dir = layoutPath(h.fixture.projectDir, "keptOutputs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), bytes);
  if (options.sidecar !== false)
    writeFileSync(
      recordPath(h, file),
      `${JSON.stringify({
        schemaVersion: 1,
        name: file.replace(/\.[^.]+$/, ""),
        file,
        kind: "figure",
        mime: "image/png",
        bytes: bytes.length,
        hash: contentHash(bytes),
        createdAt: options.createdAt ?? "2026-12-01T10:00:00.000Z",
        source: {
          notebook: "analysis/coupons.ipynb",
          cellIndex: 2,
          cellId: "c3",
          output: 0,
          executionCount: 7,
          environment: "py312",
          lockDigest: "sha256:abc",
        },
      })}\n`,
    );
  writeReference(
    h,
    {
      id: options.id,
      type: "figure",
      created: "2026-12-07T10:00:00Z",
      origin: { by: "person", actor: { id: "human:x" }, project: "p", from: "notebook" },
      title: options.title ?? "Fatigue life of the coupons",
      anchor: {
        artifact: `.kinquiria/kept-outputs/files/${file}`,
        hash: contentHash(bytes),
        notebook: "analysis/coupons.ipynb",
        cell: "c3",
        run: 7,
        output: 0,
      },
    },
    `${options.id}.md`,
  );
  return { path: join(dir, file), bytes };
}

export const build = (h: Harness, tool: "pdflatex" | "xelatex" = "pdflatex") =>
  h.call("manuscript.build", { path: h.fixture.manuscript, tool });

/** A kept table as the notebook keeps it (`.kinquiria/kept-outputs/files/<file>.csv` and its sidecar) and the reference made from it. */
export function keepTable(
  h: Harness,
  options: {
    id: string;
    file?: string;
    csv: string | Buffer;
    title?: string;
    sidecar?: boolean;
    createdAt?: string;
    /** The figure it was read from, when it was not made by the notebook. */
    chart?: { chart: string; figure: string; work: string; ref?: string };
  },
): { path: string; bytes: Buffer } {
  const file = options.file ?? "coupons-cell-4-output-0.csv";
  const bytes = typeof options.csv === "string" ? Buffer.from(options.csv, "utf8") : options.csv;
  const dir = layoutPath(h.fixture.projectDir, "keptOutputs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), bytes);
  if (options.sidecar !== false)
    writeFileSync(
      recordPath(h, file),
      `${JSON.stringify({
        schemaVersion: 1,
        name: file.replace(/\.[^.]+$/, ""),
        file,
        kind: "table",
        mime: "text/csv",
        bytes: bytes.length,
        hash: contentHash(bytes),
        createdAt: options.createdAt ?? "2026-12-01T10:00:00.000Z",
        source: options.chart ?? {
          notebook: "analysis/coupons.ipynb",
          cellIndex: 3,
          cellId: "c4",
          output: 0,
          executionCount: 8,
        },
      })}\n`,
    );
  writeReference(
    h,
    {
      id: options.id,
      type: "table",
      created: "2026-12-07T10:00:00Z",
      origin: { by: "person", actor: { id: "human:x" }, project: "p", from: "notebook" },
      title: options.title ?? "Coupon results",
      anchor: {
        artifact: `.kinquiria/kept-outputs/files/${file}`,
        hash: contentHash(bytes),
        ...(options.chart === undefined
          ? { notebook: "analysis/coupons.ipynb", cell: "c4", run: 8, output: 0 }
          : { chart: options.chart.chart }),
      },
    },
    `${options.id}.md`,
  );
  return { path: join(dir, file), bytes };
}

/** A manuscript with a `table` environment around the macro and the reference's title as the caption. */
export const TABLE_PAPER = (id: string) =>
  PAPER(
    `Results.\n\n\\begin{table}\n\\kqtable{${id}}\n\\caption{\\kqcaption{${id}}}\n\\end{table}`,
  );

const ASSET = "sha256:b72e9c779185fe4e31cc21ca7277c6adba64e98318dc5cbeb4a0e9391897c92a";

/** A passage reference: of a library source (`source`) or of a project file (`file`), at a PDF page or a text line. */
export function keepPassage(
  h: Harness,
  options: {
    id: string;
    source?: string;
    file?: string;
    page?: number;
    line?: number;
    title?: string;
  },
): void {
  const selectors: unknown[] = [
    options.page !== undefined
      ? {
          type: "FragmentSelector",
          conformsTo: "http://tools.ietf.org/rfc/rfc3778",
          value: `page=${options.page}&viewrect=10,10,100,20`,
        }
      : {
          type: "FragmentSelector",
          conformsTo: "http://tools.ietf.org/rfc/rfc5147",
          value: `line=${options.line ?? 3}`,
        },
    { type: "TextQuoteSelector", exact: "b = -0.092 at R = 0.1" },
  ];
  writeReference(
    h,
    {
      id: options.id,
      type: "source-passage",
      created: "2026-12-07T10:00:00Z",
      origin: { by: "person", actor: { id: "human:x" }, project: "p", from: "reader" },
      title: options.title ?? "Basquin exponent",
      anchor: {
        target:
          options.file === undefined
            ? { source: options.source ?? "thesis:S-0001" }
            : { file: options.file },
        locator: { assetId: ASSET, selectors },
      },
    } as unknown as Reference,
    `${options.id}.md`,
  );
}

/** The citation key the project gave a library source. */
export async function keyOf(h: Harness, qualifiedRef: string): Promise<string> {
  const libraryId = qualifiedRef.split(":")[0] as string;
  const rows = (await h.call("library.sources", { libraryId, limit: 100 })).rows;
  const row = rows.find((r) => r.qualifiedRef === qualifiedRef);
  assert.ok(row?.citeKey, `${qualifiedRef} has a citation key`);
  return row.citeKey;
}
