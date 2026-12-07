import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import * as api from "./index.js";

let root: string;
beforeEach(() => {
  mkdirSync("tmp", { recursive: true });
  root = mkdtempSync("tmp/native-pdf-");
  writeFileSync(join(root, "paper.pdf"), nativePdf());
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Minimal generated two-page native PDF, not a downloaded/binary fixture. */
export function nativePdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>",
    stream("Selected result is 42 units."),
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>",
    stream("Private unselected result is 17 units."),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let text = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(text));
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(text);
  text += `xref\n0 8\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => `${String(n).padStart(10, "0")} 00000 n \n`)
    .join("")}trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(text);
}
function stream(text: string): string {
  const body = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET\n`;
  return `<< /Length ${Buffer.byteLength(body)} >>\nstream\n${body}endstream`;
}

const needsPoppler = { skip: api.popplerInstalled() ? false : "Poppler is not installed" };
it("rejects a FIFO without blocking the public readPdf deadline", needsPoppler, () => {
  const fifo = join(root, "fifo.pdf");
  execFileSync("/usr/bin/mkfifo", [fifo], { timeout: 1000 });
  const request = {
    workspace: resolve(root),
    pdfPath: "fifo.pdf",
    pages: [1],
    limits: { timeoutMs: 10 },
  };
  const script = `
    import { readPdf } from ${JSON.stringify(new URL("./index.js", import.meta.url).href)};
    try {
      await readPdf(${JSON.stringify(request)});
      process.exitCode = 1;
    } catch (error) {
      if (!/not a regular file/.test(String(error))) throw error;
      process.stdout.write("rejected\\n");
    }
  `;
  // The outer bound only has to catch a hang on open(); it also covers node
  // startup and module import, which exceed 1 s under parallel test load (#80).
  const child = spawnSync(
    process.execPath,
    ["--no-warnings", "--input-type=module", "--eval", script],
    {
      timeout: 10_000,
      encoding: "utf8",
    },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0);
  assert.equal(child.signal, null);
  assert.equal(child.stdout, "rejected\n");
  assert.equal(child.stderr, "");
});
it(
  "reads selected text using installed Poppler, retaining local pages for comparison",
  needsPoppler,
  async () => {
    const pdf = await api.readPdf({ workspace: root, pdfPath: "paper.pdf", pages: [1] });
    assert.equal(pdf.pageCount, 2);
    assert.match(pdf.selected[0]?.text ?? "", /Selected result is 42 units/);
    assert.equal(pdf.selected.length, 1);
    assert.match(pdf.pages[1]?.text ?? "", /Private unselected/);
    assert.match(pdf.assetId, /^sha256:[a-f0-9]{64}$/);
  },
);
for (const [label, options, message] of [
  ["file bytes", { maxPdfBytes: 10 }, /PDF byte limit/],
  ["page count", { maxPages: 1 }, /page count limit/],
  ["text bytes", { maxTextBytes: 5 }, /maxBuffer|text byte limit/],
  ["selected text", { maxSelectedTextBytes: 5 }, /selected text byte limit/],
] as const) {
  // The byte limit is checked before any process starts.
  it(`bounds ${label}`, label === "file bytes" ? {} : needsPoppler, async () => {
    await assert.rejects(
      api.readPdf({ workspace: root, pdfPath: "paper.pdf", pages: [1], limits: options }),
      message,
    );
  });
}
for (const pages of [[], [0], [3], [1, 1], [1.5], Array(11).fill(1)]) {
  // A page beyond the last one is known only after the page count is read.
  it(
    `rejects invalid page selection ${JSON.stringify(pages)}`,
    pages[0] === 3 ? needsPoppler : {},
    async () => {
      await assert.rejects(
        api.readPdf({ workspace: root, pdfPath: "paper.pdf", pages }),
        /page selection/,
      );
    },
  );
}
it("rejects lexical and symlink escapes before reading PDF", async () => {
  symlinkSync("..", join(root, "escape"));
  for (const pdfPath of ["../paper.pdf", "escape/paper.pdf"]) {
    await assert.rejects(
      api.readPdf({ workspace: root, pdfPath, pages: [1] }),
      /workspace|symlink/,
    );
  }
});
it("cancels an in-flight native subprocess through the public signal", needsPoppler, async () => {
  const controller = new AbortController();
  const pending = api.readPdf({
    workspace: root,
    pdfPath: "paper.pdf",
    pages: [1],
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(pending, /abort/i);
});
it("honors pre-cancellation and a native subprocess deadline", async () => {
  await assert.rejects(
    api.readPdf({ workspace: root, pdfPath: "paper.pdf", pages: [1], signal: AbortSignal.abort() }),
    /abort/i,
  );
  await assert.rejects(
    api.readPdf({ workspace: root, pdfPath: "paper.pdf", pages: [1], limits: { timeoutMs: 1 } }),
  );
});
