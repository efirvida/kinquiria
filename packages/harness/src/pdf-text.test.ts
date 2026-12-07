import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { it, mock } from "node:test";
import { pdfPagesText, popplerInstalled } from "./pdf.js";

const needsPoppler = { skip: popplerInstalled() ? false : "Poppler is not installed" };

// The same object/xref construction as acquire-tools.test.ts, with two text objects.
function twoColumnPdf(): Buffer {
  const content = [
    "BT /F1 12 Tf 50 720 Td (Left first line) Tj 0 -18 Td (Left second line) Tj 0 -18 Td (Left third line) Tj ET",
    "BT /F1 12 Tf 330 720 Td (Right first line) Tj 0 -18 Td (Right second line) Tj 0 -18 Td (Right third line) Tj ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

it(
  "pdfPagesText passes reading-order arguments, not -layout, to pdftotext",
  needsPoppler,
  async () => {
    const original = childProcess.execFile;
    const calls: unknown[][] = [];
    const capture = mock.method(
      childProcess,
      "execFile",
      (...args: Parameters<typeof original>) => {
        calls.push(args);
        return Reflect.apply(original, childProcess, args);
      },
    );
    syncBuiltinESMExports();
    try {
      await pdfPagesText(twoColumnPdf());
      assert.deepEqual(
        calls.filter((args) => args[0] === "/usr/bin/pdftotext").map((args) => args[1]),
        [["-f", "1", "-l", "1", "-enc", "UTF-8", "-", "-"]],
      );
    } finally {
      capture.mock.restore();
      syncBuiltinESMExports();
    }
  },
);

it(
  "pdfPagesText reads the left column contiguously before the right column",
  needsPoppler,
  async () => {
    const result = await pdfPagesText(twoColumnPdf());
    assert.equal(result.pages.length, 1);
    assert.equal(result.pages[0]?.page, 1);
    assert.equal(
      result.pages[0]?.text.replace(/\s+/gu, " ").trim(),
      "Left first line Left second line Left third line Right first line Right second line Right third line",
    );
  },
);
