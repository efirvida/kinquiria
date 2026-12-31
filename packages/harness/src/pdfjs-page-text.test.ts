import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { PDF_FRAGMENT_SPEC } from "@kinquiria/core";
import { checkPdfLocator, LOCATOR_PROCEDURES, popplerInstalled, readPdf } from "./pdf.js";
import { readPdfPages, readPdfWithPdfjs } from "./pdfjs-page-text.js";

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly size?: number;
  /** Text running upward in user space (what a page with /Rotate 90 needs to read upright). */
  readonly up?: boolean;
}

/** A hand-written PDF of one or more pages; each page lists the text it shows, in content order. */
function pdf(
  pages: readonly (readonly Placed[])[],
  page: { readonly box?: string; readonly rotate?: number } = {},
): Buffer {
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  ];
  const font = 3 + pages.length * 2;
  pages.forEach((placed, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ${page.box ? `/CropBox [${page.box}]` : ""} ${page.rotate ? `/Rotate ${page.rotate}` : ""} /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`,
    );
    const content = placed
      .map(
        (p) =>
          `BT /F1 ${p.size ?? 12} Tf ${p.up ? `0 1 -1 0 ${p.x} ${p.y} Tm` : `${p.x} ${p.y} Td`} (${p.text.replace(/[()\\]/g, "\\$&")}) Tj ET`,
      )
      .join("\n");
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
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

const sentence = (n: number) => `Body line ${n} of the running text of the paper`;
const lines = (x: number, top: number, count: number, from = 1): Placed[] =>
  Array.from({ length: count }, (_, i) => ({ x, y: top - i * 14, text: sentence(from + i) }));
const locator = (assetId: string, page: number, exact?: string) => ({
  assetId,
  selectors: [
    { type: "FragmentSelector" as const, conformsTo: PDF_FRAGMENT_SPEC, value: `page=${page}` },
    ...(exact === undefined ? [] : [{ type: "TextQuoteSelector" as const, exact }]),
  ],
});

const needsPoppler = { skip: popplerInstalled() ? false : "Poppler is not installed" };

describe("readPdfPages", () => {
  it("writes what is raised in its line, with its mark, and keeps the page as it was read before", async () => {
    const page = await readPdfPages(
      pdf([
        [
          { x: 72, y: 700, text: "a flow of 107 ml min" },
          // An exponent in two pieces, as some publishers write it.
          { x: 180, y: 707, text: "-", size: 7 },
          { x: 182.5, y: 707, text: "1", size: 7 },
          { x: 72, y: 660, text: "Fatigue 0.002" },
          { x: 145, y: 665, text: "2", size: 7 },
          { x: 180, y: 660, text: "1.59" },
        ],
      ]),
    );
    const [first] = page.pages;
    assert.equal(first?.text, "a flow of 107 ml min^-1\nFatigue 0.002^2 1.59");
    assert.equal(first?.before?.length, 1);
    assert.doesNotMatch(first?.before?.[0] ?? "^", /\^/);
  });

  it("gives the page count and one text per page, one line per \\n in reading order", async () => {
    const result = await readPdfPages(pdf([lines(72, 700, 3), lines(72, 700, 2, 4)]));
    assert.equal(result.pageCount, 2);
    assert.match(result.assetId, /^sha256:[a-f0-9]{64}$/);
    assert.deepEqual(
      result.pages.map((p) => [p.page, p.text]),
      [
        [1, [1, 2, 3].map(sentence).join("\n")],
        [2, [4, 5].map(sentence).join("\n")],
      ],
    );
  });

  it("reads two columns one after the other, even when the content interleaves them", async () => {
    const left = lines(50, 700, 6, 1);
    const right = lines(330, 700, 6, 7);
    const { pages } = await readPdfPages(
      pdf([left.flatMap((line, i) => [line, right[i] as Placed])]),
    );
    const order = (pages[0]?.text ?? "").split("\n").map((l) => Number(l.split(" ")[2]));
    assert.deepEqual(order, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("goes on with the next line after a hyphen, which it keeps", async () => {
    const { pages } = await readPdfPages(
      pdf([
        [
          { x: 72, y: 700, text: "the inter-" },
          { x: 72, y: 686, text: "national standard" },
        ],
      ]),
    );
    assert.equal(pages[0]?.text, "the inter-national standard");
  });

  it("gives an empty text for a page with no text", async () => {
    const { pages } = await readPdfPages(pdf([lines(72, 700, 1), []]));
    assert.deepEqual(
      pages.map((p) => p.text === ""),
      [false, true],
    );
  });

  it("breaks the limits with the errors of pdfPagesText", async () => {
    const two = pdf([lines(72, 700, 1), lines(72, 700, 1)]);
    await assert.rejects(readPdfPages(two, { limits: { maxPdfBytes: 10 } }), /PDF byte limit/);
    await assert.rejects(readPdfPages(two, { limits: { maxPages: 1 } }), /page count limit/);
    await assert.rejects(readPdfPages(two, { limits: { maxTextBytes: 5 } }), /text byte limit/);
    await assert.rejects(readPdfPages(Buffer.from("hello world")), /not a PDF/);
    await assert.rejects(
      readPdfPages(Buffer.from("%PDF-1.4\nnot really")),
      /could not read the PDF/,
    );
    await assert.rejects(readPdfPages(two, { limits: { maxPages: 0 } }), /invalid PDF limit/);
  });

  it("honours a signal, before and during the read", async () => {
    const one = pdf([lines(72, 700, 1)]);
    await assert.rejects(readPdfPages(one, { signal: AbortSignal.abort() }), /abort/i);
    const controller = new AbortController();
    const pending = readPdfPages(one, { signal: controller.signal });
    controller.abort();
    await assert.rejects(pending, /abort/i);
  });
});

describe("readPdfWithPdfjs and the locator check", () => {
  let root: string;
  before(() => {
    mkdirSync("tmp", { recursive: true });
    root = mkdtempSync("tmp/pdfjs-pages-");
    writeFileSync(
      join(root, "paper.pdf"),
      pdf([
        [{ x: 72, y: 700, text: "Selected result is 42 units." }],
        [{ x: 72, y: 700, text: "Private unselected result is 17 units." }],
      ]),
    );
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  it(
    "returns the shape of readPdf: selected pages, every page, the same asset id",
    needsPoppler,
    async () => {
      const request = { workspace: root, pdfPath: "paper.pdf", pages: [1] };
      const fromJs = await readPdfWithPdfjs(request);
      const fromPoppler = await readPdf(request);
      assert.equal(fromJs.reader, "pdfjs");
      assert.equal(fromPoppler.reader, undefined);
      assert.equal(fromJs.assetId, fromPoppler.assetId);
      assert.equal(fromJs.pageCount, fromPoppler.pageCount);
      assert.equal(fromJs.selected.length, 1);
      assert.match(fromJs.selected[0]?.text ?? "", /Selected result is 42 units/);
      assert.match(fromJs.pages[1]?.text ?? "", /Private unselected/);
    },
  );

  it("rejects the page selections and limits readPdf rejects", async () => {
    for (const pages of [[], [0], [3], [1, 1], [1.5], Array(11).fill(1)])
      await assert.rejects(
        readPdfWithPdfjs({ workspace: root, pdfPath: "paper.pdf", pages }),
        /page selection/,
      );
    await assert.rejects(
      readPdfWithPdfjs({
        workspace: root,
        pdfPath: "paper.pdf",
        pages: [1],
        limits: { maxSelectedTextBytes: 5 },
      }),
      /selected text byte limit/,
    );
    await assert.rejects(
      readPdfWithPdfjs({ workspace: root, pdfPath: "../paper.pdf", pages: [1] }),
      /workspace/,
    );
  });

  it("decides pass, elsewhere and fail the same way with either reader", needsPoppler, async () => {
    const request = { workspace: root, pdfPath: "paper.pdf", pages: [1] };
    const js = await readPdfWithPdfjs(request);
    const poppler = await readPdf(request);
    const cases = [
      [1, "Selected  result is 42 units."],
      [2, "Selected result is 42 units."],
      [1, "Selected result is 43 units."],
      [1, undefined],
    ] as const;
    for (const [page, quote] of cases) {
      const decisionJs = checkPdfLocator(locator(js.assetId, page, quote), js);
      const decisionPoppler = checkPdfLocator(locator(poppler.assetId, page, quote), poppler);
      assert.equal(decisionJs.outcome, decisionPoppler.outcome, `${page} ${quote}`);
      assert.equal(decisionJs.reason, decisionPoppler.reason);
    }
    assert.equal(
      checkPdfLocator(locator(js.assetId, 1, "Selected result is 42 units."), js).outcome,
      "pass",
    );
    assert.notEqual(
      checkPdfLocator(locator(js.assetId, 2, "Selected result is 42 units."), js).outcome,
      "pass",
    );
    assert.equal(
      checkPdfLocator(locator(js.assetId, 1, "Selected result is 43 units."), js).outcome !==
        "pass",
      true,
    );
  });

  it("says in the limitations which reader judged, and names each procedure by its own id", () => {
    const empty = { assetId: "a", pageCount: 1, pages: [{ page: 1, text: "x" }], selected: [] };
    const limits = (reader?: "poppler" | "pdfjs") =>
      checkPdfLocator(locator("a", 1, "x"), empty, reader ? { reader } : {}).limitations.join(" ");
    assert.match(limits(), /Poppler/);
    assert.match(limits("pdfjs"), /pdf\.js/);
    assert.deepEqual(LOCATOR_PROCEDURES.poppler, {
      id: "poppler-page-text-nfkc-whitespace",
      version: "4",
    });
    assert.deepEqual(LOCATOR_PROCEDURES.pdfjs, {
      id: "pdfjs-page-text-nfkc-whitespace",
      version: "4",
    });
  });
});
