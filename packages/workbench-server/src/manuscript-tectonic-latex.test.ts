/**
 * Builds with the real Tectonic (ADR-0066 second amendment, M0): the three-line paper, the paper with `\cite` and the generated
 * `refs.bib`, the paper with `\kqfigure` and `kq-generated/`. Skipped unless `KINQUIRIA_TECTONIC_BIN` names the executable of a
 * Tectonic the application fetched (so the normal test run downloads nothing); `KINQUIRIA_TECTONIC_CACHE` names a package cache
 * to use, which makes the builds offline-fast once it is warm. A cold cache needs the network: Tectonic fetches its bundle.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { formatNote, layoutPath } from "@kinquiria/core";
import { pdfjsTextExtractor } from "@kinquiria/harness";
import type { Harness } from "./test-support.js";
import { withHarness } from "./test-support.js";

const BIN = process.env.KINQUIRIA_TECTONIC_BIN;
const skip =
  BIN === undefined || !existsSync(BIN)
    ? "KINQUIRIA_TECTONIC_BIN is not set to a Tectonic executable"
    : undefined;

const dir = (h: Harness) => join(h.fixture.projectDir, "manuscript");
/** The server's PATH holds only a link named `tectonic`; the package cache is the one named, else a fresh one. */
function withTectonic(run: (h: Harness) => Promise<void>): Promise<void> {
  const bin = mkdtempSync(join(tmpdir(), "wb-tectonic-bin-"));
  symlinkSync(BIN as string, join(bin, "tectonic"));
  const cache =
    process.env.KINQUIRIA_TECTONIC_CACHE ?? mkdtempSync(join(tmpdir(), "wb-tectonic-cache-"));
  return withHarness(run, {
    env: { PATH: bin, HOME: process.env.HOME, TECTONIC_CACHE_DIR: cache },
  });
}
async function textOf(pdf: string): Promise<string> {
  const result = await pdfjsTextExtractor.extract(readFileSync(pdf));
  assert.ok("text" in result, "reason" in result ? result.reason : "");
  return result.text;
}
const PAPER = (body: string, head = "") =>
  `\\documentclass{article}\n${head}\\begin{document}\n${body}\n\\end{document}\n`;

test(
  "a three-line paper builds with Tectonic: one process, the PDF beside the .tex, nothing else beside it",
  { skip },
  () =>
    withTectonic(async (h) => {
      writeFileSync(join(dir(h), "main.tex"), PAPER("Hello from Tectonic."));
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.tool, "tectonic");
      assert.deepEqual(
        result.steps?.map((step) => step.tool),
        ["tectonic"],
      );
      assert.equal(result.pdf, "manuscript/main.pdf");
      assert.match(await textOf(join(dir(h), "main.pdf")), /Hello from Tectonic/);
      // The auxiliary files stay in the hidden folder (or are not kept at all).
      for (const extra of ["main.aux", "main.log", "main.bbl", "main.blg"])
        assert.equal(existsSync(join(dir(h), extra)), false, extra);
    }),
);

test(
  "a paper with \\cite: Tectonic runs BibTeX itself over the generated refs.bib and the citation is resolved",
  { skip },
  () =>
    withTectonic(async (h) => {
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER("As shown by \\cite{adaptive}.\n\\bibliographystyle{plain}\n\\bibliography{refs}"),
      );
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedCitations, undefined);
      assert.match(readFileSync(join(dir(h), "refs.bib"), "utf8"), /@article\{adaptive,/);
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /As shown by \[1\]/);
      assert.match(text, /Adaptive mesh refinement for wave propagation/);
      assert.match(text, /Journal of Meshes/);
    }),
);

