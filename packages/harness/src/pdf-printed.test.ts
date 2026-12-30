import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { printedInBox } from "./pdf-printed.js";

/** A page of 600 by 800 points with this drawing on it, and a form that shows only a part of what it draws. */
function pdf(content: string, form = ""): Buffer {
  const stream = (text: string, more = "") =>
    `<< /Length ${text.length} ${more} >>\nstream\n${text}\nendstream`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> /XObject << /X1 6 0 R >> >> /Contents 4 0 R >>",
    stream(content),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    stream(
      form,
      "/Type /XObject /Subtype /Form /BBox [0 0 200 750] /Resources << /Font << /F1 5 0 R >> >>",
    ),
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = Buffer.byteLength(out);
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 7\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}
const PAGE = { page: 1, x: 0, y: 0, width: 600, height: 800 };
const said = (printed: Awaited<ReturnType<typeof printedInBox>>) =>
  printed.texts.map(({ text }) => text).join("");

describe("printedInBox", () => {
  it("gives each sign with its own place, also when they are drawn together", async () => {
    const { texts } = await printedInBox(
      pdf("BT /F1 10 Tf 100 700 Td (N) Tj -2 Ts 7 Tf (i) Tj ET".replace("7 Tf", "/F1 7 Tf")),
      PAGE,
    );
    assert.deepEqual(
      texts.map(({ text, y, size }) => [text, Math.round(y), size]),
      [
        ["N", 100, 10],
        ["i", 102, 7],
      ],
    );
    assert.ok((texts[1]?.x ?? 0) > 107 && (texts[1]?.x ?? 0) < 108);
  });

  it("gives what is in the box, and the lines that lie flat", async () => {
    const page = pdf(
      "BT /F1 10 Tf 100 700 Td (in) Tj 0 -300 Td (out) Tj ET 100 690 m 300 690 l S 100 690 m 100 600 l S",
    );
    const printed = await printedInBox(page, { ...PAGE, height: 200 });
    assert.equal(said(printed), "in");
    assert.deepEqual(
      printed.rules.map(({ y, width }) => [Math.round(y), Math.round(width)]),
      [[110, 200]],
    );
  });

  it("leaves out what the page cuts, and what is drawn to be found and not seen", async () => {
    const text = (words: string, x: number, more = "") =>
      `BT /F1 10 Tf ${more} ${x} 700 Td (${words}) Tj ET`;
    const page = pdf(
      `/X1 Do ${text("ghost", 100, "3 Tr")} q 300 600 100 200 re W n ${text("kept", 310, "0 Tr")} ${text("cut", 450)} Q`,
      `${text("form", 100)} ${text("outside", 300)}`,
    );
    assert.equal(said(await printedInBox(page, PAGE)), "formkept");
    // With nothing else in the box, the words that were recognised under a scan are what there is.
    assert.equal(said(await printedInBox(pdf(text("scan", 100, "3 Tr")), PAGE)), "scan");
  });

  it("has nothing to give of a page that is not there", async () => {
    assert.deepEqual(await printedInBox(pdf(""), { ...PAGE, page: 9 }), {
      texts: [],
      rules: [],
      uprights: [],
    });
  });
});
