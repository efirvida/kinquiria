import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { TextBlock } from "@kinquiria/library";
import { PDF_LIMITS } from "./pdf.js";
import { readPdfPages } from "./pdfjs-page-text.js";
import {
  PDFJS_EXTRACTOR_ID,
  pdfjsTextExtractor,
  secondPdfjsTextExtractor,
  thirdPdfjsTextExtractor,
} from "./pdfjs-text.js";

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

async function read(data: Buffer): Promise<{ text: string; blocks: readonly TextBlock[] }> {
  const result = await pdfjsTextExtractor.extract(data);
  assert.ok("text" in result, "reason" in result ? result.reason : "");
  return result;
}

const sentence = (n: number) => `Body line ${n} of the running text of the paper`;
const lines = (x: number, top: number, count: number, from = 1): Placed[] =>
  Array.from({ length: count }, (_, i) => ({ x, y: top - i * 14, text: sentence(from + i) }));

describe("pdfjsTextExtractor", () => {
  it("has the id stored with the text assets it makes", () => {
    assert.equal(pdfjsTextExtractor.id, "pdfjs-text@6");
    assert.equal(PDFJS_EXTRACTOR_ID, pdfjsTextExtractor.id);
  });

  it("reads a one-column page into one paragraph on its page", async () => {
    const { text, blocks } = await read(pdf([lines(72, 700, 4)]));
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0]?.kind, "paragraph");
    assert.deepEqual(blocks[0]?.pages, [1]);
    assert.equal(
      text,
      [1, 2, 3, 4].map(sentence).join(" "),
      "lines of one paragraph are joined by a space",
    );
  });

  it("writes what is raised after a number or a letter as its exponent, however high it is", async () => {
    // Helvetica at 10 points: "in 10" is 21.12 wide.
    for (const raise of [2.5, 4]) {
      const page: Placed[] = [
        ...lines(72, 714, 1),
        { x: 72, y: 700, text: "in 10", size: 10 },
        { x: 93.2, y: 700 + raise, text: "-12", size: 6.5 },
        { x: 104, y: 700, text: "of all the joints of the test, as the model says it", size: 10 },
        ...lines(72, 686, 1, 2),
      ].map((one) => ({ size: 10, ...one }));
      const { text } = await read(pdf([page]));
      assert.match(text, /in 10\^-12 of all the joints/, `raised by ${raise}`);
      const before = await thirdPdfjsTextExtractor.extract(pdf([page]));
      assert.ok("text" in before && !before.text.includes("^"));
    }
  });

  it("splits paragraphs by line spacing and keeps the pages apart", async () => {
    const second = lines(72, 640, 2, 3);
    const { blocks } = await read(pdf([[...lines(72, 700, 2), ...second], lines(72, 700, 2, 5)]));
    assert.deepEqual(
      blocks.map((b) => [b.pages?.[0], b.text]),
      [
        [1, `${sentence(1)} ${sentence(2)}`],
        [1, `${sentence(3)} ${sentence(4)}`],
        [2, `${sentence(5)} ${sentence(6)}`],
      ],
    );
  });

  it("reads a two-column page column by column, even when the content interleaves them", async () => {
    const left = lines(50, 700, 6, 1);
    const right = lines(330, 700, 6, 7);
    const interleaved = left.flatMap((line, i) => [line, right[i] as Placed]);
    const { text } = await read(pdf([interleaved]));
    const words = text.split(" ");
    const first = (n: number) => words.indexOf(String(n));
    // Every line of the left column (1-6) comes before any line of the right one (7-12).
    for (let n = 1; n <= 5; n++) assert.ok(first(n) < first(n + 1), `line ${n} before ${n + 1}`);
    assert.ok(first(6) < first(7), "the left column ends before the right one starts");
    for (let n = 7; n <= 11; n++) assert.ok(first(n) < first(n + 1), `line ${n} before ${n + 1}`);
  });

  it("reads the columns of a page with something across them, and joins the paragraph that a column cuts", async () => {
    const left = Array.from({ length: 14 }, (_, i) => `The left column says in line ${i} what`);
    const right = Array.from({ length: 14 }, (_, i) => `the right column goes on with ${i} now`);
    const page: Placed[] = [
      { x: 60, y: 740, text: "A title that runs over both columns of the page", size: 18 },
      // The words of a figure, in the middle of the page.
      ...["Input layer", "Hidden layer", "Output layer"].map((text, i) => ({
        x: 275,
        y: 722 - i * 9,
        text,
        size: 8,
      })),
      ...left.map((text, i) => ({ x: 60, y: 690 - i * 14, text })),
      ...right.map((text, i) => ({ x: 310, y: 690 - i * 14, text })),
      // An equation that reaches almost to the other column, at the foot, and a line across both in the middle of them.
      { x: 60, y: 215, text: "F = a + b + c + d + e + f + g + h + i + j + k (1)" },
      {
        x: 60,
        y: 460,
        text: "Figure 1: A caption set across the two columns of the page, which hides the strip between them",
      },
      ...left.map((text, i) => ({ x: 60, y: 430 - i * 14, text: `Lower. ${text.slice(4)}` })),
      ...right.map((text, i) => ({ x: 310, y: 430 - i * 14, text: `Under. ${text.slice(4)}` })),
    ];
    const { text, blocks } = await read(pdf([page]));
    for (const lines of [left, right]) assert.ok(text.includes(lines.slice(0, 13).join(" ")), text);
    const whole = blocks.find((block) => block.text.startsWith("The left column says in line 0"));
    assert.match(whole?.text ?? "", /line 13 what the right column goes on with 0 now/);
    assert.deepEqual(
      whole?.regions?.map(({ x }) => Math.round(x)),
      [60, 310],
    );
    assert.ok(text.indexOf("Lower. left column says in line 13") < text.indexOf("Under. right"));
    // The version before mixed them; it stays as it was, to reproduce the texts it made.
    const before = await secondPdfjsTextExtractor.extract(pdf([page]));
    assert.ok("text" in before && !before.text.includes(left.slice(0, 3).join(" ")));
  });

  it("reads a table by its rows", async () => {
    const names = ["Birds", "Mammals", "Reptiles", "Fish", "Insects", "Plants"];
    const rows = names.flatMap((name, i): Placed[] => [
      { x: 60, y: 600 - i * 16, text: name },
      { x: 220, y: 600 - i * 16, text: `0.6${i}` },
      { x: 330, y: 600 - i * 16, text: `${100 + i} species` },
      { x: 460, y: 600 - i * 16, text: `r = 0.9${i}` },
    ]);
    const { text } = await read(pdf([rows]));
    assert.match(text, /Mammals 0\.61 101 species r = 0\.91/);
  });

  it("finds a numbered heading and a heading set in a larger font, and gives the section path", async () => {
    const page = [
      { x: 72, y: 720, text: "1. Introduction", size: 18 },
      ...lines(72, 690, 5),
      { x: 72, y: 600, text: "2.1. Mesh generation", size: 18 },
      ...lines(72, 570, 5, 6),
    ];
    const { blocks } = await read(pdf([page]));
    assert.deepEqual(
      blocks.map((b) => [b.kind, b.section]),
      [
        ["heading", "1. Introduction"],
        ["paragraph", "1. Introduction"],
        ["heading", "1. Introduction > 2.1. Mesh generation"],
        ["paragraph", "1. Introduction > 2.1. Mesh generation"],
      ],
    );
  });

  it("knows the parts of a paper by their names, in the size and font of its text", async () => {
    const lines = [
      "We thank the readers of the",
      "Results",
      "and of all the other parts, in some words more.",
    ];
    const page = [
      ...["Abstract", sentence(1), sentence(2), "3 Results", sentence(3), "1 CE B", ...lines],
      ...[
        "References",
        "Ada L. 1843. Notes on the engine. Taylor.",
        "Mary S. 1831. On the heavens. Murray.",
      ],
    ].map((text, i): Placed => ({ x: 72, y: 700 - i * 14, text }));
    const { blocks } = await read(pdf([page]));
    const headings = blocks.filter(({ kind }) => kind === "heading").map(({ text }) => text);
    assert.deepEqual(headings, ["Abstract", "3 Results", "Results", "References"]);
    assert.equal(blocks.at(-1)?.section, "References");
  });

  it("puts every region inside the page, with the origin at the top-left and y growing downward", async () => {
    const page = [
      { x: 72, y: 720, text: "Top line of the page" },
      ...lines(72, 400, 3),
      { x: 72, y: 60, text: "Bottom line of the page" },
    ];
    const { blocks } = await read(pdf([page]));
    for (const block of blocks)
      for (const r of block.regions ?? []) {
        assert.equal(r.page, 1);
        assert.ok(r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0);
        assert.ok(r.x + r.width <= 612 && r.y + r.height <= 792);
      }
    const top = blocks.find((b) => b.text.startsWith("Top"))?.regions?.[0];
    const bottom = blocks.find((b) => b.text.startsWith("Bottom"))?.regions?.[0];
    assert.ok(top && bottom);
    assert.ok(Math.abs(top.x - 72) < 1, `x ${top.x}`);
    // Baseline at user y 720 on a 792 pt page: the line's box starts about 72 pt from the top.
    assert.ok(top.y > 55 && top.y < 72, `top y ${top.y}`);
    assert.ok(bottom.y > 720 && bottom.y < 735, `bottom y ${bottom.y}`);
  });

  it("counts regions from the CropBox, not the MediaBox", async () => {
    const { blocks } = await read(
      pdf([[{ x: 72, y: 700, text: "Inside the crop box" }]], { box: "20 30 592 762" }),
    );
    const region = blocks[0]?.regions?.[0];
    assert.ok(region);
    // x: 72 - 20; y: CropBox top 762 - baseline 700 = 62, less the ascent of the line.
    assert.ok(Math.abs(region.x - 52) < 1, `x ${region.x}`);
    assert.ok(region.y > 45 && region.y < 62, `y ${region.y}`);
    assert.ok(region.x + region.width <= 572 && region.y + region.height <= 732);
  });

  it("gives the regions of a rotated page in the displayed page, and still reads it in order", async () => {
    // On a page shown rotated 90° clockwise the lines stack along user x, from the top of the display.
    const page = [1, 2, 3].map((n) => ({
      x: 72 + (n - 1) * 14,
      y: 72,
      up: true,
      text: sentence(n),
    }));
    const { text, blocks } = await read(pdf([page], { rotate: 90 }));
    assert.equal(text, [1, 2, 3].map(sentence).join(" "));
    const region = blocks[0]?.regions?.[0];
    assert.ok(region);
    // Displayed 792 wide and 612 high; the text starts 72 pt from the left and top.
    assert.ok(Math.abs(region.x - 72) < 1, `x ${region.x}`);
    assert.ok(region.y > 55 && region.y < 75, `y ${region.y}`);
    assert.ok(region.x + region.width <= 792 && region.y + region.height <= 612);
  });

  it("reads a table set sideways after the rest of its page, and says where it is on the page", async () => {
    const rows = Array.from(
      { length: 8 },
      (_, i) => `Outcome ${i + 1} intervention 0.${i}1 comparator 0.${i}2 p`,
    );
    const table = rows.map((text, i) => ({ x: 300 + i * 40, y: 100, up: true, text }));
    const { text, blocks } = await read(pdf([[...table, ...lines(72, 700, 2)]]));
    const places = rows.map((row) => text.indexOf(row));
    assert.ok(
      places.every((at, i) => at > (places[i - 1] ?? 0)),
      text,
    );
    const first = blocks.find((block) => text.slice(block.start, block.end).includes("Outcome 1 "));
    const { x, y, width, height } = first?.regions?.[0] ?? assert.fail("no region");
    // The first line goes up from (300, 100), counted from the bottom of a page 792 points high.
    assert.ok(x < 300 && x > 280 && x + width > 300, `x ${x}, width ${width}`);
    assert.ok(Math.abs(y + height - 692) < 2 && y > 300, `y ${y}, height ${height}`);
    const { pages } = await readPdfPages(pdf([[...table, ...lines(72, 700, 2)]]));
    assert.ok(rows.every((row) => pages[0]?.text.includes(row)));
  });

  it("leaves out text that is rotated on the page", async () => {
    const result = await pdfjsTextExtractor.extract(
      pdf([[{ x: 20, y: 100, up: true, text: "arXiv stamp in the margin" }, ...lines(72, 700, 2)]]),
    );
    assert.ok("text" in result);
    assert.equal(result.text, `${sentence(1)} ${sentence(2)}`);
  });

  it("keeps offsets consistent: text.slice(start, end) is the block text, blocks one blank line apart", async () => {
    const page = [
      { x: 72, y: 720, text: "1. Introduction", size: 18 },
      ...lines(72, 690, 3),
      ...lines(72, 600, 2, 4),
    ];
    const { text, blocks } = await read(pdf([page, lines(72, 700, 2, 6)]));
    assert.ok(blocks.length >= 4);
    let previous = -2;
    for (const block of blocks) {
      assert.equal(text.slice(block.start, block.end), block.text);
      assert.equal(block.start - previous, 2);
      previous = block.end;
    }
    assert.equal(previous, text.length);
  });

  it("is deterministic", async () => {
    const data = pdf([lines(72, 700, 5)]);
    assert.deepEqual(await read(data), await read(data));
  });

  it("gives a reason, and does not throw, for bytes that are not a PDF", async () => {
    for (const bytes of ["<html>not a pdf</html>", "", "%PDF-"]) {
      const result = await pdfjsTextExtractor.extract(Buffer.from(bytes));
      assert.ok("reason" in result, bytes);
      assert.notEqual(result.reason, "");
    }
  });

  it("gives a reason for a corrupt PDF", async () => {
    const good = pdf([lines(72, 700, 3)]);
    const corrupt = Buffer.concat([good.subarray(0, 200), Buffer.from("\0\0garbage")]);
    const result = await pdfjsTextExtractor.extract(corrupt);
    assert.ok("reason" in result);
    assert.match(result.reason, /PDF/);
  });

  it("says a PDF without text needs OCR", async () => {
    const result = await pdfjsTextExtractor.extract(pdf([[]]));
    assert.deepEqual(result, { reason: "the PDF has no extractable text (a scan would need OCR)" });
  });

  it("refuses a PDF over the page limit with a reason", async () => {
    const pages = (length: number) =>
      pdfjsTextExtractor.extract(
        pdf(Array.from({ length }, () => [{ x: 72, y: 700, text: "page" }])),
      );
    // A thesis or a book is read.
    assert.equal("text" in (await pages(400)), true);
    const result = await pages(PDF_LIMITS.maxPages + 1);
    assert.deepEqual(result, { reason: "PDF page count limit exceeded" });
  });

  it("refuses a PDF over the byte limit with a reason", async () => {
    const result = await pdfjsTextExtractor.extract(
      Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(PDF_LIMITS.maxPdfBytes)]),
    );
    assert.deepEqual(result, { reason: "PDF byte limit exceeded" });
  });
});

describe("in the desktop app's server process", () => {
  it("reads a PDF where pdf.js does not take the process for Node (Electron's utility process)", () => {
    const dir = mkdtempSync(join(tmpdir(), "pdfjs-utility-"));
    try {
      const file = join(dir, "one.pdf");
      writeFileSync(file, pdf([[{ x: 72, y: 700, text: "Read in a utility process" }]]));
      // A fresh process: pdf.js decides what it runs in when it is loaded.
      const script = `
        Object.defineProperty(process.versions, "electron", { value: "45.0.0" });
        process.type = "utility";
        const { pdfjsTextExtractor } = await import(process.argv[1]);
        const { readFileSync } = await import("node:fs");
        const read = await pdfjsTextExtractor.extract(readFileSync(process.argv[2]));
        console.log(JSON.stringify(read));`;
      const run = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          script,
          pathToFileURL(fileURLToPath(new URL("./pdfjs-text.js", import.meta.url))).href,
          file,
        ],
        { encoding: "utf8" },
      );
      assert.equal(run.status, 0, run.stderr);
      const read = JSON.parse(run.stdout.trim().split("\n").pop() as string);
      assert.match(read.text, /Read in a utility process/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