/** A valid grey PNG. */
function png(size = 64): Buffer {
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
  header[8] = 8;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size, 128)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test(
  "a paper with \\kqfigure: the kept PNG is copied to kq-generated/ and is in the PDF with its caption",
  { skip },
  () =>
    withTectonic(async (h) => {
      const id = "R-1a2b3c4d";
      const file = "fatigue-cell-3-output-1.png";
      const bytes = png();
      const hash = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
      mkdirSync(layoutPath(h.fixture.projectDir, "keptOutputs"), { recursive: true });
      writeFileSync(layoutPath(h.fixture.projectDir, "keptOutputs", file), bytes);
      mkdirSync(layoutPath(h.fixture.projectDir, "keptOutputRecords"), { recursive: true });
      writeFileSync(
        layoutPath(h.fixture.projectDir, "keptOutputRecords", `${file}.artifact.json`),
        `${JSON.stringify({ schemaVersion: 1, name: "fatigue-cell-3-output-1", file, kind: "figure", mime: "image/png", bytes: bytes.length, hash, createdAt: "2026-12-01T10:00:00.000Z", source: { notebook: "analysis/coupons.ipynb", cellIndex: 2, cellId: "c3", output: 0, executionCount: 7, environment: "py312", lockDigest: "sha256:abc" } })}\n`,
      );
      mkdirSync(layoutPath(h.fixture.projectDir, "notes"), { recursive: true });
      writeFileSync(
        layoutPath(h.fixture.projectDir, "notes", `${id}.md`),
        formatNote({
          reference: {
            id,
            type: "figure",
            created: "2026-12-07T10:00:00Z",
            origin: { by: "person", actor: { id: "human:x" }, project: "p", from: "notebook" },
            title: "Fatigue life of the coupons",
            anchor: {
              artifact: `.kinquiria/kept-outputs/files/${file}`,
              hash,
              notebook: "analysis/coupons.ipynb",
              cell: "c3",
              run: 7,
              output: 0,
            },
          },
          body: "",
        }),
      );
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(
          `Results.\n\n\\begin{figure}\n\\kqfigure[width=3cm]{${id}}\n\\caption{\\kqcaption{${id}}}\n\\end{figure}`,
          "\\usepackage{graphicx}\n\\input{kq-generated/references}\n",
        ),
      );
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedReferences, undefined);
      assert.ok(readFileSync(join(dir(h), "kq-generated", "figures", `${id}.png`)).equals(bytes));
      const pdf = readFileSync(join(dir(h), "main.pdf"));
      assert.match(
        pdf.toString("latin1"),
        /\/Subtype\s*\/Image/,
        "the PNG is an image object in the PDF",
      );
      assert.match(await textOf(join(dir(h), "main.pdf")), /Fatigue life of the coupons/);
    }),
);

test("shell escape is off: \\write18 does not run a command", { skip }, () =>
  withTectonic(async (h) => {
    writeFileSync(
      join(dir(h), "main.tex"),
      PAPER("\\immediate\\write18{echo ran > shell-escape-ran.txt}Fine."),
    );
    await h.call("manuscript.build", { path: h.fixture.manuscript });
    assert.equal(existsSync(join(dir(h), "shell-escape-ran.txt")), false);
    assert.equal(existsSync(join(h.fixture.projectDir, "shell-escape-ran.txt")), false);
  }),
);

test("with a cold cache and no network the build says in words that the network is why (an unreachable proxy stands for no network)", {
  skip,
}, () => {
  const bin = mkdtempSync(join(tmpdir(), "wb-tectonic-bin-"));
  symlinkSync(BIN as string, join(bin, "tectonic"));
  const cold = mkdtempSync(join(tmpdir(), "wb-tectonic-cold-"));
  return withHarness(
    async (h) => {
      writeFileSync(join(dir(h), "main.tex"), PAPER("No network."));
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "failed", JSON.stringify(result));
      if (result.status !== "failed") return;
      assert.match(result.reason, /network/);
      assert.ok(
        result.errors.some((line) => /couldn't get it from the internet/.test(line)),
        result.errors.join("\n"),
      );
      assert.equal(existsSync(join(dir(h), "main.pdf")), false);
    },
    {
      env: {
        PATH: bin,
        HOME: process.env.HOME,
        TECTONIC_CACHE_DIR: cold,
        HTTPS_PROXY: "http://127.0.0.1:9",
        https_proxy: "http://127.0.0.1:9",
      },
    },
  );
});
